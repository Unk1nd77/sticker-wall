import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {WORLD_SIZE,RARITIES,REGION_SIZE,REGION_SPAN,NEIGHBOUR_REACH,regionOf,regionsAround,footprintSize,corners} from '../public/rules.js';
import worker from '../worker/index.js';

test('regions tile the whole wall and a neighbourhood touches one to four of them',()=>{
 assert.equal(REGION_SPAN*REGION_SIZE>=WORLD_SIZE,true);assert.ok(NEIGHBOUR_REACH*2<=REGION_SIZE);
 assert.equal(regionOf(0,0),0);assert.equal(regionOf(WORLD_SIZE,WORLD_SIZE),REGION_SPAN*REGION_SPAN-1);assert.equal(regionOf(REGION_SIZE,0),1);assert.equal(regionOf(0,REGION_SIZE),REGION_SPAN);
 const half=REGION_SIZE/2;
 assert.deepEqual(regionsAround(100,100),[0]);assert.deepEqual(regionsAround(half+NEIGHBOUR_REACH+1,100),[0,1]);assert.deepEqual(regionsAround(100,half+NEIGHBOUR_REACH+1),[0,REGION_SPAN]);
 assert.deepEqual(regionsAround(REGION_SIZE,REGION_SIZE),[0,1,REGION_SPAN,REGION_SPAN+1]);assert.deepEqual(regionsAround(REGION_SIZE*3+1,REGION_SIZE*2+1),[REGION_SPAN+2,REGION_SPAN+3,REGION_SPAN*2+2,REGION_SPAN*2+3]);
 assert.deepEqual(regionsAround(WORLD_SIZE-10,WORLD_SIZE-10),[REGION_SPAN*REGION_SPAN-1]);
 for(let i=0;i<5000;i++){const ids=regionsAround(Math.random()*WORLD_SIZE,Math.random()*WORLD_SIZE);assert.ok(ids.length>=1&&ids.length<=4);assert.equal(new Set(ids).size,ids.length);assert.ok(ids.every(id=>Number.isInteger(id)&&id>=0&&id<REGION_SPAN*REGION_SPAN));}
});
test('two stickers that can overlap always share a guarded region, and each one\'s own region is guarded by the other',async()=>{
 // No footprint reaches further than half the reach from its centre, so overlapping centres are within reach on both axes.
 const stickers=JSON.parse(await readFile('public/catalog.json'));let furthest=0;
 for(const s of [...stickers,...Object.values(RARITIES).map(r=>({size:r.size}))])for(const rotation of [0,30,45])for(const [x,y] of corners({x:0,y:0,size:s.size,rotation,...footprintSize(s,s.size)}))furthest=Math.max(furthest,Math.abs(x),Math.abs(y));
 assert.ok(furthest*2<=NEIGHBOUR_REACH,`footprints reach ${furthest} from the centre`);
 for(let i=0;i<20000;i++){
  const ax=Math.random()*WORLD_SIZE,ay=Math.random()*WORLD_SIZE,edge=i%4===0;   // a quarter of the pairs sit right on a region border
  const x=edge?Math.round(ax/REGION_SIZE)*REGION_SIZE+(Math.random()-.5)*4:ax,y=edge?Math.round(ay/REGION_SIZE)*REGION_SIZE+(Math.random()-.5)*4:ay;
  const bx=Math.max(0,Math.min(WORLD_SIZE,x+(Math.random()*2-1)*NEIGHBOUR_REACH)),by=Math.max(0,Math.min(WORLD_SIZE,y+(Math.random()*2-1)*NEIGHBOUR_REACH));
  assert.ok(regionsAround(x,y).includes(regionOf(bx,by)));assert.ok(regionsAround(bx,by).includes(regionOf(Math.max(0,Math.min(WORLD_SIZE,x)),Math.max(0,Math.min(WORLD_SIZE,y)))));
 }
});
test('the regions migration and its schema mirror exist',async()=>{
 assert.match(await readFile('drizzle/0004_regions.sql','utf8'),/CREATE TABLE `regions`/);
 assert.match(await readFile('db/schema.ts','utf8'),/export const regions = sqliteTable\('regions'/);
});

const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
const ask=(env,player,route,body)=>worker.fetch(new Request('http://127.0.0.1/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),env);
test('every failure answers JSON with a Russian message, never a bare exception',async()=>{
 const lost=()=>{throw new Error('Network connection lost.');},broken={LOCAL_PREVIEW:'true',ASSETS:{fetch:lost},DB:{prepare:lost}};
 for(const route of ['api/catalog','api/state','api/wall','index.html','api/open']){
  const r=await ask(broken,'someone',route,route==='api/open'?{requestId:'r'.repeat(12)}:undefined),text=await r.text();
  assert.equal(r.status,503,route);assert.match(r.headers.get('content-type'),/json/);assert.match(JSON.parse(text).error,/[а-я]/);assert.doesNotMatch(text,/Network/);
 }
 // An error that brings its own odd `status` or is not an Error at all must not break the answer either.
 const odd={LOCAL_PREVIEW:'true',ASSETS:{fetch:asset},DB:{prepare(){throw Object.assign(new Error('upstream'),{status:'weird'});}}};
 const r=await ask(odd,'someone','api/state');assert.equal(r.status,503);assert.match((await r.json()).error,/[а-я]/);
 const nothing={LOCAL_PREVIEW:'true',ASSETS:{fetch:asset},DB:{prepare(){throw null;}}};
 assert.match((await (await ask(nothing,'someone','api/state')).json()).error,/[а-я]/);
 // Messages meant for the player still arrive with their own status.
 const none={LOCAL_PREVIEW:'true',ASSETS:{fetch:asset}};const gone=await ask(none,'someone','api/state');assert.equal(gone.status,503);assert.match((await gone.json()).error,/временно недоступна/);
});

// The worker's real SQL on a real SQLite, with D1's shape: every call yields first, so requests interleave
// between statements exactly where they can on D1, and a batch is one transaction.
async function wall(extra={}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
 const pause=()=>new Promise(r=>setTimeout(r,Math.random()*3));
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){await pause();return db.prepare(sql).get(...args)??null;},async all(){await pause();return {results:db.prepare(sql).all(...args)};},async run(){await pause();return db.prepare(sql).run(...args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){await pause();db.exec('BEGIN');try{for(const s of list)db.prepare(s.sql).run(...s.args);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
 return {db,env:{LOCAL_PREVIEW:'true',ASSETS:{fetch:asset},DB,...extra}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const id=()=>crypto.randomUUID();
// The free kit is different for every player, one copy of each sticker: what this player holds, read from its state.
const heldBy=async(env,player)=>{const r=await ask(env,player,'api/state');assert.equal(r.status,200);const {inventory}=await r.json();return Object.keys(inventory).filter(id=>inventory[id]>0);};
// A test about one picture (several players meeting with the same footprint, or several copies in one hand) puts that
// picture into the player's hands itself: no kit has it for certain, and none has two of anything.
const hand=(db,player,stickerId,copies)=>{const inventory=JSON.parse(db.prepare('SELECT inventory FROM accounts WHERE id=?').get(player).inventory);inventory[stickerId]=copies;db.prepare('UPDATE accounts SET inventory=? WHERE id=?').run(JSON.stringify(inventory),player);};
test('placements far apart never make each other retry; a case opening ignores the wall entirely',{skip:!sqlite},async()=>{
 const {db,env}=await wall(),players=Array.from({length:64},(_,i)=>'far-'+i),own=[];
 for(const p of players)own.push((await heldBy(env,p))[0]);
 const cases=(await (await ask(env,players[0],'api/catalog')).json()).collections.sort((a,b)=>a.cost-b.cost);
 // Sixty-four placements 4000 apart (clear of the club quarter), and sixty-four other players open a case at the same time.
 const answers=await Promise.all(players.flatMap((p,i)=>[ask(env,p+'-opener','api/open',{requestId:id(),collectionId:cases[0].id}),ask(env,p,'api/place',{requestId:id(),stickerId:own[i],x:(i%8)*4000+2000,y:Math.floor(i/8)*4000+1000})]));
 for(const r of answers)assert.equal(r.status,200,await r.clone().text());
 const placed=(await Promise.all(answers.filter((_,i)=>i%2).map(r=>r.json()))).map(d=>d.placement);
 assert.equal(db.prepare('SELECT count(*) AS n FROM regions WHERE revision=1').get().n,64);assert.equal(db.prepare('SELECT count(*) AS n FROM regions').get().n,64);
 // Layers come from one counter: all different, and the counter ends on the highest.
 assert.deepEqual(placed.map(p=>p.layer).sort((a,b)=>a-b),Array.from({length:64},(_,i)=>i+1));
 assert.equal(db.prepare('SELECT revision FROM world WHERE id=1').get().revision,64);
 for(const p of placed)assert.equal(db.prepare('SELECT layer FROM placements WHERE id=?').get(p.id).layer,p.layer);
 // Openings alone leave every wall version where it was.
 await Promise.all(players.map(p=>ask(env,p,'api/open',{requestId:id(),collectionId:cases[0].id})));
 assert.equal(db.prepare('SELECT revision FROM world WHERE id=1').get().revision,64);assert.equal(db.prepare('SELECT sum(revision) AS n FROM regions').get().n,64);
});
test('forty players on one spot: the wall is what one-by-one application gives, nobody pays twice',{skip:!sqlite},async()=>{
 const {db,env}=await wall({DISABLE_SHIELDS:'true'}),players=Array.from({length:40},(_,i)=>'spot-'+i),stickerId='legacy-peepo-sad';
 for(const p of players){await ask(env,p,'api/state');hand(db,p,stickerId,3);}
 // On a region corner, so four regions are guarded at once.
 const answers=await Promise.all(players.map(p=>ask(env,p,'api/place',{requestId:id(),stickerId,x:4000,y:6000})));
 const done=[];for(const r of answers){assert.ok([200,409].includes(r.status));const d=await r.json();if(r.status===200)done.push(d);else assert.match(d.error,/[а-я]/);}
 const places=done.filter(d=>d.kind==='place'),attacks=done.filter(d=>d.kind==='attack');
 assert.equal(places.length+attacks.length,done.length);assert.ok(done.length>=2);
 // Equal commons cancel out: place, destroy, place, destroy ... so the counts differ by at most one.
 assert.ok(places.length-attacks.length===0||places.length-attacks.length===1);assert.ok(attacks.every(d=>d.destroyed));
 assert.equal(new Set(attacks.map(d=>d.targetId)).size,attacks.length);assert.ok(attacks.every(d=>places.some(p=>p.placement.id===d.targetId)));
 const left=db.prepare('SELECT id FROM placements WHERE hp>0').all().map(r=>r.id);
 assert.deepEqual(left.sort(),places.map(d=>d.placement.id).filter(i=>!attacks.some(d=>d.targetId===i)).sort());
 // A destroyed sticker stays until it is hidden completely; on one exact spot that takes two stickers above it.
 assert.ok(db.prepare('SELECT count(*) AS n FROM placements WHERE hp=0').get().n<=2);
 assert.equal(new Set(places.map(d=>d.placement.layer)).size,places.length);
 for(const [i,p] of players.entries()){const kit=JSON.parse(db.prepare('SELECT inventory FROM accounts WHERE id=?').get(p).inventory);assert.equal(kit[stickerId],answers[i].status===200?2:3);}
 assert.equal(db.prepare('SELECT count(*) AS n FROM actions WHERE applied=0').get().n,0);assert.equal(db.prepare('SELECT count(*) AS n FROM actions').get().n,done.length);
});
test('a repeated requestId is applied once and answers the same; nothing is spent that is not owned',{skip:!sqlite},async()=>{
 const {db,env}=await wall(),[stickerId]=await heldBy(env,'twice');
 const place={requestId:id(),stickerId,x:9000,y:9000};
 const same=await Promise.all([...Array.from({length:8},()=>ask(env,'twice','api/place',place))].map(async r=>[(await r).status,await (await r).json()]));
 same.push(await ask(env,'twice','api/place',place).then(async r=>[r.status,await r.json()]));
 const ok=same.filter(([status])=>status===200);assert.ok(ok.length>=2);assert.ok(same.every(([status])=>status===200||status===409));
 for(const [,d] of ok)assert.deepEqual(d,ok[0][1]);
 assert.equal(db.prepare('SELECT count(*) AS n FROM placements').get().n,1);assert.equal(db.prepare('SELECT layer FROM placements').get().layer,ok[0][1].placement.layer);
 assert.ok(!(stickerId in JSON.parse(db.prepare('SELECT inventory FROM accounts WHERE id=?').get('twice').inventory)));
 // Three copies of one sticker of the kit, twelve simultaneous placements in twelve different regions: at most three go through.
 const [spent]=await heldBy(env,'greedy');hand(db,'greedy',spent,3);
 const many=await Promise.all(Array.from({length:12},(_,i)=>ask(env,'greedy','api/place',{requestId:id(),stickerId:spent,x:1000+i*2000,y:21000})));
 const through=many.filter(r=>r.status===200).length,left=JSON.parse(db.prepare('SELECT inventory FROM accounts WHERE id=?').get('greedy').inventory);
 assert.ok(through>=1&&through<=3);assert.equal(left[spent]||0,3-through);assert.ok(through<3||!(spent in left));assert.equal(db.prepare('SELECT count(*) AS n FROM placements WHERE owner=?').get('greedy').n,through);
 // Coins: the same opening sent ten times is charged once.
 const cases=(await (await ask(env,'twice','api/catalog')).json()).collections.sort((a,b)=>a.cost-b.cost),opening={requestId:id(),collectionId:cases[0].id};
 const before=db.prepare('SELECT balance FROM accounts WHERE id=?').get('twice').balance;
 const drops=await Promise.all(Array.from({length:10},()=>ask(env,'twice','api/open',opening).then(async r=>[r.status,await r.json()])));
 const got=drops.filter(([status])=>status===200);assert.ok(got.length>=1);for(const [,d] of got)assert.equal(d.sticker.id,got[0][1].sticker.id);
 assert.equal(db.prepare('SELECT balance FROM accounts WHERE id=?').get('twice').balance,before-cases[0].cost);
});
test('a sticker beaten by its edge stays on the wall until it is covered completely',{skip:!sqlite},async()=>{
 const {db,env}=await wall({DISABLE_SHIELDS:'true'}),stickerId='legacy-peepo-sad';
 for(const p of ['edge-a','edge-b','edge-c']){await ask(env,p,'api/state');hand(db,p,stickerId,2);}
 const first=await (await ask(env,'edge-a','api/place',{requestId:id(),stickerId,x:12000,y:12000})).json();
 // The same sticker touching it by a strip: both lose all HP, the first one is still drawn.
 const hit=await (await ask(env,'edge-b','api/place',{requestId:id(),stickerId,x:12060,y:12000})).json();
 assert.equal(hit.kind,'attack');assert.ok(hit.destroyed);
 assert.equal(db.prepare('SELECT hp FROM placements WHERE id=?').get(first.placement.id).hp,0);
 const seen=await (await ask(env,'edge-c','api/wall?x=12000&y=12000&width=800&height=800')).json();
 assert.ok(seen.placements.some(p=>p.id===first.placement.id&&p.hp===0));
 // A sticker put next to it over the same strip takes the free place and does not erase it.
 const side=await (await ask(env,'edge-b','api/place',{requestId:id(),stickerId,x:12060,y:12000})).json();
 assert.equal(side.kind,'place');assert.deepEqual(side.removed,[]);
 assert.ok(db.prepare('SELECT 1 FROM placements WHERE id=?').get(first.placement.id));
});
