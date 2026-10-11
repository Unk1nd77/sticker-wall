import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import worker from '../worker/index.js';
import {ACTION_LOG_HOURS} from '../worker/sweep.js';
import {RATE_KEEP_MS} from '../worker/rate-limit.js';

// The log of answers (the table `actions`) and the inventory map: neither may grow with what an account once had.
// A stored answer holds what the action did; the balance and the inventory are the account's own at the moment of
// answering. A used-up sticker has no entry. The worker's real code and SQL on SQLite with every migration applied,
// D1's shape: each call yields, so requests interleave between statements, and a batch is one transaction.
const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
const migrations=await Promise.all((await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort().map(async f=>[f,(await readFile('drizzle/'+f,'utf8')).replaceAll('--> statement-breakpoint','')]));
async function wall(extra={},upTo='9999'){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const [file,sql] of migrations)if(file<upTo)db.exec(sql);
 const pause=()=>new Promise(r=>setTimeout(r,Math.random()*3));
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){await pause();return db.prepare(sql).get(...args)??null;},async all(){await pause();return {results:db.prepare(sql).all(...args)};},async run(){await pause();return db.prepare(sql).run(...args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){await pause();db.exec('BEGIN');try{for(const s of list)db.prepare(s.sql).run(...s.args);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
 return {db,ctx:{waitUntil(){}},env:{LOCAL_PREVIEW:'true',SIM_GRANT:'true',ASSETS:{fetch:asset},DB,...extra}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const id=()=>crypto.randomUUID();
const ask=(w,player,route,body)=>worker.fetch(new Request('http://127.0.0.1/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),w.env,w.ctx);
const get=async(w,player,route,body)=>{const r=await ask(w,player,route,body);return {status:r.status,...await r.json()};};
const row=(db,player)=>db.prepare('SELECT * FROM accounts WHERE id=?').get(player);
const kept=(db,player)=>JSON.parse(row(db,player).inventory);
const hand=(db,player,inventory)=>db.prepare('UPDATE accounts SET inventory=?,revision=revision+1 WHERE id=?').run(JSON.stringify(inventory),player);
const answers=(db,player)=>db.prepare('SELECT id,result,length(result) AS bytes FROM actions WHERE owner=? ORDER BY rowid').all(player);
const storedFor=(db,player,requestId)=>db.prepare('SELECT result FROM actions WHERE id=? AND applied=1').get(player+':'+requestId);
// The part of an answer that the action itself made: everything but the account's balance and inventory.
// (quests: the tasks of the day, the streak and the achievements, which come with an answer as the balance does.)
const action=({status,balance,inventory,quests,...rest})=>rest;
const catalog=JSON.parse(await readFile('public/catalog.json','utf8')),cases=JSON.parse(await readFile('public/collections.json','utf8')).sort((a,b)=>a.cost-b.cost);
const cheapest=cases[0],SAD='legacy-peepo-sad',inCases=catalog.filter(s=>!s.caseExcluded);
const alias=catalog.find(s=>s.visualIdentity&&s.visualIdentity!==s.id&&catalog.some(x=>x.id===s.visualIdentity&&!x.caseExcluded));

test('a used-up sticker leaves the inventory: no entry at zero in the database or in any answer',{skip:!sqlite},async()=>{
 const w=await wall({DISABLE_SHIELDS:'true'}),me='spender',state=await get(w,me,'api/state'),[one]=Object.keys(state.inventory);
 assert.equal(Object.keys(state.inventory).length,15);
 // The only copy: the entry goes with it, in the answer and in the database.
 const put=await get(w,me,'api/place',{requestId:id(),stickerId:one,x:9000,y:9000});
 assert.equal(put.kind,'place');assert.ok(!(one in put.inventory));assert.ok(!(one in kept(w.db,me)));assert.equal(Object.keys(kept(w.db,me)).length,14);
 // Two copies: one stays after the first, nothing after the second.
 hand(w.db,me,{...kept(w.db,me),[SAD]:2});
 assert.equal((await get(w,me,'api/place',{requestId:id(),stickerId:SAD,x:3000,y:3000})).inventory[SAD],1);assert.equal(kept(w.db,me)[SAD],1);
 const last=await get(w,me,'api/place',{requestId:id(),stickerId:SAD,x:5000,y:3000});assert.ok(!(SAD in last.inventory));assert.ok(!(SAD in kept(w.db,me)));
 // A third is refused, and a refusal writes nothing.
 const none=await get(w,me,'api/place',{requestId:id(),stickerId:SAD,x:7000,y:3000});assert.equal(none.status,400);assert.match(none.error,/больше нет в инвентаре/);assert.ok(!(SAD in kept(w.db,me)));
 // Every case opened puts its sticker last in the map, a first copy and a duplicate alike: the pages show the newest by that.
 await get(w,me,'api/sim-grant',{coins:2000});
 for(let i=0;i<6;i++){const drop=await get(w,me,'api/open',{requestId:id(),collectionId:cheapest.id});assert.equal(Object.keys(drop.inventory).at(-1),drop.sticker.id);assert.equal(Object.keys(kept(w.db,me)).at(-1),drop.sticker.id);}
 // Whatever was done, no entry anywhere is at zero, and the list of stickers in hand is the map.
 const end=await get(w,me,'api/state');
 assert.ok(Object.values(end.inventory).every(n=>n>0));assert.ok(Object.values(kept(w.db,me)).every(n=>n>0));assert.deepEqual(end.stickers.map(s=>s.id),Object.keys(end.inventory));
 // The collection record is what remembers a sticker that was used up (the kit's; the test put SAD into the hand itself).
 assert.ok(w.db.prepare('SELECT 1 AS yes FROM collected WHERE account=? AND sticker_id=?').get(me,one));assert.equal(end.collected&&Object.values(end.collected).reduce((a,b)=>a+b,0)>=15,true);
});

test('an account that still holds entries at zero: answers never show them, and they are gone when the account is next written',{skip:!sqlite},async()=>{
 const w=await wall({DISABLE_SHIELDS:'true'}),old=inCases.slice(0,40).map(s=>s.id);
 const legacy=()=>Object.fromEntries([[old[0],0],[SAD,2],...old.slice(1).map(s=>[s,0]),[alias.id,0],['a-sticker-the-catalog-no-longer-has',0]]);
 // Written by an action: a case opening.
 await get(w,'old-a','api/state');hand(w.db,'old-a',legacy());
 const seen=await get(w,'old-a','api/state');assert.deepEqual(seen.inventory,{[SAD]:2});assert.deepEqual(seen.stickers.map(s=>s.id),[SAD]);
 assert.equal(Object.keys(kept(w.db,'old-a')).length,43,'Reading an account writes nothing');
 const drop=await get(w,'old-a','api/open',{requestId:id(),collectionId:cheapest.id});assert.equal(drop.kind,'drop');
 const now={[SAD]:2,[drop.sticker.id]:(drop.sticker.id===SAD?2:0)+1};
 assert.deepEqual(drop.inventory,now);assert.deepEqual(kept(w.db,'old-a'),now);
 // Written by a placement of another sticker: every entry at zero goes, not only the one placed.
 await get(w,'old-b','api/state');hand(w.db,'old-b',legacy());
 const put=await get(w,'old-b','api/place',{requestId:id(),stickerId:SAD,x:9000,y:9000});assert.deepEqual(put.inventory,{[SAD]:1});assert.deepEqual(kept(w.db,'old-b'),{[SAD]:1});
 // Written by a purchase (the local simulation's coins).
 await get(w,'old-c','api/state');hand(w.db,'old-c',legacy());
 const bought=await get(w,'old-c','api/sim-grant',{coins:1000});assert.deepEqual(bought.inventory,{[SAD]:2});assert.deepEqual(kept(w.db,'old-c'),{[SAD]:2});
 // An alias of another picture still folds into it, with or without entries at zero around.
 await get(w,'old-d','api/state');hand(w.db,'old-d',{[alias.id]:2,[alias.visualIdentity]:1,[old[3]]:0});
 assert.deepEqual((await get(w,'old-d','api/state')).inventory,{[alias.visualIdentity]:3});
 // A sticker used up long ago and dropped again comes back as a new, last entry.
 await get(w,'old-e','api/state');const pool=inCases.filter(s=>s.collectionId===cheapest.id).map(s=>s.id);hand(w.db,'old-e',Object.fromEntries([...pool.map(s=>[s,0]),[SAD,1]]));
 await get(w,'old-e','api/sim-grant',{coins:5000});
 const again=await get(w,'old-e','api/open',{requestId:id(),collectionId:cheapest.id});
 assert.equal(Object.keys(again.inventory).length,again.sticker.id===SAD?1:2);assert.equal(Object.keys(again.inventory).at(-1),again.sticker.id);assert.deepEqual(kept(w.db,'old-e'),again.inventory);
});

test('until the collection record is made, entries at zero stay: the record is seeded from them',{skip:!sqlite},async()=>{
 // Migrations 0000-0007 only: no collection record yet, the account is not seeded.
 const w=await wall({DISABLE_SHIELDS:'true'},'0008'),me='before-the-record',other=inCases.find(s=>s.id!==SAD&&s.collectionId===cheapest.id).id,log=console.error;
 w.db.prepare("INSERT INTO accounts (id,balance,inventory,nick,created_day) VALUES (?,700,?,'Старик_2000','2026-01-01')").run(me,JSON.stringify({[SAD]:1,[other]:0}));w.db.prepare('INSERT INTO world (id,revision) VALUES (1,0)').run();
 console.error=()=>{};
 try{
  const put=await get(w,me,'api/place',{requestId:id(),stickerId:SAD,x:5000,y:5000});assert.equal(put.kind,'place');
  // No answer shows an entry at zero, but the database keeps both: they are all that says the player ever had them.
  assert.deepEqual(put.inventory,{});assert.deepEqual((await get(w,me,'api/state')).inventory,{});assert.deepEqual(kept(w.db,me),{[SAD]:0,[other]:0});
  w.db.prepare('DELETE FROM placements').run();
  for(const [file,sql] of migrations)if(file>='0008')w.db.exec(sql);
  const after=await get(w,me,'api/state');assert.equal(row(w.db,me).collection_seeded,1);
  assert.deepEqual(w.db.prepare('SELECT sticker_id FROM collected WHERE account=? ORDER BY sticker_id').all(me).map(r=>r.sticker_id),[SAD,other].sort());assert.deepEqual(after.inventory,{});
  // Seeded: from now on the account is written without them.
  const drop=await get(w,me,'api/open',{requestId:id(),collectionId:cheapest.id});assert.equal(drop.kind,'drop');assert.deepEqual(kept(w.db,me),{[drop.sticker.id]:1});
 }finally{console.error=log;}
});

test('a stored answer holds what the action did and does not grow with the account',{skip:!sqlite},async()=>{
 const w=await wall(),me='collector';await get(w,me,'api/state');await get(w,me,'api/sim-grant',{coins:100000});
 const first=await get(w,me,'api/open',{requestId:id(),collectionId:cheapest.id}),small=answers(w.db,me).at(-1);
 assert.equal(Object.keys(first.inventory).length>=15,true);
 // 2500 different stickers in hand: the answer carries them all, the stored row is as small as before.
 const many=Object.fromEntries(inCases.slice(0,2500).map(s=>[s.id,1]));hand(w.db,me,many);
 const second=await get(w,me,'api/open',{requestId:id(),collectionId:cheapest.id}),big=answers(w.db,me).at(-1);
 assert.ok(Object.keys(second.inventory).length>=2500);assert.ok(JSON.stringify(second.inventory).length>60000);
 for(const [answer,stored] of [[first,small],[second,big]]){
  const result=JSON.parse(stored.result);
  assert.ok(!('balance' in result)&&!('inventory' in result));assert.deepEqual(result,action(answer));
  assert.ok(stored.bytes<=JSON.stringify(answer.sticker).length+250,`${stored.bytes} bytes stored for one drop`);
 }
 assert.ok(big.bytes<2000);assert.ok(Math.abs(big.bytes-small.bytes)<=Math.abs(JSON.stringify(second.sticker).length-JSON.stringify(first.sticker).length)+8);
 // Every kind of answer that is stored: the action's part exactly, never the account's.
 const rival='rival';await get(w,rival,'api/state');hand(w.db,rival,{[SAD]:3});hand(w.db,me,{...many,[SAD]:2});
 const rare=inCases.find(s=>s.rarity==='rare'&&s.collectionId===cheapest.id).id;hand(w.db,rival,{[SAD]:3,[rare]:1});
 const done=[];
 const say=async(player,route,body)=>{const requestId=id(),d=await get(w,player,route,{requestId,...body});assert.equal(d.status,200,d.error);done.push([player,requestId,d]);return d;};
 await say(me,'api/charge',{});await say(me,'api/daily',{});
 const placed=await say(me,'api/place',{stickerId:SAD,x:9000,y:9000});assert.equal(placed.kind,'place');
 assert.equal((await say(me,'api/extend',{placementId:placed.placement.id})).kind,'extend');
 w.db.prepare('UPDATE placements SET shield_until=1').run();
 assert.equal((await say(rival,'api/place',{stickerId:SAD,x:9000,y:9000})).kind,'attack');
 assert.equal((await say(me,'api/place',{stickerId:SAD,x:20000,y:20000})).kind,'place');w.db.prepare('UPDATE placements SET shield_until=1').run();
 assert.equal((await say(rival,'api/place',{stickerId:rare,x:20000,y:20000})).kind,'conquer');
 assert.deepEqual(done.map(([,,d])=>d.kind),['charge','drop','place','extend','attack','place','conquer']);
 for(const [player,requestId,d] of done){
  const result=JSON.parse(storedFor(w.db,player,requestId).result);
  assert.ok(!('balance' in result)&&!('inventory' in result),d.kind);assert.deepEqual(result,action(d),d.kind);
  assert.equal(typeof d.balance,'number',d.kind);assert.equal(typeof d.inventory,'object',d.kind);
 }
 // The answer of the last action of each player is the account as the state reads it.
 for(const player of [me,rival]){const state=await get(w,player,'api/state'),lastOf=done.filter(([p])=>p===player).at(-1)[2];assert.equal(lastOf.balance,state.balance);assert.deepEqual(lastOf.inventory,state.inventory);}
 assert.ok(w.db.prepare('SELECT max(length(result)) AS n FROM actions').get().n<6000,'The largest stored answer is a charge of six stickers');
});

test('a repeated request gets the same action and the account as it is now; nothing is applied twice',{skip:!sqlite},async()=>{
 const w=await wall({DISABLE_SHIELDS:'true'}),me='repeater',start=await get(w,me,'api/state'),[one,two]=Object.keys(start.inventory);
 const opening={requestId:id(),collectionId:cheapest.id},first=await get(w,me,'api/open',opening);
 assert.equal(first.balance,start.balance-cheapest.cost);
 // The same request at once: the same answer whole.
 assert.deepEqual(await get(w,me,'api/open',opening),first);
 // Other actions change the account: another case, two stickers placed.
 const other=await get(w,me,'api/open',{requestId:id(),collectionId:cheapest.id}),place={requestId:id(),stickerId:one,x:9000,y:9000},put=await get(w,me,'api/place',place);
 await get(w,me,'api/place',{requestId:id(),stickerId:two,x:12000,y:9000});
 const state=await get(w,me,'api/state'),again=await get(w,me,'api/open',opening);
 // The drop is the one of the first answer; the balance and the inventory are today's, not the ones of that moment.
 assert.deepEqual(action(again),action(first));assert.equal(again.balance,state.balance);assert.deepEqual(again.inventory,state.inventory);
 assert.equal(again.balance,start.balance-2*cheapest.cost);assert.notDeepEqual(again.inventory,first.inventory);assert.ok(!(one in again.inventory)&&!(two in again.inventory));
 // The placement repeated: the same sticker on the wall with the same layer, nothing placed or spent again.
 const putAgain=await get(w,me,'api/place',place);assert.deepEqual(action(putAgain),action(put));assert.deepEqual(putAgain.inventory,state.inventory);
 assert.equal(w.db.prepare('SELECT count(*) AS n FROM placements').get().n,2);assert.equal(row(w.db,me).balance,start.balance-2*cheapest.cost);assert.equal(answers(w.db,me).length,4);
 // The same id under another route still answers what it did, whatever is asked now.
 assert.deepEqual(action(await get(w,me,'api/charge',{requestId:opening.requestId})),action(first));
 assert.deepEqual(action(await get(w,me,'api/open',{requestId:place.requestId,collectionId:cheapest.id})),action(put));
 // Another player's same id is another request.
 await get(w,'someone-else','api/state');const theirs=await get(w,'someone-else','api/open',opening);assert.equal(theirs.status,200);assert.equal(theirs.balance,500-cheapest.cost);
 assert.equal(row(w.db,me).balance,start.balance-2*cheapest.cost);assert.equal(other.status,200);
});

test('twins of one request sent together: one action, and every answer carries the account as the one that committed left it',{skip:!sqlite},async()=>{
 const w=await wall({DISABLE_SHIELDS:'true'});
 // A player a round, so that the limit on actions (20 in two seconds) stays out of it.
 for(let round=0;round<8;round++){
  const me='twins-'+round,start=await get(w,me,'api/state');
  // Each twin rolls a sticker of its own; one commits, and no other may answer from the plan it did not use.
  const opening={requestId:id(),collectionId:cheapest.id};
  const twins=await Promise.all(Array.from({length:10},()=>get(w,me,'api/open',opening))),ok=twins.filter(t=>t.status===200);
  assert.ok(ok.length>=1);assert.ok(twins.every(t=>t.status===200||t.status===409),JSON.stringify(twins.map(t=>t.status)));
  const now=row(w.db,me),inventory=kept(w.db,me);
  assert.equal(now.balance,start.balance-cheapest.cost);
  for(const t of ok){assert.equal(t.sticker.id,ok[0].sticker.id);assert.deepEqual(action(t),action(ok[0]));assert.equal(t.balance,now.balance);assert.deepEqual(t.inventory,inventory);}
  assert.equal(inventory[ok[0].sticker.id],(start.inventory[ok[0].sticker.id]||0)+1);assert.equal(Object.values(inventory).reduce((a,b)=>a+b,0),16);
  assert.equal(w.db.prepare('SELECT count(*) AS n FROM actions WHERE id=?').get(me+':'+opening.requestId).n,1);
 }
 const me='two-requests';await get(w,me,'api/state');
 // Twins of two different requests of one account at once: two actions, each id with its own answer, and what an
 // answer says of the account is the account after one of them or after both, never anything else.
 const a={requestId:id(),collectionId:cheapest.id},b={requestId:id(),collectionId:cheapest.id},before=row(w.db,me).balance;
 const both=await Promise.all([a,b,a,b,a,b,a,b].map(body=>get(w,me,'api/open',body).then(d=>[body,d])));
 const end=row(w.db,me);assert.equal(end.balance,before-2*cheapest.cost);
 for(const body of [a,b]){const mine=both.filter(([x,d])=>x===body&&d.status===200).map(([,d])=>d);assert.ok(mine.length>=1);for(const d of mine){assert.deepEqual(action(d),action(mine[0]));assert.ok([before-cheapest.cost,before-2*cheapest.cost].includes(d.balance));}}
 for(const body of [a,b]){const d=await get(w,me,'api/open',body);assert.equal(d.balance,end.balance);assert.deepEqual(d.inventory,kept(w.db,me));}
 assert.equal(w.db.prepare('SELECT count(*) AS n FROM actions WHERE applied=0').get().n,0);
});

test('a refusal and a shield are not stored: the same request is decided anew, and still acts once',{skip:!sqlite},async()=>{
 // Shields on.
 const w=await wall(),poor='poor',owner='owner',hitter='hitter';
 await get(w,poor,'api/state');w.db.prepare('UPDATE accounts SET balance=10 WHERE id=?').run(poor);
 const opening={requestId:id(),collectionId:cheapest.id};
 for(let i=0;i<2;i++){const no=await get(w,poor,'api/open',opening);assert.equal(no.status,400);assert.match(no.error,/Недостаточно монет/);}
 assert.equal(answers(w.db,poor).length,0);assert.equal(row(w.db,poor).balance,10);
 // Coins arrive: the same request now opens the case, once, and from then on answers what it did.
 await get(w,poor,'api/sim-grant',{coins:1000});
 const yes=await get(w,poor,'api/open',opening);assert.equal(yes.kind,'drop');assert.equal(yes.balance,1010-cheapest.cost);
 const twins=await Promise.all(Array.from({length:6},()=>get(w,poor,'api/open',opening)));
 for(const t of twins){assert.deepEqual(action(t),action(yes));assert.equal(t.balance,1010-cheapest.cost);}
 assert.equal(row(w.db,poor).balance,1010-cheapest.cost);assert.equal(answers(w.db,poor).length,1);
 // A shield: the answer changes nothing and is not stored, with the account in it as it is.
 for(const p of [owner,hitter]){await get(w,p,'api/state');hand(w.db,p,{[SAD]:2});}
 const target=await get(w,owner,'api/place',{requestId:id(),stickerId:SAD,x:9000,y:9000});assert.ok(target.placement.shieldUntil>target.serverNow);
 const hit={requestId:id(),stickerId:SAD,x:9000,y:9000};
 for(let i=0;i<2;i++){const no=await get(w,hitter,'api/place',hit);assert.equal(no.kind,'shield');assert.equal(no.target.id,target.placement.id);assert.equal(no.balance,500);assert.deepEqual(no.inventory,{[SAD]:2});}
 assert.equal(answers(w.db,hitter).length,0);assert.deepEqual(kept(w.db,hitter),{[SAD]:2});
 // The shield ends: the same request is now a hit. Sent eight times at once and once more later, it lands once.
 w.db.prepare('UPDATE placements SET shield_until=placed_at+1 WHERE id=?').run(target.placement.id);
 const hits=await Promise.all(Array.from({length:8},()=>get(w,hitter,'api/place',hit)));hits.push(await get(w,hitter,'api/place',hit));
 const landed=hits.filter(h=>h.status===200);assert.ok(landed.length>=2);assert.ok(hits.every(h=>h.status===200||h.status===409));
 for(const h of landed){assert.equal(h.kind,'attack');assert.ok(h.destroyed);assert.equal(h.targetId,target.placement.id);assert.equal(h.bounty,10);assert.equal(h.balance,510);assert.deepEqual(h.inventory,{[SAD]:1});}
 assert.equal(row(w.db,hitter).balance,510);assert.deepEqual(kept(w.db,hitter),{[SAD]:1});assert.equal(answers(w.db,hitter).length,1);
});

test('an answer stored in the old shape, with the balance and the inventory inside, still answers its request: with the account as it is now',{skip:!sqlite},async()=>{
 const w=await wall({DISABLE_SHIELDS:'true'}),me='old-rows',state=await get(w,me,'api/state'),sticker=inCases.find(s=>s.collectionId===cheapest.id&&s.rarity==='common');
 const put=(requestId,result)=>w.db.prepare('INSERT INTO actions (id,owner,result,created_at,applied) VALUES (?,?,?,?,1)').run(me+':'+requestId,me,JSON.stringify(result),Date.now()-3600000);
 // As the server before this change stored them: the whole answer, the inventory with its entries at zero.
 const drop={kind:'drop',sticker,collectionId:cheapest.id,fresh:true,guaranteed:false,guarantee:{cost:cheapest.cost,legendary:149,mythic:999},balance:123456,inventory:{[SAD]:0,[sticker.id]:7,'a-sticker-the-catalog-no-longer-has':2}};
 const placement={id:id(),stickerId:SAD,rarity:'common',owner:me,ownerNick:state.nick,x:9000,y:9000,size:92,w:91,h:62,ox:0,oy:0,rotation:0,hp:30,maxHp:30,shieldUntil:1,placedAt:1,layer:5};
 const place={kind:'place',placement,damage:0,removed:[],serverNow:1,balance:654321,inventory:{[SAD]:0}};
 const a=id(),b=id();put(a,drop);put(b,place);
 const before=row(w.db,me);
 const one=await get(w,me,'api/open',{requestId:a,collectionId:cheapest.id});
 assert.equal(one.status,200);assert.deepEqual(action(one),action(drop));assert.equal(one.balance,state.balance);assert.deepEqual(one.inventory,state.inventory);
 const two=await get(w,me,'api/place',{requestId:b,stickerId:Object.keys(state.inventory)[0],x:9000,y:9000});
 assert.deepEqual(action(two),action(place));assert.equal(two.balance,state.balance);assert.deepEqual(two.inventory,state.inventory);
 // Nothing was done for either: the account, the wall and the log are as they were.
 const after=row(w.db,me);assert.equal(after.revision,before.revision);assert.equal(after.balance,before.balance);assert.equal(after.inventory,before.inventory);
 assert.equal(w.db.prepare('SELECT count(*) AS n FROM placements').get().n,0);assert.equal(answers(w.db,me).length,2);
 // The account moves on; the old row follows it.
 const next=await get(w,me,'api/open',{requestId:id(),collectionId:cheapest.id}),later=await get(w,me,'api/open',{requestId:a,collectionId:cheapest.id});
 assert.deepEqual(action(later),action(drop));assert.equal(later.balance,next.balance);assert.deepEqual(later.inventory,next.inventory);
});

test('the game\'s own occasional pass still trims the log and the limiter rows: old ones go, the rest stay',{skip:!sqlite},async()=>{
 const w=await wall(),me='sweeper',now=Date.now(),hour=3600000;await get(w,me,'api/state');
 const answer=(key,at)=>w.db.prepare("INSERT INTO actions (id,owner,result,created_at,applied) VALUES (?,'someone','{}',?,1)").run(key,at);
 const limit=(key,at)=>w.db.prepare('INSERT INTO rate_limits (owner,burst_start,burst_count,minute_start,minute_count) VALUES (?,?,1,?,1)').run(key,at,at);
 for(let i=0;i<5;i++)answer('old-'+i,now-(ACTION_LOG_HOURS+1+i)*hour);answer('yesterday',now-(ACTION_LOG_HOURS-1)*hour);answer('fresh',now-60000);
 limit('gone-long-ago',now-RATE_KEEP_MS-hour);limit('seen-today',now-hour);
 const keys=()=>w.db.prepare("SELECT id FROM actions WHERE owner='someone' ORDER BY id").all().map(r=>r.id);
 // Most actions do not run it at all.
 const random=Math.random;
 try{
  Math.random=()=>.5;await get(w,me,'api/open',{requestId:id(),collectionId:cheapest.id});assert.equal(keys().length,7);
  Math.random=()=>0;const drop=await get(w,me,'api/open',{requestId:id(),collectionId:cheapest.id});assert.equal(drop.kind,'drop');
 }finally{Math.random=random;}
 assert.deepEqual(keys(),['fresh','yesterday']);assert.equal(answers(w.db,me).length,2);
 assert.deepEqual(w.db.prepare("SELECT owner FROM rate_limits WHERE owner IN ('gone-long-ago','seen-today')").all().map(r=>r.owner),['seen-today']);
 // A pass that fails is nobody's refusal: the action is answered all the same.
 const batch=w.env.DB.batch;w.env.DB.batch=async list=>{if(list.some(s=>/^DELETE FROM actions/.test(s.sql)))throw Error('no room');return batch(list);};
 try{Math.random=()=>0;assert.equal((await get(w,me,'api/open',{requestId:id(),collectionId:cheapest.id})).kind,'drop');}finally{Math.random=random;}
});
