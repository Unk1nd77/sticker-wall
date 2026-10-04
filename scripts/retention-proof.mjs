#!/usr/bin/env node
// Proves the retention stage against a running local server (LOCAL_PREVIEW=true, DISABLE_SHIELDS=true), as several players.
//   node scripts/retention-proof.mjs <base url> today      first run, on the real clock
//   node scripts/retention-proof.mjs <base url> tomorrow   after a restart with TIME_SCALE and TIME_ANCHOR a day ahead
// "old-account" is expected to exist from before migration 0009 (see the comment at the bottom for how it is made).
import assert from 'node:assert/strict';
const base=(process.argv[2]||'http://127.0.0.1:4412').replace(/\/+$/,''),phase=process.argv[3]||'today',run=process.argv[4]||'a';
const id=()=>crypto.randomUUID();
const call=async(player,route,body)=>{const r=await fetch(`${base}/api/${route}`,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});return {status:r.status,...await r.json()};};
// Under the action limit (20 in 2 s, 120 a minute per account): a pause before each action, a wait and a repeat on 429.
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const paced=async(player,route,body)=>{for(;;){await pause(110);const d=await call(player,route,body);if(d.status!==429)return d;await pause(5000);}};
const copies=inventory=>Object.values(inventory).reduce((sum,n)=>sum+n,0),total=counts=>Object.values(counts).reduce((sum,n)=>sum+n,0);
const KIT='legacy-peepo-sad',results=[];
const check=async(name,fn)=>{try{const note=await fn();results.push(['ok',name,note||'']);}catch(e){results.push(['FAIL',name,e.message.split('\n')[0]]);}};
const cases=(await call('nobody','catalog')).collections,cheapest=[...cases].sort((a,b)=>a.cost-b.cost)[0];
const p=name=>`${name}-${run}`;

