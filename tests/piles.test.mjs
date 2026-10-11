import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import worker from '../worker/index.js';
import {RARITIES,NEIGHBOUR_REACH,footprintSize,overlaps,placementOutcome,hiddenUnder,hiddenAmong,coverFrames,regionOf,regionsAround} from '../public/rules.js';

// A pile of destroyed stickers must cost a paste nothing and hide nothing from it. The security review of 9 October
// 2026 built a staircase of destroyed stickers a hundredth of a pixel apart (two pastes make one, none is ever
// erased) and every paste over it took time that grew with the square of the pile. Here: what a paste reads of the
// wall and how much it weighs are fixed numbers; every sticker that stands is always read, so a shield still refuses
// and a live sticker is still fought under and beside any pile; ordinary play erases exactly what it erased before.
// The worker's real code and SQL on SQLite (D1's shape: each call yields, a batch is one transaction).
const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
const MIGRATION='0016_paste_sight.sql';
// without: the database has not had the migration of this file yet. reads: every read a paste made of the stickers
// near it, as sent and as answered; a statement the database refused is there too, with no rows.
async function wall(extra={},{without=false}={}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:'),batches=[],reads=[];
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')&&!(without&&f===MIGRATION)).sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
 const near=sql=>/FROM placements/.test(sql)&&/BETWEEN/.test(sql);
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){return db.prepare(sql).get(...args)??null;},
  async all(){if(!near(sql))return {results:db.prepare(sql).all(...args)};const read={sql,args,rows:null};reads.push(read);read.rows=db.prepare(sql).all(...args);return {results:read.rows};},
  async run(){return db.prepare(sql).run(...args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){batches.push(list.map(s=>s.sql));db.exec('BEGIN');try{for(const s of list)db.prepare(s.sql).run(...s.args);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
 return {db,batches,reads,layer:0,ctx:{waitUntil(){}},env:{LOCAL_PREVIEW:'true',SIM_GRANT:'true',ASSETS:{fetch:asset},DB,...extra}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const id=()=>crypto.randomUUID();
const ask=(w,player,route,body)=>worker.fetch(new Request('http://127.0.0.1/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),w.env,w.ctx);
const get=async(w,player,route,body)=>{const r=await ask(w,player,route,body);return {status:r.status,...await r.json()};};
const catalog=JSON.parse(await readFile('public/catalog.json','utf8')),cases=JSON.parse(await readFile('public/collections.json','utf8')).sort((a,b)=>a.cost-b.cost),byId=new Map(catalog.map(s=>[s.id,s]));
const of=rarity=>catalog.find(s=>!s.caseExcluded&&s.collectionId===cases[0].id&&s.rarity===rarity&&(!s.visualIdentity||s.visualIdentity===s.id));
const COMMON=of('common'),RARE=of('rare'),EPIC=of('epic'),MYTHIC=of('mythic');
const shape=(s,x,y,rotation=0)=>({...footprintSize(s,s.size),size:s.size,rotation,x,y});
// A sticker of the wall as the worker weighs it.
const weighed=r=>({...footprintSize(byId.get(r.sticker_id),r.size),id:r.id,rarity:byId.get(r.sticker_id).rarity,x:r.x,y:r.y,size:r.size,rotation:r.rotation,hp:r.hp,shieldUntil:r.shield_until,layer:r.layer});
const around=(w,x,y)=>w.db.prepare('SELECT * FROM placements WHERE x BETWEEN ? AND ? AND y BETWEEN ? AND ?').all(x-NEIGHBOUR_REACH,x+NEIGHBOUR_REACH,y-NEIGHBOUR_REACH,y+NEIGHBOUR_REACH).map(weighed);
async function players(w,hands){for(const [p,inventory] of Object.entries(hands)){await get(w,p,'api/state');w.db.prepare('UPDATE accounts SET inventory=?,revision=revision+1 WHERE id=?').run(JSON.stringify(inventory),p);}}
// Stickers put on the wall by hand, each above everything put before it. hp 0: destroyed. shield: until when.
function put(w,sticker,x,y,{hp=RARITIES[sticker.rarity].hp,shield=1,owner='victim',rotation=0}={}){
 const key=id();w.db.prepare('INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) VALUES (?,?,?,?,?,?,?,?,?,?,1,?)').run(key,sticker.id,owner,x,y,sticker.size,rotation,hp,RARITIES[sticker.rarity].hp,shield,++w.layer);return key;
}
// The reviewer's staircase: n destroyed stickers, each a hundredth of a pixel to the right of the one under it.
const pile=(w,x,y,n,sticker=COMMON)=>Array.from({length:n},(_,i)=>put(w,sticker,x+i*.01,y,{hp:0}));
const settle=w=>w.db.prepare('INSERT INTO world (id,revision) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision').run(w.layer);
const calm=w=>w.db.prepare('DELETE FROM rate_limits').run();
const count=(w,where='1',...args)=>w.db.prepare(`SELECT count(*) AS n FROM placements WHERE ${where}`).get(...args).n;
// Every sticker that stands with its centre within reach of a paste, by the database itself.
const standing=(w,x,y)=>w.db.prepare('SELECT id FROM placements WHERE hp>0 AND x BETWEEN ? AND ? AND y BETWEEN ? AND ?').all(x-NEIGHBOUR_REACH,x+NEIGHBOUR_REACH,y-NEIGHBOUR_REACH,y+NEIGHBOUR_REACH).map(r=>r.id).sort();
// A paste, with what stood within its reach the moment before it (w.stood). It goes up straight, as every paste does
// since 10 October 2026.
const paste=(w,player,sticker,x,y)=>{calm(w);w.reads.length=0;w.stood=standing(w,x,y);return get(w,player,'api/place',{requestId:id(),stickerId:sticker.id,x,y});};
// A sticker pasted before that day may lie turned, and what is pasted now is decided against it as it lies. The server
// no longer pastes one turned, so a sticker it has just put up is turned by hand, in the database.
const turn=(w,key,rotation)=>w.db.prepare('UPDATE placements SET rotation=? WHERE id=?').run(rotation,key);
// The most destroyed stickers a paste is handed, and the most one paste erases (FALLEN_NEAR, ERASED_AT_ONCE in the worker).
const FALLEN_NEAR=600,ERASED_AT_ONCE=50;
const AT={x:9000,y:20000};   // the corner of four wall squares, clear of the club quarter

// hiddenUnder as it was written before 9 October 2026, word for word: what the new text must still answer.
function hiddenUnderWas(d,covers,n=6,core=.8){
 const inside=(c,x,y,k)=>{const a=-(c.rotation||0)*Math.PI/180,dx=x-c.x,dy=y-c.y;return Math.abs(dx*Math.cos(a)-dy*Math.sin(a)-(c.ox||0))<=(c.w??c.size)*k/2&&Math.abs(dx*Math.sin(a)+dy*Math.cos(a)-(c.oy||0))<=(c.h??c.size)*k/2;};
 const a=(d.rotation||0)*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a),w=d.w??d.size,h=d.h??d.size;
 for(let i=0;i<n;i++)for(let j=0;j<n;j++){
  const u=(d.ox||0)+w*(i/(n-1)-.5),v=(d.oy||0)+h*(j/(n-1)-.5),x=d.x+u*cos-v*sin,y=d.y+u*sin+v*cos;
  if(!covers.some(c=>inside(c,x,y,core))&&covers.filter(c=>inside(c,x,y,1.0001)).length<2)return false;
 }
 return true;
}
function rng(seed){let a=seed>>>0;return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}

test('hiddenUnder answers what its text before the change answered; a count that runs out can only keep a sticker',()=>{
 const rand=rng(20261009),sizes=Object.values(RARITIES).map(r=>r.size);
 const one=spread=>{const size=sizes[Math.floor(rand()*sizes.length)],bare=rand()<.3,w=bare?size:size*(.07+rand()*.93),h=bare?size:size*(.07+rand()*.93);return {x:1000+(rand()-.5)*spread,y:1000+(rand()-.5)*spread,size,rotation:rand()<.4?0:Math.round(rand()*720-360),...(bare?{}:{w,h,ox:(rand()-.5)*(size-w),oy:(rand()-.5)*(size-h)})};};
 let hidden=0,seen=0;
 for(let i=0;i<40000;i++){
  // A loose crowd, a tight one, the staircase (copies a hair apart), and covers that end exactly on the sticker's
  // own edges or the hair of 1.0001 past them.
  const kind=i%4,d=one(0),k=Math.floor(rand()*rand()*14);
  const covers=Array.from({length:k},(_,j)=>kind===0?one(300):kind===1?one(30):kind===2?{...d,x:d.x+(j+1)*(rand()<.5?.01:rand()*.01),y:d.y+(rand()<.5?0:(rand()-.5)*.02)}:{...d,x:d.x+[0,d.size*.00005,-d.size*.00005,d.size*.1,-(d.w??d.size)*.1,(d.w??d.size)*.10001][j%6],...(rand()<.3?{size:d.size*1.25,w:(d.w??d.size)*1.25,h:(d.h??d.size)*1.25}:{})});
  const was=hiddenUnderWas(d,covers);was?hidden++:seen++;
  assert.equal(hiddenUnder(d,covers),was,JSON.stringify({d,covers}));
  if(i%5)continue;
  // The same in two steps; a part of the covers picked by number is that part alone; a count large enough changes
  // nothing and one too small never turns "can be seen" into "hidden".
  const frames=coverFrames(covers),part=covers.map((_,n)=>n).filter(()=>rand()<.6),plenty={left:1e9},short={left:Math.floor(rand()*150)};
  assert.equal(hiddenAmong(d,frames),was);assert.equal(hiddenAmong(d,frames,Int32Array.from(part)),hiddenUnderWas(d,part.map(n=>covers[n])));
  assert.equal(hiddenAmong(d,frames,null,6,plenty),was);assert.ok(plenty.left<=1e9);
  if(hiddenAmong(d,frames,null,6,short))assert.ok(was&&short.left>=0);
 }
 assert.ok(hidden>5000&&seen>5000,'both answers are well tried: '+hidden+' hidden, '+seen+' seen');
});

// What the paste just made was handed: one read that answered, all that stands within reach in it, and of the
// destroyed no more than FALLEN_NEAR.
function handed(w){
 const answered=w.reads.filter(r=>r.rows);assert.equal(answered.length,1,'one read of the wall near the paste');
 const rows=answered[0].rows,up=rows.filter(r=>r.hp>0),down=rows.filter(r=>!(r.hp>0));
 assert.deepEqual(up.map(r=>r.id).sort(),w.stood,'every sticker that stands within reach is read');
 assert.ok(down.length<=FALLEN_NEAR,down.length+' destroyed stickers handed to one paste');assert.equal(new Set(rows.map(r=>r.id)).size,rows.length,'no row twice');
 return {rows,up,down};
}
// Four piles of thousands of destroyed stickers, one in each square round the corner, each fresher than everything
// else and nearer the corner than most. Under one lies a shielded sticker, under another a live rare, and live commons
// stand all round: in rows 150 apart, on the very edge of the paste's reach, and a hair outside it.
async function underPiles(piles){
 const w=await wall();await players(w,{victim:{},a:{[COMMON.id]:9},b:{[COMMON.id]:9}});
 const grid=[];for(let i=-3;i<=3;i++)for(let j=-3;j<=3;j++)if(i||j)grid.push([i*150,j*150]);
 const until=Date.now()+9e8,marks={};
 for(const [dx,dy] of grid){const here=dx===-150&&dy===-150?'shielded':dx===150&&dy===150?'rare':null;
  const key=put(w,here==='rare'?RARE:COMMON,AT.x+dx,AT.y+dy,here==='shielded'?{shield:until}:{});if(here)marks[here]=key;}
 marks.edges=[[-NEIGHBOUR_REACH,40],[NEIGHBOUR_REACH,-40],[40,NEIGHBOUR_REACH],[-40,-NEIGHBOUR_REACH]].map(([dx,dy])=>put(w,COMMON,AT.x+dx,AT.y+dy));
 marks.outside=[[-NEIGHBOUR_REACH-.5,190],[190,NEIGHBOUR_REACH+.5]].map(([dx,dy])=>put(w,COMMON,AT.x+dx,AT.y+dy));
 if(piles)for(const [dx,dy] of [[-150,-150],[150,150],[-150,150],[150,-150]])pile(w,AT.x+dx,AT.y+dy,piles);
 settle(w);return {w,marks,until};
}

test('under and beside piles of thousands of destroyed stickers a shield still refuses and a live sticker is still fought',{skip:!sqlite},async()=>{
 const {w,marks,until}=await underPiles(2600),{w:bare,marks:plain}=await underPiles(0);
 assert.equal(new Set(regionsAround(AT.x,AT.y)).size,4);assert.equal(count(w,'hp<=0'),4*2600);assert.equal(count(w,'hp>0'),count(bare,'hp>0'));
 // The piles lie over the two: fresher than them, exactly on them, and more of them than one paste is ever handed.
 assert.ok(overlaps(shape(COMMON,AT.x-150,AT.y-150),shape(COMMON,AT.x-150+25.99,AT.y-150)));
 const before={wall:count(w),actions:w.db.prepare('SELECT count(*) AS n FROM actions').get().n,regions:JSON.stringify(w.db.prepare('SELECT * FROM regions ORDER BY id').all()),account:JSON.stringify(w.db.prepare("SELECT balance,inventory,revision FROM accounts WHERE id='a'").get())};
 // A paste on the shielded sticker: refused by that very sticker, nothing spent, nothing stored, nothing moved.
 const refused=await paste(w,'a',COMMON,AT.x-150,AT.y-150),clear=await paste(bare,'a',COMMON,AT.x-150,AT.y-150);
 assert.deepEqual([refused.status,refused.kind,refused.target.id,refused.target.shieldUntil],[200,'shield',marks.shielded,until]);assert.deepEqual([clear.kind,clear.target.id],['shield',plain.shielded]);
 const sawRefusal=handed(w);assert.equal(sawRefusal.down.length,FALLEN_NEAR);assert.ok(sawRefusal.up.some(r=>r.id===marks.shielded));
 assert.deepEqual({wall:count(w),actions:w.db.prepare('SELECT count(*) AS n FROM actions').get().n,regions:JSON.stringify(w.db.prepare('SELECT * FROM regions ORDER BY id').all()),account:JSON.stringify(w.db.prepare("SELECT balance,inventory,revision FROM accounts WHERE id='a'").get())},before);
 // The same from the side: a paste that only touches the shielded sticker by an edge, with the pile between them.
 const reach=footprintSize(COMMON,COMMON.size).w*.6,grazed=await paste(w,'a',COMMON,AT.x-150+reach,AT.y-150);assert.ok(overlaps(shape(COMMON,AT.x-150+reach,AT.y-150),shape(COMMON,AT.x-150,AT.y-150)));
 assert.deepEqual([grazed.kind,grazed.target.id],['shield',marks.shielded]);handed(w);
 // A paste on the live rare under the other pile: it is fought, number for number as on a wall with no pile at all.
 const fought=await paste(w,'b',COMMON,AT.x+150,AT.y+150),same=await paste(bare,'b',COMMON,AT.x+150,AT.y+150);
 assert.equal(fought.kind,'attack');assert.deepEqual(fought.fights.map(f=>[f.id,f.damage,f.hp,f.destroyed]),[[marks.rare,30,RARITIES.rare.hp-30,false]]);
 assert.deepEqual(same.fights.map(f=>[f.damage,f.hp,f.destroyed]),fought.fights.map(f=>[f.damage,f.hp,f.destroyed]));assert.deepEqual([fought.untouched,fought.removed],[same.untouched,same.removed]);
 assert.equal(w.db.prepare('SELECT hp FROM placements WHERE id=?').get(marks.rare).hp,RARITIES.rare.hp-30);handed(w);
 // A paste in the middle, between the piles: everything that stands within reach is read, the stickers on the very
 // edge of reach too and the ones a hair outside not, exactly as before; of 10 400 destroyed ones, 600.
 const middle=await paste(w,'a',COMMON,AT.x,AT.y),seen=handed(w);
 assert.equal(middle.kind,'place');assert.deepEqual(middle.removed,[]);assert.equal(seen.down.length,FALLEN_NEAR);
 for(const key of marks.edges)assert.ok(seen.up.some(r=>r.id===key),'on the edge of reach');for(const key of marks.outside)assert.ok(!seen.rows.some(r=>r.id===key),'outside reach');
 assert.equal(seen.up.length,48+4);
 // Pastes all over the place, of every size, onto a wall whose stickers lie turned: every one that stands is turned
 // first, and so is every one a paste puts up (turn). Each paste is decided as the rule decides it from the whole
 // wall near it, every destroyed sticker counted in: the same refusal by the same sticker, the same fights in the
 // same order with the same numbers. Whatever a paste touches, it was handed all that stands.
 const rand=rng(7),angle=rng(8);await players(w,{c:{[COMMON.id]:40,[RARE.id]:40,[EPIC.id]:40,[MYTHIC.id]:40}});const kinds={};let met=0;
 for(const r of w.db.prepare('SELECT id FROM placements WHERE hp>0').all())turn(w,r.id,Math.round(angle()*90-45));
 for(let i=0;i<80;i++){
  const s=[COMMON,RARE,EPIC,MYTHIC][i%4],x=AT.x+Math.round(rand()*900-450),y=AT.y+Math.round(rand()*900-450),rotation=Math.round(rand()*90-45);
  const near=around(w,x,y),due=placementOutcome(shape(s,x,y),near,{hp:RARITIES[s.rarity].hp,rarity:s.rarity},Date.now()),d=await paste(w,'c',s,x,y);
  assert.equal(d.status,200,JSON.stringify(d).slice(0,200));handed(w);kinds[d.kind]=(kinds[d.kind]||0)+1;
  assert.equal(d.kind,due.kind,'paste '+i);
  if(due.kind==='shield')assert.equal(d.target.id,due.target.id);else assert.deepEqual(d.fights.map(f=>[f.id,f.damage,f.hp]),due.fights.map(f=>[f.target.id,f.damage,f.hp]),'paste '+i);
  met+=near.some(c=>c.hp>0&&c.rotation&&overlaps(shape(s,x,y),c));
  if(d.placement){assert.equal(d.placement.rotation,0);turn(w,d.placement.id,rotation);}
 }
 assert.ok(met>40,`${met} of the 80 pastes landed on a live sticker that lay turned`);
 assert.ok(kinds.shield>3&&kinds.place>0&&kinds.attack>3&&kinds.conquer>3,JSON.stringify(kinds));
});

test('what one paste costs does not grow with the pile: rows, statements and time',{skip:!sqlite},async()=>{
 // The same paste over a staircase of 300 destroyed stickers and over one of 6 000: the smaller is already more
 // than a paste weighs through, so the larger must cost the same. (Before, 6 000 took some four hundred times longer.)
 async function over(n){
  const w=await wall();await players(w,{a:{[COMMON.id]:50}});pile(w,AT.x+200,AT.y+200,n);settle(w);
  const times=[];let last;
  for(let run=0;run<6;run++){
   w.batches.length=0;const t=performance.now();last=await paste(w,'a',COMMON,AT.x+200,AT.y+200);times.push(performance.now()-t);
   assert.equal(last.kind,'place');assert.deepEqual(last.removed,[]);
   // The paste's own batch, the one that stores its answer: one time in fifty a small batch of housekeeping follows
   // it (the spare sweep at the end of mutate), and that one is not the paste's.
   last.read=handed(w);last.statements=w.batches.findLast(b=>b.some(sql=>sql.startsWith('INSERT OR IGNORE INTO actions'))).length;
   // The wall is put back, so that every run meets the same pile.
   w.db.prepare('DELETE FROM placements WHERE id=?').run(last.placement.id);
  }
  return {ms:Math.min(...times),rows:last.read.rows.length,statements:last.statements,left:count(w)};
 }
 const small=await over(300),large=await over(6000),none=await over(0);
 assert.equal(small.rows,300);assert.equal(large.rows,FALLEN_NEAR);assert.equal(large.left,6000,'a staircase is not hidden by one more sticker: nothing is erased');
 assert.equal(large.statements,small.statements);assert.equal(large.statements,none.statements,'one batch of the same size whatever lies under the paste');
 // The rows and the statements above are the bound itself; the clock only has to tell a bounded paste from the old one
 // (hundreds of times slower), with room for a machine that is running the other test files at the same moment.
 assert.ok(large.ms<small.ms*20+50,`a paste over 6 000 took ${large.ms.toFixed(1)} ms, over 300 ${small.ms.toFixed(1)} ms`);
});

test('a pile goes fifty at a time under stickers that cover it; a destroyed sticker out of sight stays, and goes once it is in sight',{skip:!sqlite},async()=>{
 const w=await wall({DISABLE_SHIELDS:'true'}),cover=catalog.find(s=>!s.caseExcluded&&s.rarity==='mythic'&&(!s.visualIdentity||s.visualIdentity===s.id)&&[0,13,26].every(x=>hiddenUnder(shape(COMMON,x,0),[shape(s,13,0)]))&&hiddenUnder(shape(COMMON,0,0),[shape(s,0,0)]));assert.ok(cover);
 await players(w,{a:{[cover.id]:9,[COMMON.id]:9},b:{[cover.id]:9}});
 // In one square: an old destroyed common by itself, and 400 px away a pile of 2 600 fresher ones (a square shows a
 // paste its 2 000 freshest: the old one is past them).
 const far={x:AT.x+300,y:AT.y+700},at={x:AT.x+700,y:AT.y+700};assert.equal(regionOf(far.x,far.y),regionOf(at.x,at.y));
 const old=put(w,COMMON,far.x,far.y,{hp:0}),heap=pile(w,at.x,at.y,2600);settle(w);
 // A sticker that covers the old one completely is pasted on it. The paste was not shown it: it stays, as a row
 // nobody sees, and the answer does not name it.
 const blind=await paste(w,'a',cover,far.x,far.y);assert.equal(blind.kind,'place');assert.deepEqual(blind.removed,[]);assert.equal(count(w,'id=?',old),1);
 assert.ok(!handed(w).rows.some(r=>r.id===old));
 // A sticker that covers the pile: fifty of the pile are erased and named; the next paste there takes fifty more.
 const first=await paste(w,'a',cover,at.x+13,at.y);assert.equal(first.kind,'place');assert.equal(first.removed.length,ERASED_AT_ONCE);
 assert.ok(first.removed.every(key=>heap.includes(key)));assert.equal(count(w,'hp<=0'),2600-ERASED_AT_ONCE+1);
 const second=await paste(w,'b',cover,at.x+13,at.y);assert.equal(second.kind,'attack','two of one rarity: both are spent');
 assert.equal(second.removed.length,ERASED_AT_ONCE);assert.ok(second.removed.every(key=>heap.includes(key)&&!first.removed.includes(key)));
 for(const key of [...first.removed,...second.removed])assert.equal(count(w,'id=?',key),0);assert.equal(count(w,'id=?',first.placement.id),1,'the destroyed cover itself is in plain sight and stays');
 // Once the pile is down to what a square shows, the old sticker is in sight again and the next paste on it finds
 // it hidden (under the cover, which that paste destroys) and erases it.
 for(const key of heap.slice(0,700))w.db.prepare('DELETE FROM placements WHERE id=?').run(key);assert.ok(count(w,'hp<=0')<2000);
 const seen=await paste(w,'b',cover,far.x,far.y);assert.equal(seen.kind,'attack');assert.deepEqual(seen.removed,[old]);assert.equal(count(w,'id=?',old),0);
});

test('ordinary play: a paste erases exactly what the rule as it was written erases',{skip:!sqlite},async()=>{
 // One hot place, a thousand pastes one after another with no shields, every rarity, a third on spots already fought
 // over; half of the stickers they put up are left turned (turn), as ones pasted before 10 October 2026 may lie.
 // Before each paste the wall near it is read; after it, the rule's old text says what must have gone: every
 // destroyed sticker under the footprint that lies completely under the stickers above it.
 const w=await wall({DISABLE_SHIELDS:'true'}),rand=rng(99),pick=a=>a[Math.floor(rand()*a.length)],kit={common:[],rare:[],epic:[],legendary:[],mythic:[]};
 for(const r of Object.keys(kit))for(const s of catalog.filter(s=>!s.caseExcluded&&s.rarity===r&&!s.visualIdentity).slice(0,6))kit[r].push(s);
 await players(w,Object.fromEntries(['p0','p1','p2'].map(p=>[p,Object.fromEntries(Object.values(kit).flat().map(s=>[s.id,9999]))])));
 const rarity=()=>{const roll=rand()*100;return roll<70?'common':roll<90?'rare':roll<98?'epic':roll<99.8?'legendary':'mythic';},spots=[];
 let erased=0,most=0,fights=0,under=0;
 for(let i=0;i<1000;i++){
  const s=pick(kit[rarity()]),[x,y]=rand()<.3&&spots.length?pick(spots).map(v=>v+Math.round(rand()*40-20)):[AT.x+250+Math.round(rand()*360),AT.y+250+Math.round(rand()*360)],rotation=rand()<.5?0:Math.round(rand()*60-30);spots.push([x,y]);
  const rows=w.db.prepare('SELECT * FROM placements WHERE x BETWEEN ? AND ? AND y BETWEEN ? AND ?').all(x-NEIGHBOUR_REACH,x+NEIGHBOUR_REACH,y-NEIGHBOUR_REACH,y+NEIGHBOUR_REACH).map(weighed);
  const d=await paste(w,pick(['p0','p1','p2']),s,x,y);assert.equal(d.status,200,JSON.stringify(d).slice(0,200));handed(w);
  const proposal=shape(s,x,y),fallen=new Set(d.fights.filter(f=>f.destroyed).map(f=>f.id)),cover=d.placement?[shape(s,x,y)]:[];
  const due=rows.filter(c=>(c.hp<=0||fallen.has(c.id))&&overlaps(proposal,c)&&hiddenUnderWas(c,[...cover,...rows.filter(o=>o.layer>c.layer)])).map(c=>c.id);
  assert.ok(due.length<ERASED_AT_ONCE);assert.deepEqual([...d.removed].sort(),due.sort(),'paste '+i);
  erased+=due.length;most=Math.max(most,rows.filter(c=>c.hp<=0).length);fights+=d.fights.length;under+=rows.some(c=>c.rotation&&overlaps(proposal,c));
  if(d.placement&&rotation)turn(w,d.placement.id,rotation);
 }
 assert.ok(under>300,`${under} pastes landed on a sticker that lay turned`);
 assert.ok(erased>120&&most>60&&fights>600,`the run fought, piled up and erased: ${fights} fights, ${most} destroyed near one paste, ${erased} erased`);
});

test('migration 0016 only adds two indexes; the read goes by them, and without them answers the same',{skip:!sqlite},async()=>{
 const sql=(await readFile('drizzle/'+MIGRATION,'utf8')).replace(/^--.*$/gm,''),made=sql.split('\n').map(l=>l.trim()).filter(Boolean);
 assert.equal((await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort().at(-1),MIGRATION);
 assert.equal(made.length,2);for(const line of made)assert.match(line,/^CREATE INDEX placements_(standing|fallen) ON placements \(.+\) WHERE hp(>|<=)0;$/);
 const schema=await readFile('db/schema.ts','utf8');for(const name of ['placements_standing','placements_fallen'])assert.ok(schema.includes(name),name);
 // Both begin with the wall square of a sticker's centre, and that expression is regionOf: inside the wall, on its
 // edges and on the borders of squares, and for a coordinate no sticker should have.
 const square=made[0].match(/\((min\(.+\)),x,y\) WHERE/)[1];assert.ok(made[1].includes(`(${square},layer)`));
 const w=await wall(),rand=rng(5),at=w.db.prepare(`SELECT ${square} AS square FROM (SELECT ? AS x,? AS y)`);
 const points=[[0,0],[999.9999999999999,1000],[1000,999.9999999999999],[31999.99,31999.99],[32000,32000],[-5,40000],[16000.5,7.25]];
 for(let i=0;i<4000;i++)points.push(i%3?[rand()*32000,rand()*32000]:[Math.round(rand()*32)*1000+(rand()-.5)*1e-9*(i%2),Math.round(rand()*32)*1000-(i%2?0:1e-12)]);
 for(const [x,y] of points)assert.equal(at.get(x,y).square,regionOf(x,y),x+' '+y);
 // The same wall and the same pastes on a database with the migration and on one without.
 const lone=await wall({},{without:true});assert.ok(!lone.db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all().some(r=>/standing|fallen/.test(r.name)));
 const said=[];
 for(const db of [w,lone]){
  await players(db,{a:{[COMMON.id]:20,[RARE.id]:20,[EPIC.id]:20}});const until=Date.now()+9e8,keys=new Map();
  const name=key=>keys.get(key)??key,mark=(n,key)=>{keys.set(key,n);return key;};
  mark('shielded',put(db,COMMON,AT.x+330,AT.y+330,{shield:until}));mark('rare',put(db,RARE,AT.x-330,AT.y+330));pile(db,AT.x+100,AT.y-200,2300).forEach((key,i)=>mark('pile'+i,key));pile(db,AT.x-200,AT.y-200,40).forEach((key,i)=>mark('heap'+i,key));mark('lost',put(db,COMMON,AT.x-200.2,AT.y-200,{hp:0}));settle(db);
  const log=[];
  for(const [s,x,y] of [[COMMON,AT.x,AT.y],[COMMON,AT.x+330,AT.y+330],[COMMON,AT.x-330,AT.y+330],[EPIC,AT.x-330,AT.y+330],[EPIC,AT.x-200,AT.y-200],[EPIC,AT.x+113,AT.y-200]]){
   const d=await paste(db,'a',s,x,y);assert.equal(d.status,200);handed(db);if(d.placement)mark('new'+log.length,d.placement.id);
   log.push([d.kind,d.target?name(d.target.id):d.placement?.hp,(d.fights||[]).map(f=>[name(f.id),f.damage,f.hp]),(d.removed||[]).map(name).sort()]);}
  said.push(log);
 }
 assert.deepEqual(said[1],said[0]);assert.deepEqual(said[0].map(l=>l[0]),['place','shield','attack','conquer','place','place']);assert.ok(said[0][4][3].length>20,'the small heap went under the epic: '+said[0][4][3].length);
 // With the indexes the database goes by them alone: the stickers that stand of the guarded squares, and of each
 // square's destroyed ones the freshest, read in order with no sorting; the one sorting left is of what those gave.
 const read=w.reads.at(-1);assert.equal(w.reads.filter(r=>r.rows).length,1);assert.match(read.sql,/INDEXED BY placements_standing/);assert.match(read.sql,/INDEXED BY placements_fallen/);assert.ok(read.sql.includes(square),'the read spells the square as the indexes do');
 const plan=w.db.prepare('EXPLAIN QUERY PLAN '+read.sql).all(...read.args).map(r=>r.detail);
 assert.deepEqual([...new Set(plan.filter(l=>/placements/.test(l)).map(l=>l.replace(/ \(.*$/,'')))].sort(),['SEARCH placements USING INDEX placements_fallen','SEARCH placements USING INDEX placements_standing']);
 assert.equal(plan.filter(l=>/TEMP B-TREE/.test(l)).length,1);assert.equal(plan.filter(l=>/placements_fallen/.test(l)).length,4,'one look into each guarded square');
 // Without them the first statement names an index that is not there and is refused; the same statement without the
 // names answers, from the index the wall always had.
 const [refused,answered]=lone.reads.slice(-2);assert.equal(lone.reads.length,2);assert.equal(refused.rows,null);assert.match(refused.sql,/INDEXED BY/);assert.ok(!/INDEXED BY/.test(answered.sql));assert.equal(answered.sql,refused.sql.replaceAll(/ INDEXED BY \w+/g,''));
 const old=lone.db.prepare('EXPLAIN QUERY PLAN '+answered.sql).all(...answered.args).map(r=>r.detail).filter(l=>/placements/.test(l));
 assert.ok(old.length===5&&old.every(l=>/SEARCH placements USING INDEX placements_xy/.test(l)),old.join(' | '));
});
