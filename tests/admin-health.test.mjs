import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import admin from '../admin/index.js';
import {healthTick,healthView,probe,sendAlert,alertChannel,forgetSpoken,siteOrigin,RETRY_MS,CHECK_EVERY_MIN,OUTAGES_KEPT,OUTAGES_SHOWN} from '../admin/health.js';

// "Is the main site alive": the scheduled check of the owner's tools against a site and a Telegram that are both played
// here, on a real SQLite with every migration applied (D1's shape).
const KEY='test-only-owner-key-0123456789',TOKEN='123456:test-bot-token-never-real',SITE='https://wall.example';
async function tools(extra={}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
 const pause=()=>new Promise(r=>setTimeout(r,Math.random()*2));
 const one=(sql,args)=>/^\s*SELECT|RETURNING/i.test(sql)?{results:db.prepare(sql).all(...args),meta:{}}:{results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}};
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){await pause();return db.prepare(sql).get(...args)??null;},async all(){await pause();return {results:db.prepare(sql).all(...args)};},async run(){await pause();return one(sql,args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){await pause();db.exec('BEGIN');try{const out=list.map(s=>one(s.sql,s.args));db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 forgetSpoken();
 return {db,env:{ADMIN_KEY:KEY,DB,MAIN_URL:SITE+'/some/page',ADMIN_URL:'https://tools.example',TELEGRAM_BOT_TOKEN:TOKEN,TELEGRAM_CHAT_ID:'42',...extra}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
// The world outside. site: what the main site answers ('up', a status, 'page', 'offline', 'slow'); once: answers used
// first, one per request. telegram: the status the bot API answers with. Everything asked and sent is written down.
function outside(site='up'){
 const o={site,once:[],telegram:200,asked:[],sent:[],slept:[],time:Date.UTC(2026,9,6,12)};
 const answer=kind=>{
  if(kind==='up')return Response.json({placements:[],stickers:[],serverNow:o.time,revision:7});
  if(kind==='page')return new Response('<html>parked domain</html>',{headers:{'Content-Type':'text/html'}});
  if(kind==='offline')throw new TypeError('fetch failed: '+SITE);
  if(kind==='slow')throw new DOMException('The operation timed out','TimeoutError');
  return Response.json({error:'Стена временно недоступна. Попробуй чуть позже.'},{status:kind});
 };
 o.fetcher=async(url,init={})=>{
  url=String(url);
  if(url.startsWith('https://api.telegram.org/')){o.sent.push({url,...JSON.parse(init.body)});return new Response(o.telegram===200?'{"ok":true}':'{"ok":false}',{status:o.telegram});}
  o.asked.push(url);return answer(o.once.length?o.once.shift():o.site);
 };
 o.deps={fetcher:o.fetcher,sleep:async ms=>{o.slept.push(ms);},now:()=>o.time};
 // One scheduled check, CHECK_EVERY_MIN after the last one.
 o.tick=env=>{o.time+=CHECK_EVERY_MIN*60000;return healthTick(env,o.deps);};
 return o;
}
const state=db=>({...db.prepare('SELECT up,since,checked_at,detail,notified FROM site_health WHERE id=1').get()});
const outages=db=>db.prepare('SELECT started_at,ended_at,detail FROM site_outages ORDER BY started_at').all().map(r=>({...r}));

test('the check asks for a corner of the wall and takes only a wall for an answer',async()=>{
 const o=outside();
 assert.deepEqual(await probe(SITE,o.fetcher),{up:true,detail:''});assert.deepEqual(o.asked,[SITE+'/api/wall?x=0&y=0&width=100&height=100']);
 for(const [kind,detail] of [[503,'Сервер ответил ошибкой 503'],[500,'Сервер ответил ошибкой 500'],[404,'Сервер ответил ошибкой 404'],[302,'Сервер ответил ошибкой 302'],['page','Сервер ответил, но это не стена'],['offline','Не удалось соединиться с сервером'],['slow','Сервер не ответил за 10 секунд']]){
  o.site=kind;assert.deepEqual(await probe(SITE,o.fetcher),{up:false,detail},String(kind));
 }
 // The address is the site's origin, whatever else the setting carries; without a usable one there is nothing to check.
 assert.equal(siteOrigin({MAIN_URL:SITE+'/x?y=1'}),SITE);for(const bad of [undefined,'','wall.example','ftp://wall.example','javascript:alert(1)'])assert.equal(siteOrigin({MAIN_URL:bad}),'');
 assert.equal(await healthTick({MAIN_URL:''},o.deps),null);
});

test('the owner hears once when the site goes down and once when it comes back, never on every check',{skip:!sqlite},async()=>{
 const {db,env}=await tools(),o=outside();
 for(let i=0;i<3;i++)await o.tick(env);
 assert.deepEqual(o.sent,[]);assert.deepEqual([state(db).up,state(db).notified],[1,1]);assert.deepEqual(outages(db),[]);
 const upSince=state(db).since;assert.equal(state(db).checked_at,o.time);
 // Down: both tries of the check fail. One message, with what was seen and a link to the tools.
 o.site=503;const wentDown=o.time+CHECK_EVERY_MIN*60000;
 for(let i=0;i<5;i++)await o.tick(env);
 assert.equal(o.sent.length,1);
 assert.deepEqual(o.sent[0],{url:`https://api.telegram.org/bot${TOKEN}/sendMessage`,chat_id:'42',text:'СтикерСтена не отвечает. Сервер ответил ошибкой 503. https://tools.example',disable_web_page_preview:true});
 assert.deepEqual(state(db),{up:0,since:wentDown,checked_at:o.time,detail:'Сервер ответил ошибкой 503',notified:0});
 assert.deepEqual(outages(db),[{started_at:wentDown,ended_at:0,detail:'Сервер ответил ошибкой 503'}]);
 assert.ok(wentDown>upSince);
 // Still down, for another reason: the reason on the page is the latest one, and there is no new message.
 o.site='offline';await o.tick(env);assert.equal(o.sent.length,1);assert.equal(state(db).detail,'Не удалось соединиться с сервером');assert.equal(state(db).since,wentDown);
 // Back: one message, with how long it was down.
 o.site='up';const cameBack=o.time+CHECK_EVERY_MIN*60000;
 for(let i=0;i<4;i++)await o.tick(env);
 assert.equal(o.sent.length,2);assert.equal(o.sent[1].text,`СтикерСтена снова работает. Не отвечала ${(cameBack-wentDown)/60000} мин. https://tools.example`);
 assert.deepEqual(state(db),{up:1,since:cameBack,checked_at:o.time,detail:'',notified:1});
 assert.deepEqual(outages(db),[{started_at:wentDown,ended_at:cameBack,detail:'Сервер ответил ошибкой 503'}]);
 // A second outage is a second pair of messages.
 o.site='slow';await o.tick(env);await o.tick(env);o.site='up';await o.tick(env);
 assert.deepEqual(o.sent.slice(2).map(m=>m.text.split('.')[0]),['СтикерСтена не отвечает','СтикерСтена снова работает']);assert.equal(outages(db).length,2);
});

test('one bad answer is not an outage: the check tries once more a few seconds later',{skip:!sqlite},async()=>{
 const {db,env}=await tools(),o=outside();
 await o.tick(env);o.once=[503];const result=await o.tick(env);
 assert.deepEqual(result,{up:true,detail:'',stored:true,announced:false});assert.deepEqual(o.slept,[RETRY_MS]);assert.equal(o.asked.length,3);
 assert.deepEqual(o.sent,[]);assert.equal(state(db).up,1);assert.deepEqual(outages(db),[]);
 // Two bad answers in a row are one.
 o.once=[503,'offline'];assert.deepEqual(await o.tick(env),{up:false,detail:'Не удалось соединиться с сервером',stored:true,announced:true});
 assert.equal(o.sent.length,1);assert.deepEqual(o.slept,[RETRY_MS,RETRY_MS]);
 // A healthy answer needs no second try.
 await o.tick(env);assert.equal(o.slept.length,2);assert.equal(o.sent.length,2);
});

test('the very first check: a working site is not news, a dead one is',{skip:!sqlite},async()=>{
 const fine=await tools(),o=outside();await o.tick(fine.env);
 assert.deepEqual(o.sent,[]);assert.deepEqual(state(fine.db),{up:1,since:o.time,checked_at:o.time,detail:'',notified:1});
 const dead=await tools(),d=outside('page');await d.tick(dead.env);
 assert.equal(d.sent.length,1);assert.match(d.sent[0].text,/^СтикерСтена не отвечает\. Сервер ответил, но это не стена\./);
 assert.deepEqual(outages(dead.db),[{started_at:d.time,ended_at:0,detail:'Сервер ответил, но это не стена'}]);
});

test('several checks seeing the same change at once still send one message',{skip:!sqlite},async()=>{
 const {db,env}=await tools(),o=outside();await o.tick(env);
 o.site=500;o.time+=60000;await Promise.all(Array.from({length:8},()=>healthTick(env,o.deps)));
 assert.equal(o.sent.length,1);assert.equal(outages(db).length,1);
 o.site='up';o.time+=60000;await Promise.all(Array.from({length:8},()=>healthTick(env,o.deps)));
 assert.equal(o.sent.length,2);assert.deepEqual(outages(db).map(x=>x.ended_at>0),[true]);assert.deepEqual([state(db).up,state(db).notified],[1,1]);
});

test('without the alert secrets nothing is sent and nothing fails; the state is still kept',{skip:!sqlite},async()=>{
 for(const missing of [{TELEGRAM_BOT_TOKEN:undefined},{TELEGRAM_CHAT_ID:''},{TELEGRAM_BOT_TOKEN:'',TELEGRAM_CHAT_ID:undefined}]){
  const {db,env}=await tools(missing),o=outside();
  assert.equal(alertChannel(env),'');assert.equal(await sendAlert(env,'x',o.fetcher),false);
  await o.tick(env);o.site=503;await o.tick(env);await o.tick(env);
  assert.deepEqual(o.sent,[]);assert.equal(state(db).up,0);assert.equal(outages(db).length,1);
  // The secrets appear while the site is still down: the old change is not announced late, the next one is.
  Object.assign(env,{TELEGRAM_BOT_TOKEN:TOKEN,TELEGRAM_CHAT_ID:'42'});await o.tick(env);assert.deepEqual(o.sent,[]);
  o.site='up';await o.tick(env);assert.equal(o.sent.length,1);assert.match(o.sent[0].text,/снова работает/);
 }
});

test('a message Telegram did not take is tried again on the next check, and sent once',{skip:!sqlite},async()=>{
 const {db,env}=await tools(),o=outside();await o.tick(env);
 o.site=503;o.telegram=500;
 assert.equal((await o.tick(env)).announced,true);assert.equal(o.sent.length,1);assert.deepEqual([state(db).up,state(db).notified],[0,1]);
 await o.tick(env);assert.equal(o.sent.length,2);assert.equal(state(db).notified,1);
 o.telegram=200;await o.tick(env);assert.equal(o.sent.length,3);assert.equal(state(db).notified,0);
 await o.tick(env);await o.tick(env);assert.equal(o.sent.length,3);
 // The site came back before the "down" message ever got through: there is nothing left to announce.
 const quiet=await tools(),q=outside();await q.tick(quiet.env);q.site=503;q.telegram=401;await q.tick(quiet.env);
 q.site='up';q.telegram=200;await q.tick(quiet.env);await q.tick(quiet.env);
 assert.equal(q.sent.length,1);assert.deepEqual([state(quiet.db).up,state(quiet.db).notified],[1,1]);
});

test('the bot token never leaves the function that sends: not in an error, whatever went wrong',async()=>{
 const env={TELEGRAM_BOT_TOKEN:TOKEN,TELEGRAM_CHAT_ID:'42'};
 for(const fetcher of [async url=>{throw new Error('connect failed: '+url);},async()=>new Response('{"ok":false,"description":"Unauthorized"}',{status:401}),async url=>new Response('not found: '+url,{status:404})]){
  const e=await sendAlert(env,'проверка',fetcher).then(()=>null,e=>e);
  assert.ok(e instanceof Error);assert.ok(!JSON.stringify([e.message,e.stack,{...e}]).includes(TOKEN.split(':')[1]));
 }
 assert.equal((await sendAlert(env,'проверка',async()=>new Response('{}',{status:401})).catch(e=>e)).status,401);
 assert.equal(await sendAlert(env,'проверка',async()=>new Response('{"ok":true}')),true);
});

test('with the database gone the owner still hears about it; when it is back nothing is said twice',{skip:!sqlite},async()=>{
 const {db,env}=await tools(),o=outside();await o.tick(env);
 const real=env.DB,gone={prepare:()=>{throw new Error('D1_ERROR: database is unavailable');},batch:async()=>{throw new Error('D1_ERROR: database is unavailable');}};
 // The usual shape of a real outage: the database is down, so the site is down, and so is this worker's own memory.
 env.DB=gone;o.site=503;
 assert.deepEqual(await o.tick(env),{up:false,detail:'Сервер ответил ошибкой 503',stored:false,announced:true});
 assert.equal(o.sent.length,1);assert.equal(o.sent[0].text,'СтикерСтена не отвечает. Сервер ответил ошибкой 503. База данных недоступна, состояние не записано. https://tools.example');
 for(let i=0;i<3;i++)assert.equal((await o.tick(env)).announced,false);
 assert.equal(o.sent.length,1);
 // The database is back, the site still is not: the outage is written down now, and not announced a second time.
 env.DB=real;await o.tick(env);await o.tick(env);
 assert.equal(o.sent.length,1);assert.deepEqual([state(db).up,state(db).notified],[0,0]);assert.equal(outages(db).length,1);
 o.site='up';await o.tick(env);await o.tick(env);
 assert.equal(o.sent.length,2);assert.match(o.sent[1].text,/^СтикерСтена снова работает\./);
 // Database and site come back together: one "works again", and the page shows a working site.
 env.DB=gone;o.site='offline';await o.tick(env);assert.equal(o.sent.length,3);
 env.DB=real;o.site='up';await o.tick(env);await o.tick(env);
 assert.equal(o.sent.length,4);assert.match(o.sent[3].text,/^СтикерСтена снова работает\./);assert.deepEqual([state(db).up,state(db).notified],[1,1]);
 // The site is fine and only this worker's database is not: nothing to say.
 env.DB=gone;await o.tick(env);await o.tick(env);env.DB=real;await o.tick(env);assert.equal(o.sent.length,4);
});

test('the page gets the state, since when, the last check and the last few outages',{skip:!sqlite},async()=>{
 const {db,env}=await tools(),o=outside();
 assert.deepEqual(await healthView(env,o.time),{site:SITE,every:CHECK_EVERY_MIN,alerts:'telegram',now:o.time,checked:false,up:null,since:0,checkedAt:0,detail:'',stale:false,outages:[]});
 await o.tick(env);const start=o.time;
 for(let i=0;i<OUTAGES_SHOWN+4;i++){o.site=503;await o.tick(env);o.site='up';await o.tick(env);}
 o.site='page';await o.tick(env);
 const view=await healthView(env,o.time+1000);
 assert.equal(view.up,false);assert.equal(view.since,o.time);assert.equal(view.checkedAt,o.time);assert.equal(view.detail,'Сервер ответил, но это не стена');assert.equal(view.stale,false);
 assert.equal(view.outages.length,OUTAGES_SHOWN);assert.deepEqual(view.outages[0],{from:o.time,to:0,detail:'Сервер ответил, но это не стена'});
 assert.ok(view.outages.slice(1).every(x=>x.to-x.from===CHECK_EVERY_MIN*60000&&x.from>start));
 // No check for several intervals: the schedule itself has stopped, and the page says so.
 assert.equal((await healthView(env,o.time+3*CHECK_EVERY_MIN*60000+1)).stale,true);
 assert.equal((await healthView({...env,TELEGRAM_CHAT_ID:''},o.time)).alerts,'');
 // The history does not grow without end.
 const insert=db.prepare("INSERT INTO site_outages (started_at,ended_at,detail) VALUES (?,?,'old')");for(let i=1;i<=OUTAGES_KEPT+50;i++)insert.run(i,i+1);
 o.site='up';await o.tick(env);o.site=500;await o.tick(env);
 assert.equal(db.prepare('SELECT count(*) AS n FROM site_outages').get().n,OUTAGES_KEPT);
});

test('the schedule runs the check, and the owner can run it and try the alert from the page',{skip:!sqlite},async()=>{
 const {db,env}=await tools({ASSETS:{fetch:async()=>new Response('',{status:404})}}),o=outside(),real=globalThis.fetch;
 const call=(route,{body,cookie}={})=>admin.fetch(new Request('https://tools.example'+route,{method:body?'POST':'GET',headers:{'CF-Connecting-IP':'203.0.113.9',...(body?{'Content-Type':'application/json',Origin:'https://tools.example'}:{}),...(cookie?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined}),env);
 globalThis.fetch=o.fetcher;
 try{
  const pending=[];await admin.scheduled({cron:`*/${CHECK_EVERY_MIN} * * * *`},env,{waitUntil:p=>pending.push(p)});
  assert.equal(pending.length,1);await Promise.all(pending);
  assert.deepEqual(o.asked,[SITE+'/api/wall?x=0&y=0&width=100&height=100']);assert.equal(state(db).up,1);assert.ok(Math.abs(state(db).checked_at-Date.now())<5000);
  // A check that throws never takes the worker down with it.
  const broken=[];await admin.scheduled({},{...env,DB:null,MAIN_URL:SITE},{waitUntil:p=>broken.push(p)});await Promise.all(broken);
  const cookie=(await call('/login',{body:{key:KEY}})).headers.get('Set-Cookie').split(';')[0];
  const view=await (await call('/api/health',{cookie})).json();assert.equal(view.up,true);assert.equal(view.site,SITE);assert.equal(view.alerts,'telegram');
  const checked=await call('/api/health/check',{cookie,body:{}});assert.equal(checked.status,200);assert.equal((await checked.json()).up,true);assert.equal(o.asked.length,3);
  // The trial alert goes the same way as a real one; without the secrets the page is told why nothing was sent.
  o.sent.length=0;assert.deepEqual(await (await call('/api/alert-test',{cookie,body:{}})).json(),{sent:true});
  assert.deepEqual(o.sent.map(m=>[m.chat_id,m.text]),[['42','Проверка: оповещения СтикерСтены работают.']]);
  o.telegram=401;const refused=await (await call('/api/alert-test',{cookie,body:{}})).json();assert.equal(refused.sent,false);assert.match(refused.error,/Telegram не принял сообщение \(ответ 401\)/);assert.ok(!JSON.stringify(refused).includes(TOKEN));
  env.TELEGRAM_BOT_TOKEN='';const none=await (await call('/api/alert-test',{cookie,body:{}})).json();assert.equal(none.sent,false);assert.match(none.error,/не подключены/);assert.equal(o.sent.length,2);
  // Neither works without signing in.
  assert.equal((await call('/api/health/check',{body:{}})).status,401);assert.equal((await call('/api/alert-test',{body:{}})).status,401);
 }finally{globalThis.fetch=real;}
});