if(phase==='today'){
 await check('an account from before the migration gets its starting collection count',async()=>{
  const s=await call('old-account','state'),again=await call('old-account','state');
  // In hand: peepo-sad ×2 (pepe-1), cat-stare ×1 (cats-5); used up: peepo-smile (pepe-2); on the wall only: peepo-tired (pepe-3).
  assert.deepEqual(s.collected,{'pepe-1':1,'pepe-2':1,'pepe-3':1,'cats-5':1});assert.deepEqual(again.collected,s.collected);assert.equal(s.balance,777);
  return JSON.stringify(s.collected);
 });
 await check('the daily case is given once and a second claim the same day is refused',async()=>{
  const me=p('daily'),before=await call(me,'state');assert.equal(before.daily.available,true);assert.equal(before.daily.collectionId,cheapest.id);
  const requestId=id(),drop=await call(me,'daily',{requestId});assert.equal(drop.status,200);assert.equal(drop.sticker.collectionId,cheapest.id);assert.equal(drop.balance,before.balance);
  const replay=await call(me,'daily',{requestId});assert.equal(replay.sticker.id,drop.sticker.id);
  const second=await call(me,'daily',{requestId:id()});assert.equal(second.status,409);
  const after=await call(me,'state');assert.equal(copies(after.inventory),copies(before.inventory)+1);assert.equal(after.daily.available,false);assert.ok(after.daily.nextAt>after.serverNow);
  return `«${drop.sticker.name}», next in ${((after.daily.nextAt-after.serverNow)/3600000).toFixed(1)} h; second claim: ${second.status} ${second.error}`;
 });
 await check('20 simultaneous claims by one player give exactly one sticker',async()=>{
  const me=p('racer'),before=await call(me,'state');
  const answers=await Promise.all(Array.from({length:20},()=>call(me,'daily',{requestId:id()})));
  const after=await call(me,'state'),by={};for(const a of answers)by[a.status]=(by[a.status]||0)+1;
  assert.equal(by[200],1,JSON.stringify(by));assert.equal(copies(after.inventory),copies(before.inventory)+1);
  return `statuses ${JSON.stringify(by)}, inventory ${copies(before.inventory)} -> ${copies(after.inventory)}`;
 });
 await check('destroying another player\'s sticker pays, a replayed request pays once',async()=>{
  const victim=p('victim'),hunter=p('hunter');await call(victim,'state');const start=(await call(hunter,'state')).balance;
  assert.equal((await call(victim,'place',{requestId:id(),stickerId:KIT,x:2000,y:2000})).kind,'place');
  const requestId=id(),kill=await call(hunter,'place',{requestId,stickerId:KIT,x:2000,y:2000});
  assert.equal(kill.destroyed,true);assert.ok(kill.bounty>0);assert.equal(kill.balance,start+kill.bounty);
  const replays=await Promise.all(Array.from({length:5},()=>call(hunter,'place',{requestId,stickerId:KIT,x:2000,y:2000})));
  for(const r of replays){assert.equal(r.bounty,kill.bounty);assert.equal(r.balance,start+kill.bounty);}
  const after=await call(hunter,'state');assert.equal(after.balance,start+kill.bounty);assert.equal(after.bounty.today,kill.bounty);assert.equal(copies(after.inventory),copies(kill.inventory));
  return `+${kill.bounty} coins for a ${kill.maxHp} HP sticker; balance ${start} -> ${after.balance} after 1 request + 5 replays`;
 });
 await check('destroying your own sticker pays nothing',async()=>{
  const me=p('selfish'),start=(await call(me,'state')).balance;
  assert.equal((await call(me,'place',{requestId:id(),stickerId:KIT,x:6000,y:2000})).kind,'place');
  const own=await call(me,'place',{requestId:id(),stickerId:KIT,x:6000,y:2000});assert.equal(own.destroyed,true);assert.ok(!('bounty' in own));
  const after=await call(me,'state');assert.equal(after.balance,start);assert.equal(after.bounty.today,0);
  return `destroyed: ${own.destroyed}, balance stays ${after.balance}`;
 });
 await check('the daily cap on kill rewards holds',async()=>{
  // The farmer opens cases for something to hit with, feeders open cases and put their strongest stickers up, the farmer
  // destroys them (weakest sufficient sticker first) until the cap is reached, and then twice more.
  const farmer=p('farmer'),first=await call(farmer,'state'),start=first.balance,cap=first.bounty.cap;
  const stock=async(player,n)=>{const list=[];for(let i=0;i<n;i++)list.push((await paced(player,'open',{requestId:id(),collectionId:cheapest.id})).sticker);return list;};
  const arsenal=(await stock(farmer,60)).sort((a,b)=>a.hp-b.hp),spent=60*cheapest.cost;
  let earned=0,kills=0,zero=0,n=0;
  for(let f=1;f<=8&&zero<2;f++){
   const feeder=p('feeder'+f);await call(feeder,'state');
   for(const target of (await stock(feeder,45)).sort((a,b)=>b.hp-a.hp)){
    if(zero>=2||kills>=50)break;
    const weapon=arsenal.find(s=>s.hp>=target.hp);if(!weapon)continue;
    const x=1000+(n%40)*700,y=12000+Math.floor(n/40)*700;n++;
    const put=await paced(feeder,'place',{requestId:id(),stickerId:target.id,x,y});if(put.kind!=='place')continue;
    arsenal.splice(arsenal.indexOf(weapon),1);
    const kill=await paced(farmer,'place',{requestId:id(),stickerId:weapon.id,x,y});
    assert.ok(kill.kind==='attack'&&kill.destroyed||kill.kind==='conquer',JSON.stringify(kill).slice(0,200));
    earned+=kill.bounty;kills++;assert.ok(earned<=cap);assert.equal(kill.bountyToday,earned);if(kill.bounty===0)zero++;
   }
  }
  const after=await call(farmer,'state');
  assert.equal(after.bounty.today,cap,`earned ${earned} of ${cap} in ${kills} kills (not enough strong stickers dropped to reach the cap)`);assert.equal(earned,cap);assert.ok(zero>=2);assert.equal(after.balance,start-spent+cap);
  return `${kills} kills, earned exactly ${earned} = cap ${cap}; the last ${zero} kills paid 0; balance ${start} - ${spent} spent + ${cap} = ${after.balance}`;
 });
 await check('collection counts go up on a new sticker and not on a duplicate',async()=>{
  const me=p('collector'),first=await call(me,'state');let counts=first.collected,fresh=0,dupes=0;
  assert.equal(total(counts),Object.keys(first.inventory).length);
  for(let i=0;i<60&&(dupes<1||fresh<1);i++){
   const d=await paced(me,'open',{requestId:id(),collectionId:cheapest.id});
   const next=(await call(me,'state')).collected;
   if(d.fresh){fresh++;assert.equal(next[cheapest.id],(counts[cheapest.id]||0)+1);}else{dupes++;assert.deepEqual(next,counts);}
   counts=next;
  }
  // Using up every copy of a starter sticker keeps it counted.
  const held=total(counts);for(let i=0;i<3;i++)await call(me,'place',{requestId:id(),stickerId:KIT,x:20000+i*1500,y:20000});
  const used=await call(me,'state');assert.ok(!(used.inventory[KIT]>0));assert.equal(total(used.collected),held);
  assert.ok(fresh>0&&dupes>0,`fresh ${fresh}, duplicates ${dupes}`);
  return `starter kit counted ${total(first.collected)}; ${fresh} new stickers each +1, ${dupes} duplicates each +0; still ${held} after using the last copy`;
 });
}else{
 await check('the next day the daily case is available again, once',async()=>{
  const me=p('daily'),before=await call(me,'state');assert.equal(before.daily.available,true,'still not available: is the clock a day ahead?');
  const drop=await call(me,'daily',{requestId:id()});assert.equal(drop.status,200);
  const second=await call(me,'daily',{requestId:id()});assert.equal(second.status,409);
  const after=await call(me,'state');assert.equal(copies(after.inventory),copies(before.inventory)+1);
  return `server day ${new Date(after.serverNow).toISOString().slice(0,10)}: «${drop.sticker.name}», then ${second.status}`;
 });
 await check('the next day 20 simultaneous claims again give exactly one sticker',async()=>{
  const me=p('racer'),before=await call(me,'state'),answers=await Promise.all(Array.from({length:20},()=>call(me,'daily',{requestId:id()})));
  const after=await call(me,'state'),by={};for(const a of answers)by[a.status]=(by[a.status]||0)+1;
  assert.equal(by[200],1,JSON.stringify(by));assert.equal(copies(after.inventory),copies(before.inventory)+1);return `statuses ${JSON.stringify(by)}`;
 });
 await check('the next day the kill reward counts from zero again',async()=>{
  const farmer=p('farmer'),victim=p('victim2'),before=await call(farmer,'state');assert.equal(before.bounty.today,0);await call(victim,'state');
  const weapon=Object.keys(before.inventory).find(s=>before.inventory[s]>0);
  assert.equal((await call(victim,'place',{requestId:id(),stickerId:KIT,x:26000,y:6000})).kind,'place');
  const kill=await call(farmer,'place',{requestId:id(),stickerId:weapon,x:26000,y:6000});assert.ok(kill.bounty>0,JSON.stringify(kill).slice(0,200));assert.equal(kill.bountyToday,kill.bounty);
  return `+${kill.bounty} after yesterday's cap`;
 });
}
for(const [mark,name,note] of results)console.log(`${mark.padEnd(4)} ${name}${note?'\n       '+note:''}`);
console.log(`\n${results.filter(r=>r[0]==='ok').length} of ${results.length} passed (${phase})`);
process.exit(results.some(r=>r[0]!=='ok')?1:0);
// The old account: apply migrations 0000-0008 only, then
//   INSERT INTO accounts (id,balance,inventory,revision,migrated,nick,created_day) VALUES ('old-account',777,'{"legacy-peepo-sad":2,"legacy-peepo-smile":0,"legacy-cat-stare":1}',3,0,'Старик_1000','2026-09-01');
//   INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) VALUES ('old-p','legacy-peepo-tired','old-account',30000,30000,92,0,10,10,0,1,1);
// and only then apply 0009.
