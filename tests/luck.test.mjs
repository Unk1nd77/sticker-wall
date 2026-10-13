import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import worker from '../worker/index.js';
import {RARITIES,DAILY_WEIGHTS,GUARANTEE,BAR_WORDS,guaranteeBar,weightedPick} from '../public/rules.js';
import {LEGENDARY_LADDER,BOOST_CASES,LEGENDARY_EARLY,legendaryWithin,paidWeights,luckRecord,runOf,barOf} from '../worker/luck.js';

// Luck that fades (the owner's decision of 12 October 2026): the first legendaries of a case price are guaranteed
// sooner, an account's first paid cases give more rare and epic stickers, and all a player is shown is one bar.
// The real code and SQL of the game's server on one SQLite with every migration applied, in D1's shape: each call
// yields, so requests interleave between statements, and a batch is one transaction (as in quests.test.mjs).
// calm: no waiting between statements, for a walk of hundreds of openings one after another.
const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
const migrations=await Promise.all((await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort().map(async f=>(await readFile('drizzle/'+f,'utf8')).replaceAll('--> statement-breakpoint','')));
async function wall({calm=false}={}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const sql of migrations)db.exec(sql);
 const pause=calm?async()=>{}:()=>new Promise(r=>setTimeout(r,Math.random()*2));
 const one=(sql,args)=>/^\s*SELECT|RETURNING/i.test(sql)?{results:db.prepare(sql).all(...args),meta:{}}:{results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}};
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){await pause();return db.prepare(sql).get(...args)??null;},async all(){await pause();return {results:db.prepare(sql).all(...args)};},async run(){await pause();return one(sql,args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){await pause();db.exec('BEGIN');try{const out=list.map(s=>one(s.sql,s.args));db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 return {db,ctx:{waitUntil(){}},env:{LOCAL_PREVIEW:'true',SIM_GRANT:'true',DISABLE_SHIELDS:'true',ASSETS:{fetch:asset},DB}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const id=()=>crypto.randomUUID();
// The game as a local preview player. The limiter's count is started anew before each request, as it is for a person.
const ask=(w,player,route,body)=>{w.db.prepare('DELETE FROM rate_limits WHERE owner=?').run(player);return worker.fetch(new Request('http://127.0.0.1/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),w.env,w.ctx);};
const get=async(w,player,route,body)=>{const r=await ask(w,player,route,body);return {status:r.status,...await r.json()};};
const row=(w,player)=>w.db.prepare('SELECT * FROM accounts WHERE id=?').get(player);
const record=(w,player)=>JSON.parse(row(w,player).pity);
const cases=JSON.parse(await readFile('public/collections.json','utf8')).sort((a,b)=>a.cost-b.cost),prices=[...new Set(cases.map(c=>c.cost))];
const CHEAP=cases[0],SECOND=cases.find(c=>c.cost===prices[1]),THIRD=cases.find(c=>c.cost===prices[2]);
// A player with coins for any number of cases and the record a test hands it (nothing: a newcomer's).
async function player(w,me,pity){await get(w,me,'api/state');w.db.prepare('UPDATE accounts SET balance=10000000,revision=revision+1 WHERE id=?').run(me);if(pity)set(w,me,pity);}
const set=(w,me,pity)=>w.db.prepare('UPDATE accounts SET pity=?,revision=revision+1 WHERE id=?').run(JSON.stringify(pity),me);
const open=(w,me,c=CHEAP,requestId=id())=>get(w,me,'api/open',{requestId,collectionId:c.id});
// The roll every draw of an opening gets: .1 is a common sticker at every case of an account (commons have 48 parts of
// a hundred at the least), .985 a legendary at every case (its part only ever grows downwards from .998) and .9995
// a mythic at every case (its part never moves).
const real=crypto.getRandomValues,rolls=at=>{crypto.getRandomValues=box=>{box[0]=Math.floor(at*4294967296);return box;};},fair=()=>{crypto.getRandomValues=real;};
const COMMON=.1,LEGENDARY=.985,MYTHIC=.9995;
const USUAL={common:70,rare:20,epic:8,legendary:1.8,mythic:.2};
// What the answer of an action says the action itself did: without the account's part.
const did=({status,balance,inventory,quests,...rest})=>rest;

test('the numbers are the ones the owner named: 20, 40, 80, then 150; rare and epic 35/17 with no legendary and no mythic in the first three cases, 30/14 and a legendary 7.8 from the fourth, a straight fall, the usual from the 41st',()=>{
 assert.deepEqual(LEGENDARY_LADDER,[20,40,80]);assert.deepEqual(GUARANTEE,{legendary:150,mythic:1000});
 assert.deepEqual([0,1,2,3,4,50].map(legendaryWithin),[20,40,80,150,150,150]);assert.equal(legendaryWithin(undefined),20);
 assert.deepEqual(Object.fromEntries(Object.entries(RARITIES).map(([r,m])=>[r,m.weight])),USUAL);
 // The weights of an account's paid case by its number, exact: no sum of fractions in them.
 const first={common:48,rare:35,epic:17,legendary:0,mythic:0},early={common:48,rare:30,epic:14,legendary:7.8,mythic:.2};
 assert.deepEqual(paidWeights(1),first);assert.deepEqual(paidWeights(3),first);
 assert.deepEqual(paidWeights(4),early);assert.deepEqual(paidWeights(20),early);
 assert.deepEqual(paidWeights(21),{common:49.1,rare:29.5,epic:13.7,legendary:7.5,mythic:.2});
 assert.deepEqual(paidWeights(30),{common:59,rare:25,epic:11,legendary:4.8,mythic:.2});
 assert.deepEqual(paidWeights(40),USUAL);assert.deepEqual(paidWeights(41),USUAL);assert.deepEqual(paidWeights(1000),USUAL);
 assert.equal(BOOST_CASES,40);assert.equal(LEGENDARY_EARLY,78);
 // At every case the five make a hundred and commons take up the difference. The first three cases (the ones a new
 // account's coins buy) give no legendary and no mythic; after them a mythic weighs what it always did and a
 // legendary is 7.8 from the fourth to the
 // twentieth, and from the 21st to the 40th loses three tenths a case, as the epic does; the rare loses half a part.
 const tenths=w=>Object.fromEntries(Object.entries(w).map(([r,v])=>{const t=Math.round(v*10);assert.equal(t/10,v,`${r}: ${v} is a whole number of tenths`);return [r,t];}));
 for(let n=1;n<=60;n++){
  const w=paidWeights(n),t=tenths(w);
  assert.deepEqual(Object.keys(w),Object.keys(RARITIES));assert.equal(w.legendary,n<=3?0:n>=40?1.8:n<=20?7.8:(78-3*(n-20))/10);assert.equal(w.mythic,n<=3?0:.2);
  assert.equal(t.common+t.rare+t.epic+t.legendary+t.mythic,1000,`case ${n}`);
  assert.ok(w.rare>=20&&w.rare<=35&&w.epic>=8&&w.epic<=(n<=3?17:15)&&w.common>=48&&w.common<=70);
  if(n>4){const before=tenths(paidWeights(n-1));assert.ok(t.rare<=before.rare&&t.epic<=before.epic&&t.legendary<=before.legendary&&t.common>=before.common,`from the fourth case the luck only fades, case ${n}`);
   if(n>20&&n<=40)assert.deepEqual([before.rare-t.rare,before.epic-t.epic,before.legendary-t.legendary,t.common-before.common],[5,3,3,11],`case ${n}`);}
 }
 // The same rolls: a mythic is the same slice of the roll at every case; a legendary's slice ends where it always did
 // and begins lower while the luck lasts (at .92 from the fourth case to the twentieth, at .95 on the 30th).
 const pool=Object.keys(RARITIES).map(rarity=>({rarity}));
 for(const n of [1,3,4,20,21,30,40,41,500]){
  const pick=at=>weightedPick(pool,()=>at,paidWeights(n)).rarity,lucky=n>3&&n<40;
  // The first three cases: every roll that would be a legendary or a mythic is an epic.
  if(n<=3){assert.deepEqual([pick(.9799),pick(.9801),pick(.9979),pick(.9981),pick(.99999),pick(LEGENDARY),pick(MYTHIC)],Array(7).fill('epic'),`case ${n}`);assert.equal(pick(COMMON),'common');continue;}
  assert.deepEqual([pick(.9799),pick(.9801),pick(.9979),pick(.9981),pick(.99999)],[lucky?'legendary':'epic','legendary','legendary','mythic','mythic'],`case ${n}`);
  assert.equal(pick(.93),n<=21?'legendary':'epic',`case ${n}`);if(n<=20)assert.equal(pick(.9199),'epic',`case ${n}`);
  assert.equal(pick(COMMON),'common');assert.equal(pick(LEGENDARY),'legendary');assert.equal(pick(MYTHIC),'mythic');
 }
 // A newcomer's rolls: what was a common is a rare, what was a rare an epic.
 assert.deepEqual([.5,.85].map(at=>weightedPick(pool,()=>at,paidWeights(1)).rarity),['rare','epic']);assert.deepEqual([.5,.85].map(at=>weightedPick(pool,()=>at,paidWeights(41)).rarity),['common','rare']);
 // The record: by price [since a legendary, since a mythic, legendaries got], and the account's paid cases. One
 // written before this day has two numbers a price and no count: the first step, and cases counted from nothing.
 assert.deepEqual(luckRecord('{"149":[5,7,2],"249":[1,1,0],"paid":9}'),{paid:9,runs:{149:[5,7,2],249:[1,1,0]}});
 assert.deepEqual(luckRecord('{"149":[100,400]}'),{paid:0,runs:{149:[100,400]}});assert.deepEqual(runOf({149:[100,400]},149),[100,400,0]);assert.deepEqual(barOf({149:[100,400]},149),{opened:100,needed:20});
 for(const broken of ['','{}','not json','null','[]','{"paid":-3}','{"paid":"7"}','{"paid":1.5}'])assert.deepEqual(luckRecord(broken).paid,0,broken);
 assert.deepEqual(runOf({},149),[0,0,0]);assert.deepEqual(runOf({149:'x'},149),[0,0,0]);assert.deepEqual(runOf({149:[-1,null,2.5]},149),[0,0,0]);
 assert.deepEqual([0,1,2,3,9].map(got=>barOf({149:[4,4,got]},149)),[20,40,80,150,150].map(needed=>({opened:4,needed})));
});

test('the ladder of one price: a legendary for certain on the 20th paid case, 40 cases after it, 80 after that, then every 150th',{skip:!sqlite},async()=>{
 const w=await wall({calm:true}),me='ladder';
 try{
  await player(w,me);rolls(COMMON);
  // A newcomer's state: every price has its bar, empty, on the first step. Nothing else is said of the guarantee.
  const fresh=await get(w,me,'api/state');
  assert.deepEqual(fresh.guarantee,Object.fromEntries(prices.map(cost=>[cost,{opened:0,needed:20}])));assert.equal(prices.length,5);
  let n=0,paidFor=0;
  for(const [step,needed] of [20,40,80,150,150].entries()){
   let last=-1;
   for(let k=1;k<=needed;k++){
    const d=await open(w,me);n++;paidFor+=CHEAP.cost;
    assert.equal(d.status,200,d.error);
    // Every case but the last of the run is the roll's (a common here); the last is a legendary whatever the roll.
    assert.equal(d.sticker.rarity,k<needed?'common':'legendary',`step ${step}, case ${k}`);assert.equal(d.guaranteed,k===needed);
    // What the answer says for the bar: the cases since the last legendary, and the length of the run now on.
    const next=[20,40,80,150,150,150][step+1];
    assert.deepEqual(d.guarantee,k<needed?{cost:CHEAP.cost,opened:k,needed}:{cost:CHEAP.cost,opened:0,needed:next});
    // The bar only grows within a run, is full exactly when the next case is the certain one, and starts again after it.
    const bar=guaranteeBar(d.guarantee);
    if(k<needed){assert.ok(bar.fill>last);last=bar.fill;assert.equal(bar.fill===1,k===needed-1);assert.equal(bar.left,needed-k);}else assert.deepEqual([bar.fill,bar.left],[0,next]);
    // The weights are those of the account's paid case of this number, and of this opening alone.
    assert.deepEqual(d.weights,paidWeights(n),`case ${n}`);
   }
   assert.deepEqual(record(w,me),{[CHEAP.cost]:[0,n,step+1],paid:n});
   // The state says the same as the last answer, for this price; the other prices have not moved.
   const state=await get(w,me,'api/state');
   assert.deepEqual(state.guarantee,{...fresh.guarantee,[CHEAP.cost]:{opened:0,needed:[20,40,80,150,150,150][step+1]}});
  }
  assert.equal(n,440);assert.equal(row(w,me).balance,10000000-paidFor);
 }finally{fair();}
});

test('each price has its own ladder, a legendary by luck moves it like a guaranteed one, and an account of before starts on the first step',{skip:!sqlite},async()=>{
 const w=await wall({calm:true}),me='two-prices',old='old-account';
 try{
  await player(w,me);
  // Five commons of the cheapest price, then a legendary by luck: the run of 20 is over at its sixth case.
  rolls(COMMON);for(let k=1;k<=5;k++)assert.deepEqual((await open(w,me)).guarantee,{cost:CHEAP.cost,opened:k,needed:20});
  rolls(LEGENDARY);const lucky=await open(w,me);
  assert.equal(lucky.sticker.rarity,'legendary');assert.equal(lucky.guaranteed,false);assert.deepEqual(lucky.guarantee,{cost:CHEAP.cost,opened:0,needed:40});
  assert.deepEqual(record(w,me),{[CHEAP.cost]:[0,6,1],paid:6});
  // Another price knows nothing of it: its own first step, its own count; and the cheapest price keeps its place.
  rolls(COMMON);
  for(let k=1;k<=19;k++){const d=await open(w,me,SECOND);assert.equal(d.sticker.rarity,'common');assert.deepEqual(d.guarantee,{cost:SECOND.cost,opened:k,needed:20});}
  assert.deepEqual((await get(w,me,'api/state')).guarantee,{...Object.fromEntries(prices.map(cost=>[cost,{opened:0,needed:20}])),[CHEAP.cost]:{opened:0,needed:40},[SECOND.cost]:{opened:19,needed:20}});
  // Another case of the same price is the same ladder: the 20th case of the price is the certain one, whichever case it is.
  const other=cases.find(c=>c.cost===SECOND.cost&&c.id!==SECOND.id),sure=await open(w,me,other);
  assert.equal(sure.sticker.rarity,'legendary');assert.equal(sure.sticker.collectionId,other.id);assert.equal(sure.guaranteed,true);assert.deepEqual(sure.guarantee,{cost:SECOND.cost,opened:0,needed:40});
  // The cheapest price, on its second step: 39 more commons, and the 40th after the lucky one is certain.
  for(let k=1;k<=39;k++)assert.equal((await open(w,me)).sticker.rarity,'common');
  const second=await open(w,me);assert.equal(second.sticker.rarity,'legendary');assert.equal(second.guaranteed,true);assert.deepEqual(second.guarantee,{cost:CHEAP.cost,opened:0,needed:80});
  // The paid cases of the account are counted over every price together: 6 + 20 + 40, and the luck faded on the way.
  assert.deepEqual(record(w,me),{[CHEAP.cost]:[0,46,2],[SECOND.cost]:[0,20,1],paid:66});assert.deepEqual(second.weights,USUAL);
  // Two legendaries by luck in a row climb two steps; a third price starts from the first whatever the others did.
  rolls(LEGENDARY);await open(w,me);assert.deepEqual((await open(w,me)).guarantee,{cost:CHEAP.cost,opened:0,needed:150});
  rolls(COMMON);assert.deepEqual((await open(w,me,THIRD)).guarantee,{cost:THIRD.cost,opened:1,needed:20});
  // An account from before this day: counts of the old kind, no steps, no count of cases. It is on the first step
  // (its next case is certain if it had gone 19 or more without a legendary) and its luck starts as a newcomer's.
  await player(w,old,{[CHEAP.cost]:[100,400],[SECOND.cost]:[3,3]});
  assert.deepEqual((await get(w,old,'api/state')).guarantee,{...Object.fromEntries(prices.map(cost=>[cost,{opened:0,needed:20}])),[CHEAP.cost]:{opened:100,needed:20},[SECOND.cost]:{opened:3,needed:20}});
  assert.deepEqual([guaranteeBar({opened:100,needed:20}).fill,guaranteeBar({opened:100,needed:20}).hint],[1,BAR_WORDS.next]);
  const due=await open(w,old);assert.equal(due.sticker.rarity,'legendary');assert.equal(due.guaranteed,true);assert.deepEqual(due.weights,paidWeights(1));
  assert.deepEqual(record(w,old),{[CHEAP.cost]:[0,401,1],[SECOND.cost]:[3,3],paid:1});
  assert.deepEqual((await open(w,old,SECOND)).guarantee,{cost:SECOND.cost,opened:4,needed:20});assert.deepEqual(record(w,old)[SECOND.cost],[4,4,0]);
 }finally{fair();}
});

test('the mythic guarantee is as it was and says nothing; a mythic on the very case a legendary was due puts the legendary on the next one',{skip:!sqlite},async()=>{
 const w=await wall({calm:true}),me='coincidence';
 try{
  await player(w,me);rolls(COMMON);
  // The 1 000th case of a price without a mythic gives one; the count of the legendary goes on.
  set(w,me,{[CHEAP.cost]:[3,GUARANTEE.mythic-1,0],paid:999});
  const myth=await open(w,me);assert.equal(myth.sticker.rarity,'mythic');assert.equal(myth.guaranteed,true);
  assert.deepEqual(myth.guarantee,{cost:CHEAP.cost,opened:4,needed:20});assert.deepEqual(Object.keys(myth.guarantee),['cost','opened','needed']);
  assert.deepEqual(record(w,me),{[CHEAP.cost]:[4,0,0],paid:1000});
  // One short of it gives none, and a mythic by luck starts its count again without touching the ladder.
  set(w,me,{[CHEAP.cost]:[3,GUARANTEE.mythic-2,1],paid:50});assert.equal((await open(w,me)).sticker.rarity,'common');
  rolls(MYTHIC);const byLuck=await open(w,me);assert.equal(byLuck.sticker.rarity,'mythic');assert.equal(byLuck.guaranteed,true,'It was the 1 000th: due as well');
  set(w,me,{[CHEAP.cost]:[3,10,1],paid:50});const lucky=await open(w,me);assert.equal(lucky.sticker.rarity,'mythic');assert.equal(lucky.guaranteed,false);assert.deepEqual(record(w,me),{[CHEAP.cost]:[4,0,1],paid:51});
  rolls(COMMON);
  // Both due on one case, on every step of the ladder: the rarer one comes, the bar stays full (the count has
  // reached the length of the run), and the next case is the legendary. Only then does the ladder move.
  for(const [got,needed] of [[0,20],[1,40],[2,80],[3,150],[7,150]]){
   set(w,me,{[CHEAP.cost]:[needed-1,GUARANTEE.mythic-1,got],paid:400});
   assert.deepEqual((await get(w,me,'api/state')).guarantee[CHEAP.cost],{opened:needed-1,needed});
   const first=await open(w,me);assert.equal(first.sticker.rarity,'mythic');assert.equal(first.guaranteed,true);
   assert.deepEqual(first.guarantee,{cost:CHEAP.cost,opened:needed,needed});assert.deepEqual(guaranteeBar(first.guarantee),{fill:1,left:1,hint:BAR_WORDS.next});
   assert.deepEqual(record(w,me)[CHEAP.cost],[needed,0,got]);
   const next=await open(w,me);assert.equal(next.sticker.rarity,'legendary');assert.equal(next.guaranteed,true);
   assert.deepEqual(next.guarantee,{cost:CHEAP.cost,opened:0,needed:legendaryWithin(got+1)});assert.deepEqual(record(w,me),{[CHEAP.cost]:[0,1,got+1],paid:402});
  }
 }finally{fair();}
});

test('free cases count for nothing: the case of the day and the streak\'s case move no bar, no ladder and no count, and have their own odds',{skip:!sqlite},async()=>{
 const w=await wall(),me='free-cases';
 try{
  await player(w,me,{[CHEAP.cost]:[19,7,0],[SECOND.cost]:[19,7,0],paid:2});
  const before=row(w,me).pity,bars=(await get(w,me,'api/state')).guarantee;
  // The case of the day (the cheapest case): the account's next paid case of that price is the certain one, and stays so.
  rolls(LEGENDARY);
  const daily=await get(w,me,'api/daily',{requestId:id()});
  assert.equal(daily.status,200);assert.equal(daily.free,true);assert.equal(daily.sticker.rarity,'epic','A roll that is a legendary in a paid case');
  assert.deepEqual(Object.keys(did(daily)).sort(),['collectionId','daily','free','fresh','kind','sticker']);
  assert.equal(row(w,me).pity,before);assert.deepEqual((await get(w,me,'api/state')).guarantee,bars);
  // The streak's free case (a case of the second price), given by hand as a streak of seven days gives it.
  w.db.prepare('UPDATE accounts SET quests=?,revision=revision+1 WHERE id=?').run(JSON.stringify({...JSON.parse(row(w,me).quests||'{}'),t:1}),me);
  const streak=await get(w,me,'api/quests/open',{requestId:id(),collectionId:SECOND.id});
  assert.equal(streak.status,200,streak.error);assert.equal(streak.streak,true);assert.equal(streak.sticker.rarity,'epic');
  assert.deepEqual(Object.keys(did(streak)).sort(),['collectionId','free','fresh','kind','sticker','streak']);
  assert.equal(row(w,me).pity,before);assert.deepEqual((await get(w,me,'api/state')).guarantee,bars);
  // Neither answer names a chance, and neither was drawn by a newcomer's weights: the free odds are for everyone.
  for(const d of [daily,streak]){assert.ok(!('weights' in d));assert.ok(!('guarantee' in d));assert.ok(!('guaranteed' in d));}
  assert.deepEqual(DAILY_WEIGHTS,{common:71.75,rare:20,epic:8,legendary:.225,mythic:.025});
  // The paid case after them: the 20th of its price, and the account's third.
  rolls(COMMON);
  const paid=await open(w,me);assert.equal(paid.sticker.rarity,'legendary');assert.equal(paid.guaranteed,true);assert.deepEqual(paid.weights,paidWeights(3));
  assert.deepEqual(record(w,me),{[CHEAP.cost]:[0,8,1],[SECOND.cost]:[19,7,0],paid:3});
 }finally{fair();}
});

test('an opening is counted once: a request sent again, the same request sent many times at once, and different ones sent at once',{skip:!sqlite},async()=>{
 const w=await wall(),me='once';
 try{
  await player(w,me);rolls(COMMON);
  const start=row(w,me).balance;
  // Sent again: the same answer, the same sticker, one case paid for and counted.
  const request=id(),first=await open(w,me,CHEAP,request),again=await open(w,me,CHEAP,request);
  assert.equal(first.status,200);assert.deepEqual(did(again),did(first));assert.deepEqual(first.guarantee,{cost:CHEAP.cost,opened:1,needed:20});assert.deepEqual(first.weights,paidWeights(1));
  assert.deepEqual(record(w,me),{[CHEAP.cost]:[1,1,0],paid:1});assert.equal(row(w,me).balance,start-CHEAP.cost);
  // The same request five times at once: one opening.
  const twin=id(),twins=await Promise.all(Array.from({length:5},()=>open(w,me,CHEAP,twin)));
  assert.ok(twins.every(d=>d.status===200));for(const d of twins)assert.deepEqual(did(d),did(twins[0]));
  assert.deepEqual(record(w,me),{[CHEAP.cost]:[2,2,0],paid:2});assert.equal(row(w,me).balance,start-2*CHEAP.cost);
  // Four different requests at once, two of them for another price: four openings, each counted, none twice. Each
  // answer is the bar and the weights of its own place in the row.
  const storm=await Promise.all([open(w,me),open(w,me,SECOND),open(w,me),open(w,me,SECOND)]);
  assert.ok(storm.every(d=>d.status===200),storm.map(d=>d.error).join());
  assert.deepEqual(record(w,me),{[CHEAP.cost]:[4,4,0],[SECOND.cost]:[2,2,0],paid:6});assert.equal(row(w,me).balance,start-4*CHEAP.cost-2*SECOND.cost);
  assert.deepEqual(storm.filter(d=>d.guarantee.cost===CHEAP.cost).map(d=>d.guarantee.opened).sort(),[3,4]);assert.deepEqual(storm.filter(d=>d.guarantee.cost===SECOND.cost).map(d=>d.guarantee.opened).sort(),[1,2]);
  assert.deepEqual(storm.map(d=>JSON.stringify(d.weights)).sort(),[3,4,5,6].map(n=>JSON.stringify(paidWeights(n))).sort());
  // Three at once around the certain case: exactly one of them is the legendary, and the other two are the last
  // case before it and the first of the next run.
  set(w,me,{[CHEAP.cost]:[18,18,0],paid:18});
  const edge=await Promise.all([open(w,me),open(w,me),open(w,me)]);
  assert.ok(edge.every(d=>d.status===200));assert.deepEqual(edge.map(d=>d.sticker.rarity).sort(),['common','common','legendary']);assert.equal(edge.filter(d=>d.guaranteed).length,1);
  assert.deepEqual(edge.map(d=>`${d.guarantee.opened}/${d.guarantee.needed}`).sort(),['0/40','1/40','19/20']);
  assert.deepEqual(record(w,me),{[CHEAP.cost]:[1,21,1],paid:21});
  // An opening that is refused counts nothing: no coins, no case.
  w.db.prepare('UPDATE accounts SET balance=1,revision=revision+1 WHERE id=?').run(me);
  const poor=await open(w,me);assert.equal(poor.status,400);assert.deepEqual(record(w,me),{[CHEAP.cost]:[1,21,1],paid:21});
 }finally{fair();}
});

test('a page is told what its bar needs and the weights of the opening just made, and nothing more of chances',{skip:!sqlite},async()=>{
 const w=await wall(),me='told';
 try{
  await player(w,me,{[CHEAP.cost]:[7,300,2],paid:12});rolls(COMMON);
  const state=await get(w,me,'api/state');
  // The state: for each price two whole numbers. No weights, no chance, nothing of the mythic count or of the steps.
  assert.deepEqual(Object.keys(state.guarantee).map(Number),prices);
  for(const bar of Object.values(state.guarantee))assert.deepEqual(Object.keys(bar),['opened','needed']);
  assert.deepEqual(state.guarantee[CHEAP.cost],{opened:7,needed:80});
  for(const key of ['weights','odds','pity','paid','luck'])assert.ok(!(key in state),key);
  assert.ok(!/"(?:weights?|odds|mythic|legendary)":/.test(JSON.stringify({...state,stickers:[],inventory:{},quests:null})),'Not a rarity\'s number anywhere in it');
  // The answer of a paid opening: its sticker, the bar of its price after it, and the weights it was drawn by.
  const d=await open(w,me);
  assert.deepEqual(Object.keys(did(d)).sort(),['collectionId','fresh','guarantee','guaranteed','kind','sticker','weights']);
  assert.deepEqual(d.guarantee,{cost:CHEAP.cost,opened:8,needed:80});assert.deepEqual(d.weights,paidWeights(13));assert.deepEqual(d.weights,{common:48,rare:30,epic:14,legendary:7.8,mythic:.2});
  // The scheme itself is the server's: no file a browser is handed has the ladder or the newcomer's weights in it.
  for(const file of ['rules.js','app.js','xp.js','quests.js'])assert.ok(!/LEGENDARY_LADDER|paidWeights|BOOST_CASES|worker\/luck\.js'/.test(await readFile('public/'+file,'utf8')),file);
  assert.ok(!(await readdir('public')).includes('luck.js'));
 }finally{fair();}
});

// ---- what a player reads -------------------------------------------------------------------------------------------
test('nothing a player reads names a chance or a count to a guarantee: the rules of both clients say what the bar is, and no more',async()=>{
 const index=await readFile('public/index.html','utf8'),app=await readFile('public/app.js','utf8'),xp=await readFile('public/xp.js','utf8');
 const strip=html=>html.replace(/<[^>]*>/g,' ');
 // The main client: its rules dialog. The table has no column of chances; the sentences have no number of them.
 const dialog=/<dialog class="rules-dialog" id="rulesDialog">[\s\S]*?<\/dialog>/.exec(index)[0];
 assert.ok(dialog.includes('<thead><tr><th>Редкость</th><th>HP</th><th>Щит, дешёвый кейс</th><th>Щит, дорогой кейс</th></tr></thead>'));
 assert.ok(app.includes('`<tr><td style="color:${r.color}">${r.label}</td><td>${num(r.hp)}</td><td>${hours(r.shieldHours)}</td>'));
 assert.ok(dialog.includes('<p>Полоска в окне кейса показывает, как близко гарантированный легендарный; первые приходят быстрее. У каждой цены кейса полоска своя, бесплатные кейсы её не двигают.</p>'));
 assert.ok(dialog.includes('Раз в сутки — бесплатный кейс дня: легендарные и мифические в нём выпадают реже, чем в платном.</p>'));
 assert.ok(dialog.includes('У всех кейсов своя коллекция и одинаковые шансы редкости; каждый стикер внутри одной редкости выпадает с одинаковым шансом.'));
 for(const gone of ['%','Шанс<','Гарантия:','149','150','1 000-й','в 8 раз реже','свой счёт'])assert.ok(!strip(dialog).includes(gone)&&!dialog.includes(gone),gone);
 // The home slide shows the five stickers a case may give without a chance under each.
 assert.ok(!app.includes('Шанс редкости'));assert.ok(app.includes('<strong title="${esc(s.name)}">${esc(s.name)}</strong></article>`).join(\'\')}</div>`;'));
 // The XP client writes its rules as a text file.
 const shown={},num=n=>Number(n||0).toLocaleString('ru-RU'),a=xp.indexOf('function renderRules(){'),b=xp.indexOf('let reportStickerId=null;',a);assert.ok(a>0&&b>a);
 runInNewContext('let charge=null,quests=null;'+xp.slice(a,b)+';renderRules();',{num,plural:(n,one)=>one,RARITIES,RARITY_NAME:{common:'Обычный',rare:'Редкий',epic:'Эпический',legendary:'Легендарный',mythic:'Мифический'},hours:h=>h+' ч',$:()=>shown});
 const text=shown.textContent,at=text.indexOf('ГАРАНТИЯ\n'),end=text.indexOf('КВАРТАЛ КЛУБА');assert.ok(at>0&&end>at);
 assert.equal(text.slice(at,end),'ГАРАНТИЯ\nПолоска в мастере открытия кейсов показывает, как близко\nгарантированный легендарный; первые приходят быстрее.\nУ каждой цены кейса полоска своя. В бесплатных кейсах\nлегендарные и мифические выпадают реже, и полоску такие\nкейсы не двигают.\n\nВнутри одной редкости у всех стикеров кейса шанс одинаковый.\n\n');
 for(const gone of ['%','149','150','1000','в 8 раз','Шансы редкости показаны','в счёт гарантии'])assert.ok(!text.includes(gone),gone);
 for(const line of text.split('\n'))assert.ok(line.length<=61,line);
 // The words of the bar are one set for both clients; the main page carries the caption in its own markup.
 assert.ok(index.includes(`<span>${BAR_WORDS.title}</span><span class="luck-bar"><i></i></span>`));assert.ok(xp.includes('<span>${BAR_WORDS.title}</span><span class="progress" style="--fill:'));
 for(const page of [app,xp])for(const gone of ['Гарантия ·','до легендарного:','до мифического:','в 8 раз реже','GUARANTEE_HINT','ODDS_NOTE','guaranteeText','Что может выпасть'])assert.ok(!page.includes(gone),gone);
});
