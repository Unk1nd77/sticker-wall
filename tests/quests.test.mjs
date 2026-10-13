import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import worker from '../worker/index.js';
import admin from '../admin/index.js';
import {forgetAttempts} from '../admin/tools.js';
import {RARITIES,DAILY_WEIGHTS,footprintSize} from '../public/rules.js';
import {funnelDay} from '../worker/funnel.js';
import {BOUNTY_DAILY_CAP,BOUNTY_PER_KILL,nextDayAt} from '../worker/retention.js';
import {AVATAR_PRICE} from '../worker/avatar.js';
import {TASKS,TASK_COINS,BONUS_COINS,TASKS_A_DAY,STREAK,ACHIEVEMENTS,STOOD_MIN_MS,QUEST_WORDS,DAY_MS,HOUR_MS,LAST_DAYS,fourDays,stoodToday,tasksOf,streakDue,questTotals,questBadge,luckOf} from '../worker/quests.js';

// Tasks of the day, the streak of days and achievements (the owner's decision of 10 October 2026, the modest budget).
// The real code and SQL of the game's server and of the owner's tools on one SQLite with every migration applied, in
// D1's shape: each call yields, so requests interleave between statements, and a batch is one transaction.
// The day is turned by the clock the server itself reads (Date.now), put back after every test.
const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
const migrations=await Promise.all((await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort().map(async f=>[f,(await readFile('drizzle/'+f,'utf8')).replaceAll('--> statement-breakpoint','')]));
const MIGRATION='0017_quests.sql',KEY='test-only-owner-key-0123456789',TOOLS='https://tools.example';
// upTo: only the migrations before this one, for a database that has not had the newest yet.
async function wall(extra={},upTo='9999'){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:'),batches=[];
 for(const [file,sql] of migrations)if(file<upTo)db.exec(sql);
 const pause=()=>new Promise(r=>setTimeout(r,Math.random()*2));
 const one=(sql,args)=>/^\s*SELECT|RETURNING/i.test(sql)?{results:db.prepare(sql).all(...args),meta:{}}:{results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}};
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){await pause();return db.prepare(sql).get(...args)??null;},async all(){await pause();return {results:db.prepare(sql).all(...args)};},async run(){await pause();return one(sql,args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){await pause();batches.push(list.map(s=>s.sql));db.exec('BEGIN');try{const out=list.map(s=>one(s.sql,s.args));db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 forgetAttempts();
 return {db,batches,ctx:{waitUntil(){}},env:{LOCAL_PREVIEW:'true',SIM_GRANT:'true',DISABLE_SHIELDS:'true',ASSETS:{fetch:asset},DB,...extra},tools:{ADMIN_KEY:KEY,ASSETS:{fetch:asset},DB,MAIN_URL:'https://wall.example'}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const id=()=>crypto.randomUUID();
// The game as a local preview player. Every action of an account is counted (twenty in two seconds, rate-limit.js),
// and here the clock stands still: the count is started anew before each request, as it is for a person.
const ask=(w,player,route,body)=>{w.db.prepare('DELETE FROM rate_limits WHERE owner=?').run(player);return worker.fetch(new Request('http://127.0.0.1/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),w.env,w.ctx);};
const get=async(w,player,route,body)=>{const r=await ask(w,player,route,body);return {status:r.status,...await r.json()};};
// The game in the production shape: no local preview, players are cookies, addresses come in CF-Connecting-IP.
const visit=(w,ip,route,body,cookie)=>worker.fetch(new Request('https://wall.example/'+route,{method:body?'POST':'GET',headers:{'CF-Connecting-IP':ip,...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:'sw_session='+cookie}:{})},body:body?JSON.stringify(body):undefined}),w.env,w.ctx);
const call=(w,route,{body,cookie}={})=>admin.fetch(new Request(TOOLS+route,{method:body!==undefined?'POST':'GET',headers:{'CF-Connecting-IP':'203.0.113.9',...(body!==undefined?{'Content-Type':'application/json',Origin:TOOLS}:{}),...(cookie?{Cookie:cookie}:{})},body:body!==undefined?JSON.stringify(body):undefined}),w.tools);
const row=(w,player)=>w.db.prepare('SELECT * FROM accounts WHERE id=?').get(player);
const record=(w,player)=>JSON.parse(row(w,player).quests||'{}');
const count=(w,table,where='1',...args)=>w.db.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).get(...args).n;
async function logged(run){const real=console.error,lines=[];console.error=(...parts)=>lines.push(parts.join(' '));try{await run();}finally{console.error=real;}return lines;}
const catalog=JSON.parse(await readFile('public/catalog.json','utf8')),cases=JSON.parse(await readFile('public/collections.json','utf8')).sort((a,b)=>a.cost-b.cost);
const prices=[...new Set(cases.map(c=>c.cost))],CHEAP=cases[0],SECOND=cases.find(c=>c.cost===prices[1]);
// One sticker of each rarity from the cheapest case, none of them an alias of another picture.
const of=(rarity,c=CHEAP)=>catalog.find(s=>!s.caseExcluded&&s.collectionId===c.id&&s.rarity===rarity&&(!s.visualIdentity||s.visualIdentity===s.id));
const COMMON=of('common'),RARE=of('rare'),EPIC=of('epic'),LEGENDARY=of('legendary'),MYTHIC=of('mythic');
// Players exist and hold exactly what a test hands them.
async function players(w,hands){for(const [p,inventory] of Object.entries(hands)){await get(w,p,'api/state');w.db.prepare('UPDATE accounts SET inventory=?,revision=revision+1 WHERE id=?').run(JSON.stringify(inventory),p);}}
const hand=(w,player,inventory)=>w.db.prepare('UPDATE accounts SET inventory=?,revision=revision+1 WHERE id=?').run(JSON.stringify(inventory),player);
// A sticker put on the wall by hand, pasted `age` ago, its shield over unless told.
function put(w,sticker,owner,x,y,{hp=RARITIES[sticker.rarity].hp,age=0,shieldUntil=1}={}){
 const key=id(),layer=(w.db.prepare('SELECT coalesce(max(layer),0) AS n FROM placements').get().n||0)+1;
 w.db.prepare('INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) VALUES (?,?,?,?,?,?,0,?,?,?,?,?)').run(key,sticker.id,owner,x,y,sticker.size,hp,RARITIES[sticker.rarity].hp,shieldUntil,Date.now()-age,layer);
 w.db.prepare('INSERT INTO world (id,revision) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision').run(layer);
 return key;
}
// Places of the wall no test has used yet, far from one another and clear of the club quarter.
let spots=0;const spot=()=>{const n=spots++;return {x:1500+n%60*450,y:19000+Math.floor(n/60)*450};};
const paste=(w,player,sticker,at=spot(),requestId=id())=>get(w,player,'api/place',{requestId,stickerId:sticker.id,...at});
const claim=(w,player,body,requestId=id())=>get(w,player,'api/quests/claim',{requestId,...body});
const task=(view,key)=>view.tasks.find(t=>t.key===key);
const step=(view,key,of)=>view.achievements.find(g=>g.key===key)?.steps.find(s=>s[0]===of);
// The clock. NOON: a UTC noon far from today; the first day from `from` on whose tasks include all of `keys`.
const real=Date.now,NOON=Date.UTC(2027,2,1,12),at=ms=>{Date.now=()=>ms;},back=()=>{Date.now=real;};
const dayWith=(keys,from=NOON)=>{for(let t=from;;t+=DAY_MS)if(keys.every(k=>tasksOf(funnelDay(t)).includes(k)))return t;};
// What the answer of an action says the action itself did: without the account's part.
const did=({status,balance,inventory,quests,...rest})=>rest;
// The whole view is in a state and in every answer of an action, and the two agree.
const viewOf=async(w,player)=>(await get(w,player,'api/state')).quests;

test('the numbers are the ones the owner approved: 50 coins a day, 100 and a case a week, achievements of 50 to 500',()=>{
 assert.deepEqual(TASKS,{win:1,paste:5,daily:1,free:1,destroy:2,paste10:10,kinds:3,open:1,win3:3,destroy5:5,rare:1,hour:1});assert.equal(HOUR_MS,3600000);assert.equal(TASK_COINS,10);assert.equal(BONUS_COINS,20);assert.equal(TASKS_A_DAY,3);
 assert.equal(TASKS_A_DAY*TASK_COINS+BONUS_COINS,50);
 assert.deepEqual(STREAK,[5,10,15,20,25,25,0]);assert.deepEqual(streakDue(0,7),{coins:100,cases:1});assert.deepEqual(streakDue(0,6),{coins:100,cases:0});
 // The ladder starts again while the length goes on: day 8 pays what day 1 paid, day 14 gives the second case.
 assert.deepEqual(streakDue(7,8),{coins:5,cases:0});assert.deepEqual(streakDue(7,14),{coins:100,cases:1});assert.deepEqual(streakDue(0,30),{coins:415,cases:4});assert.deepEqual(streakDue(3,3),{coins:0,cases:0});
 assert.deepEqual(ACHIEVEMENTS,{collector:[[10,50],[50,100],[200,200],[1000,500]],paster:[[10,50],[100,100],[1000,300]],fighter:[[10,50],[100,150],[1000,500]],luck:[['epic',50],['legendary',200],['mythic',500]],veteran:[[24,100],[168,300]],profile:[['saved',100],['avatar',100]],streak:[[7,100],[30,500]]});
 const all=Object.values(ACHIEVEMENTS).flat().map(([,coins])=>coins);assert.ok(all.every(c=>c>=50&&c<=500));assert.equal(all.reduce((a,b)=>a+b),3950);assert.equal(all.length,19);
 assert.equal(STOOD_MIN_MS,DAY_MS);
 // The free opening is for the second price of the catalog, whatever that price is.
 assert.equal(prices.length,5);assert.equal(prices[1],249);assert.ok(SECOND.cost>CHEAP.cost);
});

test('three tasks a day out of twelve, the same for everyone, from the date alone: three families, none of yesterday\'s, a plain one every day, each as often as any other',()=>{
 const pool=Object.keys(TASKS),seen=Object.fromEntries(pool.map(k=>[k,0])),start=Date.UTC(2026,9,10),DAYS=3000,trios=new Set();
 assert.equal(pool.length,12);
 const family={paste:'paste',paste10:'paste',kinds:'kinds',open:'open',win:'win',win3:'win',destroy:'destroy',destroy5:'destroy',rare:'destroy',free:'free',daily:'daily',hour:'hour'},plain=['paste','paste10','kinds','open','free'];
 const shown=['paste','paste10','kinds','open','free','daily','hour','destroy','destroy5','rare','win','win3'];
 assert.deepEqual(Object.keys(family).sort(),[...pool].sort());assert.deepEqual([...shown].sort(),[...pool].sort());
 let before=null;
 for(let i=0;i<DAYS;i++){
  const day=funnelDay(start+i*DAY_MS),today=tasksOf(day);
  assert.equal(today.length,TASKS_A_DAY);assert.ok(today.every(k=>pool.includes(k)));assert.deepEqual(tasksOf(day),today);
  // Three families: never «Наклей 5» with «Наклей 10», two wins or two of the destroying ones on one day.
  assert.equal(new Set(today.map(k=>family[k])).size,3,`${day}: ${today}`);
  // A task that asks for no fight and no luck every day: the day always can be put into the streak.
  assert.ok(today.some(k=>plain.includes(k)),`${day}: ${today}`);
  // No task of yesterday's.
  if(before)assert.deepEqual(today.filter(k=>before.includes(k)),[],day);
  // The order they are shown in is always the same: the plain ones first.
  assert.deepEqual(today,[...today].sort((a,b)=>shown.indexOf(a)-shown.indexOf(b)));
  for(const k of today)seen[k]++;trios.add(today.join());
  before=today;
 }
 // Every task comes as often as any other: once in four days, whichever days are counted from.
 for(const k of pool)assert.equal(seen[k],DAYS/4,k);
 // The days are not a short ring: many different threes come up.
 assert.ok(trios.size>100,String(trios.size));
 assert.deepEqual(tasksOf(funnelDay(dayWith(['paste','daily','free']))),['paste','free','daily']);assert.deepEqual(tasksOf(funnelDay(dayWith(['destroy','win','paste']))),['paste','destroy','win']);
 // Dates far from now, and before 1970, are days like any other.
 for(const day of ['1969-12-31','1970-01-01','1999-12-31','2100-02-28','2400-02-29'])assert.equal(tasksOf(day).length,3,day);
 // The deal inside a four never fails: whatever the last day of the four and of the four before it, the other nine
 // tasks can be dealt to three days by the rules, the first of them with none of the day before.
 assert.equal(LAST_DAYS.length,85);let n=0;
 for(const last of LAST_DAYS)for(const prev of LAST_DAYS){
  let seed=n++;const four=fourDays(last,prev,()=>{seed=seed*1103515245+12345&0x7fffffff;return seed/0x80000000;});
  assert.ok(four,`${last} after ${prev}`);assert.deepEqual(four.flat().sort(),[...pool].sort());assert.deepEqual(four[0].filter(k=>prev.includes(k)),[]);
  for(const day of four){assert.equal(new Set(day.map(k=>family[k])).size,3);assert.ok(day.some(k=>plain.includes(k)));}
 }
});

test('migration 0017 adds two columns and one index, and touches nothing a player has',{skip:!sqlite},async()=>{
 const w=await wall(),sql=(await readFile('drizzle/'+MIGRATION,'utf8')).replace(/^--.*$/gm,'');
 assert.ok(!/\b(UPDATE|DELETE|DROP)\b/i.test(sql));
 const columns=w.db.prepare('PRAGMA table_info(accounts)').all();
 assert.ok(columns.some(c=>c.name==='quests'&&c.type.toLowerCase()==='text'&&c.dflt_value==="''"&&c.notnull===1));assert.ok(columns.some(c=>c.name==='quest_stood'&&c.dflt_value==='0'&&c.notnull===1));
 const schema=await readFile('db/schema.ts','utf8');for(const piece of ["text('quests')","integer('quest_stood')",'placements_owner_alive'])assert.ok(schema.includes(piece),piece);
 // The oldest sticker of an account that still stands is found by the new index, in one step; without it, by the old one.
 const oldest='SELECT placed_at FROM placements WHERE owner=? AND hp>0 ORDER BY placed_at LIMIT 1',source=await readFile('worker/index.js','utf8');
 assert.ok(source.includes(`'${oldest}'`));
 const plan=db=>db.prepare('EXPLAIN QUERY PLAN '+oldest).all('x').map(r=>r.detail).join(' | ');
 assert.match(plan(w.db),/USING (COVERING )?INDEX placements_owner_alive \(owner=\?\)/);assert.ok(!/TEMP B-TREE/.test(plan(w.db)));
 assert.match(plan((await wall({},'0017')).db),/USING INDEX placements_owner \(owner=\?\)/);
});

test('each task counts what its words say, inside the action that earns it',{skip:!sqlite},async()=>{
 const w=await wall(),me='doer',rival='rival';
 try{
  at(dayWith(['paste','destroy','win']));
  await players(w,{[me]:{[COMMON.id]:12,[RARE.id]:4},[rival]:{}});
  const fresh=await viewOf(w,me);
  assert.deepEqual(fresh.tasks,[{key:'paste',n:0,of:5,coins:10,claimed:false},{key:'destroy',n:0,of:2,coins:10,claimed:false},{key:'win',n:0,of:1,coins:10,claimed:false}]);
  assert.deepEqual(fresh.bonus,{coins:20,claimed:false});assert.equal(fresh.day,funnelDay(Date.now()));assert.equal(fresh.nextAt,nextDayAt(Date.now()));
  const counts=d=>d.quests.tasks.map(t=>t.n);
  // A paste on a free place is a paste; the same request again is the same paste.
  const place=spot(),request=id(),first=await paste(w,me,COMMON,place,request);
  assert.equal(first.kind,'place');assert.deepEqual(counts(first),[1,0,0]);assert.deepEqual(counts(await paste(w,me,COMMON,place,request)),[1,0,0]);
  // A paste a shield refused is not one: nothing was spent.
  const guarded=spot();put(w,COMMON,rival,guarded.x,guarded.y,{shieldUntil:Date.now()+3600000});
  const refused=await paste(w,me,COMMON,guarded);assert.equal(refused.kind,'shield');assert.deepEqual((await viewOf(w,me)).tasks.map(t=>t.n),[1,0,0]);
  // A sticker burned in its fight is a paste made. Over one's own sticker nothing is destroyed for the task and nothing is won.
  const burned=await paste(w,me,COMMON,place);assert.equal(burned.kind,'attack');assert.equal(burned.destroyed,true);assert.deepEqual(counts(burned),[2,0,0]);
  const mine=spot();await paste(w,me,COMMON,mine);const overOwn=await paste(w,me,RARE,mine);assert.equal(overOwn.kind,'conquer');assert.deepEqual(counts(overOwn),[4,0,0]);
  // Burned against another player's sticker and destroying it: a paste, a destroyed sticker and a fight won, since theirs is left without HP.
  const theirs=spot();put(w,COMMON,rival,theirs.x,theirs.y);
  const both=await paste(w,me,COMMON,theirs);assert.equal(both.kind,'attack');assert.equal(both.destroyed,true);assert.deepEqual(counts(both),[5,1,1]);
  // A rare over another player's common: it is destroyed and the rare stays, a win as well (the task wants one).
  const won=spot();put(w,COMMON,rival,won.x,won.y);
  const win=await paste(w,me,RARE,won);assert.equal(win.kind,'conquer');assert.deepEqual(counts(win),[5,2,1]);assert.equal(win.quests.waiting>=3,true);
  // Spent against a stronger sticker of another player without destroying it: a paste, and nothing else.
  const strong=spot();put(w,EPIC,rival,strong.x,strong.y);
  const spent=await paste(w,me,COMMON,strong);assert.equal(spent.kind,'attack');assert.equal(spent.destroyed,false);
  // The task shows no more than it asks for; the record goes on counting, for the achievements.
  assert.deepEqual(counts(spent),[5,2,1]);
  const q=record(w,me);assert.deepEqual([q.p,q.k,q.w,q.P,q.K],[7,2,2,7,2]);
  // The answer of an action carries the same view the state gives, and none of it is kept in the stored answer.
  assert.deepEqual(spent.quests,await viewOf(w,me));
  for(const stored of w.db.prepare('SELECT result FROM actions').all())assert.ok(!('quests' in JSON.parse(stored.result)));
  // What the handlers always answered is what they answer: the action's own part has gained nothing.
  assert.deepEqual(Object.keys(did(win)).sort(),['bounty','bountyCap','bountyToday','damage','fights','kind','placement','removed','serverNow']);
  // The scores of the day for the leaders are counted as before, next to this.
  assert.deepEqual([row(w,me).kills_today,row(w,me).placed_today],[2,4]);

  // The case of the day and the free stickers, on a day that has both.
  at(dayWith(['paste','daily','free'],Date.now()+DAY_MS));
  const morning=await viewOf(w,me);assert.deepEqual(morning.tasks.map(t=>[t.key,t.n,t.of]),[['paste',0,5],['free',0,1],['daily',0,1]]);
  const got=await get(w,me,'api/charge',{requestId:id()});assert.equal(got.kind,'charge');assert.equal(task(got.quests,'free').n,1);
  const again=await get(w,me,'api/charge',{requestId:id()});assert.equal(again.status,409);assert.equal(task(await viewOf(w,me),'free').n,1);
  const drop=await get(w,me,'api/daily',{requestId:id()});assert.equal(drop.kind,'drop');assert.equal(task(drop.quests,'daily').n,1);assert.equal(task(drop.quests,'paste').n,0);
  assert.deepEqual(Object.keys(did(drop)).sort(),['collectionId','daily','free','fresh','kind','sticker']);assert.deepEqual(Object.keys(did(got)).sort(),['charge','kind','serverNow','stickers']);
 }finally{back();}
});

// The place of every task in an account's record of what is paid today (`c`): the five there were keep theirs, the
// bonus keeps the one after them, the seven added later come after the bonus.
const PAID_BIT={win:1,paste:2,daily:4,free:8,destroy:16,paste10:64,kinds:128,open:256,win3:512,destroy5:1024,rare:2048,hour:4096},PAID_BONUS=32;

test('each of the seven newer tasks is counted by the real paste, refuses a claim made early and pays once',{skip:!sqlite},async()=>{
 const w=await wall(),rival='rival';
 try{
  assert.deepEqual(Object.keys(PAID_BIT),Object.keys(TASKS));
  // A day that has the task, a player of its own, and what the task shows of it.
  const begin=async(key,me,inventory)=>{at(dayWith([key]));await players(w,{[me]:inventory,[rival]:{}});const t=task(await viewOf(w,me),key);assert.deepEqual(t,{key,n:0,of:TASKS[key],coins:10,claimed:false});};
  const early=async(key,me)=>{const balance=row(w,me).balance;assert.deepEqual(await claim(w,me,{kind:'task',key}),{status:409,error:QUEST_WORDS.early},key);assert.equal(row(w,me).balance,balance);};
  // Paid once, into the task's own bit; a second press and a repeat of the first take nothing more.
  const pays=async(key,me)=>{
   const balance=row(w,me).balance,request=id(),view=await viewOf(w,me);assert.equal(task(view,key).n,TASKS[key],key);
   const d=await claim(w,me,{kind:'task',key},request);assert.deepEqual(did(d),{kind:'quest',claim:'task',key,bonus:0,cases:0,coins:10,streak:1},`${key}: ${d.error}`);
   assert.equal(record(w,me).c,PAID_BIT[key]);assert.equal(task(d.quests,key).claimed,true);
   assert.deepEqual(did(await claim(w,me,{kind:'task',key},request)),did(d));assert.deepEqual(await claim(w,me,{kind:'task',key}),{status:409,error:QUEST_WORDS.paid});
   assert.equal(row(w,me).balance,balance+10);
  };
  const over=async(me,sticker,theirs,owner=rival)=>{const p=spot();put(w,theirs,owner,p.x,p.y);return paste(w,me,sticker,p);};

  // «Наклей 10 стикеров»: the same count as «Наклей 5».
  await begin('paste10','ten',{[COMMON.id]:12});
  for(let i=0;i<9;i++)await paste(w,'ten',COMMON);
  assert.equal(task(await viewOf(w,'ten'),'paste10').n,9);await early('paste10','ten');
  await paste(w,'ten',COMMON);await pays('paste10','ten');

  // «Наклей 3 разных стикера»: the same sticker twice is one; the record keeps three ids and no more.
  await begin('kinds','kinds',{[COMMON.id]:3,[RARE.id]:1,[EPIC.id]:1,[LEGENDARY.id]:1});
  await paste(w,'kinds',COMMON);await paste(w,'kinds',COMMON);const two=await paste(w,'kinds',RARE);
  assert.equal(task(two.quests,'kinds').n,2);assert.deepEqual(record(w,'kinds').u,[COMMON.id,RARE.id]);await early('kinds','kinds');
  // A paste a shield refused pasted nothing.
  const guarded=spot();put(w,COMMON,rival,guarded.x,guarded.y,{shieldUntil:Date.now()+HOUR_MS});assert.equal((await paste(w,'kinds',EPIC,guarded)).kind,'shield');assert.equal(record(w,'kinds').u.length,2);
  await paste(w,'kinds',EPIC);await paste(w,'kinds',LEGENDARY);await paste(w,'kinds',COMMON);
  assert.deepEqual(record(w,'kinds').u,[COMMON.id,RARE.id,EPIC.id]);await pays('kinds','kinds');

  // «Наклей стикер на свободное место»: a paste that fought anybody, the player's own sticker too, is not one.
  await begin('open','open',{[COMMON.id]:4,[RARE.id]:1});
  assert.equal((await over('open',COMMON,COMMON)).kind,'attack');assert.equal((await over('open',RARE,COMMON,'open')).kind,'conquer');
  assert.equal(record(w,'open').o,undefined);await early('open','open');
  // Over a destroyed sticker the place is free.
  const ruin=spot();put(w,COMMON,rival,ruin.x,ruin.y,{hp:0});const free=await paste(w,'open',COMMON,ruin);
  assert.equal(free.kind,'place');assert.equal(task(free.quests,'open').n,1);await pays('open','open');

  // «Выиграй 3 боя» and «Уничтожь 5 чужих стикеров»: the counts of «Победи в бою» and «Уничтожь 2».
  await begin('win3','winner',{[COMMON.id]:4});
  for(let i=0;i<2;i++)assert.equal((await over('winner',COMMON,COMMON)).destroyed,true);
  await over('winner',COMMON,COMMON,'winner');assert.equal(task(await viewOf(w,'winner'),'win3').n,2);await early('win3','winner');
  await over('winner',COMMON,COMMON);await pays('win3','winner');
  await begin('destroy5','breaker',{[COMMON.id]:6});
  for(let i=0;i<4;i++)await over('breaker',COMMON,COMMON);
  await over('breaker',COMMON,COMMON,'breaker');assert.equal(task(await viewOf(w,'breaker'),'destroy5').n,4);await early('destroy5','breaker');
  await over('breaker',COMMON,COMMON);await pays('destroy5','breaker');

  // «Уничтожь чужой редкий стикер»: a common of another player is not one, nor is a rare of one's own; a rare and
  // anything rarer is.
  await begin('rare','hunter',{[COMMON.id]:1,[EPIC.id]:2,[LEGENDARY.id]:1});
  assert.equal((await over('hunter',COMMON,COMMON)).destroyed,true);assert.equal((await over('hunter',EPIC,RARE,'hunter')).kind,'conquer');
  assert.equal(record(w,'hunter').r,undefined);assert.equal(record(w,'hunter').k,1);await early('rare','hunter');
  const dear=await over('hunter',EPIC,RARE);assert.equal(dear.kind,'conquer');assert.equal(task(dear.quests,'rare').n,1);
  await over('hunter',LEGENDARY,EPIC);assert.equal(record(w,'hunter').r,2);await pays('rare','hunter');
 }finally{back();}
});

test('«Продержи стикер на стене час»: a sticker pasted today that stood an hour, alive still or destroyed after it; shown and paid by one measure',{skip:!sqlite},async()=>{
 const w=await wall(),rival='rival',T=dayWith(['hour']),day=funnelDay(T),MIN=60000;
 try{
  // The measure itself: today's sticker an hour old, or the mark of one destroyed after its hour.
  const midnight=Date.parse(day);
  assert.deepEqual([stoodToday({},day,T,0),stoodToday({},day,T,T-HOUR_MS+1),stoodToday({},day,T,T-HOUR_MS),stoodToday({},day,T,midnight-1),stoodToday({},day,midnight+HOUR_MS,midnight),stoodToday({h:1},day,T,0)],[0,0,1,0,1,1]);
  at(T);
  await players(w,{alive:{[COMMON.id]:1},young:{[COMMON.id]:1},fallen:{[COMMON.id]:2},own:{[COMMON.id]:1,[RARE.id]:1},old:{},[rival]:{[RARE.id]:4}});
  const hour=async me=>task(await viewOf(w,me),'hour').n,early=async me=>{const balance=row(w,me).balance;assert.deepEqual(await claim(w,me,{kind:'task',key:'hour'}),{status:409,error:QUEST_WORDS.early},me);assert.equal(row(w,me).balance,balance);};
  const pays=async me=>{const balance=row(w,me).balance;assert.equal(await hour(me),1,me);const d=await claim(w,me,{kind:'task',key:'hour'});assert.equal(d.coins,10,`${me}: ${d.error}`);assert.equal(task(d.quests,'hour').claimed,true);
   assert.deepEqual(await claim(w,me,{kind:'task',key:'hour'}),{status:409,error:QUEST_WORDS.paid});assert.equal(row(w,me).balance,balance+10);assert.equal(record(w,me).c,PAID_BIT.hour);};
  const places={};for(const me of ['alive','young','fallen','own']){places[me]=spot();const d=await paste(w,me,COMMON,places[me]);assert.equal(d.kind,'place');assert.equal(task(d.quests,'hour').n,0);await early(me);}
  // A sticker that has stood since yesterday is not one pasted today, however long it has stood.
  const since=spot();put(w,COMMON,'old',since.x,since.y,{age:13*HOUR_MS});assert.equal(await hour('old'),0);await early('old');
  // Destroyed half an hour after it was pasted: it did not stand its hour, and no mark is made.
  at(T+30*MIN);assert.equal((await paste(w,rival,RARE,places.young)).kind,'conquer');assert.equal(record(w,'young').h,undefined);
  // A second short of the hour is not the hour.
  at(T+HOUR_MS-1000);for(const me of ['alive','young','fallen','own'])assert.equal(await hour(me),0,me);await early('alive');
  at(T+HOUR_MS);assert.equal(await hour('young'),0);await early('young');
  // The hour is up: the page shows it and the claim is paid, once.
  const shown=await viewOf(w,'alive');assert.equal(task(shown,'hour').n,1);await pays('alive');
  // Destroyed after its hour, by another player while its owner is doing something of their own: the task stays
  // done (the mark in the owner's record of the day), and nothing of what the owner did meanwhile is lost.
  at(T+61*MIN);assert.equal(await hour('fallen'),1);const revision=row(w,'fallen').revision;
  const [hit,mine]=await Promise.all([paste(w,rival,RARE,places.fallen),paste(w,'fallen',COMMON)]);
  assert.equal(hit.kind,'conquer');assert.equal(mine.kind,'place');assert.equal(count(w,'placements','owner=? AND hp>0 AND placed_at<?','fallen',T+MIN),0);
  const q=record(w,'fallen');assert.deepEqual([q.h,q.p,q.d],[1,2,day]);assert.ok(row(w,'fallen').revision>=revision+2);
  await pays('fallen');
  // Destroyed after its hour by its owner's own paste: the same.
  assert.equal((await paste(w,'own',RARE,places.own)).kind,'conquer');assert.equal(record(w,'own').h,1);
  assert.equal(count(w,'placements','owner=? AND hp>0 AND placed_at<?','own',T+MIN),0);await pays('own');
  // A sticker that fell young changes nothing later, and the one who destroyed stickers has no mark for it.
  await early('young');assert.equal(record(w,rival).h,undefined);
  // The next day the mark is gone with the day's other counts.
  at(T+DAY_MS);hand(w,'fallen',{[COMMON.id]:1});await paste(w,'fallen',COMMON);const next=record(w,'fallen');assert.deepEqual([next.d,next.p,next.h,next.u],[funnelDay(T+DAY_MS),1,undefined,[COMMON.id]]);
 }finally{back();}
});

test('a record the code before the twelve tasks wrote reads as it was: what is paid stays paid, the bonus is not paid again',{skip:!sqlite},async()=>{
 const w=await wall();
 try{
  // The day the pool grows, today's three change in the middle of the day. An account that had claimed two tasks, or
  // all three with the bonus, has the record the old code wrote: five counts and the bits of the first five and the bonus.
  const today=dayWith(['paste','daily','free']);at(today);const day=funnelDay(today);
  await players(w,{half:{},whole:{},bonusOnly:{[COMMON.id]:1}});
  const write=(me,q)=>w.db.prepare('UPDATE accounts SET quests=?,daily_day=?,revision=revision+1 WHERE id=?').run(JSON.stringify(q),day,me);
  const old={v:1,d:day,p:5,k:2,w:1,f:1,s:1,sd:day,sp:0,sb:1,P:5,K:2,e:20};
  // Two of today's three paid by the old code, the third done: the third is paid with the bonus, the two are not paid again.
  write('half',{...old,c:PAID_BIT.paste|PAID_BIT.daily});
  const half=await viewOf(w,'half');assert.deepEqual(half.tasks.map(t=>[t.key,t.n,t.claimed]),[['paste',5,true],['free',1,false],['daily',1,true]]);assert.deepEqual(half.bonus,{coins:20,claimed:false});
  for(const key of ['paste','daily'])assert.deepEqual(await claim(w,'half',{kind:'task',key}),{status:409,error:QUEST_WORDS.paid});
  const third=await claim(w,'half',{kind:'task',key:'free'});assert.deepEqual([third.coins,third.bonus],[30,20]);assert.equal(record(w,'half').c,PAID_BIT.paste|PAID_BIT.daily|PAID_BIT.free|PAID_BONUS);assert.equal(record(w,'half').e,50);
  // All five of the old pool and the bonus marked paid (more than a day could have had): nothing of them is paid again.
  write('whole',{...old,e:50,c:31|PAID_BONUS});const balance=row(w,'whole').balance;
  const whole=await viewOf(w,'whole');assert.ok(whole.tasks.every(t=>t.claimed));assert.deepEqual(whole.bonus,{coins:20,claimed:true});
  for(const key of Object.keys(TASKS))assert.equal((await claim(w,'whole',{kind:'task',key})).status,409,key);
  assert.equal(row(w,'whole').balance,balance);
  // The bonus taken before the tasks changed, and today's three are other tasks now: each pays its 10, the bonus does not come twice.
  write('bonusOnly',{...old,e:50,c:PAID_BIT.win|PAID_BIT.destroy|PAID_BONUS});
  const had=row(w,'bonusOnly').balance,paid=[];for(const key of ['paste','daily','free']){const d=await claim(w,'bonusOnly',{kind:'task',key});paid.push([d.coins,d.bonus]);}
  assert.deepEqual(paid,[[10,0],[10,0],[10,0]]);assert.equal(row(w,'bonusOnly').balance,had+30);assert.equal(record(w,'bonusOnly').c,31|PAID_BONUS);
  // The old record goes on being counted in: the newer counts begin beside the old ones.
  const more=await paste(w,'bonusOnly',COMMON);assert.equal(more.kind,'place');const q=record(w,'bonusOnly');assert.deepEqual([q.p,q.P,q.o,q.u],[6,6,1,[COMMON.id]]);
 }finally{back();}
});

test('the day turns: yesterday\'s counts and unclaimed tasks are gone, today\'s start from nothing',{skip:!sqlite},async()=>{
 const w=await wall(),me='sleeper';
 try{
  const day=dayWith(['paste','daily','free']);at(day);
  await players(w,{[me]:{[COMMON.id]:12}});
  for(let i=0;i<5;i++)await paste(w,me,COMMON);
  await get(w,me,'api/charge',{requestId:id()});
  const evening=await viewOf(w,me);assert.deepEqual(evening.tasks.map(t=>[t.key,t.n,t.claimed]),[['paste',5,false],['free',1,false],['daily',0,false]]);assert.equal(evening.waiting,3);   // two tasks and «Коллекционер: 10» (the free kit)
  // One second before midnight it is still that day; at midnight it is the next.
  at(nextDayAt(day)-1000);assert.equal((await viewOf(w,me)).day,funnelDay(day));
  at(nextDayAt(day));
  const morning=await viewOf(w,me);
  assert.equal(morning.day,funnelDay(day+DAY_MS));assert.equal(morning.nextAt,nextDayAt(day)+DAY_MS);assert.deepEqual(tasksOf(morning.day),morning.tasks.map(t=>t.key));
  assert.ok(morning.tasks.every(t=>t.n===0&&!t.claimed));assert.equal(morning.waiting,1);assert.equal(morning.streak.n,0);
  // Yesterday's finished tasks cannot be claimed today: none of them is a task today. And today's are not done today.
  const balance=row(w,me).balance,stored=count(w,'actions');
  for(const gone of ['paste','free'])assert.deepEqual(await claim(w,me,{kind:'task',key:gone}),{status:409,error:QUEST_WORDS.other});
  for(const t of morning.tasks)assert.deepEqual(await claim(w,me,{kind:'task',key:t.key}),{status:409,error:QUEST_WORDS.early},t.key);
  assert.equal(row(w,me).balance,balance);assert.equal(count(w,'actions'),stored);
  // The record of the lifetime is not the day's: it goes on.
  await paste(w,me,COMMON);assert.deepEqual([record(w,me).p,record(w,me).P],[1,6]);
 }finally{back();}
});

test('a claim pays once: a repeat, a second press, presses sent together and a press too early take nothing more',{skip:!sqlite},async()=>{
 const w=await wall(),me='claimer';
 try{
  at(dayWith(['paste','daily','free']));
  await players(w,{[me]:{[COMMON.id]:12}});
  const start=row(w,me).balance;
  // Too early: said in plain words, nothing paid, nothing stored, nothing written to the error log.
  const lines=await logged(async()=>{assert.deepEqual(await claim(w,me,{kind:'task',key:'paste'}),{status:409,error:'Задание ещё не выполнено.'});});
  assert.deepEqual(lines,[]);assert.equal(row(w,me).balance,start);assert.equal(count(w,'actions'),0);
  for(let i=0;i<5;i++)await paste(w,me,COMMON);
  const stored=count(w,'actions'),request=id(),paid=await claim(w,me,{kind:'task',key:'paste'},request);
  assert.deepEqual(did(paid),{kind:'quest',claim:'task',key:'paste',bonus:0,cases:0,streak:1,coins:10});assert.equal(paid.balance,start+10);
  assert.equal(task(paid.quests,'paste').claimed,true);assert.equal(paid.quests.streak.n,1);assert.equal(paid.quests.streak.today,true);
  // The same request again: the same answer, the account as it is now, nothing paid twice.
  const repeat=await claim(w,me,{kind:'task',key:'paste'},request);assert.deepEqual(did(repeat),did(paid));assert.equal(repeat.balance,start+10);assert.equal(count(w,'actions'),stored+1);
  // A new press on what is paid: refused, nothing stored.
  assert.deepEqual(await claim(w,me,{kind:'task',key:'paste'}),{status:409,error:'Эта награда уже получена.'});assert.equal(row(w,me).balance,start+10);assert.equal(count(w,'actions'),stored+1);
  // Eight presses on one finished task at once, each a request of its own: one is paid.
  await get(w,me,'api/charge',{requestId:id()});
  const before=count(w,'actions'),storm=await Promise.all(Array.from({length:8},()=>claim(w,me,{kind:'task',key:'free'})));
  assert.equal(storm.filter(d=>d.status===200).length,1);assert.ok(storm.filter(d=>d.status!==200).every(d=>d.status===409&&d.error===QUEST_WORDS.paid),JSON.stringify(storm.map(d=>d.error)));
  assert.equal(row(w,me).balance,start+20);assert.equal(count(w,'actions'),before+1);assert.equal(count(w,'actions','applied=0'),0);
  // The streak's prize of the first day and an achievement, each pressed eight times at once as well.
  for(const [body,coins] of [[{kind:'streak'},5],[{kind:'achievement',key:'collector',of:10},50]]){
   const had=row(w,me).balance,many=await Promise.all(Array.from({length:8},()=>claim(w,me,body)));
   assert.equal(many.filter(d=>d.status===200).length,1,JSON.stringify(body));assert.equal(row(w,me).balance,had+coins);
  }
  assert.equal(record(w,me).e,75);
  // A body that is not exactly one of the three shapes is a wrong request.
  for(const bad of [{},{kind:'task'},{kind:'task',key:'sleep'},{kind:'task',key:5},{kind:'task',key:'paste',extra:1},{kind:'streak',key:'paste'},{kind:'all'},{kind:'achievement',key:'collector'},{kind:'achievement',key:'collector',of:11},{kind:'achievement',key:'nothing',of:10},{kind:'achievement',key:'collector',of:[10]},{kind:'achievement',key:'__proto__',of:10},{kind:['task'],key:'paste'}]){
   const no=await claim(w,me,bad);assert.equal(no.status,400,JSON.stringify(bad));assert.equal(no.error,'Неверный запрос');
  }
  assert.equal((await get(w,me,'api/quests/claim',{kind:'streak'})).status,400);
  assert.equal(row(w,me).balance,start+75);
  // What is stored for a claim is what the claim did; how things stand now is never kept with it.
  const kept=w.db.prepare("SELECT result FROM actions WHERE result LIKE '%\"kind\":\"quest\"%'").all().map(r=>JSON.parse(r.result));
  assert.equal(kept.length,4);for(const result of kept)assert.ok(!('quests' in result)&&!('balance' in result)&&!('inventory' in result),JSON.stringify(result));
 }finally{back();}
});

test('a guest without an account and a blocked account cannot claim; a guest of a server with sign-in sees the case of the day as it is',{skip:!sqlite},async()=>{
 // No account yet (the «не робот» step has not been passed): there is nothing to show and nothing to claim.
 const gated=await wall({LOCAL_PREVIEW:undefined,TURNSTILE_SECRET:'secret',TURNSTILE_SITE_KEY:'site'}),ip='198.51.100.70';
 const first=await visit(gated,ip,'api/state'),cookie=first.headers.get('Set-Cookie').match(/sw_session=([a-f0-9]{64})/)[1],state=await first.json();
 assert.equal(state.guest,true);assert.ok(!('quests' in state));
 for(const [route,body] of [['api/quests/claim',{requestId:id(),kind:'streak'}],['api/quests/open',{requestId:id(),collectionId:SECOND.id}]]){
  const r=await visit(gated,ip,route,body,cookie);assert.equal(r.status,401);assert.match((await r.json()).error,/Сначала подтверди, что ты не робот/);
 }
 assert.equal(count(gated,'accounts'),0);assert.equal(count(gated,'actions'),0);
 try{
  // A blocked account: every action is refused, this one too, with what it had finished and all.
  const w=await wall(),me='banned';at(dayWith(['free']));
  await players(w,{[me]:{}});await get(w,me,'api/charge',{requestId:id()});
  w.db.prepare("UPDATE accounts SET blocked=? WHERE id=?").run(Date.now(),me);
  const balance=row(w,me).balance;
  for(const [route,body] of [['api/quests/claim',{requestId:id(),kind:'task',key:'free'}],['api/quests/claim',{requestId:id(),kind:'achievement',key:'collector',of:10}],['api/quests/open',{requestId:id(),collectionId:SECOND.id}]]){
   const no=await get(w,me,route,body);assert.equal(no.status,403);assert.match(no.error,/Этот аккаунт заблокирован/);
  }
  assert.equal(row(w,me).balance,balance);assert.equal((await viewOf(w,me)).waiting,2);
  // Sign-in is on and the progress is not saved: the case of the day cannot be taken, and its task says so. Saved: it can.
  const signed=await wall({GOOGLE_CLIENT_ID:'client.apps.example'}),guest='guest',keeper='keeper';at(dayWith(['daily','free','paste']));
  await players(signed,{[guest]:{},[keeper]:{}});
  signed.db.prepare("INSERT INTO identities (provider,subject,account,linked_at) VALUES ('google','sub-1',?,?)").run(keeper,Date.now());
  const seen=await viewOf(signed,guest);assert.deepEqual(task(seen,'daily'),{key:'daily',n:0,of:1,coins:10,claimed:false,needsSignIn:true});assert.ok(!('needsSignIn' in task(seen,'free')));
  assert.equal((await get(signed,guest,'api/daily',{requestId:id()})).status,403);assert.equal(task(await viewOf(signed,guest),'daily').n,0);
  assert.deepEqual(step(seen,'profile','saved'),['saved',100,0]);
  assert.deepEqual(task(await viewOf(signed,keeper),'daily'),{key:'daily',n:0,of:1,coins:10,claimed:false});
  const taken=await get(signed,keeper,'api/daily',{requestId:id()});assert.equal(taken.kind,'drop');assert.equal(task(taken.quests,'daily').n,1);assert.ok(!('needsSignIn' in task(taken.quests,'daily')));
  assert.deepEqual(step(taken.quests,'profile','saved'),['saved',100,1]);
 }finally{back();}
});

test('all three tasks of a day bring the bonus with the third claim: 50 coins a day and no more',{skip:!sqlite},async()=>{
 const w=await wall(),me='diligent';
 try{
  at(dayWith(['paste','daily','free']));
  await players(w,{[me]:{[COMMON.id]:12}});
  const start=row(w,me).balance;
  for(let i=0;i<5;i++)await paste(w,me,COMMON);
  await get(w,me,'api/charge',{requestId:id()});await get(w,me,'api/daily',{requestId:id()});
  const one=await claim(w,me,{kind:'task',key:'daily'}),two=await claim(w,me,{kind:'task',key:'paste'});
  assert.deepEqual([one.coins,one.bonus,one.streak,two.coins,two.bonus,two.streak],[10,0,1,10,0,undefined]);assert.deepEqual(two.quests.bonus,{coins:20,claimed:false});
  const three=await claim(w,me,{kind:'task',key:'free'});
  assert.deepEqual(did(three),{kind:'quest',claim:'task',key:'free',bonus:20,cases:0,coins:30});assert.equal(three.balance,start+50);assert.deepEqual(three.quests.bonus,{coins:20,claimed:true});
  assert.ok(three.quests.tasks.every(t=>t.claimed));
  // Nothing of the day is left to press but the streak's prize; more play that day earns nothing more from the tasks.
  for(let i=0;i<5;i++)await paste(w,me,COMMON);
  for(const key of ['paste','daily','free'])assert.equal((await claim(w,me,{kind:'task',key})).status,409);
  assert.equal(row(w,me).balance,start+50);assert.equal(record(w,me).e,50);
 }finally{back();}
});

// One plain task of the day done and claimed (every day has one): the free stickers, or pastes on free places.
async function countDay(w,me){
 const today=tasksOf(funnelDay(Date.now()));
 if(today.includes('free')){const got=await get(w,me,'api/charge',{requestId:id()});assert.equal(got.kind,'charge');return claim(w,me,{kind:'task',key:'free'});}
 const key=['open','paste','paste10','kinds'].find(k=>today.includes(k)),list=key==='kinds'?[COMMON,RARE,EPIC]:Array(key==='open'?1:TASKS[key]).fill(COMMON);
 hand(w,me,{[COMMON.id]:10,[RARE.id]:1,[EPIC.id]:1});for(const s of list)assert.equal((await paste(w,me,s)).kind,'place');
 return claim(w,me,{kind:'task',key});
}

test('the streak: 5, 10, 15, 20, 25, 25 coins and a free case on the seventh day, then again; a missed day ends it',{skip:!sqlite},async()=>{
 const w=await wall(),me='regular';
 try{
  let now=NOON;at(now);await players(w,{[me]:{}});
  const start=row(w,me).balance,next=(days=1)=>{now+=days*DAY_MS;at(now);};
  let earned=0;
  // Before anything is claimed there is no streak and nothing to take for it.
  assert.deepEqual((await viewOf(w,me)).streak,{n:0,today:false,paid:0,ladder:[5,10,15,20,25,25,0],cost:SECOND.cost,free:0});
  assert.deepEqual(await claim(w,me,{kind:'streak'}),{status:409,error:QUEST_WORDS.noStreak});
  // Eight days in a row, the prize of each taken on its day.
  const ladder=[[5,0],[10,0],[15,0],[20,0],[25,0],[25,0],[0,1],[5,0]];
  for(const [i,[coins,cases]] of ladder.entries()){
   const day=i+1,before=await viewOf(w,me);
   // The day is not in the streak until a task of it is claimed; yesterday's streak is still alive.
   assert.deepEqual([before.streak.n,before.streak.today,before.streak.claim],[i,false,undefined],`morning of day ${day}`);
   const counted=await countDay(w,me);assert.equal(counted.streak,day);earned+=counted.coins;
   assert.deepEqual([counted.quests.streak.n,counted.quests.streak.today,counted.quests.streak.paid,counted.quests.streak.claim],[day,true,i,{coins,cases}]);
   const prize=await claim(w,me,{kind:'streak'});earned+=prize.coins;
   assert.deepEqual(did(prize),{kind:'quest',claim:'streak',days:day,cases,coins},`day ${day}`);
   assert.deepEqual([prize.quests.streak.paid,prize.quests.streak.claim,prize.quests.streak.free],[day,undefined,day>=7?1:0]);
   // Once a day: a second press, and a second task of the same day, add nothing to the streak.
   assert.deepEqual(await claim(w,me,{kind:'streak'}),{status:409,error:QUEST_WORDS.noStreak});
   next();
  }
  assert.equal(earned,8*10+105);assert.equal(row(w,me).balance,start+earned);assert.deepEqual(step(await viewOf(w,me),'streak',7),[7,100,1]);
  // Day nine is missed whole. On day ten the streak is over: it starts from one, and its first prize is the first day's.
  next();
  const after=await viewOf(w,me);assert.deepEqual([after.streak.n,after.streak.today,after.streak.paid],[0,false,0]);
  const anew=await countDay(w,me);assert.equal(anew.streak,1);assert.deepEqual(anew.quests.streak.claim,{coins:5,cases:0});
  // The free case won on day seven did not go with the streak, and the longest streak is remembered.
  assert.equal(anew.quests.streak.free,1);assert.equal(record(w,me).sb,8);
  // Prizes not taken on their day wait while the streak lives and are paid together: days one, two and three.
  next();await countDay(w,me);next();
  const third=await countDay(w,me);assert.deepEqual([third.quests.streak.n,third.quests.streak.paid,third.quests.streak.claim],[3,0,{coins:30,cases:0}]);
  const together=await claim(w,me,{kind:'streak'});assert.deepEqual(did(together),{kind:'quest',claim:'streak',days:3,cases:0,coins:30});
  // A day counted and not claimed is gone with its streak: day four is counted, day five missed.
  next();const fourth=await countDay(w,me);assert.deepEqual(fourth.quests.streak.claim,{coins:20,cases:0});
  next(2);
  assert.equal((await viewOf(w,me)).streak.claim,undefined);assert.deepEqual(await claim(w,me,{kind:'streak'}),{status:409,error:QUEST_WORDS.noStreak});
  // Yesterday counted, today not yet: the streak is alive, with nothing new to take.
  await countDay(w,me);await claim(w,me,{kind:'streak'});next();
  const alive=await viewOf(w,me);assert.deepEqual([alive.streak.n,alive.streak.today,alive.streak.claim],[1,false,undefined]);
 }finally{back();}
});

test('the free opening of day seven: a case of the second price with the odds of the case of the day, once, outside the guarantee',{skip:!sqlite},async()=>{
 const w=await wall(),me='lucky',roll=crypto.getRandomValues;
 try{
  let now=NOON;at(now);await players(w,{[me]:{}});
  for(let day=1;day<=7;day++){await countDay(w,me);if(day<7){now+=DAY_MS;at(now);}}
  // Not given until the seventh day's prize is taken.
  assert.deepEqual(await get(w,me,'api/quests/open',{requestId:id(),collectionId:SECOND.id}),{status:409,error:'Бесплатного кейса за серию сейчас нет.'});
  const prize=await claim(w,me,{kind:'streak'});assert.deepEqual([prize.coins,prize.cases,prize.days],[100,1,7]);
  assert.deepEqual([prize.quests.streak.free,prize.quests.streak.cost],[1,SECOND.cost]);
  const before=row(w,me),waiting=prize.quests.waiting;
  // Only a case of the second price; the cheapest one (the case of the day) and a dearer one are refused, and the opening stays.
  for(const other of [CHEAP,cases.find(c=>c.cost===prices[2])])assert.deepEqual(await get(w,me,'api/quests/open',{requestId:id(),collectionId:other.id}),{status:409,error:`Бесплатный кейс за серию — любой кейс за ◎ ${SECOND.cost}.`});
  assert.equal((await get(w,me,'api/quests/open',{requestId:id(),collectionId:'no-such-case'})).status,400);
  assert.equal(record(w,me).t,1);
  // The odds are the case of the day's. With the roll at .985 a paid case of this price gives a legendary and this
  // one an epic: the legendary's share is eight times smaller here.
  crypto.getRandomValues=box=>{box[0]=Math.floor(.985*4294967296);return box;};
  const request=id(),drop=await get(w,me,'api/quests/open',{requestId:request,collectionId:SECOND.id});
  assert.equal(drop.status,200);assert.deepEqual(Object.keys(did(drop)).sort(),['collectionId','free','fresh','kind','sticker','streak']);
  assert.deepEqual([drop.kind,drop.collectionId,drop.free,drop.streak,drop.sticker.rarity,drop.sticker.collectionId],['drop',SECOND.id,true,true,'epic',SECOND.id]);
  // Free, used once, and nothing of the guarantee or of the case of the day has moved.
  assert.equal(drop.balance,before.balance);assert.equal(drop.inventory[drop.sticker.id],1);assert.equal(drop.quests.streak.free,0);assert.equal(drop.quests.waiting,waiting-1+1);   // the opening is used, the first epic is an achievement
  assert.deepEqual(step(drop.quests,'luck','epic'),['epic',50,1]);
  assert.equal(row(w,me).pity,before.pity);assert.equal(row(w,me).daily_day,before.daily_day);
  assert.equal((await get(w,me,'api/state')).daily.available,true);
  const repeat=await get(w,me,'api/quests/open',{requestId:request,collectionId:SECOND.id});assert.deepEqual(did(repeat),did(drop));assert.equal(repeat.inventory[drop.sticker.id],1);
  assert.deepEqual(await get(w,me,'api/quests/open',{requestId:id(),collectionId:SECOND.id}),{status:409,error:QUEST_WORDS.noFree});
  // The same roll in a paid case of the same price: a legendary, and the guarantee counts it. (Not one of the
  // account's first three paid cases, which give no legendary: worker/luck.js.)
  await get(w,me,'api/sim-grant',{coins:1000});w.db.prepare("UPDATE accounts SET pity=json_set(COALESCE(NULLIF(pity,''),'{}'),'$.paid',40),revision=revision+1 WHERE id=?").run(me);
  const paid=await get(w,me,'api/open',{requestId:id(),collectionId:SECOND.id});assert.equal(paid.sticker.rarity,'legendary');assert.notEqual(row(w,me).pity,before.pity);
  crypto.getRandomValues=roll;
  // The case of the day is taken as always, with the opening or without.
  const daily=await get(w,me,'api/daily',{requestId:id()});assert.equal(daily.kind,'drop');assert.equal(daily.collectionId,CHEAP.id);
  // Two openings waiting and five requests at once: two are opened.
  w.db.prepare('UPDATE accounts SET quests=?,revision=revision+1 WHERE id=?').run(JSON.stringify({...record(w,me),t:2}),me);
  const storm=await Promise.all(Array.from({length:5},()=>get(w,me,'api/quests/open',{requestId:id(),collectionId:SECOND.id})));
  assert.equal(storm.filter(d=>d.status===200).length,2);assert.ok(storm.filter(d=>d.status!==200).every(d=>d.status===409&&d.error===QUEST_WORDS.noFree));assert.equal(record(w,me).t,0);
  // The weights themselves: the two top rarities eight times rarer than in a paid case.
  assert.equal(RARITIES.legendary.weight/DAILY_WEIGHTS.legendary,8);assert.equal(RARITIES.mythic.weight/DAILY_WEIGHTS.mythic,8);
 }finally{crypto.getRandomValues=roll;back();}
});

test('every achievement: reached by what the account really has, paid once, 3 950 coins in all',{skip:!sqlite},async()=>{
 const w=await wall({GOOGLE_CLIENT_ID:'client.apps.example'}),me='achiever',rival='rival',roll=crypto.getRandomValues;
 try{
  at(NOON);await players(w,{[me]:{},[rival]:{}});
  const states=async key=>(await viewOf(w,me)).achievements.find(g=>g.key===key).steps.map(s=>s[2]);
  const take=async(key,of,coins)=>{const had=row(w,me).balance,d=await claim(w,me,{kind:'achievement',key,of});assert.deepEqual(did(d),{kind:'quest',claim:'achievement',key,of,cases:0,coins},`${key} ${of}: ${d.error}`);assert.equal(d.balance,had+coins);assert.equal(row(w,me).balance,had+coins);assert.equal(step(d.quests,key,of)[2],2);
   assert.deepEqual(await claim(w,me,{kind:'achievement',key,of}),{status:409,error:QUEST_WORDS.paid});};
  const early=async(key,of)=>assert.deepEqual(await claim(w,me,{kind:'achievement',key,of}),{status:409,error:'Достижение ещё не получено.'},`${key} ${of}`);
  const first=await viewOf(w,me);
  assert.deepEqual(first.achievements.map(g=>[g.key,g.n,g.steps.map(s=>s[0])]),[['collector',15,[10,50,200,1000]],['paster',0,[10,100,1000]],['fighter',0,[10,100,1000]],['luck',undefined,['epic','legendary','mythic']],['veteran',0,[24,168]],['profile',undefined,['saved','avatar']],['streak',0,[7,30]]]);
  assert.equal(first.waiting,1);

  // Коллекционер: different stickers ever obtained. The free kit is fifteen of them already.
  const more=n=>{const add=w.db.prepare('INSERT OR IGNORE INTO collected (account,sticker_id,first_at) VALUES (?,?,1)');for(const s of catalog.filter(s=>!s.caseExcluded).slice(0,n+40)){if(count(w,'collected','account=?',me)>=n)break;add.run(me,s.id);}assert.equal(count(w,'collected','account=?',me),n);};
  assert.deepEqual(await states('collector'),[1,0,0,0]);await early('collector',50);await take('collector',10,50);
  more(49);await early('collector',50);more(50);await take('collector',50,100);
  more(199);await early('collector',200);more(200);await take('collector',200,200);
  more(999);await early('collector',1000);more(1000);await take('collector',1000,500);assert.deepEqual(await states('collector'),[2,2,2,2]);

  // Наклейщик: pastes made, counted by the pastes themselves.
  hand(w,me,{[COMMON.id]:20});
  for(let i=0;i<9;i++)await paste(w,me,COMMON);
  await early('paster',10);const tenth=await paste(w,me,COMMON);assert.deepEqual(step(tenth.quests,'paster',10),[10,50,1]);assert.equal(tenth.quests.achievements.find(g=>g.key==='paster').n,10);await take('paster',10,50);
  const count_=(field,n)=>w.db.prepare('UPDATE accounts SET quests=?,revision=revision+1 WHERE id=?').run(JSON.stringify({...record(w,me),[field]:n}),me);
  count_('P',99);await early('paster',100);await paste(w,me,COMMON);await take('paster',100,100);
  count_('P',999);await early('paster',1000);await paste(w,me,COMMON);await take('paster',1000,300);

  // Боец: stickers of other players destroyed. One's own do not count.
  hand(w,me,{[COMMON.id]:20,[EPIC.id]:2});
  const own=spot();await paste(w,me,COMMON,own);const selfHit=await paste(w,me,COMMON,own);assert.equal(selfHit.destroyed,true);assert.equal(record(w,me).K,0);
  const pile=spot();for(const [dx,dy] of [[-40,-40],[40,-40],[-40,40],[40,40]])put(w,COMMON,rival,pile.x+dx,pile.y+dy);
  const four=await paste(w,me,EPIC,pile);assert.equal(four.fights.filter(f=>f.destroyed).length,4);assert.equal(record(w,me).K,4);
  for(let i=0;i<5;i++){const p=spot();put(w,COMMON,rival,p.x,p.y);await paste(w,me,COMMON,p);}
  await early('fighter',10);const p=spot();put(w,COMMON,rival,p.x,p.y);const kill=await paste(w,me,COMMON,p);assert.deepEqual(step(kill.quests,'fighter',10),[10,50,1]);await take('fighter',10,50);
  count_('K',99);await early('fighter',100);{const p=spot();put(w,COMMON,rival,p.x,p.y);await paste(w,me,COMMON,p);}await take('fighter',100,150);
  count_('K',999);await early('fighter',1000);{const p=spot();put(w,COMMON,rival,p.x,p.y);await paste(w,me,COMMON,p);}await take('fighter',1000,500);

  // Удача: the first epic, legendary and mythic out of a case. Each by itself: a legendary does not bring the epic's.
  await get(w,me,'api/sim-grant',{coins:1000});
  await early('luck','epic');await early('luck','legendary');await early('luck','mythic');
  // The rolls a paid case turns into each rarity (70 / 20 / 8 / 1.8 / 0.2 out of a hundred), and an account's first
  // paid cases have other weights (worker/luck.js; the first three give no legendary and no mythic), so the account
  // is put past them.
  w.db.prepare("UPDATE accounts SET pity=json_set(COALESCE(NULLIF(pity,''),'{}'),'$.paid',40),revision=revision+1 WHERE id=?").run(me);
  const open=async(at,rarity)=>{crypto.getRandomValues=box=>{box[0]=Math.floor(at*4294967296);return box;};const d=await get(w,me,'api/open',{requestId:id(),collectionId:CHEAP.id});crypto.getRandomValues=roll;assert.equal(d.sticker.rarity,rarity,d.error);return d;};
  const leg=await open(.985,'legendary');assert.deepEqual(leg.quests.achievements.find(g=>g.key==='luck').steps.map(s=>s[2]),[0,1,0]);
  await early('luck','epic');await take('luck','legendary',200);
  await open(.4,'common');await early('luck','epic');
  await open(.95,'epic');await take('luck','epic',50);
  await open(.9995,'mythic');await take('luck','mythic',500);assert.deepEqual(await states('luck'),[2,2,2]);

  // Долгожитель: one of the account's stickers has stood alive for a day, for seven. While it stands, by its age.
  w.db.prepare('DELETE FROM placements WHERE owner=?').run(me);
  const old=spot(),young=spot();put(w,COMMON,me,young.x,young.y,{age:3600000});const elder=put(w,RARE,me,old.x,old.y,{age:DAY_MS-60000});
  assert.deepEqual(await states('veteran'),[0,0]);await early('veteran',24);
  at(NOON+60000);assert.deepEqual(await states('veteran'),[1,0]);assert.equal((await viewOf(w,me)).achievements.find(g=>g.key==='veteran').n,24);await take('veteran',24,100);
  // A destroyed sticker does not stand: its age is nothing. But what it had stood when it fell is written down by the paste that destroyed it.
  at(NOON+3*DAY_MS+60000);assert.equal((await viewOf(w,me)).achievements.find(g=>g.key==='veteran').n,96);
  hand(w,rival,{[EPIC.id]:1});const fell=await paste(w,rival,EPIC,old);assert.equal(fell.kind,'conquer');assert.equal(w.db.prepare('SELECT hp FROM placements WHERE id=?').get(elder)?.hp??0,0);
  assert.equal(row(w,me).quest_stood,4*DAY_MS);assert.equal(row(w,rival).quest_stood,0);
  // Four days stay four days: the young one, still standing, is only at 73 hours.
  at(NOON+3*DAY_MS+7200000);assert.equal((await viewOf(w,me)).achievements.find(g=>g.key==='veteran').n,96);
  await early('veteran',168);
  // Seven days: the one that still stands gets there by itself.
  at(NOON+7*DAY_MS-3600000-1000);await early('veteran',168);at(NOON+7*DAY_MS-3600000);await take('veteran',168,300);
  // A sticker destroyed before it had stood a day writes nothing: the paste carries no statement for it.
  const writes=()=>w.batches.flat().filter(sql=>/quest_stood/.test(sql)).length,had=writes();
  const quick=spot();put(w,COMMON,me,quick.x,quick.y,{age:DAY_MS-1000});hand(w,rival,{[COMMON.id]:1});assert.equal((await paste(w,rival,COMMON,quick)).destroyed,true);assert.equal(writes(),had);assert.equal(had,1);
  // A sticker spent in its fight writes the stand of what it destroyed as well: the rival's common, two days old.
  const stale=spot();put(w,COMMON,rival,stale.x,stale.y,{age:2*DAY_MS});hand(w,me,{[COMMON.id]:1});
  const spent=await paste(w,me,COMMON,stale);assert.deepEqual([spent.kind,spent.destroyed],['attack',true]);assert.equal(row(w,rival).quest_stood,2*DAY_MS);assert.equal(writes(),had+1);
  // The number only grows: a younger one destroyed later leaves it as it is.
  const younger=spot();put(w,COMMON,rival,younger.x,younger.y,{age:DAY_MS+5000});hand(w,me,{[COMMON.id]:1});await paste(w,me,COMMON,younger);assert.equal(row(w,rival).quest_stood,2*DAY_MS);

  // Профиль: progress saved with Google, an avatar of one's own bought.
  await early('profile','saved');await early('profile','avatar');
  w.db.prepare("INSERT INTO identities (provider,subject,account,linked_at) VALUES ('google','sub-9',?,?)").run(me,Date.now());await take('profile','saved',100);
  await get(w,me,'api/sim-grant',{coins:AVATAR_PRICE});
  const picture=Buffer.from(Uint8Array.from({length:32*32*3},(_,i)=>i&255)).toString('base64'),set=await get(w,me,'api/avatar',{requestId:id(),pixels:picture});
  assert.equal(set.paid,AVATAR_PRICE);assert.deepEqual(step(set.quests,'profile','avatar'),['avatar',100,1]);await take('profile','avatar',100);
  // Back to the cat: the avatar is bought all the same.
  await get(w,me,'api/avatar',{requestId:id(),reset:true});assert.deepEqual(await states('profile'),[2,2]);

  // Серия: the longest streak of days the account has had.
  await early('streak',7);
  let now=NOON+8*DAY_MS;for(let day=1;day<=7;day++){at(now);await countDay(w,me);now+=DAY_MS;}
  await take('streak',7,100);await early('streak',30);
  count_('sb',30);await take('streak',30,500);

  // Every step is paid, each once: 3 950 coins, and the record says so.
  const end=await viewOf(w,me);assert.ok(end.achievements.every(g=>g.steps.every(s=>s[2]===2)));
  assert.equal(record(w,me).e,3950+7*10);assert.deepEqual(record(w,me).a,{collector:15,paster:7,fighter:7,luck:7,veteran:3,profile:3,streak:3});
 }finally{crypto.getRandomValues=roll;back();}
});

test('what an account had before this was built counts: its collection, its rare drops, its old sticker, its saved progress, its avatar',{skip:!sqlite},async()=>{
 const w=await wall({GOOGLE_CLIENT_ID:'client.apps.example'}),me='veteran';
 try{
  at(NOON);await players(w,{[me]:{[COMMON.id]:2}});
  // An account as the game left it before the migration: no record at all.
  assert.equal(row(w,me).quests,'');
  for(const s of [EPIC,MYTHIC])w.db.prepare('INSERT INTO collected (account,sticker_id,first_at) VALUES (?,?,1)').run(me,s.id);
  put(w,RARE,me,3000,3000,{age:30*3600000});
  w.db.prepare("INSERT INTO identities (provider,subject,account,linked_at) VALUES ('google','sub-2',?,1)").run(me);w.db.prepare('UPDATE accounts SET avatar_made=1 WHERE id=?').run(me);
  const seen=await viewOf(w,me);
  assert.deepEqual(seen.achievements.map(g=>[g.key,g.steps.map(s=>s[2])]),[['collector',[1,0,0,0]],['paster',[0,0,0]],['fighter',[0,0,0]],['luck',[1,0,1]],['veteran',[1,0]],['profile',[1,1]],['streak',[0,0]]]);
  assert.equal(seen.waiting,6);assert.equal(luckOf([EPIC.id,COMMON.id,MYTHIC.id,'no-such-sticker'],k=>catalog.find(s=>s.id===k)?.rarity),5);
  // The first action that counts begins the record with what the collection said of luck; the views agree before and after.
  const first=await paste(w,me,COMMON);assert.deepEqual(first.quests.achievements.find(g=>g.key==='luck').steps.map(s=>s[2]),[1,0,1]);
  assert.deepEqual([record(w,me).v,record(w,me).l],[1,5]);
  // An action that counts nothing (a shield extended) answers with the same view too, record begun or not.
  const calm=await wall({GOOGLE_CLIENT_ID:'client.apps.example',DISABLE_SHIELDS:undefined}),holder='holder';await players(calm,{[holder]:{[RARE.id]:1}});await get(calm,holder,'api/sim-grant',{coins:5000});
  calm.db.prepare('INSERT INTO collected (account,sticker_id,first_at) VALUES (?,?,1)').run(holder,LEGENDARY.id);
  const stuck=await paste(calm,holder,RARE);calm.db.prepare("UPDATE accounts SET quests='',revision=revision+1 WHERE id=?").run(holder);
  const longer=await get(calm,holder,'api/extend',{requestId:id(),placementId:stuck.placement.id});assert.equal(longer.kind,'extend');
  assert.deepEqual(longer.quests,await viewOf(calm,holder));assert.deepEqual(step(longer.quests,'luck','legendary'),['legendary',200,1]);assert.equal(row(calm,holder).quests,'');
  for(const [key,of,coins] of [['luck','epic',50],['luck','mythic',500],['veteran',24,100],['profile','saved',100],['profile','avatar',100],['collector',10,50]])assert.equal((await claim(w,me,{kind:'achievement',key,of})).coins,coins,key+' '+of);
  assert.deepEqual(await claim(w,me,{kind:'achievement',key:'luck',of:'legendary'}),{status:409,error:QUEST_WORDS.notYet});
 }finally{back();}
});

test('a server without sign-in offers no «сохрани прогресс»: the step is not shown and cannot be claimed',{skip:!sqlite},async()=>{
 const w=await wall(),me='local';
 try{
  at(NOON);await players(w,{[me]:{}});
  w.db.prepare("INSERT INTO identities (provider,subject,account,linked_at) VALUES ('google','sub-3',?,1)").run(me);
  const seen=await viewOf(w,me);assert.deepEqual(seen.achievements.find(g=>g.key==='profile').steps,[['avatar',100,0]]);assert.ok(seen.tasks.every(t=>!('needsSignIn' in t)));
  assert.deepEqual(await claim(w,me,{kind:'achievement',key:'profile',of:'saved'}),{status:409,error:QUEST_WORDS.notYet});
  // The view is small: it travels with every state and every answer of an action.
  assert.ok(JSON.stringify(seen).length<1100,`${JSON.stringify(seen).length} characters`);
 }finally{back();}
});

test('a database that has not had the migration yet: the game goes on as before, and the tasks are simply not there',{skip:!sqlite},async()=>{
 const w=await wall({},'0017'),me='early',rival='rival';
 try{
  at(dayWith(['paste','free','daily']));
  assert.ok(!w.db.prepare('PRAGMA table_info(accounts)').all().some(c=>/quest/.test(c.name)));
  await players(w,{[me]:{[COMMON.id]:8,[RARE.id]:1},[rival]:{}});
  const state=await get(w,me,'api/state');assert.equal(state.status,200);assert.ok(!('quests' in state));assert.equal(state.daily.available,true);
  // Everything a player does still works and answers as it did, without a word about tasks.
  const lines=await logged(async()=>{
   const placed=await paste(w,me,COMMON);assert.equal(placed.kind,'place');assert.ok(!('quests' in placed));
   const p=spot();put(w,COMMON,rival,p.x,p.y,{age:3*DAY_MS});const won=await paste(w,me,RARE,p);assert.equal(won.kind,'conquer');assert.equal(won.bounty,BOUNTY_PER_KILL);assert.ok(!('quests' in won));
   for(const [route,body,kind] of [['api/charge',{},'charge'],['api/daily',{},'drop'],['api/open',{collectionId:CHEAP.id},'drop']]){const d=await get(w,me,route,{requestId:id(),...body});assert.equal(d.kind,kind,d.error);assert.ok(!('quests' in d));}
  });
  assert.deepEqual(lines,[]);
  // Claiming is answered with a plain «not yet», and so is the streak's free case; nothing is taken or given.
  const balance=row(w,me).balance,stored=count(w,'actions');
  const said=await logged(async()=>{
   for(const [route,body] of [['api/quests/claim',{kind:'task',key:'free'}],['api/quests/claim',{kind:'streak'}],['api/quests/claim',{kind:'achievement',key:'collector',of:10}],['api/quests/open',{collectionId:SECOND.id}]])assert.deepEqual(await get(w,me,route,{requestId:id(),...body}),{status:503,error:'Задания ещё не включены. Попробуй позже.'});
  });
  assert.ok(said.length>=1&&said.every(l=>/StickerWall API \/api\/quests\/(claim|open)/.test(l)),'The owner\'s log says that the migration is missing: '+said.join('|'));
  assert.equal(row(w,me).balance,balance);assert.equal(count(w,'actions'),stored);
  // The migration arrives while the game runs: from the next request on everything is there, counted from that moment.
  w.db.exec(migrations.find(([f])=>f===MIGRATION)[1]);
  const after=await viewOf(w,me);assert.deepEqual(after.tasks.map(t=>[t.key,t.n]),[['paste',0],['free',0],['daily',1]]);assert.equal(after.achievements.find(g=>g.key==='paster').n,0);
  for(let i=0;i<5;i++)await paste(w,me,COMMON);
  assert.equal((await claim(w,me,{kind:'task',key:'daily'})).coins,10);assert.equal((await claim(w,me,{kind:'task',key:'paste'})).coins,10);
 }finally{back();}
});

test('a diligent free player in thirty days: 1 500 coins for tasks, 415 and four free cases for the streak; two accounts feeding each other get no more',{skip:!sqlite},async()=>{
 const w=await wall(),me='month',twin='twin';
 try{
  let now=NOON;at(now);await players(w,{[me]:{},[twin]:{}});
  const start=row(w,me).balance,total={tasks:0,streak:0,cases:0,bounty:0,most:0};
  for(let day=1;day<=30;day++,now+=DAY_MS){
   at(now);const today=tasksOf(funnelDay(now)),before=row(w,me).balance;let bounty=0;
   // The second account pastes whatever the first needs to destroy and to beat; the first does today's three tasks and
   // more than they ask for, takes every prize, and goes on fighting to the day's limit of the old reward.
   // (A sticker of the first that has stood since two hours ago, a third kind pasted, and a rare of the second
   // destroyed: what the newer tasks ask for.)
   hand(w,me,{[COMMON.id]:30,[RARE.id]:3,[EPIC.id]:1});
   const early=spot();put(w,COMMON,me,early.x,early.y,{age:2*HOUR_MS});
   for(let i=0;i<5;i++)await paste(w,me,COMMON);
   for(let i=0;i<7;i++){const p=spot();put(w,COMMON,twin,p.x,p.y);const d=await paste(w,me,i<2?RARE:COMMON,p);bounty+=d.bounty||0;}
   const dear=spot();put(w,RARE,twin,dear.x,dear.y);const rich=await paste(w,me,EPIC,dear);assert.equal(rich.kind,'conquer');bounty+=rich.bounty||0;
   await get(w,me,'api/charge',{requestId:id()});await get(w,me,'api/daily',{requestId:id()});
   for(const key of Object.keys(TASKS)){const d=await claim(w,me,{kind:'task',key});assert.equal(d.status,today.includes(key)?200:409,`${key} on day ${day}`);if(d.status===200)total.tasks+=d.coins;}
   const prize=await claim(w,me,{kind:'streak'});assert.equal(prize.status,200);total.streak+=prize.coins;total.cases+=prize.cases;total.bounty+=bounty;
   assert.equal(bounty,BOUNTY_DAILY_CAP);
   total.most=Math.max(total.most,row(w,me).balance-before-bounty);
   spots=0;w.db.prepare('DELETE FROM placements').run();
  }
  assert.deepEqual(total,{tasks:1500,streak:415,cases:4,bounty:1500,most:75});
  assert.equal(row(w,me).balance,start+1500+415+1500);assert.equal(record(w,me).e,1915);assert.equal(record(w,me).t,4);
  // The envelope the owner approved: 50 a day for tasks, 100 and one case a week for the streak, about 1 900 a month.
  assert.ok(total.tasks<=30*50);assert.ok(total.streak<=Math.ceil(30/7)*100);assert.ok(total.tasks+total.streak<=1950);
  // On top of it, once in a lifetime, the achievements such a month reaches.
  // (What the cases of the day and the free stickers happened to bring decides the collection's and luck's steps.)
  const view=await viewOf(w,me),reached=view.achievements.flatMap(g=>g.steps.filter(s=>s[2]===1).map(s=>[g.key,s[0],s[1]])),sure=reached.filter(([key])=>!['collector','luck'].includes(key));
  assert.deepEqual(sure,[['paster',10,50],['paster',100,100],['fighter',10,50],['fighter',100,150],['streak',7,100],['streak',30,500]]);
  assert.ok(reached.some(([key,of])=>key==='collector'&&of===50));
  assert.equal(view.waiting,reached.length+4);
  // The owner's tools read the same record: the streak the player is on and the coins this layer has paid.
  assert.deepEqual(questTotals(row(w,me).quests,now-DAY_MS),{streak:30,coins:1915});assert.deepEqual(questTotals(row(w,me).quests,now+DAY_MS),{streak:0,coins:1915});assert.deepEqual(questTotals('',now),{streak:0,coins:0});assert.deepEqual(questTotals('not json',now),{streak:0,coins:0});
 }finally{back();}
});

test('the owner\'s tools show, in a player\'s card, the streak the player is on and the coins this layer has paid',{skip:!sqlite},async()=>{
 const w=await wall(),me='carded',idle='idle';
 try{
  let now=NOON;at(now);await players(w,{[me]:{},[idle]:{}});
  for(let day=1;day<=3;day++,now+=DAY_MS){at(now);await countDay(w,me);await claim(w,me,{kind:'streak'});}
  await claim(w,me,{kind:'achievement',key:'collector',of:10});
  // The tools read the record with their own clock, the real one: the days are moved to end yesterday.
  back();
  const days=[2,1,0].map(n=>funnelDay(Date.now()-(n+1)*DAY_MS)),q=record(w,me);assert.deepEqual([q.s,q.sp,q.e],[3,3,3*10+30+50]);
  w.db.prepare('UPDATE accounts SET quests=? WHERE id=?').run(JSON.stringify({...q,sd:days[2]}),me);
  const signed=await call(w,'/login',{body:{key:KEY}});assert.equal(signed.status,200);const cookie=signed.headers.get('Set-Cookie').split(';')[0];
  const found=async name=>(await (await call(w,'/api/players?q='+name,{cookie})).json()).players[0];
  const card=await found(me);assert.deepEqual([card.id,card.streak,card.questCoins],[me,3,110]);
  assert.deepEqual([(await found(idle)).streak,(await found(idle)).questCoins],[0,0]);
  // A streak whose last day is two days back is over: the card says none, the coins stay.
  w.db.prepare('UPDATE accounts SET quests=? WHERE id=?').run(JSON.stringify({...q,sd:days[1]}),me);
  const later=await found(me);assert.deepEqual([later.streak,later.questCoins],[0,110]);
  const page=await readFile('admin/page.js','utf8');
  assert.ok(page.includes("el('p',{class:'meta',text:'Серия дней: '+num(a.streak)+' · монет за задания, серию и достижения: '+num(a.questCoins)}),"));
 }finally{back();}
});

test('the mark by a nick: the lists of leaders give the number of achievements a player has taken, and nothing for a player with none',{skip:!sqlite},async()=>{
 const w=await wall(),ace='ace',plain='plain';
 try{
  at(NOON);await players(w,{[ace]:{[COMMON.id]:3},[plain]:{[COMMON.id]:1}});
  await paste(w,ace,COMMON);await paste(w,plain,COMMON);
  const before=await get(w,'viewer','api/leaders',{});
  for(const list of [before.leaders,before.today.pasters])assert.ok(list.length===2&&list.every(l=>!('badge' in l)));
  // One achievement taken: the number is one, in the list of the day and in the list of the longest standing.
  assert.equal((await claim(w,ace,{kind:'achievement',key:'collector',of:10})).coins,50);
  const after=await get(w,'viewer','api/leaders',{}),mine=l=>l.nick===row(w,ace).nick;
  assert.equal(after.today.pasters.find(mine).badge,1);assert.equal(after.leaders.find(mine).badge,1);
  assert.ok(!('badge' in after.today.pasters.find(l=>!mine(l))));assert.ok(!('badge' in after.leaders.find(l=>!mine(l))));
  // The number is the steps taken, whatever the group: read off the record, and never more than there are.
  assert.equal(questBadge(row(w,ace).quests),1);assert.equal(questBadge(JSON.stringify({a:{collector:15,luck:5,streak:1}})),7);
  for(const empty of ['','{}','not json','{"a":7}','{"a":{"x":"y"}}','[]'])assert.equal(questBadge(empty),0,empty);
  // A database without the migration lists everybody without the mark.
  const old=await wall({},'0017');await players(old,{[ace]:{[COMMON.id]:1}});await paste(old,ace,COMMON);
  const lists=await get(old,'viewer','api/leaders',{});assert.equal(lists.status,200);assert.deepEqual(Object.keys(lists.today.pasters[0]).sort(),['club','n','nick']);assert.ok(!('badge' in lists.leaders[0]));
 }finally{back();}
});
