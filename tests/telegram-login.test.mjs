import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import worker from '../worker/index.js';
import {forgetBot} from '../worker/stars.js';
import {LOGIN_LIFE_MS,LOGINS_PER_HOUR} from '../worker/telegram-login.js';
import {forgetAsked} from '../worker/pay.js';

// Sign-in through the Telegram bot and purchases started in the bot (worker/telegram-login.js, worker/stars.js):
// the real SQL on SQLite with every migration, the Bot API a stand-in.
const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
const BOT={TELEGRAM_BOT_TOKEN:'123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabc',TELEGRAM_WEBHOOK_SECRET:'hook-secret-0123456789',GOOGLE_CLIENT_ID:'client.apps.googleusercontent.com'};
async function wall(extra={}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
 const one=(sql,args)=>/^\s*SELECT|RETURNING/i.test(sql)?{results:db.prepare(sql).all(...args),meta:{}}:{results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}};
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return one(sql,args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){db.exec('BEGIN');try{const out=list.map(s=>one(s.sql,s.args));db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 forgetAsked();forgetBot();
 return {db,env:{LOCAL_PREVIEW:'true',ASSETS:{fetch:asset},DB,...BOT,...extra}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const ask=(env,player,route,body)=>worker.fetch(new Request('http://127.0.0.1/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),env);
const hook=(env,body)=>worker.fetch(new Request('http://127.0.0.1/api/pay/telegram',{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':BOT.TELEGRAM_WEBHOOK_SECRET},body:JSON.stringify(body)}),env);
const say=(env,user,text)=>hook(env,{update_id:1,message:{message_id:1,chat:{id:user,type:'private'},from:{id:user},text}}).then(r=>r.json());
const linkOf=reply=>reply.reply_markup?.inline_keyboard?.flat().find(b=>b.text==='Войти на сайт')?.url||null;
const tokenOf=reply=>new URL(linkOf(reply)).searchParams.get('t');
function fakeTelegram(){
 const calls=[],real=globalThis.fetch;
 globalThis.fetch=async(url,init)=>{const u=String(url);if(!u.startsWith('https://api.telegram.org/'))return real(url,init);const method=u.split('/').pop(),body=JSON.parse(init.body||'{}');calls.push({method,body});
  const result=method==='getMe'?{id:1,is_bot:true,username:'stickerwall_test_bot'}:method==='createInvoiceLink'?'https://t.me/$inv'+body.payload:true;
  return new Response(JSON.stringify({ok:true,result}));};
 return {calls,restore:()=>{globalThis.fetch=real;}};
}

test('the bot gives a one-time link and the pack buttons; the link signs a new browser in, once',{skip:!sqlite},async()=>{
 const {db,env}=await wall(),tg=fakeTelegram();
 try{
  const hi=await say(env,555,'/start');
  assert.equal(hi.method,'sendMessage');assert.equal(hi.chat_id,555);
  const link=linkOf(hi);assert.match(link,/^http:\/\/127\.0\.0\.1\/tg\?t=[a-f0-9]{64}$/);
  const buttons=hi.reply_markup.inline_keyboard.flat().map(b=>b.url);
  assert.ok(buttons.includes('https://t.me/stickerwall_test_bot?start=buy-coins-1000'));
  // Only the digest of the secret is kept.
  const row=db.prepare('SELECT * FROM telegram_logins').get();assert.equal(row.user,'555');assert.notEqual(row.token,tokenOf(hi));assert.equal(row.used_at,0);
  // A browser that has never been here: the link makes its account, tied to this Telegram user, saved.
  const r=await ask(env,'phone','api/login/telegram',{token:tokenOf(hi)});assert.equal(r.status,200);
  const d=await r.json();assert.equal(d.owner,'phone');assert.equal(d.linked,true);assert.equal(d.telegramBot,'stickerwall_test_bot');
  assert.deepEqual(db.prepare("SELECT provider,subject,account FROM identities").all().map(x=>({...x})),[{provider:'telegram',subject:'555',account:'phone'}]);
  // The same link again, from anywhere: refused.
  assert.equal((await ask(env,'thief','api/login/telegram',{token:tokenOf(hi)})).status,410);
  // (Without the «не робот» check, as here, any request makes a guest; what matters is that nothing was tied to it.)
  assert.equal(db.prepare("SELECT count(*) AS n FROM identities WHERE account='thief'").get().n,0);
  // A second browser with a fresh guest and a new link: switched to the saved account.
  await ask(env,'laptop','api/state');
  const again=await (await ask(env,'laptop','api/login/telegram',{token:tokenOf(await say(env,555,'/start login'))})).json();
  assert.equal(again.owner,'phone');
  const state=await (await ask(env,'laptop','api/state')).json();assert.equal(state.owner,'phone');assert.equal(state.linked,true);
  // A link that is too old, a made-up one, and junk: refused.
  const old=tokenOf(await say(env,555,'/start'));db.prepare('UPDATE telegram_logins SET created_at=created_at-?').run(LOGIN_LIFE_MS+1);
  for(const token of [old,'f'.repeat(64),'nope',null])assert.equal((await ask(env,'x','api/login/telegram',{token})).status,410);
  // A user who keeps asking gets no more links this hour.
  for(let i=0;i<LOGINS_PER_HOUR;i++)await say(env,777,'/start');
  assert.equal(linkOf(await say(env,777,'/start')),null);
 }finally{tg.restore();}
});

test('a guest with progress is asked before switching, and the link survives the question',{skip:!sqlite},async()=>{
 const {db,env}=await wall(),tg=fakeTelegram();
 try{
  await ask(env,'first','api/login/telegram',{token:tokenOf(await say(env,42,'/start'))});
  await ask(env,'other','api/state');await ask(env,'other','api/nick',{nick:'Гость_с_ником'});
  const token=tokenOf(await say(env,42,'/start'));
  const q=await (await ask(env,'other','api/login/telegram',{token})).json();assert.equal(q.confirm,true);assert.equal(q.guest.nick,'Гость_с_ником');
  assert.equal((await (await ask(env,'other','api/state')).json()).owner,'other');
  const yes=await (await ask(env,'other','api/login/telegram',{token,confirm:true})).json();assert.equal(yes.owner,'first');
  assert.equal((await ask(env,'other','api/login/telegram',{token,confirm:true})).status,410);
 }finally{tg.restore();}
});

test('a purchase in the bot goes to the account tied to that Telegram user; without one the bot asks to sign in first',{skip:!sqlite},async()=>{
 const {db,env}=await wall(),tg=fakeTelegram();
 try{
  // Not tied yet: the bot asks to sign in and gives the link; no payment is made.
  const no=await say(env,900,'/start buy-coins-1000');assert.match(no.text,/Сначала войди/);assert.ok(linkOf(no));
  assert.equal(db.prepare('SELECT count(*) AS n FROM payments').get().n,0);
  await ask(env,'buyer','api/login/telegram',{token:tokenOf(no)});
  const before=db.prepare("SELECT balance FROM accounts WHERE id='buyer'").get().balance;
  const order=await say(env,900,'/start buy-coins-1000');
  const pay=order.reply_markup.inline_keyboard.flat()[0];assert.equal(pay.text,'Оплатить 75 ⭐');assert.match(pay.url,/^https:\/\/t\.me\/\$inv\d+$/);
  const row=db.prepare('SELECT * FROM payments').get();assert.equal(row.account,'buyer');assert.equal(row.provider,'stars');assert.equal(row.amount,'75');
  // Telegram's check and the payment: the coins land on the site account.
  assert.equal((await (await hook(env,{pre_checkout_query:{id:'q',currency:'XTR',total_amount:75,invoice_payload:String(row.inv_id)}})).json()).ok,true);
  await hook(env,{message:{chat:{id:900,type:'private'},from:{id:900},successful_payment:{currency:'XTR',total_amount:75,invoice_payload:String(row.inv_id),telegram_payment_charge_id:'ch-1'}}});
  assert.equal(db.prepare("SELECT balance FROM accounts WHERE id='buyer'").get().balance,before+1000);
  // A pack that is none, and a blocked account: refused in words, nothing made.
  assert.match((await say(env,900,'/start buy-coins-7')).text,/Такого набора нет/);
  db.prepare("UPDATE accounts SET blocked=1 WHERE id='buyer'").run();
  assert.match((await say(env,900,'/start buy-coins-1000')).text,/заблокирован/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM payments').get().n,1);
  // An account tied to Telegram counts as saved on the site too: it may buy there.
  db.prepare("UPDATE accounts SET blocked=0 WHERE id='buyer'").run();
  assert.equal((await ask(env,'buyer','api/pay/create',{pack:'coins-3000',method:'stars'})).status,200);
  // Group chats are ignored.
  assert.deepEqual(await (await hook(env,{message:{chat:{id:-5,type:'group'},from:{id:900},text:'/start'}})).json(),{ok:true});
 }finally{tg.restore();}
});

test('without the bot the Telegram sign-in does not exist, and the page offers no Telegram button',{skip:!sqlite},async()=>{
 const {env}=await wall({TELEGRAM_BOT_TOKEN:undefined});
 assert.equal((await ask(env,'p','api/login/telegram',{token:'a'.repeat(64)})).status,404);
 const s=await (await ask(env,'p','api/state')).json();assert.ok(!('telegramBot' in s));
 const save=await readFile('public/save.js','utf8');assert.match(save,/if\(s\.telegramBot\)/);
 const page=await readFile('public/tg.js','utf8');assert.match(page,/history\.replaceState/);
 // The page sends nothing until the player presses «Войти» (a link from a stranger must not sign anyone in by itself).
 assert.match(page,/else ask\(\);/);assert.ok(!/else send\(false\);/.test(page));
});

test('with the «не робот» check on, the bot vouches for the person: a new browser gets its account through the link',{skip:!sqlite},async()=>{
 const {db,env}=await wall({TURNSTILE_SECRET:'turnstile-secret'}),tg=fakeTelegram();
 try{
  // A plain visit makes nothing; an action is refused until the check.
  assert.equal((await (await ask(env,'fresh','api/state')).json()).guest,true);
  assert.equal(db.prepare("SELECT count(*) AS n FROM accounts WHERE id='fresh'").get().n,0);
  const d=await (await ask(env,'fresh','api/login/telegram',{token:tokenOf(await say(env,321,'/start'))})).json();
  assert.equal(d.owner,'fresh');assert.equal(d.linked,true);assert.ok(d.balance>0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM accounts WHERE id='fresh'").get().n,1);
 }finally{tg.restore();}
});
