import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import admin from '../admin/index.js';
import game from '../worker/index.js';
import {READ_LIMIT} from '../worker/rate-limit.js';
import {healthTick,healthView,probe,sendAlert,alertChannel,alertProblem,forgetSpoken,siteOrigin,ALERT_SENDER,RETRY_MS,CHECK_EVERY_MIN,OUTAGES_KEPT,OUTAGES_SHOWN} from '../admin/health.js';

// "Is the main site alive": the scheduled check of the owner's tools against a site and a mail service (Resend) that
// are both played here, on a real SQLite with every migration applied (D1's shape).
const KEY='test-only-owner-key-0123456789',MAIL_KEY='re_TestKey_never_real_0123456789',TO='owner@mail.example',SITE='https://wall.example',RESEND='https://api.resend.com/emails';
async function tools(extra={}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
 const pause=()=>new Promise(r=>setTimeout(r,Math.random()*2));
 const one=(sql,args)=>/^\s*SELECT|RETURNING/i.test(sql)?{results:db.prepare(sql).all(...args),meta:{}}:{results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}};
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){await pause();return db.prepare(sql).get(...args)??null;},async all(){await pause();return {results:db.prepare(sql).all(...args)};},async run(){await pause();return one(sql,args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){await pause();db.exec('BEGIN');try{const out=list.map(s=>one(s.sql,s.args));db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 forgetSpoken();
 return {db,env:{ADMIN_KEY:KEY,DB,MAIN_URL:SITE+'/some/page',ADMIN_URL:'https://tools.example',RESEND_API_KEY:MAIL_KEY,ALERT_EMAIL:TO,...extra}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
// The world outside. site: what the main site answers ('up', a status, 'page', 'offline', 'slow'); once: answers used
// first, one per request. mail: the status the mail service answers with (its refusals come with a name and a text, as
// the real ones do). Everything asked and sent is written down.
function outside(site='up'){
 const o={site,once:[],mail:200,asked:[],sent:[],slept:[],time:Date.UTC(2026,9,6,12)};
 const answer=kind=>{
  if(kind==='up')return Response.json({ok:true,serverNow:o.time});
  if(kind==='wall')return Response.json({placements:[],stickers:[],serverNow:o.time,revision:7});
  if(kind==='no')return Response.json({ok:false,serverNow:o.time});
  if(kind==='timeless')return Response.json({ok:true});
  if(kind==='page')return new Response('<html>parked domain</html>',{headers:{'Content-Type':'text/html'}});
  if(kind==='offline')throw new TypeError('fetch failed: '+SITE);
  if(kind==='slow')throw new DOMException('The operation timed out','TimeoutError');
  return Response.json({error:'Стена временно недоступна. Попробуй чуть позже.'},{status:kind});
 };
 o.fetcher=async(url,init={})=>{
  url=String(url);
  if(url.startsWith('https://api.resend.com/')){
   o.sent.push({url,method:init.method,key:init.headers.Authorization,agent:init.headers['User-Agent'],type:init.headers['Content-Type'],...JSON.parse(init.body)});
   const names={401:'missing_api_key',403:'validation_error',422:'invalid_from_address',429:'daily_quota_exceeded'};
   return o.mail===200?Response.json({id:crypto.randomUUID()}):Response.json({statusCode:o.mail,name:o.mailName||names[o.mail]||'internal_server_error',message:`Refused for ${TO} with ${MAIL_KEY}`},{status:o.mail});
  }
  o.asked.push(url);return answer(o.once.length?o.once.shift():o.site);
 };
 o.deps={fetcher:o.fetcher,sleep:async ms=>{o.slept.push(ms);},now:()=>o.time};
 // One scheduled check, CHECK_EVERY_MIN after the last one.
 o.tick=env=>{o.time+=CHECK_EVERY_MIN*60000;return healthTick(env,o.deps);};
 return o;
}
const state=db=>({...db.prepare('SELECT up,since,checked_at,detail,notified FROM site_health WHERE id=1').get()});
const outages=db=>db.prepare('SELECT started_at,ended_at,detail FROM site_outages ORDER BY started_at').all().map(r=>({...r}));

test('the check asks the game whether it is alive and takes only its yes for an answer',async()=>{
 const o=outside();
 assert.deepEqual(await probe(SITE,o.fetcher),{up:true,detail:''});assert.deepEqual(o.asked,[SITE+'/api/alive']);
 // Anything but that yes is down. "Too many requests" is no exception any more: the game answers this question before
 // its limits per address, so a 429 here is somebody else's answer, or a game that is not what it should be.
 for(const [kind,detail] of [[503,'Сервер ответил ошибкой 503'],[500,'Сервер ответил ошибкой 500'],[404,'Сервер ответил ошибкой 404'],[302,'Сервер ответил ошибкой 302'],[429,'Сервер ответил ошибкой 429'],['page','Сервер ответил, но это не стена'],['wall','Сервер ответил, но это не стена'],['no','Сервер ответил, но это не стена'],['timeless','Сервер ответил, но это не стена'],['offline','Не удалось соединиться с сервером'],['slow','Сервер не ответил за 10 секунд']]){
  o.site=kind;assert.deepEqual(await probe(SITE,o.fetcher),{up:false,detail},String(kind));
 }
 // Asked like a visitor would, from outside: no redirect is followed, and the wait has an end.
 let sent;await probe(SITE,async(url,init)=>{sent=init;return Response.json({ok:true,serverNow:1});});
 assert.equal(sent.redirect,'manual');assert.ok(sent.signal instanceof AbortSignal);assert.equal(sent.method,undefined);
 // The address is the site's origin, whatever else the setting carries; without a usable one there is nothing to check.
 assert.equal(siteOrigin({MAIN_URL:SITE+'/x?y=1'}),SITE);for(const bad of [undefined,'','wall.example','ftp://wall.example','javascript:alert(1)'])assert.equal(siteOrigin({MAIN_URL:bad}),'');
 assert.equal(await healthTick({MAIN_URL:''},o.deps),null);
});

test('against the game itself: a flood of reads from the check\'s own address neither hides an outage nor raises a false alarm',{skip:!sqlite},async()=>{
 // The game's real server on a database of its own; the check reaches it "through Cloudflare", from the one address
 // every worker's outgoing request arrives from.
 const site=await tools(),{db,env}=await tools(),SHARED='2a06:98c0:3600::103',sent=[];
 const assets=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
 const wall={ASSETS:{fetch:assets},DB:site.env.DB,TURNSTILE_SECRET:'secret',TURNSTILE_SITE_KEY:'site'},ctx={waitUntil(){}};
 const from=(ip,url,init={})=>game.fetch(new Request(url,{...init,headers:{...init.headers,'CF-Connecting-IP':ip}}),wall,ctx);
 const fetcher=async(url,init)=>String(url).startsWith('https://api.resend.com/')?(sent.push(JSON.parse(init.body).subject),Response.json({id:'1'})):from(SHARED,url,init);
 const deps={fetcher,sleep:async()=>{},now:()=>Date.now()},corner=SITE+'/api/wall?x=0&y=0&width=100&height=100';
 assert.deepEqual(await probe(SITE,fetcher),{up:true,detail:''});
 assert.deepEqual(await healthTick(env,deps),{up:true,detail:'',stored:true,announced:false});
 // Somebody else's worker reads the wall from that address until the game's ceiling on reads is spent for the minute.
 await Promise.all(Array.from({length:READ_LIMIT},()=>from(SHARED,corner)));
 assert.equal((await from(SHARED,corner)).status,429);
 // The site is fine: the check still says so (it used to need an exception for that refusal).
 assert.deepEqual(await probe(SITE,fetcher),{up:true,detail:''});
 assert.deepEqual(await healthTick(env,deps),{up:true,detail:'',stored:true,announced:false});assert.deepEqual(sent,[]);
 // The game's database stops answering in that very minute. The read ceiling is still spent, and the outage is seen all the same.
 const working=wall.DB;wall.DB={prepare(){throw new Error('D1_ERROR: database is unavailable');},batch:async()=>{throw new Error('D1_ERROR: database is unavailable');}};
 assert.equal((await from(SHARED,corner)).status,429);assert.equal((await from('203.0.113.5',corner)).status,503);
 assert.deepEqual(await probe(SITE,fetcher),{up:false,detail:'Сервер ответил ошибкой 503'});
 assert.deepEqual(await healthTick(env,deps),{up:false,detail:'Сервер ответил ошибкой 503',stored:true,announced:true});
 assert.deepEqual(sent,['СтикерСтена не отвечает']);assert.equal(state(db).up,0);assert.equal(outages(db).length,1);
 // It comes back, the flood goes on: one "works again", and nothing more however long the flood lasts.
 wall.DB=working;await Promise.all(Array.from({length:50},()=>from(SHARED,corner)));
 for(let i=0;i<3;i++)assert.equal((await healthTick(env,deps)).up,true);
 assert.deepEqual(sent,['СтикерСтена не отвечает','СтикерСтена снова работает']);assert.deepEqual([state(db).up,state(db).notified],[1,1]);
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
 // An e-mail through Resend: the key in the header, the name of the sender Resend gives to those without a domain.
 assert.deepEqual(o.sent[0],{url:RESEND,method:'POST',key:'Bearer '+MAIL_KEY,agent:'sticker-wall-admin/1.0',type:'application/json',from:'StickerWall <onboarding@resend.dev>',to:[TO],subject:'СтикерСтена не отвечает',text:'СтикерСтена не отвечает. Сервер ответил ошибкой 503. https://tools.example'});
 assert.equal(ALERT_SENDER,'StickerWall <onboarding@resend.dev>');
 assert.deepEqual(state(db),{up:0,since:wentDown,checked_at:o.time,detail:'Сервер ответил ошибкой 503',notified:0});
 assert.deepEqual(outages(db),[{started_at:wentDown,ended_at:0,detail:'Сервер ответил ошибкой 503'}]);
 assert.ok(wentDown>upSince);
 // Still down, for another reason: the reason on the page is the latest one, and there is no new message.
 o.site='offline';await o.tick(env);assert.equal(o.sent.length,1);assert.equal(state(db).detail,'Не удалось соединиться с сервером');assert.equal(state(db).since,wentDown);
 // Back: one message, with how long it was down.
 o.site='up';const cameBack=o.time+CHECK_EVERY_MIN*60000;
 for(let i=0;i<4;i++)await o.tick(env);
 assert.equal(o.sent.length,2);assert.equal(o.sent[1].subject,'СтикерСтена снова работает');assert.equal(o.sent[1].text,`СтикерСтена снова работает. Не отвечала ${(cameBack-wentDown)/60000} мин. https://tools.example`);
 assert.deepEqual(state(db),{up:1,since:cameBack,checked_at:o.time,detail:'',notified:1});
 assert.deepEqual(outages(db),[{started_at:wentDown,ended_at:cameBack,detail:'Сервер ответил ошибкой 503'}]);
 // A second outage is a second pair of messages.
 o.site='slow';await o.tick(env);await o.tick(env);o.site='up';await o.tick(env);
 assert.deepEqual(o.sent.slice(2).map(m=>m.subject),['СтикерСтена не отвечает','СтикерСтена снова работает']);assert.deepEqual(o.sent.slice(2).map(m=>m.text.split('.')[0]),o.sent.slice(2).map(m=>m.subject));assert.equal(outages(db).length,2);
 // With a domain of his own the owner names the sender in a var; nothing else changes.
 env.ALERT_FROM='СтикерСтена <alerts@stickerwall.example>';o.site=500;await o.tick(env);
 assert.deepEqual([o.sent[4].from,o.sent[4].to,o.sent[4].subject],['СтикерСтена <alerts@stickerwall.example>',[TO],'СтикерСтена не отвечает']);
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
 for(const missing of [{RESEND_API_KEY:undefined},{ALERT_EMAIL:''},{RESEND_API_KEY:'',ALERT_EMAIL:undefined}]){
  const {db,env}=await tools(missing),o=outside();
  assert.equal(alertChannel(env),'');assert.equal(await sendAlert(env,'тема','текст',o.fetcher),false);
  await o.tick(env);o.site=503;await o.tick(env);await o.tick(env);
  assert.deepEqual(o.sent,[]);assert.equal(state(db).up,0);assert.equal(outages(db).length,1);
  // The secrets appear while the site is still down: the old change is not announced late, the next one is.
  Object.assign(env,{RESEND_API_KEY:MAIL_KEY,ALERT_EMAIL:TO});await o.tick(env);assert.deepEqual(o.sent,[]);
  o.site='up';await o.tick(env);assert.equal(o.sent.length,1);assert.match(o.sent[0].text,/снова работает/);
 }
});

test('a message the mail service did not take is tried again on the next check, and sent once',{skip:!sqlite},async()=>{
 const {db,env}=await tools(),o=outside();await o.tick(env);
 o.site=503;o.mail=500;
 assert.equal((await o.tick(env)).announced,true);assert.equal(o.sent.length,1);assert.deepEqual([state(db).up,state(db).notified],[0,1]);
 await o.tick(env);assert.equal(o.sent.length,2);assert.equal(state(db).notified,1);
 o.mail=200;await o.tick(env);assert.equal(o.sent.length,3);assert.equal(state(db).notified,0);
 await o.tick(env);await o.tick(env);assert.equal(o.sent.length,3);
 // The site came back before the "down" message ever got through: there is nothing left to announce.
 const quiet=await tools(),q=outside();await q.tick(quiet.env);q.site=503;q.mail=403;await q.tick(quiet.env);
 q.site='up';q.mail=200;await q.tick(quiet.env);await q.tick(quiet.env);
 assert.equal(q.sent.length,1);assert.deepEqual([state(quiet.db).up,state(quiet.db).notified],[1,1]);
});

test('the mail key never leaves the function that sends: not in an error, not in what the owner is told',async()=>{
 const env={RESEND_API_KEY:MAIL_KEY,ALERT_EMAIL:TO},told=[];
 // The service out of reach, refusing with the key and the address in its text, even naming the refusal after the key.
 for(const [fetcher,status,words] of [[async(url,init)=>{throw new Error('connect failed with '+init.headers.Authorization);},0,/Не удалось связаться с почтовым сервисом/],
  [async()=>Response.json({statusCode:401,name:'missing_api_key',message:'Missing '+MAIL_KEY},{status:401}),401,/Resend не принял ключ\. Проверь RESEND_API_KEY\./],
  [async()=>Response.json({statusCode:403,name:'invalid_api_key',message:'API key is invalid: '+MAIL_KEY},{status:403}),403,/Resend не принял ключ/],
  [async()=>Response.json({statusCode:403,name:'validation_error',message:`You can only send testing emails to your own email address (${TO}).`},{status:403}),403,/шлёт письма только на тот адрес, на который заведён аккаунт Resend: ALERT_EMAIL должен быть им/],
  [async()=>Response.json({statusCode:422,name:MAIL_KEY,message:MAIL_KEY},{status:422}),422,/проверь адрес в ALERT_EMAIL/],
  [async()=>Response.json({statusCode:429,name:'daily_quota_exceeded',message:'You have exceeded your daily email sending quota.'},{status:429}),429,/исчерпан лимит писем/],
  [async()=>new Response('<html>'+MAIL_KEY+'</html>',{status:502}),502,/Resend не принял письмо \(ответ 502\)/]]){
  const e=await sendAlert(env,'тема','текст',fetcher).then(()=>null,e=>e);
  assert.ok(e instanceof Error);assert.equal(e.status,status);assert.deepEqual(Object.keys(e).sort(),['reason','status']);assert.ok(['','key'].includes(e.reason));
  const said=alertProblem(env,e);assert.match(said,words);told.push(e.message,e.stack,JSON.stringify({...e}),said);
 }
 for(const text of told)assert.ok(!text.includes(MAIL_KEY)&&!text.includes(MAIL_KEY.slice(3,12))&&!text.includes(TO),text);
 assert.equal(await sendAlert(env,'тема','текст',async()=>Response.json({id:'49a3999c-0ce1-4ea6-ab68-afcd6dc2e794'})),true);
 assert.equal(alertProblem({},null),'Оповещения не подключены: не заданы RESEND_API_KEY и ALERT_EMAIL.');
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
 assert.deepEqual(await healthView(env,o.time),{site:SITE,every:CHECK_EVERY_MIN,alerts:'email',now:o.time,checked:false,up:null,since:0,checkedAt:0,detail:'',stale:false,outages:[]});
 await o.tick(env);const start=o.time;
 for(let i=0;i<OUTAGES_SHOWN+4;i++){o.site=503;await o.tick(env);o.site='up';await o.tick(env);}
 o.site='page';await o.tick(env);
 const view=await healthView(env,o.time+1000);
 assert.equal(view.up,false);assert.equal(view.since,o.time);assert.equal(view.checkedAt,o.time);assert.equal(view.detail,'Сервер ответил, но это не стена');assert.equal(view.stale,false);
 assert.equal(view.outages.length,OUTAGES_SHOWN);assert.deepEqual(view.outages[0],{from:o.time,to:0,detail:'Сервер ответил, но это не стена'});
 assert.ok(view.outages.slice(1).every(x=>x.to-x.from===CHECK_EVERY_MIN*60000&&x.from>start));
 // No check for several intervals: the schedule itself has stopped, and the page says so.
 assert.equal((await healthView(env,o.time+3*CHECK_EVERY_MIN*60000+1)).stale,true);
 assert.equal((await healthView({...env,ALERT_EMAIL:''},o.time)).alerts,'');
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
  assert.deepEqual(o.asked,[SITE+'/api/alive']);assert.equal(state(db).up,1);assert.ok(Math.abs(state(db).checked_at-Date.now())<5000);
  // A check that throws never takes the worker down with it.
  const broken=[];await admin.scheduled({},{...env,DB:null,MAIN_URL:SITE},{waitUntil:p=>broken.push(p)});await Promise.all(broken);
  const cookie=(await call('/login',{body:{key:KEY}})).headers.get('Set-Cookie').split(';')[0];
  const view=await (await call('/api/health',{cookie})).json();assert.equal(view.up,true);assert.equal(view.site,SITE);assert.equal(view.alerts,'email');
  const checked=await call('/api/health/check',{cookie,body:{}});assert.equal(checked.status,200);assert.equal((await checked.json()).up,true);assert.equal(o.asked.length,3);
  // The trial alert goes the same way as a real one; if it does not go, the page is told why, in words and without the key.
  o.sent.length=0;assert.deepEqual(await (await call('/api/alert-test',{cookie,body:{}})).json(),{sent:true});
  assert.deepEqual(o.sent.map(m=>[m.url,m.key,m.to,m.subject,m.text]),[[RESEND,'Bearer '+MAIL_KEY,[TO],'СтикерСтена: проверка оповещений','Проверка: оповещения СтикерСтены работают.']]);
  o.mail=403;const refused=await (await call('/api/alert-test',{cookie,body:{}})).text();assert.match(refused,/^\{"sent":false,"error":"Resend не принял письмо\. Без своего домена/);assert.ok(!refused.includes(MAIL_KEY)&&!refused.includes(TO));
  o.mailName='restricted_api_key';assert.match((await (await call('/api/alert-test',{cookie,body:{}})).json()).error,/^Resend не принял ключ/);
  env.RESEND_API_KEY='';const none=await (await call('/api/alert-test',{cookie,body:{}})).json();assert.deepEqual(none,{sent:false,error:'Оповещения не подключены: не заданы RESEND_API_KEY и ALERT_EMAIL.'});assert.equal(o.sent.length,3);
  // Neither works without signing in.
  assert.equal((await call('/api/health/check',{body:{}})).status,401);assert.equal((await call('/api/alert-test',{body:{}})).status,401);
 }finally{globalThis.fetch=real;}
});
