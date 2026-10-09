import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import admin from '../admin/index.js';
import game from '../worker/index.js';
import {sweepTick,ACTION_ROUNDS} from '../admin/sweep.js';
import {forgetSpoken,UP_SUBJECT} from '../admin/health.js';
import {ACTION_LOG_HOURS,SWEEP_ROWS,actionSweep,swept} from '../worker/sweep.js';
import {RATE_KEEP_MS} from '../worker/rate-limit.js';

// The housekeeping the owner's tools do on their schedule: old rows of the game's log of answers and stale limiter
// rows go every two minutes, whether anybody plays or not. A real SQLite with every migration applied, D1's shape.
// shape: how a statement that was run reports itself: 'd1' as D1 does (meta.changes), 'sqlite' as SQLite's own
// driver does (changes), 'none' not at all.
async function tools(shape='d1',extra={}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
 const pause=()=>new Promise(r=>setTimeout(r,Math.random()*2)),ran=[];
 const one=(sql,args)=>{ran.push(sql);if(/^\s*SELECT|RETURNING/i.test(sql))return {results:db.prepare(sql).all(...args),meta:{}};const done=db.prepare(sql).run(...args);return shape==='d1'?{results:[],meta:{changes:Number(done.changes)}}:shape==='sqlite'?done:undefined;};
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){await pause();ran.push(sql);return db.prepare(sql).get(...args)??null;},async all(){await pause();ran.push(sql);return {results:db.prepare(sql).all(...args)};},async run(){await pause();return one(sql,args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){await pause();db.exec('BEGIN');try{const out=list.map(s=>one(s.sql,s.args));db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 forgetSpoken();
 return {db,ran,env:{ADMIN_KEY:'test-only-owner-key-0123456789',DB,...extra}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const NOW=Date.UTC(2026,9,9,12),HOUR=3600000;
const count=(db,table,where='1')=>db.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).get().n;
// n rows of the log of answers, each `age` old, written the way the game writes them.
const answersOf=(db,prefix,n,age)=>db.prepare(`WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM k WHERE i<?) INSERT INTO actions (id,owner,result,created_at,applied) SELECT ?||i,'someone','{"kind":"drop"}',?,1 FROM k`).run(n,prefix,NOW-age);
const limitsOf=(db,prefix,n,age)=>db.prepare(`WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM k WHERE i<?) INSERT INTO rate_limits (owner,burst_start,burst_count,minute_start,minute_count) SELECT ?||i,?,1,?,1 FROM k`).run(n,prefix,NOW-age,NOW-age);

test('answers older than a day and limiter rows nobody has touched for two go on the schedule; what is still needed stays',{skip:!sqlite},async()=>{
 for(const shape of ['d1','sqlite','none']){
  const {db,env}=await tools(shape);
  answersOf(db,'old-',40,(ACTION_LOG_HOURS+1)*HOUR);answersOf(db,'week-',10,7*24*HOUR);answersOf(db,'edge-',3,ACTION_LOG_HOURS*HOUR-1000);answersOf(db,'fresh-',25,60000);
  limitsOf(db,'gone-',30,RATE_KEEP_MS+HOUR);limitsOf(db,'today-',12,HOUR);limitsOf(db,'yesterday-',5,RATE_KEEP_MS-HOUR);
  // Nobody plays: the game's server is never called here.
  const done=await sweepTick(env,{now:()=>NOW});
  assert.deepEqual(done,shape==='none'?{actions:0,limits:0,failed:[]}:{actions:50,limits:30,failed:[]},shape);
  assert.equal(count(db,'actions'),28,shape);assert.equal(count(db,'actions',"id LIKE 'old-%' OR id LIKE 'week-%'"),0);
  assert.equal(count(db,'rate_limits'),17,shape);assert.equal(count(db,'rate_limits',"owner LIKE 'gone-%'"),0);
  // Nothing left to do: the next tick removes nothing.
  assert.deepEqual(await sweepTick(env,{now:()=>NOW}),{actions:0,limits:0,failed:[]});assert.equal(count(db,'actions'),28);
  // A day later the rest of them are old.
  await sweepTick(env,{now:()=>NOW+ACTION_LOG_HOURS*HOUR});assert.equal(count(db,'actions'),0,shape);
 }
 // The age is the game's own: one constant, one statement, used by both.
 assert.equal(ACTION_LOG_HOURS,24);assert.match(await readFile('worker/index.js','utf8'),/import \{actionSweep\} from '\.\/sweep\.js';/);
 assert.equal(swept({meta:{changes:7}}),7);assert.equal(swept({changes:7n}),7);assert.equal(swept(undefined),0);assert.equal(swept({meta:{}}),0);
});

test('one tick removes a bounded number of rows; a backlog of any size is worked off over the next ticks',{skip:!sqlite},async()=>{
 const {db,env,ran}=await tools(),most=ACTION_ROUNDS*SWEEP_ROWS;
 assert.ok(most>=2000&&most<=6000,'A few thousand rows a tick');
 answersOf(db,'old-',most+SWEEP_ROWS+700,(ACTION_LOG_HOURS+2)*HOUR);answersOf(db,'fresh-',50,60000);limitsOf(db,'gone-',2600,RATE_KEEP_MS+HOUR);limitsOf(db,'today-',40,HOUR);
 const first=await sweepTick(env,{now:()=>NOW});
 assert.deepEqual(first,{actions:most,limits:2000,failed:[]});assert.equal(count(db,'actions'),SWEEP_ROWS+700+50);assert.equal(count(db,'rate_limits'),640);
 // No statement of a tick is asked for more than SWEEP_ROWS rows, and a tick is a handful of statements.
 assert.equal(ran.length,ACTION_ROUNDS+1);assert.ok(ran.every(sql=>/^DELETE FROM (actions|rate_limits) WHERE \w+ IN \(SELECT \w+ FROM (actions|rate_limits) WHERE \w+<\? LIMIT (\?|2000)\)$/.test(sql)),ran.join('\n'));
 assert.deepEqual(await sweepTick(env,{now:()=>NOW}),{actions:SWEEP_ROWS+700,limits:600,failed:[]});
 assert.deepEqual(await sweepTick(env,{now:()=>NOW}),{actions:0,limits:0,failed:[]});
 assert.equal(count(db,'actions'),50);assert.equal(count(db,'rate_limits'),40);
 // A tick with nothing to remove is one statement a table.
 ran.length=0;await sweepTick(env,{now:()=>NOW});assert.equal(ran.length,2);
 // The statement finds its rows by the index on created_at: it does not read the table through.
 const plan=db.prepare('EXPLAIN QUERY PLAN '+actionSweep(env.DB,NOW).sql).all(NOW,SWEEP_ROWS).map(r=>r.detail).join(' | ');
 assert.match(plan,/USING (COVERING )?INDEX actions_created_at/);assert.ok(!/SCAN actions(?! USING)/.test(plan),plan);
});

test('a table that is not there, or a database that refuses, costs one pass and never an exception',{skip:!sqlite},async()=>{
 // A database waiting for its migrations: no log of answers.
 const {db,env}=await tools(),said=[];
 limitsOf(db,'gone-',20,RATE_KEEP_MS+HOUR);db.exec('DROP TABLE actions');
 const done=await sweepTick(env,{now:()=>NOW,log:(what,e)=>said.push([what,e.message])});
 assert.deepEqual(done,{actions:0,limits:20,failed:['actions']});assert.equal(count(db,'rate_limits'),0);
 assert.equal(said.length,1);assert.match(said[0][0],/log of answers/);assert.match(said[0][1],/no such table/);
 // The other way round.
 const second=await tools();answersOf(second.db,'old-',9,(ACTION_LOG_HOURS+1)*HOUR);second.db.exec('DROP TABLE rate_limits');
 assert.deepEqual(await sweepTick(second.env,{now:()=>NOW}),{actions:9,limits:0,failed:['limits']});assert.equal(count(second.db,'actions'),0);
 // A database that answers nothing at all, one that is not bound, no environment: nothing is thrown.
 const dead={prepare(){throw Error('D1_ERROR: unavailable');},batch(){throw Error('D1_ERROR: unavailable');}};
 assert.deepEqual(await sweepTick({DB:dead},{now:()=>NOW}),{actions:0,limits:0,failed:['actions','limits']});
 const hung={prepare:()=>({bind(){return this;},run:()=>Promise.reject(Error('D1_ERROR: storage limit'))})};
 assert.deepEqual(await sweepTick({DB:hung},{now:()=>NOW}),{actions:0,limits:0,failed:['actions','limits']});
 assert.deepEqual(await sweepTick({}),{actions:0,limits:0,failed:[]});assert.deepEqual(await sweepTick(undefined),{actions:0,limits:0,failed:[]});
});

test('on the schedule the site check goes first: the housekeeping neither delays it nor its alert, and neither stops the other',{skip:!sqlite},async()=>{
 const SITE='https://wall.example',order=[],fetchWas=globalThis.fetch,errors=console.error,logged=[];
 const tick=async env=>{const pending=[];await admin.scheduled({cron:'*/2 * * * *'},env,{waitUntil:p=>pending.push(p)});assert.equal(pending.length,1);await Promise.all(pending);};
 globalThis.fetch=async(url,init)=>{url=String(url);if(url.startsWith('https://api.resend.com/')){order.push('alert: '+JSON.parse(init.body).subject);return Response.json({id:'1'});}order.push('asked the site');return Response.json({ok:true,serverNow:Date.now()});};
 console.error=(...parts)=>logged.push(parts.join(' '));
 try{
  // The site was down and the owner knows; now it answers. Old rows wait in both tables.
  const w=await tools('d1',{MAIN_URL:SITE,RESEND_API_KEY:'re_TestKey_never_real_0123456789',ALERT_EMAIL:'owner@mail.example'}),old=Date.now()-(ACTION_LOG_HOURS+1)*HOUR;
  w.db.prepare("INSERT INTO site_health (id,up,since,checked_at,detail,notified) VALUES (1,0,?,?,'Сервер не ответил за 10 секунд',0)").run(old,old);w.db.prepare("INSERT INTO site_outages (started_at,ended_at,detail) VALUES (?,0,'x')").run(old);
  w.db.prepare("INSERT INTO actions (id,owner,result,created_at,applied) VALUES ('old','someone','{}',?,1),('fresh','someone','{}',?,1)").run(old,Date.now());
  w.db.prepare('INSERT INTO rate_limits (owner,burst_start,burst_count,minute_start,minute_count) VALUES (?,?,1,?,1)').run('gone',Date.now()-RATE_KEEP_MS-HOUR,Date.now()-RATE_KEEP_MS-HOUR);
  const prepare=w.env.DB.prepare;w.env.DB.prepare=sql=>{if(/^DELETE FROM (actions|rate_limits) WHERE \w+ IN/.test(sql))order.push('sweep');return prepare(sql);};
  await tick(w.env);
  // The check, its state and its alert are all done before the first row is swept.
  assert.deepEqual(order,['asked the site','alert: '+UP_SUBJECT,'sweep','sweep']);
  assert.deepEqual({...w.db.prepare('SELECT up,notified FROM site_health WHERE id=1').get()},{up:1,notified:1});
  assert.deepEqual(w.db.prepare('SELECT id FROM actions').all().map(r=>r.id),['fresh']);assert.equal(count(w.db,'rate_limits',"owner='gone'"),0);
  // The housekeeping fails altogether: the check is as good as ever, the failure is two lines in the log.
  w.db.exec('DROP TABLE actions');w.db.exec('DROP TABLE rate_limits');w.db.prepare('UPDATE site_health SET checked_at=0').run();logged.length=0;
  await tick(w.env);
  assert.ok(w.db.prepare('SELECT checked_at FROM site_health WHERE id=1').get().checked_at>0);
  assert.equal(logged.length,2);for(const line of logged)assert.match(line,/^StickerWall admin sweep of the .* no such table/);
  // No site to check (MAIN_URL not set): the housekeeping runs all the same.
  const quiet=await tools('d1');quiet.db.prepare("INSERT INTO actions (id,owner,result,created_at,applied) VALUES ('old','someone','{}',?,1)").run(old);
  await tick(quiet.env);assert.equal(count(quiet.db,'actions'),0);
  // The check cannot reach its database: it still speaks (from memory), and the tick ends without an exception.
  logged.length=0;order.length=0;
  await tick({MAIN_URL:SITE,DB:{prepare(){throw Error('D1_ERROR: unavailable');},batch(){throw Error('D1_ERROR: unavailable');}}});
  assert.deepEqual(order,['asked the site']);assert.equal(logged.filter(l=>/sweep of the/.test(l)).length,2);
 }finally{globalThis.fetch=fetchWas;console.error=errors;forgetSpoken();}
 // The schedule is the one the site check already had.
 const config=JSON.parse((await readFile('admin/wrangler.jsonc','utf8')).replace(/^\s*\/\/.*$/gm,''));assert.deepEqual(config.triggers.crons,['*/2 * * * *']);
});

test('the game needs no pass of its own: a day of play is cleaned by the schedule alone',{skip:!sqlite},async()=>{
 // The game's real server writes the log; its own occasional pass is switched off for the test.
 const w=await tools('sqlite'),asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
 const env={...w.env,LOCAL_PREVIEW:'true',ASSETS:{fetch:asset}},random=Math.random,real=Date.now;let now=real();
 const play=(player,route,body)=>game.fetch(new Request('http://127.0.0.1/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),env,{waitUntil(){}}).then(r=>r.json());
 try{
  Math.random=()=>.99;Date.now=()=>now;
  const cases=(await play('p0','api/catalog')).collections.sort((a,b)=>a.cost-b.cost);
  for(let i=0;i<6;i++){await play('p'+i,'api/state');for(let n=0;n<3;n++)assert.equal((await play('p'+i,'api/open',{requestId:crypto.randomUUID(),collectionId:cases[0].id})).kind,'drop');}
  assert.equal(count(w.db,'actions'),18);
  // The same evening the schedule leaves them all: a repeat may still come.
  assert.deepEqual(await sweepTick(env,{now:()=>now}),{actions:0,limits:0,failed:[]});
  // A day and a bit later, with one player still at it: the old rows go on the schedule, the new one stays.
  now+=(ACTION_LOG_HOURS+1)*HOUR;const last=crypto.randomUUID();await play('p0','api/state');
  w.db.prepare('UPDATE accounts SET balance=1000 WHERE id=?').run('p0');assert.equal((await play('p0','api/open',{requestId:last,collectionId:cases[0].id})).kind,'drop');
  assert.equal(count(w.db,'actions'),19,'The game removed nothing itself');
  assert.equal((await sweepTick(env,{now:()=>now})).actions,18);assert.deepEqual(w.db.prepare('SELECT id FROM actions').all().map(r=>r.id),['p0:'+last]);
 }finally{Math.random=random;Date.now=real;}
});
