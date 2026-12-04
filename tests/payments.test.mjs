import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import worker from '../worker/index.js';
import {PACKS,PAYMENTS_PER_HOUR,RECONCILE_AFTER_MS,ASK_EVERY_MS,payConfig,payView,payUrl,amountOf,creditPayment,payTick,askProvider,forgetAsked} from '../worker/pay.js';
import {STARTER_COINS} from '../public/rules.js';

// The shop (worker/pay.js): the real SQL on a real SQLite with every migration applied, in D1's shape (a batch is one
// transaction and answers with one result per statement; each call yields).
const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
const SHOP={ROBOKASSA_LOGIN:'shop-test',ROBOKASSA_PASSWORD1:'pass-one',ROBOKASSA_PASSWORD2:'pass-two'};
async function wall(extra={}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
 const pause=()=>new Promise(r=>setTimeout(r,Math.random()*3));
 const one=(sql,args)=>/^\s*SELECT|RETURNING/i.test(sql)?{results:db.prepare(sql).all(...args),meta:{}}:{results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}};
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){await pause();return db.prepare(sql).get(...args)??null;},async all(){await pause();return {results:db.prepare(sql).all(...args)};},async run(){await pause();return one(sql,args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){await pause();db.exec('BEGIN');try{const out=list.map(s=>one(s.sql,s.args));db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 forgetAsked();
 return {db,env:{LOCAL_PREVIEW:'true',ASSETS:{fetch:asset},DB,...extra}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const ask=(env,player,route,body,headers={})=>worker.fetch(new Request('http://127.0.0.1/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined}),env);
const sha=text=>createHash('sha256').update(text).digest('hex');
// Robokassa's notice, as its servers send it: a form, no cookie, no Origin. In production the sum has six decimals.
const notice=(env,fields,{method='POST',headers={}}={})=>{const form=new URLSearchParams(fields);return worker.fetch(method==='POST'?new Request('http://127.0.0.1/api/pay/result',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',...headers},body:form.toString()}):new Request('http://127.0.0.1/api/pay/result?'+form,{headers}),env);};
const paidNotice=(env,invId,sum,pass='pass-two',extra={})=>notice(env,{OutSum:sum,InvId:String(invId),SignatureValue:sha(`${sum}:${invId}:${pass}`).toUpperCase(),PaymentMethod:'BankCard',...extra});
const account=(db,id)=>db.prepare('SELECT * FROM accounts WHERE id=?').get(id);
const payment=(db,inv)=>db.prepare('SELECT * FROM payments WHERE inv_id=?').get(inv);
const funnel=db=>Object.fromEntries(db.prepare('SELECT step,sum(count) AS n FROM funnel GROUP BY step').all().map(r=>[r.step,r.n]));

test('migration 0019 keeps the payments table and the schema names it',{skip:!sqlite},async()=>{
 const {db}=await wall();
 const columns=db.prepare('PRAGMA table_info(payments)').all().map(c=>c.name);
 for(const c of ['inv_id','account','pack','coins','amount','currency','provider','status','token','detail','created_at','paid_at'])assert.ok(columns.includes(c),c);
 assert.ok((await readFile('db/schema.ts','utf8')).includes("sqliteTable('payments'"));
 // The price list: whole rubles, coins, one starter pack that pays the starter's coins.
 for(const p of PACKS){assert.ok(Number.isInteger(p.rub)&&p.rub>0,p.id);assert.ok(Number.isInteger(p.coins)&&p.coins>0,p.id);}
 assert.equal(PACKS.filter(p=>p.starter).length,1);assert.equal(PACKS.find(p=>p.starter).coins,STARTER_COINS);
 assert.equal(amountOf('299.000000'),'299.00');assert.equal(amountOf('299.00'),'299.00');assert.equal(amountOf('abc'),null);assert.equal(amountOf(''),null);
});

test('without the secrets the shop is off: the catalog says so, a purchase is refused, the notice door is shut',{skip:!sqlite},async()=>{
 const {db,env}=await wall(),me='buyer-off';
 const cat=await (await ask(env,me,'api/catalog')).json();
 assert.equal(cat.pay.on,false);assert.ok(Array.isArray(cat.pay.packs)&&cat.pay.packs.length===PACKS.length);
 for(const p of cat.pay.packs)assert.ok(!('pass1' in p)&&typeof p.rub==='number'&&typeof p.coins==='number');
 await ask(env,me,'api/state');
 const r=await ask(env,me,'api/pay/create',{pack:'coins-1000'});assert.equal(r.status,503);assert.match((await r.json()).error,/не включена/);
 assert.equal(db.prepare('SELECT count(*) AS n FROM payments').get().n,0);
 assert.equal((await paidNotice(env,1,'99.00')).status,404);
 // The list and the state are there all the same, empty.
 const list=await (await ask(env,me,'api/pay/list')).json();assert.deepEqual(list.payments,[]);assert.equal(list.on,false);
});

test('a purchase: the row, the signed address of the payment page, and the state the page can ask for',{skip:!sqlite},async()=>{
 const {db,env}=await wall(SHOP),me='buyer-one';
 const state=await (await ask(env,me,'api/state')).json(),before=state.balance;
 const made=await (await ask(env,me,'api/pay/create',{pack:'coins-3000'})).json();
 assert.equal(made.invId,1);assert.equal(made.coins,3000);assert.equal(made.amount,'279.00');assert.equal(made.currency,'RUB');
 const u=new URL(made.url);
 assert.equal(u.origin+u.pathname,'https://auth.robokassa.ru/Merchant/Index.aspx');
 assert.equal(u.searchParams.get('MerchantLogin'),'shop-test');assert.equal(u.searchParams.get('OutSum'),'279.00');assert.equal(u.searchParams.get('InvId'),'1');
 assert.equal(u.searchParams.get('SignatureValue'),sha('shop-test:279.00:1:pass-one'));assert.equal(u.searchParams.get('IsTest'),null);assert.equal(u.searchParams.get('Culture'),'ru');
 assert.match(u.searchParams.get('Description'),/3000 монет/);
 // Nothing is credited by starting a purchase.
 assert.equal(account(db,me).balance,before);assert.equal(account(db,me).purchased,0);
 const row=payment(db,1);assert.equal(row.status,'pending');assert.equal(row.account,me);assert.equal(row.pack,'coins-3000');assert.equal(row.amount,'279.00');
 // The page asks for it by number; another player cannot.
 const seen=await (await ask(env,me,'api/pay/status?inv=1')).json();assert.equal(seen.payment.status,'pending');assert.equal(seen.payment.coins,3000);
 assert.equal((await ask(env,'someone-else','api/pay/status?inv=1')).status,404);
 assert.equal((await ask(env,me,'api/pay/status?inv=abc')).status,404);
 const list=await (await ask(env,me,'api/pay/list')).json();assert.equal(list.payments.length,1);assert.equal(list.on,true);assert.equal(list.needsSignIn,false);
 // A pack that is not on the list, and the test flag that marks the page.
 assert.equal((await ask(env,me,'api/pay/create',{pack:'coins-1'})).status,400);
 assert.equal((await ask(env,me,'api/pay/create',{pack:{id:'coins-1000'}})).status,400);
 const test=await payUrl(payConfig({...SHOP,ROBOKASSA_TEST:'1'}),{invId:7,amount:'99.00',description:'x'});assert.equal(new URL(test).searchParams.get('IsTest'),'1');
 assert.equal(payView(payConfig({...SHOP,ROBOKASSA_TEST:'1'}),true).test,true);assert.equal(payView(payConfig(SHOP),true).needsSignIn,true);
});

test('the notice credits once: a wrong signature, a wrong sum and a stranger change nothing; repeats and twins credit nothing more',{skip:!sqlite},async()=>{
 const {db,env}=await wall(SHOP),me='buyer-two';
 const before=(await (await ask(env,me,'api/state')).json()).balance;
 const made=await (await ask(env,me,'api/pay/create',{pack:'coins-1000'})).json(),inv=made.invId;
 // Wrong password, wrong sum, unknown payment, bad number: refused, and not with OK.
 let r=await paidNotice(env,inv,'99.00','wrong');assert.equal(r.status,403);
 r=await paidNotice(env,inv,'98.00');assert.equal(r.status,409);
 r=await paidNotice(env,inv+5,'99.00');assert.equal(r.status,404);
 r=await notice(env,{OutSum:'99.00',InvId:'x',SignatureValue:'00'});assert.equal(r.status,400);
 assert.equal(account(db,me).balance,before);assert.equal(payment(db,inv).status,'pending');
 // The real one, with the sum as production sends it: credited, the funnel counts the purchase, the answer is OK<InvId>.
 r=await paidNotice(env,inv,'99.000000');assert.equal(r.status,200);assert.equal(await r.text(),'OK'+inv);
 const a=account(db,me);assert.equal(a.balance,before+1000);assert.equal(a.purchased,1000);
 const p=payment(db,inv);assert.equal(p.status,'paid');assert.ok(p.token.length>10);assert.ok(p.paid_at>0);assert.match(p.detail,/BankCard/);
 assert.equal(funnel(db).purchased,1);
 // Sent again, and eight at once for another payment: one credit each.
 r=await paidNotice(env,inv,'99.000000');assert.equal(r.status,200);assert.equal(await r.text(),'OK'+inv);
 assert.equal(account(db,me).balance,before+1000);
 const second=await (await ask(env,me,'api/pay/create',{pack:'coins-3000'})).json();
 const twins=await Promise.all(Array.from({length:8},()=>paidNotice(env,second.invId,'279.000000')));
 for(const t of twins){assert.equal(t.status,200);assert.equal(await t.text(),'OK'+second.invId);}
 assert.equal(account(db,me).balance,before+4000);assert.equal(account(db,me).purchased,4000);assert.equal(funnel(db).purchased,1);
 // The notice may come as GET or as JSON too; the player's page sees it paid; the account's version moved twice.
 const third=await (await ask(env,me,'api/pay/create',{pack:'coins-1000'})).json();
 r=await paidNotice(env,third.invId,'99.00',undefined,{},);
 const seen=await (await ask(env,me,'api/pay/status?inv='+third.invId)).json();assert.equal(seen.payment.status,'paid');assert.ok(seen.payment.paidAt>0);
 const state=await (await ask(env,me,'api/state')).json();assert.equal(state.balance,before+5000);assert.equal(state.purchased,5000);
});

test('the starter pack: coins, one legendary, the mark, and never twice; a club-sized sum opens the club',{skip:!sqlite},async()=>{
 const {db,env}=await wall(SHOP),me='buyer-starter';
 const state=await (await ask(env,me,'api/state')).json(),before=state.balance;
 const made=await (await ask(env,me,'api/pay/create',{pack:'starter'})).json();
 assert.equal(made.amount,'199.00');assert.equal(made.coins,STARTER_COINS);
 const r=await paidNotice(env,made.invId,'199.00');assert.equal(r.status,200);
 const a=account(db,me),inventory=JSON.parse(a.inventory),cat=await (await ask(env,me,'api/catalog')).json();
 assert.equal(a.balance,before+STARTER_COINS);assert.equal(a.starter,1);
 const legendary=Object.keys(inventory).filter(id=>cat.stickers.find(s=>s.id===id)?.rarity==='legendary'||db.prepare('SELECT 1 FROM collected WHERE account=? AND sticker_id=?').get(me,id));
 assert.ok(legendary.length>=1,'a legendary came with the pack');
 const after=await (await ask(env,me,'api/state')).json();assert.equal(after.starterTaken,true);
 assert.ok(after.stickers.some(s=>s.rarity==='legendary'),'the page sees the legendary');
 // A second starter is refused before any row is made.
 const again=await ask(env,me,'api/pay/create',{pack:'starter'});assert.equal(again.status,409);
 assert.equal(db.prepare('SELECT count(*) AS n FROM payments WHERE account=?').get(me).n,1);
 // Coins enough for the club (purchased counts them all).
 db.prepare('UPDATE accounts SET purchased=purchased+99000 WHERE id=?').run(me);
 const made2=await (await ask(env,me,'api/pay/create',{pack:'coins-1000'})).json();await paidNotice(env,made2.invId,'99.00');
 assert.equal((await (await ask(env,me,'api/state')).json()).club,true);
});

test('with sign-in on a purchase needs a saved account; the hourly ceiling of attempts holds',{skip:!sqlite},async()=>{
 const {db,env}=await wall({...SHOP,GOOGLE_CLIENT_ID:'client-id'}),me='buyer-guest';
 await ask(env,me,'api/state');
 const r=await ask(env,me,'api/pay/create',{pack:'coins-1000'});assert.equal(r.status,403);assert.match((await r.json()).error,/Google/);
 assert.equal((await (await ask(env,me,'api/catalog')).json()).pay.needsSignIn,true);
 db.prepare("INSERT INTO identities (provider,subject,account,linked_at) VALUES ('google','sub-buyer',?,0)").run(me);
 const made=await ask(env,me,'api/pay/create',{pack:'coins-1000'});assert.equal(made.status,200);
 let refused=0;for(let i=1;i<PAYMENTS_PER_HOUR+3;i++){const x=await ask(env,me,'api/pay/create',{pack:'coins-1000'});if(x.status===429)refused++;}
 assert.equal(refused,3);assert.equal(db.prepare('SELECT count(*) AS n FROM payments WHERE account=?').get(me).n,PAYMENTS_PER_HOUR);
});

test('a blocked account cannot buy, and the shop routes refuse what every action refuses',{skip:!sqlite},async()=>{
 const {db,env}=await wall(SHOP),me='buyer-blocked';
 await ask(env,me,'api/state');db.prepare('UPDATE accounts SET blocked=1 WHERE id=?').run(me);
 assert.equal((await ask(env,me,'api/pay/create',{pack:'coins-1000'})).status,403);
 // Not JSON, or another site's origin: refused before anything is read.
 const raw=await worker.fetch(new Request('http://127.0.0.1/api/pay/create',{method:'POST',headers:{'x-preview-user':me,'Content-Type':'text/plain'},body:'{}'}),env);assert.equal(raw.status,403);
 const foreign=await ask(env,'buyer-x','api/pay/create',{pack:'coins-1000'},{Origin:'https://evil.example'});assert.equal(foreign.status,403);
});

test('the way back only passes the number on; a lost notice is settled by asking Robokassa, by the page and by the schedule',{skip:!sqlite},async()=>{
 // Robokassa's state service is stood in for: what it says of each payment is set here.
 const answers=new Map(),calls=[];
 const fetcher=async url=>{const u=new URL(url);calls.push(u.searchParams.get('InvoiceID'));const a=answers.get(u.searchParams.get('InvoiceID'));return new Response(a??'<x/>',{status:a?200:500});};
 const xml=(result,state,sum)=>`<?xml version="1.0"?><OperationStateResponse><Result><Code>${result}</Code></Result>${state!==null?`<State><Code>${state}</Code></State>`:''}${sum?`<Info><OutSum>${sum}</OutSum></Info>`:''}</OperationStateResponse>`;
 const cfg=payConfig(SHOP);
 assert.deepEqual(await askProvider(cfg,5,async()=>new Response(xml(0,100,'99.000000'))),{state:'paid',sum:'99.000000'});
 assert.equal((await askProvider(cfg,5,async()=>new Response(xml(0,10)))).state,'cancelled');
 assert.equal((await askProvider(cfg,5,async()=>new Response(xml(0,50)))).state,'waiting');
 assert.equal((await askProvider(cfg,5,async()=>new Response(xml(3,null)))).state,'none');
 assert.equal((await askProvider(cfg,5,async()=>new Response('',{status:500}))).state,'unknown');
 // The signature of the question is the shop's login, the number and password №2.
 let askedUrl='';await askProvider(cfg,5,async url=>{askedUrl=url;return new Response('');});
 assert.equal(new URL(askedUrl).searchParams.get('Signature'),sha('shop-test:5:pass-two'));
 const {db,env}=await wall(SHOP),me='buyer-lost';
 const before=(await (await ask(env,me,'api/state')).json()).balance;
 const r=await worker.fetch(new Request('http://127.0.0.1/api/pay/back?OutSum=99.00&InvId=12&SignatureValue=abc'),env);
 assert.equal(r.status,303);assert.equal(r.headers.get('Location'),'http://127.0.0.1/?pay=12');
 assert.equal((await worker.fetch(new Request('http://127.0.0.1/api/pay/back?InvId=x'),env)).headers.get('Location'),'http://127.0.0.1/?pay=');
 const one=await (await ask(env,me,'api/pay/create',{pack:'coins-1000'})).json(),two=await (await ask(env,me,'api/pay/create',{pack:'coins-3000'})).json(),three=await (await ask(env,me,'api/pay/create',{pack:'coins-1000'})).json();
 const now=Date.now();
 // Too young to be asked about: nothing happens.
 assert.deepEqual(await payTick(env,null,{now,fetcher}),{ran:true,asked:0,done:{}});
 // Old enough: one is paid (credited), one cancelled (closed), one still on its way (left).
 db.prepare('UPDATE payments SET created_at=?').run(now-RECONCILE_AFTER_MS-1000);
 answers.set(String(one.invId),xml(0,100,'99.000000'));answers.set(String(two.invId),xml(0,10));answers.set(String(three.invId),xml(0,50));
 const tick=await payTick(env,null,{now,fetcher});
 assert.equal(tick.asked,3);assert.equal(tick.done[one.invId],'credited');assert.equal(tick.done[two.invId],'failed');assert.equal(tick.done[three.invId],'waiting');
 assert.equal(account(db,me).balance,before+1000);assert.equal(payment(db,one.invId).status,'paid');assert.equal(payment(db,two.invId).status,'failed');assert.equal(payment(db,three.invId).status,'pending');
 // The schedule without the stand-in asks nothing of a shop that is off.
 assert.deepEqual(await payTick({DB:env.DB},null,{now}),{ran:false});
 // A sum Robokassa names that is not the row's: not credited.
 const four=await (await ask(env,me,'api/pay/create',{pack:'coins-1000'})).json();
 db.prepare('UPDATE payments SET created_at=? WHERE inv_id=?').run(now-RECONCILE_AFTER_MS-1000,four.invId);answers.set(String(four.invId),xml(0,100,'1.00'));
 assert.equal((await payTick(env,null,{now,fetcher})).done[four.invId],'mismatch');assert.equal(payment(db,four.invId).status,'pending');
 // A cancelled payment whose notice arrives after all is credited: Robokassa's own signed word that money came.
 const late=await paidNotice(env,two.invId,'279.00');assert.equal(late.status,200);assert.equal(payment(db,two.invId).status,'paid');assert.equal(account(db,me).balance,before+4000);
 // Credited by number straight, twice: once.
 assert.equal(await creditPayment(env.DB,three.invId,null,now),'credited');assert.equal(await creditPayment(env.DB,three.invId,null,now),'already');assert.equal(await creditPayment(env.DB,999,null,now),'gone');
 assert.equal(account(db,me).balance,before+5000);
});

test('the page that waits asks Robokassa itself, not more than once in a while',{skip:!sqlite},async()=>{
 const calls=[];
 // In local preview the state service's address can be replaced: here by a server of this test.
 const server=(await import('node:http')).createServer((req,res)=>{calls.push(req.url);res.setHeader('Content-Type','text/xml');res.end('<r><Result><Code>0</Code></Result><State><Code>100</Code></State><Info><OutSum>99.000000</OutSum></Info></r>');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  const {db,env}=await wall({...SHOP,ROBOKASSA_STATE_URL:`http://127.0.0.1:${server.address().port}/state`}),me='buyer-waits';
  const before=(await (await ask(env,me,'api/state')).json()).balance;
  const made=await (await ask(env,me,'api/pay/create',{pack:'coins-1000'})).json();
  // Fresh: the row as it is, Robokassa not asked.
  assert.equal((await (await ask(env,me,'api/pay/status?inv='+made.invId)).json()).payment.status,'pending');assert.equal(calls.length,0);
  db.prepare('UPDATE payments SET created_at=? WHERE inv_id=?').run(Date.now()-RECONCILE_AFTER_MS-1000,made.invId);
  const seen=await (await ask(env,me,'api/pay/status?inv='+made.invId)).json();
  assert.equal(seen.payment.status,'paid');assert.equal(calls.length,1);assert.equal(account(db,me).balance,before+1000);
  // Another open payment of the same age is asked about once per ASK_EVERY_MS however often the page asks.
  const second=await (await ask(env,me,'api/pay/create',{pack:'coins-1000'})).json();
  db.prepare("UPDATE payments SET created_at=?,status='pending' WHERE inv_id=?").run(Date.now()-RECONCILE_AFTER_MS-1000,second.invId);
  server.removeAllListeners('request');server.on('request',(req,res)=>{calls.push(req.url);res.end('<r><Result><Code>0</Code></Result><State><Code>50</Code></State></r>');});
  for(let i=0;i<4;i++)assert.equal((await (await ask(env,me,'api/pay/status?inv='+second.invId)).json()).payment.status,'pending');
  assert.equal(calls.length,2);assert.ok(ASK_EVERY_MS>=5000);
 }finally{server.close();}
});

// The owner's tools (admin/): the list of payments and a refund, marked.
const adminWorker=(await import('../admin/index.js')).default;
const KEY='test-only-owner-key-0123456789',ORIGIN='https://tools.example';
const signIn=async env=>{const r=await adminWorker.fetch(new Request(ORIGIN+'/login',{method:'POST',headers:{Origin:ORIGIN,'Content-Type':'application/json'},body:JSON.stringify({key:KEY})}),env);assert.equal(r.status,200);return r.headers.get('Set-Cookie').split(';')[0];};
const tool=(env,cookie,route,body)=>adminWorker.fetch(new Request(ORIGIN+route,{method:body?'POST':'GET',headers:{Cookie:cookie,...(body?{Origin:ORIGIN,'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),env);

test('the owner sees the payments with their sums and marks a refund, which takes the coins back once',{skip:!sqlite},async()=>{
 const {db,env}=await wall(SHOP),me='buyer-refund',admin={ADMIN_KEY:KEY,ASSETS:env.ASSETS,DB:env.DB,MAIN_URL:'https://wall.example'};
 const before=(await (await ask(env,me,'api/state')).json()).balance;
 await ask(env,me,'api/nick',{nick:'Покупатель_1'});
 const one=await (await ask(env,me,'api/pay/create',{pack:'coins-1000'})).json(),two=await (await ask(env,me,'api/pay/create',{pack:'coins-3000'})).json();
 await paidNotice(env,one.invId,'99.00');
 const cookie=await signIn(admin);
 let d=await (await tool(admin,cookie,'/api/payments')).json();
 assert.equal(d.payments.length,2);assert.equal(d.payments[0].invId,two.invId);assert.equal(d.payments[0].status,'pending');assert.equal(d.payments[1].status,'paid');assert.equal(d.payments[1].nick,'Покупатель_1');assert.equal(d.payments[1].detail.method,'BankCard');
 const paid=d.totals.find(t=>t.status==='paid');assert.equal(paid.n,1);assert.equal(paid.rub,99);assert.equal(paid.n_today,1);assert.equal(paid.rub_today,99);
 d=await (await tool(admin,cookie,'/api/payments?status=paid')).json();assert.equal(d.payments.length,1);assert.equal(d.status,'paid');
 d=await (await tool(admin,cookie,'/api/payments?account=nobody')).json();assert.equal(d.payments.length,0);
 assert.equal((await tool(admin,cookie,'/api/payments?account=<bad>')).status,400);
 // Only a paid payment can be refunded; the refund takes the coins (not below zero) and the purchase off the account.
 assert.equal((await tool(admin,cookie,'/api/payments/refund',{invId:two.invId})).status,409);
 assert.equal((await tool(admin,cookie,'/api/payments/refund',{invId:'1'})).status,400);
 assert.equal((await tool(admin,cookie,'/api/payments/refund',{invId:999})).status,400);
 db.prepare('UPDATE accounts SET balance=300 WHERE id=?').run(me);
 const r=await tool(admin,cookie,'/api/payments/refund',{invId:one.invId});assert.equal(r.status,200);assert.equal((await r.json()).payment.status,'refunded');
 const a=account(db,me);assert.equal(a.balance,0);assert.equal(a.purchased,0);
 assert.match(payment(db,one.invId).detail,/refundedAt/);
 assert.equal((await tool(admin,cookie,'/api/payments/refund',{invId:one.invId})).status,409);
 assert.equal(account(db,me).balance,0);
 // A notice of a refunded payment is answered OK and credits nothing.
 const again=await paidNotice(env,one.invId,'99.00');assert.equal(again.status,200);assert.equal(account(db,me).balance,0);
 // The player's own list says so.
 const mine=await (await ask(env,me,'api/pay/list')).json();assert.equal(mine.payments.find(p=>p.invId===one.invId).status,'refunded');
 assert.ok(before>=0);
 // Nothing of this without the owner's session.
 assert.equal((await adminWorker.fetch(new Request(ORIGIN+'/api/payments'),admin)).status,401);
});

test('the test cashier (PAY_TEST=on): the whole way of a purchase without money, credited once, and only until Robokassa',{skip:!sqlite},async()=>{
 const {db,env}=await wall({PAY_TEST:'on'}),me='tester',other='stranger';
 const cat=await (await ask(env,me,'api/catalog')).json();
 assert.equal(cat.pay.on,true);assert.equal(cat.pay.kind,'test');assert.equal(cat.pay.test,true);
 const before=(await (await ask(env,me,'api/state')).json()).balance;await ask(env,other,'api/state');
 const made=await (await ask(env,me,'api/pay/create',{pack:'coins-3000'})).json();
 assert.equal(made.url,'/testpay?inv='+made.invId);assert.equal(made.test,true);
 assert.equal(payment(db,made.invId).provider,'test');assert.equal(payment(db,made.invId).status,'pending');
 // The page reads the order; it is marked as the test cashier's.
 const seen=await (await ask(env,me,'api/pay/status?inv='+made.invId)).json();assert.equal(seen.payment.test,true);assert.equal(seen.payment.amount,'279.00');
 // Robokassa's door stays shut: a notice signed with anything credits nothing.
 assert.equal((await paidNotice(env,made.invId,'279.00','')).status,404);
 // Somebody else cannot pay it, a strange answer is refused, a number that is none is not found.
 assert.equal((await ask(env,other,'api/pay/test',{inv:String(made.invId),outcome:'paid'})).status,404);
 assert.equal((await ask(env,me,'api/pay/test',{inv:String(made.invId),outcome:'free-coins'})).status,400);
 assert.equal((await ask(env,me,'api/pay/test',{inv:'abc',outcome:'paid'})).status,404);
 assert.equal(account(db,me).balance,before);
 // Paid: the coins, the purchase, the row closed; the way back is the real cashier's.
 const paid=await (await ask(env,me,'api/pay/test',{inv:String(made.invId),outcome:'paid',method:'sbp'})).json();
 assert.equal(paid.payment.status,'paid');assert.equal(paid.back,'/api/pay/back?InvId='+made.invId);
 assert.equal(account(db,me).balance,before+3000);assert.equal(account(db,me).purchased,3000);
 assert.deepEqual(JSON.parse(payment(db,made.invId).detail),{test:true,method:'sbp'});
 // Twice, or twice at once, or «declined» after: nothing more.
 await Promise.all([1,2,3].map(()=>ask(env,me,'api/pay/test',{inv:String(made.invId),outcome:'paid'})));
 await ask(env,me,'api/pay/test',{inv:String(made.invId),outcome:'declined'});
 assert.equal(account(db,me).balance,before+3000);assert.equal(payment(db,made.invId).status,'paid');
 // Declined and cancelled close the payment and pay nothing; it cannot be paid after.
 for(const outcome of ['declined','cancelled']){
  const m=await (await ask(env,me,'api/pay/create',{pack:'coins-1000'})).json();
  const d=await (await ask(env,me,'api/pay/test',{inv:String(m.invId),outcome,method:'card'})).json();
  assert.equal(d.payment.status,'failed');assert.equal(JSON.parse(payment(db,m.invId).detail).outcome,outcome);
  await ask(env,me,'api/pay/test',{inv:String(m.invId),outcome:'paid'});assert.equal(payment(db,m.invId).status,'failed');
 }
 assert.equal(account(db,me).balance,before+3000);
 // The schedule never asks Robokassa about test payments.
 assert.deepEqual(await payTick(env,null,{now:Date.now()+RECONCILE_AFTER_MS*2,fetcher:()=>{throw Error('asked');}}),{ran:false});
 // The starter pack through the test cashier: coins, the mark, never twice.
 const s=await (await ask(env,me,'api/pay/create',{pack:'starter'})).json();
 await ask(env,me,'api/pay/test',{inv:String(s.invId),outcome:'paid',method:'wallet'});
 assert.equal(account(db,me).starter,1);assert.equal((await ask(env,me,'api/pay/create',{pack:'starter'})).status,409);
 // Robokassa's secrets typed: Robokassa takes over, the test door shuts, an open test payment is not asked about.
 const left=await (await ask(env,me,'api/pay/create',{pack:'coins-1000'})).json();
 const real={...env,...SHOP};
 assert.equal(payConfig(real).kind,'robokassa');assert.equal(payView(payConfig(real),false).kind,'robokassa');
 assert.equal((await ask(real,me,'api/pay/test',{inv:String(left.invId),outcome:'paid'})).status,404);
 assert.equal(payment(db,left.invId).status,'pending');
 let asked=0;const r=await payTick(real,null,{now:Date.now()+RECONCILE_AFTER_MS*2,fetcher:async()=>{asked++;return new Response('');}});
 assert.equal(r.asked,0);assert.equal(asked,0);
 // The site's page and its script are there, and the page says it is a test.
 const page=await readFile('public/testpay.html','utf8');assert.match(page,/Деньги не списываются/);assert.match(page,/testpay\.js/);
});

const S1=PACKS.find(p=>p.id==='coins-1000').stars;
// Telegram Stars (worker/stars.js): the Bot API is a stand-in that records what it was asked.
const BOT={TELEGRAM_BOT_TOKEN:'123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabc',TELEGRAM_WEBHOOK_SECRET:'hook-secret-0123456789'};
function fakeTelegram(answer=()=>({ok:true,result:true})){
 const calls=[],real=globalThis.fetch;
 globalThis.fetch=async(url,init)=>{const u=String(url);if(!u.startsWith('https://api.telegram.org/'))return real(url,init);const method=u.split('/').pop(),body=JSON.parse(init.body);calls.push({method,body,token:u.includes(BOT.TELEGRAM_BOT_TOKEN)});const a=answer(method,body);return new Response(JSON.stringify(a),{status:a.ok?200:400});};
 return {calls,restore:()=>{globalThis.fetch=real;}};
}
const update=(env,body,secret=BOT.TELEGRAM_WEBHOOK_SECRET)=>worker.fetch(new Request('http://127.0.0.1/api/pay/telegram',{method:'POST',headers:{'Content-Type':'application/json',...(secret?{'X-Telegram-Bot-Api-Secret-Token':secret}:{})},body:JSON.stringify(body)}),env);
const precheck=(inv,stars,currency='XTR')=>({update_id:1,pre_checkout_query:{id:'q1',from:{id:777},currency,total_amount:stars,invoice_payload:String(inv)}});
const starsPaid=(inv,stars,charge='charge-1',currency='XTR')=>({update_id:2,message:{message_id:5,chat:{id:777},from:{id:777},successful_payment:{currency,total_amount:stars,invoice_payload:String(inv),telegram_payment_charge_id:charge,provider_payment_charge_id:''}}});

test('stars are off without the bot: not offered, a purchase in stars is refused, the bot door is shut',{skip:!sqlite},async()=>{
 const {db,env}=await wall({PAY_TEST:'on'}),me='no-stars';
 const cat=await (await ask(env,me,'api/catalog')).json();assert.equal(cat.pay.stars,false);assert.equal(cat.pay.on,true);
 await ask(env,me,'api/state');
 const r=await ask(env,me,'api/pay/create',{pack:'coins-1000',method:'stars'});assert.equal(r.status,503);assert.match((await r.json()).error,/звёздами/);
 assert.equal(db.prepare('SELECT count(*) AS n FROM payments').get().n,0);
 assert.equal((await update(env,precheck(1,S1))).status,404);
 // A token without the webhook's secret is not enough.
 const half=await wall({TELEGRAM_BOT_TOKEN:BOT.TELEGRAM_BOT_TOKEN});assert.equal((await (await ask(half.env,me,'api/catalog')).json()).pay.stars,false);
});

test('a purchase in stars: the invoice, Telegram\'s check, the payment credited once, and nothing for a stranger',{skip:!sqlite},async()=>{
 const {db,env}=await wall({PAY_TEST:'on',...BOT}),me='star-buyer';
 const tg=fakeTelegram((method,body)=>method==='createInvoiceLink'?{ok:true,result:'https://t.me/$invoice'+body.payload}:{ok:true,result:true});
 try{
  const cat=await (await ask(env,me,'api/catalog')).json();assert.equal(cat.pay.stars,true);assert.equal(cat.pay.packs.find(p=>p.id==='coins-1000').stars,S1);
  const before=(await (await ask(env,me,'api/state')).json()).balance;
  // The body's own price and coins are ignored: the list on the server says S1 stars for 1 000 coins.
  const made=await (await ask(env,me,'api/pay/create',{pack:'coins-1000',method:'stars',stars:S1+5,coins:999999})).json();
  assert.equal(made.url,'https://t.me/$invoice'+made.invId);assert.equal(made.amount,String(S1));assert.equal(made.currency,'XTR');
  const row=payment(db,made.invId);assert.equal(row.provider,'stars');assert.equal(row.amount,String(S1));assert.equal(row.status,'pending');
  const asked=tg.calls.find(c=>c.method==='createInvoiceLink');assert.ok(asked.token);
  assert.equal(asked.body.currency,'XTR');assert.equal(asked.body.payload,String(made.invId));assert.deepEqual(asked.body.prices.map(p=>p.amount),[S1]);assert.ok(!('provider_token' in asked.body));
  // Without the secret, or with a wrong one, Telegram's door is shut.
  assert.equal((await update(env,starsPaid(made.invId,S1),'')).status,403);
  assert.equal((await update(env,starsPaid(made.invId,S1),'wrong-secret-0123456789')).status,403);
  assert.equal(account(db,me).balance,before);
  // The check before the stars are taken: yes for this order at this price; no for another price, currency or order.
  const yes=await (await update(env,precheck(made.invId,S1))).json();assert.deepEqual(yes,{method:'answerPreCheckoutQuery',pre_checkout_query_id:'q1',ok:true});
  for(const q of [precheck(made.invId,S1+1),precheck(made.invId,S1,'USD'),precheck(made.invId+50,S1),precheck('abc',S1)])assert.equal((await (await update(env,q)).json()).ok,false);
  // Stars taken for another sum or currency credit nothing.
  await update(env,starsPaid(made.invId,S1+1));await update(env,starsPaid(made.invId,S1,'c','USD'));
  assert.equal(account(db,me).balance,before);assert.equal(payment(db,made.invId).status,'pending');
  // The payment: coins once, the purchase counted, what Telegram needs for a refund kept; the bot says so to the payer.
  const said=await (await update(env,starsPaid(made.invId,S1))).json();
  assert.equal(said.method,'sendMessage');assert.equal(said.chat_id,777);assert.match(said.text,/1\s000 монет/);
  await Promise.all([1,2,3].map(()=>update(env,starsPaid(made.invId,S1))));
  assert.equal(account(db,me).balance,before+1000);assert.equal(account(db,me).purchased,1000);
  assert.deepEqual(JSON.parse(payment(db,made.invId).detail),{charge:'charge-1',user:777,stars:S1});
  // A paid order is not paid twice.
  assert.equal((await (await update(env,precheck(made.invId,S1))).json()).ok,false);
  // The page that waits sees it; the list shows the price in stars.
  const seen=await (await ask(env,me,'api/pay/status?inv='+made.invId)).json();assert.equal(seen.payment.status,'paid');assert.equal(seen.payment.currency,'XTR');
  // An invoice older than an hour is refused before the stars are taken.
  const old=await (await ask(env,me,'api/pay/create',{pack:'coins-3000',method:'stars'})).json();
  db.prepare('UPDATE payments SET created_at=created_at-? WHERE inv_id=?').run(3600001,old.invId);
  assert.equal((await (await update(env,precheck(old.invId,200))).json()).ok,false);
  // A message to the bot: who it is; /paysupport: where to ask.
  assert.match((await (await update(env,{message:{chat:{id:9},text:'/start'}})).json()).text,/СтикерСтена/);
  assert.match((await (await update(env,{message:{chat:{id:9},text:'/paysupport'}})).json()).text,/номер заказа/);
  // The schedule never asks Robokassa about stars.
  assert.deepEqual(await payTick(env,null,{now:Date.now()+RECONCILE_AFTER_MS*2}),{ran:false});
 }finally{tg.restore();}
});

test('no invoice, no payment: when Telegram gives no link the row is closed at once',{skip:!sqlite},async()=>{
 const {db,env}=await wall(BOT),me='star-fail';
 const tg=fakeTelegram(()=>({ok:false,description:'Bad Request'}));
 try{
  await ask(env,me,'api/state');
  const r=await ask(env,me,'api/pay/create',{pack:'coins-1000',method:'stars'});assert.equal(r.status,503);
  const body=await r.json();assert.match(body.error,/Telegram не выдал счёт/);assert.ok(!JSON.stringify(body).includes(BOT.TELEGRAM_BOT_TOKEN));
  assert.equal(db.prepare("SELECT status FROM payments WHERE account=?").get(me).status,'failed');
  // With stars alone on, the ruble cashier is still off.
  assert.equal((await ask(env,me,'api/pay/create',{pack:'coins-1000'})).status,503);
 }finally{tg.restore();}
});

test('the owner refunds stars through Telegram before marking the refund; without the bot on the tools nothing is marked',{skip:!sqlite},async()=>{
 const {db,env}=await wall(BOT),me='star-refund';
 const tg=fakeTelegram((method,body)=>method==='createInvoiceLink'?{ok:true,result:'https://t.me/$x'}:method==='refundStarPayment'&&body.user_id===777?{ok:true,result:true}:{ok:false,description:'nope'});
 try{
  await ask(env,me,'api/state');
  const made=await (await ask(env,me,'api/pay/create',{pack:'coins-1000',method:'stars'})).json();
  await update(env,starsPaid(made.invId,S1,'charge-9'));assert.equal(payment(db,made.invId).status,'paid');
  const bare={ADMIN_KEY:KEY,ASSETS:env.ASSETS,DB:env.DB,MAIN_URL:'https://wall.example'};
  let cookie=await signIn(bare);
  const totals=(await (await tool(bare,cookie,'/api/payments')).json()).totals.find(t=>t.status==='paid');assert.equal(totals.stars,S1);assert.equal(totals.rub,0);
  const no=await tool(bare,cookie,'/api/payments/refund',{invId:made.invId});assert.equal(no.status,503);assert.match((await no.json()).error,/токен бота/);
  assert.equal(payment(db,made.invId).status,'paid');
  const admin={...bare,TELEGRAM_BOT_TOKEN:BOT.TELEGRAM_BOT_TOKEN};cookie=await signIn(admin);
  const r=await tool(admin,cookie,'/api/payments/refund',{invId:made.invId});assert.equal(r.status,200);
  const call=tg.calls.find(c=>c.method==='refundStarPayment');assert.deepEqual(call.body,{user_id:777,telegram_payment_charge_id:'charge-9'});
  assert.equal(payment(db,made.invId).status,'refunded');assert.equal(account(db,me).purchased,0);
 }finally{tg.restore();}
});

test('after the review: a second payment of one invoice is refunded at once; an old refund is no error; Robokassa credits only its own',{skip:!sqlite},async()=>{
 const {db,env}=await wall({PAY_TEST:'on',...BOT}),me='star-twice';
 let refundFails=false;
 const tg=fakeTelegram((method,body)=>method==='createInvoiceLink'?{ok:true,result:'https://t.me/$y'}:method==='refundStarPayment'?(refundFails?{ok:false,description:'Bad Request: CHARGE_ALREADY_REFUNDED'}:{ok:true,result:true}):{ok:true,result:true});
 try{
  const before=(await (await ask(env,me,'api/state')).json()).balance;
  const made=await (await ask(env,me,'api/pay/create',{pack:'coins-1000',method:'stars'})).json();
  await update(env,starsPaid(made.invId,S1,'charge-A'));
  // Telegram repeating the same payment: no refund, the usual answer.
  assert.match((await (await update(env,starsPaid(made.invId,S1,'charge-A'))).json()).text,/Оплата прошла/);
  assert.equal(tg.calls.filter(c=>c.method==='refundStarPayment').length,0);
  // The same invoice paid again with another charge: coins once, those stars given back.
  const second=await (await update(env,starsPaid(made.invId,S1,'charge-B'))).json();assert.match(second.text,/вернули/);
  assert.deepEqual(tg.calls.filter(c=>c.method==='refundStarPayment').map(c=>c.body),[{user_id:777,telegram_payment_charge_id:'charge-B'}]);
  assert.equal(account(db,me).balance,before+1000);assert.equal(JSON.parse(payment(db,made.invId).detail).charge,'charge-A');
  // The owner's refund that Telegram made before (its marking failed): marked now instead of refused for ever.
  refundFails=true;
  const admin={ADMIN_KEY:KEY,ASSETS:env.ASSETS,DB:env.DB,MAIN_URL:'https://wall.example',TELEGRAM_BOT_TOKEN:BOT.TELEGRAM_BOT_TOKEN},cookie=await signIn(admin);
  assert.equal((await tool(admin,cookie,'/api/payments/refund',{invId:made.invId})).status,200);assert.equal(payment(db,made.invId).status,'refunded');
  // A Robokassa notice, correctly signed, for a test order: refused, nothing credited.
  const shop={...env,...SHOP},t=await (await ask(env,me,'api/pay/create',{pack:'coins-1000'})).json();
  assert.equal(payment(db,t.invId).provider,'test');
  const bal=account(db,me).balance;
  assert.equal((await paidNotice(shop,t.invId,'99.00')).status,409);assert.equal(account(db,me).balance,bal);assert.equal(payment(db,t.invId).status,'pending');
  // A body sent in pieces, bigger than an update can be, is refused unread.
  const big=new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('{"x":"'+'a'.repeat(70000)+'"}'));c.close();}});
  const r=await worker.fetch(new Request('http://127.0.0.1/api/pay/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':BOT.TELEGRAM_WEBHOOK_SECRET},body:big,duplex:'half'}),env);
  assert.equal(r.status,413);
 }finally{tg.restore();}
});

test('a paused test cashier (PAY_TEST=paused) is shown switched off: nothing is started or paid there, stars go on',{skip:!sqlite},async()=>{
 const {db,env}=await wall({PAY_TEST:'on',...BOT}),me='paused';
 await ask(env,me,'api/state');
 const left=await (await ask(env,me,'api/pay/create',{pack:'coins-1000'})).json();
 const off={...env,PAY_TEST:'paused'};
 const cat=await (await ask(off,me,'api/catalog')).json();
 assert.equal(cat.pay.on,false);assert.equal(cat.pay.kind,'test');assert.equal(cat.pay.paused,true);assert.equal(cat.pay.stars,true);
 const r=await ask(off,me,'api/pay/create',{pack:'coins-1000'});assert.equal(r.status,503);assert.match((await r.json()).error,/приостановлена/);
 // An order started before the pause cannot be paid on the test page now.
 const t=await ask(off,me,'api/pay/test',{inv:String(left.invId),outcome:'paid'});assert.equal(t.status,503);
 assert.equal(payment(db,left.invId).status,'pending');
 // Stars are not touched by the pause.
 const tg=fakeTelegram((m,b)=>m==='createInvoiceLink'?{ok:true,result:'https://t.me/$p'}:{ok:true,result:true});
 try{assert.equal((await ask(off,me,'api/pay/create',{pack:'coins-1000',method:'stars'})).status,200);}finally{tg.restore();}
 // The window keeps the button, switched off.
 const page=await readFile('public/pay.js','utf8');assert.match(page,/приостановлена/);assert.match(page,/b\.disabled=off/);
});
