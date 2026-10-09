import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import worker from '../worker/index.js';
import {RARITIES,CLUB_ZONE,CLUB_COINS,SHIELDED_LIMIT,footprintSize,overlaps,placementOutcome,inClubZone,regionOf} from '../public/rules.js';
import {BOUNTY_DAILY_CAP,BOUNTY_PER_KILL,bountyFor} from '../worker/retention.js';
import {funnelDay} from '../worker/funnel.js';

// The fight rule of 9 October 2026 on the real worker: a new sticker fights every live sticker it touches, the freshest
// first, with the HP the fight before left it. The owner's four examples number for number, the cases his rule leaves
// to arithmetic, the same request twice, and pastes that race over stickers they share. The worker's real code and SQL
// on SQLite with every migration applied (D1's shape: each call yields, a batch is one transaction).
const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
async function wall(extra={}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:'),batches=[];
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
 // Each call waits a whole number of milliseconds, 0 to 3 (a timer rounds anything below 1 up to 1): requests sent
 // together overtake one another differently every time.
 const pause=()=>new Promise(r=>setTimeout(r,Math.floor(Math.random()*4)));
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){await pause();return db.prepare(sql).get(...args)??null;},async all(){await pause();return {results:db.prepare(sql).all(...args)};},async run(){await pause();return db.prepare(sql).run(...args);}});
 // batches: the statements of every batch, as sent, so a test can count what one paste costs.
 const DB={prepare:sql=>statement(sql),async batch(list){await pause();batches.push(list.map(s=>s.sql));db.exec('BEGIN');try{for(const s of list)db.prepare(s.sql).run(...s.args);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
 return {db,batches,ctx:{waitUntil(){}},env:{LOCAL_PREVIEW:'true',SIM_GRANT:'true',ASSETS:{fetch:asset},DB,...extra}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const id=()=>crypto.randomUUID();
const ask=(w,player,route,body)=>worker.fetch(new Request('http://127.0.0.1/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),w.env,w.ctx);
const get=async(w,player,route,body)=>{const r=await ask(w,player,route,body);return {status:r.status,...await r.json()};};
const catalog=JSON.parse(await readFile('public/catalog.json','utf8')),cases=JSON.parse(await readFile('public/collections.json','utf8')).sort((a,b)=>a.cost-b.cost);
// One sticker of each rarity from the cheapest case, none of them an alias of another picture.
const of=rarity=>catalog.find(s=>!s.caseExcluded&&s.collectionId===cases[0].id&&s.rarity===rarity&&(!s.visualIdentity||s.visualIdentity===s.id));
const COMMON=of('common'),RARE=of('rare'),EPIC=of('epic'),LEGENDARY=of('legendary'),MYTHIC=of('mythic'),byId=new Map(catalog.map(s=>[s.id,s]));
const shape=(s,x,y,rotation=0)=>({...footprintSize(s,s.size),size:s.size,rotation,x,y});
// Players exist and hold exactly what a test hands them.
async function players(w,hands){for(const [p,inventory] of Object.entries(hands)){await get(w,p,'api/state');w.db.prepare('UPDATE accounts SET inventory=?,revision=revision+1 WHERE id=?').run(JSON.stringify(inventory),p);}}
// A sticker put on the wall by hand, its shield long over. Layers are the order the test names them in.
function put(w,sticker,owner,x,y,hp=RARITIES[sticker.rarity].hp,extra={}){
 const key=id(),layer=(w.db.prepare('SELECT coalesce(max(layer),0) AS n FROM placements').get().n||0)+1;
 w.db.prepare('INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) VALUES (?,?,?,?,?,?,0,?,?,?,1,?)').run(key,sticker.id,owner,x,y,sticker.size,hp,RARITIES[sticker.rarity].hp,extra.shieldUntil??1,layer);
 w.db.prepare('INSERT INTO world (id,revision) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision').run(layer);
 return key;
}
const hp=(w,key)=>w.db.prepare('SELECT hp FROM placements WHERE id=?').get(key)?.hp;
const row=(w,player)=>w.db.prepare('SELECT balance,inventory,bounty_day,bounty_earned,score_day,kills_today,placed_today FROM accounts WHERE id=?').get(player);
const told=d=>d.fights.map(f=>[f.id,f.damage,f.hp,f.destroyed]);
// A sticker the paste destroyed is either still on the wall with 0 HP or erased as fully covered, and then the answer names it.
const fallen=(w,d,key)=>hp(w,key)===0||(hp(w,key)===undefined&&d.removed.includes(key));
const AT={x:9500,y:20500};   // clear of the club quarter, in the middle of a region

test('the owner\'s four examples on the real worker, number for number',{skip:!sqlite},async()=>{
 const w=await wall(),start=500;
 await players(w,{victim:{},one:{[EPIC.id]:1},two:{[COMMON.id]:1},three:{[RARE.id]:1},four:{[LEGENDARY.id]:1}});
 // An epic (3 000 HP) over four commons (30 HP each): all four destroyed, the epic pasted with 2 880 HP, +40 coins.
 const four=[[-40,-40],[40,-40],[-40,40],[40,40]].map(([dx,dy])=>put(w,COMMON,'victim',AT.x+dx,AT.y+dy));
 for(const [dx,dy] of [[-40,-40],[40,-40],[-40,40],[40,40]])assert.ok(overlaps(shape(EPIC,AT.x,AT.y),shape(COMMON,AT.x+dx,AT.y+dy)));
 const epic=await get(w,'one','api/place',{requestId:id(),stickerId:EPIC.id,...AT});
 assert.equal(epic.kind,'conquer');assert.equal(epic.placement.hp,2880);assert.equal(epic.placement.maxHp,3000);
 assert.deepEqual(told(epic),[...four].reverse().map(key=>[key,30,0,true]),'freshest first');
 assert.deepEqual([epic.bounty,epic.bountyToday,epic.bountyCap,epic.balance],[40,40,BOUNTY_DAILY_CAP,start+40]);
 for(const key of four)assert.ok(fallen(w,epic,key),key);
 assert.equal(w.db.prepare('SELECT hp FROM placements WHERE id=?').get(epic.placement.id).hp,2880);
 assert.deepEqual([row(w,'one').balance,row(w,'one').kills_today,row(w,'one').placed_today,row(w,'one').inventory],[start+40,4,1,'{}']);
 // A common over two commons: the new one and the fresher of the two both burn, the older one is untouched.
 const older=put(w,COMMON,'victim',AT.x+2000,AT.y),fresher=put(w,COMMON,'victim',AT.x+2000,AT.y);
 const common=await get(w,'two','api/place',{requestId:id(),stickerId:COMMON.id,x:AT.x+2000,y:AT.y});
 assert.equal(common.kind,'attack');assert.ok(!('placement' in common));assert.deepEqual(told(common),[[fresher,30,0,true]]);
 assert.deepEqual([common.targetId,common.damage,common.hp,common.destroyed,common.untouched],[fresher,30,0,true,1]);
 assert.deepEqual([hp(w,fresher),hp(w,older)],[0,30]);assert.deepEqual(common.removed,[]);
 assert.deepEqual([common.bounty,common.balance,row(w,'two').kills_today,row(w,'two').placed_today,row(w,'two').inventory],[10,start+10,1,0,'{}']);
 assert.equal(w.db.prepare('SELECT count(*) AS n FROM placements WHERE owner=?').get('two').n,0,'a spent sticker leaves none of its own');
 // A rare (600) over a fresh common and an older rare (600): the common is destroyed, the rare is hit for 570 and
 // left with 30, the new rare burns.
 const oldRare=put(w,RARE,'victim',AT.x+4000,AT.y),freshCommon=put(w,COMMON,'victim',AT.x+4000,AT.y);
 const rare=await get(w,'three','api/place',{requestId:id(),stickerId:RARE.id,x:AT.x+4000,y:AT.y});
 assert.equal(rare.kind,'attack');assert.deepEqual(told(rare),[[freshCommon,30,0,true],[oldRare,570,30,false]]);
 assert.deepEqual([rare.targetId,rare.damage,rare.hp,rare.maxHp,rare.destroyed,rare.untouched],[oldRare,570,30,600,false,0]);
 assert.deepEqual([hp(w,oldRare),hp(w,freshCommon)],[30,0]);assert.deepEqual([rare.bounty,rare.balance,row(w,'three').kills_today],[10,start+10,1]);
 assert.equal(w.db.prepare('SELECT count(*) AS n FROM placements WHERE owner=?').get('three').n,0);
 // A legendary (15 000) over ten rares: all ten destroyed, pasted with 9 000 HP. Ten kills are paid up to the day's cap.
 const ten=Array.from({length:10},(_,i)=>put(w,RARE,'victim',AT.x+6000+(i%5-2)*20,AT.y+(i<5?-15:15)));
 const legendary=await get(w,'four','api/place',{requestId:id(),stickerId:LEGENDARY.id,x:AT.x+6000,y:AT.y});
 assert.equal(legendary.kind,'conquer');assert.equal(legendary.placement.hp,9000);assert.equal(legendary.placement.maxHp,15000);
 assert.deepEqual(told(legendary),[...ten].reverse().map(key=>[key,600,0,true]));for(const key of ten)assert.ok(fallen(w,legendary,key),key);
 assert.deepEqual([legendary.bounty,legendary.bountyToday,legendary.balance,row(w,'four').kills_today,row(w,'four').placed_today],[BOUNTY_DAILY_CAP,BOUNTY_DAILY_CAP,start+BOUNTY_DAILY_CAP,10,1]);
 // The victim, who did nothing, earned nothing and scored nothing; every answer was a plain 200 with no error.
 assert.deepEqual([row(w,'victim').balance,row(w,'victim').kills_today||0],[start,0]);
 for(const d of [epic,common,rare,legendary]){assert.equal(d.status,200);assert.ok(!('error' in d));}
});

test('the same paste sent again, and eight times at once, fights once: the same answer, the same wall, one reward',{skip:!sqlite},async()=>{
 const w=await wall();await players(w,{victim:{},twin:{[EPIC.id]:2},late:{[RARE.id]:1}});
 const four=[[-40,-40],[40,-40],[-40,40],[40,40]].map(([dx,dy])=>put(w,COMMON,'victim',AT.x+dx,AT.y+dy));
 const body={requestId:id(),stickerId:EPIC.id,...AT},twins=await Promise.all(Array.from({length:8},()=>get(w,'twin','api/place',body)));
 for(const t of twins){assert.equal(t.status,200,JSON.stringify(t));assert.deepEqual(t,twins[0]);}
 const d=twins[0];assert.equal(d.kind,'conquer');assert.equal(d.placement.hp,2880);assert.equal(d.fights.length,4);assert.equal(d.bounty,40);
 const wallNow=()=>JSON.stringify(w.db.prepare('SELECT id,hp,layer FROM placements ORDER BY id').all()),after=wallNow(),account=JSON.stringify(row(w,'twin'));
 assert.deepEqual([row(w,'twin').balance,row(w,'twin').kills_today,row(w,'twin').placed_today,JSON.parse(row(w,'twin').inventory)[EPIC.id]],[540,4,1,1]);
 assert.equal(w.db.prepare('SELECT count(*) AS n FROM placements WHERE owner=?').get('twin').n,1);
 // Later, and after the wall has moved on: the stored answer, and nothing done a second time.
 const again=await get(w,'twin','api/place',body);assert.deepEqual(again,d);assert.equal(wallNow(),after);assert.equal(JSON.stringify(row(w,'twin')),account);
 // What is stored is what the action did, the fights among it, and neither the balance nor the inventory.
 const stored=JSON.parse(w.db.prepare('SELECT result FROM actions WHERE owner=?').get('twin').result);
 assert.deepEqual(stored.fights,d.fights);assert.ok(!('balance' in stored)&&!('inventory' in stored));assert.equal(stored.placement.layer,d.placement.layer);
 // A spent sticker's answer is replayed the same way: the hit lands once.
 const target=put(w,RARE,'victim',AT.x+3000,AT.y),cover=put(w,COMMON,'victim',AT.x+3000,AT.y),hit={requestId:id(),stickerId:RARE.id,x:AT.x+3000,y:AT.y};
 const first=await get(w,'late','api/place',hit),second=await get(w,'late','api/place',hit);
 assert.equal(first.kind,'attack');assert.deepEqual(second,first);assert.deepEqual([hp(w,target),hp(w,cover)],[30,0]);assert.deepEqual([row(w,'late').balance,row(w,'late').kills_today,row(w,'late').inventory],[510,1,'{}']);
});

test('weaker blows partway, a destroyed sticker in the pile, and a paste that kills some and then dies',{skip:!sqlite},async()=>{
 const w=await wall();await players(w,{victim:{},chain:{[RARE.id]:2,[COMMON.id]:2},pile:{[RARE.id]:1},dies:{[RARE.id]:1}});
 // A rare works down a common, a wounded epic, a wounded legendary and a wounded mythic: 600 → 570 → 470 → 430 → 382.
 const m=put(w,MYTHIC,'victim',AT.x,AT.y,3),l=put(w,LEGENDARY,'victim',AT.x,AT.y,10),e=put(w,EPIC,'victim',AT.x,AT.y,100),c=put(w,COMMON,'victim',AT.x,AT.y);
 const chain=await get(w,'chain','api/place',{requestId:id(),stickerId:RARE.id,...AT});
 assert.equal(chain.kind,'conquer');assert.deepEqual(told(chain),[[c,30,0,true],[e,100,0,true],[l,10,0,true],[m,3,0,true]]);assert.equal(chain.placement.hp,382);assert.equal(chain.bounty,40);
 assert.deepEqual(chain.fights.map(f=>f.maxHp),[30,3000,15000,45000]);
 // The same against a legendary too strong for what is left: it takes 117 off its 200 and is spent; the mythic under it is not touched.
 const m2=put(w,MYTHIC,'victim',AT.x+2000,AT.y,3),l2=put(w,LEGENDARY,'victim',AT.x+2000,AT.y,200),e2=put(w,EPIC,'victim',AT.x+2000,AT.y,100),c2=put(w,COMMON,'victim',AT.x+2000,AT.y);
 const stopped=await get(w,'chain','api/place',{requestId:id(),stickerId:RARE.id,x:AT.x+2000,y:AT.y});
 assert.equal(stopped.kind,'attack');assert.deepEqual(told(stopped),[[c2,30,0,true],[e2,100,0,true],[l2,117,83,false]]);assert.equal(stopped.untouched,1);
 assert.deepEqual([hp(w,c2),hp(w,e2),hp(w,l2),hp(w,m2)],[0,0,83,3]);assert.deepEqual([stopped.targetId,stopped.damage,stopped.hp,stopped.maxHp,stopped.destroyed],[l2,117,83,15000,false]);
 // Chain so far: 4 kills, then 2: the cap of the day cuts the second reward to what is left of it.
 assert.deepEqual([stopped.bounty,stopped.bountyToday,row(w,'chain').kills_today,row(w,'chain').balance],[10,BOUNTY_DAILY_CAP,6,550]);
 // What is left of a sticker always takes at least 1 HP: a common with 7 HP left takes one off an epic and is spent.
 const e3=put(w,EPIC,'victim',AT.x+4000,AT.y,7),c3=put(w,COMMON,'victim',AT.x+4000,AT.y,23);
 const floor=await get(w,'chain','api/place',{requestId:id(),stickerId:COMMON.id,x:AT.x+4000,y:AT.y});
 assert.deepEqual(told(floor),[[c3,23,0,true],[e3,1,6,false]]);assert.equal(hp(w,e3),6);assert.equal(floor.bounty,0,'the cap is used up: a kill is still a kill, and pays nothing');
 assert.equal(row(w,'chain').kills_today,7);
 // A destroyed sticker is not fought: over a pile of a destroyed rare, a live common and a destroyed epic, the rare
 // fights the common alone and is pasted with 570.
 const deadLow=put(w,RARE,'victim',AT.x+6000,AT.y,0),live=put(w,COMMON,'victim',AT.x+6000,AT.y),deadTop=put(w,EPIC,'victim',AT.x+6000,AT.y,0);
 const pile=await get(w,'pile','api/place',{requestId:id(),stickerId:RARE.id,x:AT.x+6000,y:AT.y});
 assert.equal(pile.kind,'conquer');assert.deepEqual(told(pile),[[live,30,0,true]]);assert.equal(pile.placement.hp,570);assert.equal(pile.bounty,10);
 // The destroyed epic is bigger than the new rare and still seen: it stays, with nothing done to it.
 assert.equal(hp(w,deadTop),0);assert.ok(fallen(w,pile,live)&&fallen(w,pile,deadLow));
 // Only destroyed stickers under it: no fight at all, a plain paste.
 await players(w,{plain:{[COMMON.id]:1}});put(w,MYTHIC,'victim',AT.x+8000,AT.y,0);
 const plain=await get(w,'plain','api/place',{requestId:id(),stickerId:COMMON.id,x:AT.x+8000,y:AT.y});assert.equal(plain.kind,'place');assert.deepEqual(plain.fights,[]);assert.equal(plain.placement.hp,30);assert.ok(!('bounty' in plain));
 // A paste that kills some and then dies: a rare over a fresh common, a rare under it and a common under both. The
 // common is destroyed, the rare is left with 30, the oldest common is not reached, nothing is pasted.
 const deep=put(w,COMMON,'victim',AT.x+10000,AT.y),mid=put(w,RARE,'victim',AT.x+10000,AT.y),top=put(w,COMMON,'victim',AT.x+10000,AT.y);
 const dies=await get(w,'dies','api/place',{requestId:id(),stickerId:RARE.id,x:AT.x+10000,y:AT.y});
 assert.equal(dies.kind,'attack');assert.deepEqual(told(dies),[[top,30,0,true],[mid,570,30,false]]);assert.equal(dies.untouched,1);assert.deepEqual([hp(w,top),hp(w,mid),hp(w,deep)],[0,30,30]);
 assert.deepEqual([dies.bounty,row(w,'dies').kills_today,row(w,'dies').placed_today,row(w,'dies').inventory],[10,1,0,'{}']);assert.equal(w.db.prepare('SELECT count(*) AS n FROM placements WHERE owner=?').get('dies').n,0);
});

test('own stickers are fought like anyone\'s and pay nothing; the rest are paid until the day\'s cap, partly used or not',{skip:!sqlite},async()=>{
 const w=await wall(),day=funnelDay(Date.now());await players(w,{rival:{},me:{[EPIC.id]:3}});
 // 30 of the 50 coins of the day are earned already, two kills are scored.
 w.db.prepare('UPDATE accounts SET bounty_day=?,bounty_earned=30,score_day=?,kills_today=2,placed_today=5,balance=1000 WHERE id=?').run(day,day,'me');
 // From the bottom up: theirs, mine, theirs, mine, theirs.
 const spots=[[-40,-40],[40,-40],[-40,40],[40,40],[0,0]],keys=spots.map(([dx,dy],i)=>put(w,COMMON,i%2?'me':'rival',AT.x+dx,AT.y+dy));
 const d=await get(w,'me','api/place',{requestId:id(),stickerId:EPIC.id,...AT});
 assert.equal(d.kind,'conquer');assert.equal(d.placement.hp,3000-5*30);
 assert.deepEqual(d.fights.map(f=>[f.id,f.destroyed,!!f.own]),[...keys].reverse().map((key,i)=>[key,true,i%2===1]));
 assert.deepEqual(d.fights.filter(f=>!f.own).every(f=>!('own' in f)),true,'own is said only of the player\'s own');
 // Three of theirs: 30 coins by the price, 20 by what the day's cap has left.
 assert.deepEqual([d.bounty,d.bountyToday,d.bountyCap,d.balance],[20,50,50,1020]);assert.equal(bountyFor(30,3),20);
 assert.deepEqual([row(w,'me').bounty_earned,row(w,'me').kills_today,row(w,'me').placed_today,row(w,'me').balance],[50,5,6,1020]);
 // Past the cap: two more of theirs fall, the answer says 0 coins, the score still counts them.
 const more=[put(w,COMMON,'rival',AT.x+2000,AT.y-20),put(w,COMMON,'rival',AT.x+2000,AT.y+20)];
 const over=await get(w,'me','api/place',{requestId:id(),stickerId:EPIC.id,x:AT.x+2000,y:AT.y});
 assert.deepEqual([over.kind,over.bounty,over.bountyToday,over.balance,over.placement.hp],['conquer',0,50,1020,2940]);assert.equal(row(w,'me').kills_today,7);for(const key of more)assert.ok(fallen(w,over,key));
 // Only one's own under it: destroyed just the same, no reward in the answer at all, no kill scored.
 const mine=[put(w,COMMON,'me',AT.x+4000,AT.y-20),put(w,COMMON,'me',AT.x+4000,AT.y+20)];
 const own=await get(w,'me','api/place',{requestId:id(),stickerId:EPIC.id,x:AT.x+4000,y:AT.y});
 assert.equal(own.kind,'conquer');assert.equal(own.placement.hp,2940);assert.ok(!('bounty' in own)&&!('bountyToday' in own));assert.ok(own.fights.every(f=>f.own&&f.destroyed));
 assert.deepEqual([row(w,'me').kills_today,row(w,'me').placed_today,row(w,'me').balance,row(w,'me').bounty_earned],[7,8,1020,50]);for(const key of mine)assert.ok(fallen(w,own,key));
 // The next day the cap is whole again and one paste can take all of it.
 w.db.prepare("UPDATE accounts SET bounty_day='2020-01-01',score_day='2020-01-01',inventory=? WHERE id=?").run(JSON.stringify({[LEGENDARY.id]:1}),'me');
 for(let i=0;i<7;i++)put(w,COMMON,'rival',AT.x+6000+(i-3)*15,AT.y);
 const next=await get(w,'me','api/place',{requestId:id(),stickerId:LEGENDARY.id,x:AT.x+6000,y:AT.y});
 assert.deepEqual([next.kind,next.fights.length,next.bounty,next.bountyToday,next.placement.hp],['conquer',7,50,50,15000-7*30]);assert.deepEqual([row(w,'me').kills_today,row(w,'me').placed_today,row(w,'me').bounty_earned],[7,1,50]);
});

test('a shield on any sticker under the footprint refuses the whole paste: nothing spent, nobody hit, nothing stored',{skip:!sqlite},async()=>{
 const w=await wall();await players(w,{victim:{},me:{[LEGENDARY.id]:1}});
 const until=Date.now()+3600000,oldest=put(w,COMMON,'victim',AT.x-30,AT.y,30,{shieldUntil:until}),mid=put(w,RARE,'victim',AT.x,AT.y),dead=put(w,EPIC,'victim',AT.x,AT.y,0),top=put(w,COMMON,'victim',AT.x+30,AT.y);
 const before=JSON.stringify(w.db.prepare('SELECT * FROM placements ORDER BY id').all()),account=JSON.stringify(row(w,'me')),body={requestId:id(),stickerId:LEGENDARY.id,...AT};
 const d=await get(w,'me','api/place',body);
 assert.equal(d.status,200);assert.equal(d.kind,'shield');assert.equal(d.target.id,oldest);assert.equal(d.target.shieldUntil,until);assert.ok(!('fights' in d)&&!('removed' in d)&&!('bounty' in d));
 assert.deepEqual(d.inventory,{[LEGENDARY.id]:1});assert.equal(d.balance,500);
 assert.equal(JSON.stringify(w.db.prepare('SELECT * FROM placements ORDER BY id').all()),before);assert.equal(JSON.stringify(row(w,'me')),account);
 assert.equal(w.db.prepare('SELECT count(*) AS n FROM actions').get().n,0);assert.equal(w.db.prepare('SELECT count(*) AS n FROM regions').get().n,0);
 // The shield over, the same request is decided anew and fights all three live ones, the freshest first.
 w.db.prepare('UPDATE placements SET shield_until=1 WHERE id=?').run(oldest);
 const now=await get(w,'me','api/place',body);
 assert.equal(now.kind,'conquer');assert.deepEqual(told(now),[[top,30,0,true],[mid,600,0,true],[oldest,30,0,true]]);assert.equal(now.placement.hp,15000-660);assert.ok(fallen(w,now,dead));
});

test('the club quarter: a paste by a non-member is refused whole, a member\'s fights everything under it as anywhere',{skip:!sqlite},async()=>{
 const w=await wall(),Z=CLUB_ZONE,at={x:(Z.x0+Z.x1)/2,y:(Z.y0+Z.y1)/2};await players(w,{victim:{},guest:{[EPIC.id]:1},member:{[EPIC.id]:1}});
 assert.equal((await get(w,'member','api/sim-grant',{coins:CLUB_COINS})).club,true);assert.ok(inClubZone(shape(EPIC,at.x,at.y)));
 const three=[-40,0,40].map(dx=>put(w,COMMON,'victim',at.x+dx,at.y)),before=JSON.stringify(w.db.prepare('SELECT * FROM placements ORDER BY id').all());
 const no=await get(w,'guest','api/place',{requestId:id(),stickerId:EPIC.id,...at});
 assert.equal(no.status,403);assert.match(no.error,/квартал клуба/);assert.equal(JSON.stringify(w.db.prepare('SELECT * FROM placements ORDER BY id').all()),before);
 assert.deepEqual([row(w,'guest').inventory,row(w,'guest').balance,row(w,'guest').kills_today||0],[JSON.stringify({[EPIC.id]:1}),500,0]);
 // From outside, by an edge over the border: still the quarter, still refused, the stickers inside not hit.
 const edge={x:Z.x0-footprintSize(EPIC,EPIC.size).w/2+10-footprintSize(EPIC,EPIC.size).ox,y:at.y},inside=put(w,COMMON,'victim',Z.x0+30,at.y);
 assert.ok(inClubZone(shape(EPIC,edge.x,edge.y))&&overlaps(shape(EPIC,edge.x,edge.y),shape(COMMON,Z.x0+30,at.y)));
 assert.equal((await get(w,'guest','api/place',{requestId:id(),stickerId:EPIC.id,...edge})).status,403);assert.equal(hp(w,inside),30);
 const yes=await get(w,'member','api/place',{requestId:id(),stickerId:EPIC.id,...at});
 assert.equal(yes.kind,'conquer');assert.deepEqual(told(yes),[...three].reverse().map(key=>[key,30,0,true]));assert.equal(yes.placement.hp,2910);assert.equal(yes.bounty,30);
 assert.equal(row(w,'member').balance,500+CLUB_COINS+30);
});

test('one paste costs the same number of statements whether it fights one sticker or ten, and every region it changes is versioned',{skip:!sqlite},async()=>{
 const w=await wall();await players(w,{victim:{},a:{[LEGENDARY.id]:3},b:{[LEGENDARY.id]:1,[RARE.id]:1}});
 // Warm-up: an account's first paste and first reward carry their funnel marks; leave them out of the count.
 put(w,COMMON,'victim',3000,3500);assert.equal((await get(w,'a','api/place',{requestId:id(),stickerId:LEGENDARY.id,x:3000,y:3500})).bounty,10);await get(w,'b','api/place',{requestId:id(),stickerId:RARE.id,x:5000,y:3500});
 // n commons in a row under one legendary, in the middle of a region: all fought, all destroyed, all hidden by it.
 const cost=async(player,n,x)=>{for(let i=0;i<n;i++)put(w,COMMON,'victim',x+(i-(n-1)/2)*8,AT.y);w.batches.length=0;const d=await get(w,player,'api/place',{requestId:id(),stickerId:LEGENDARY.id,x,y:AT.y});assert.equal(d.kind,'conquer');assert.equal(d.fights.length,n);assert.equal(d.removed.length,n);
  const batch=w.batches.find(list=>list.some(sql=>sql.startsWith('INSERT OR IGNORE INTO actions')));return {all:batch.length,wall:batch.filter(sql=>/^(UPDATE|DELETE FROM|INSERT INTO) placements/.test(sql)).map(sql=>sql.split(' ').slice(0,2).join(' '))};};
 const one=await cost('a',1,AT.x),ten=await cost('a',10,AT.x+3000);
 assert.equal(ten.all,one.all,'ten stickers under a paste cost the batch what one does');assert.deepEqual(one.wall,['UPDATE placements','DELETE FROM','INSERT INTO']);assert.deepEqual(ten.wall,one.wall,'one statement for all the destroyed, one for all the erased, one for the new sticker');
 // A spent sticker: one statement for all it destroyed, one for the sticker it left damaged.
 await players(w,{c:{[RARE.id]:1}});for(const [s,h] of [[LEGENDARY,15000],[COMMON,30],[COMMON,30],[COMMON,30]])put(w,s,'victim',AT.x+6000,AT.y,h);
 w.batches.length=0;const spent=await get(w,'c','api/place',{requestId:id(),stickerId:RARE.id,x:AT.x+6000,y:AT.y});assert.equal(spent.kind,'attack');assert.deepEqual(spent.fights.map(f=>f.destroyed),[true,true,true,false]);
 const batch=w.batches.find(list=>list.some(sql=>sql.startsWith('INSERT OR IGNORE INTO actions')));
 assert.equal(batch.filter(sql=>sql.startsWith('UPDATE placements')).length,2);assert.equal(batch.filter(sql=>sql.startsWith('INSERT INTO placements')).length,0);
 // Four stickers whose centres lie in four different regions, under one paste on the corner where the regions meet:
 // each of the four regions gets a new version, so a paste racing over any one of them is decided again.
 const corner={x:20000,y:20000},quad=[[-12,-12],[12,-12],[-12,12],[12,12]],revision=key=>w.db.prepare('SELECT revision FROM regions WHERE id=?').get(key)?.revision||0;
 const regions=quad.map(([dx,dy])=>regionOf(corner.x+dx,corner.y+dy));assert.equal(new Set(regions).size,4);
 for(const [dx,dy] of quad)put(w,COMMON,'victim',corner.x+dx,corner.y+dy);
 const before=regions.map(revision),d=await get(w,'b','api/place',{requestId:id(),stickerId:LEGENDARY.id,...corner});
 assert.equal(d.fights.length,4);assert.deepEqual(regions.map(revision),before.map(n=>n+1));
 // A spent sticker leaves none of its own to mark the place: the regions of the sticker it destroyed and of the one
 // it only wounded are versioned all the same, each its own.
 await players(w,{d:{[RARE.id]:1}});const far={x:24000,y:20500},wounded=put(w,RARE,'victim',far.x-20,far.y),killed=put(w,COMMON,'victim',far.x+20,far.y),two=[regionOf(far.x-20,far.y),regionOf(far.x+20,far.y)];
 assert.notEqual(two[0],two[1]);const was=two.map(revision),hit=await get(w,'d','api/place',{requestId:id(),stickerId:RARE.id,...far});
 assert.deepEqual(told(hit),[[killed,30,0,true],[wounded,570,30,false]]);assert.deepEqual(two.map(revision),was.map(n=>n+1));
 // A sticker destroyed by its edge and still seen, lying in another region than the sticker pasted over it: its region
 // is versioned as well as the new sticker's.
 await players(w,{e:{[RARE.id]:1}});const poking=put(w,COMMON,'victim',26030,20500),pair=[regionOf(25950,20500),regionOf(26030,20500)];assert.notEqual(pair[0],pair[1]);
 const had=pair.map(revision),won=await get(w,'e','api/place',{requestId:id(),stickerId:RARE.id,x:25950,y:20500});
 assert.equal(won.kind,'conquer');assert.deepEqual(won.removed,[]);assert.equal(hp(w,poking),0);assert.deepEqual(pair.map(revision),had.map(n=>n+1));
});

// What the rules say two pastes do, one after the other: the wall each leaves, the outcome of each.
function serial(start,pastes,now){
 let placed=start.map(p=>({...p}));const kinds=[];
 for(const [i,p] of pastes.entries()){
  const o=placementOutcome(p.proposal,placed,p.sticker,now);kinds.push(o.kind);
  if(o.kind==='shield')continue;
  for(const f of o.fights)placed=placed.map(q=>q.id===f.target.id?{...q,hp:f.hp}:q);
  if(o.kind!=='attack')placed.push({...p.proposal,id:'new-'+p.owner,owner:p.owner,rarity:p.sticker.rarity,hp:o.attackerHp,maxHp:p.sticker.hp,shieldUntil:p.shielded?now+1e9:0,layer:1000+i});
 }
 return {kinds,hp:Object.fromEntries(placed.map(q=>[q.id,q.hp]))};
}
test('two players pasting at the same moment over stickers they share: the wall is what one of the two orders gives, never a mix',{skip:!sqlite},async()=>{
 // Three commons in a row; A's rare lies over the first two, B's over the last two, and the two rares overlap. With
 // shields the second to commit is turned away by the first one's shield; without them it fights what the first left.
 const seen=new Set();
 for(const shields of [true,false])for(let round=0;round<16;round++){
  const w=await wall(shields?{}:{DISABLE_SHIELDS:'true'});await players(w,{victim:{},a:{[RARE.id]:1},b:{[EPIC.id]:1}});
  const xs=[AT.x-70,AT.x,AT.x+70],keys=xs.map(x=>put(w,COMMON,'victim',x,AT.y)),pa={x:AT.x-40,y:AT.y},pb={x:AT.x+40,y:AT.y};
  const start=xs.map((x,i)=>({...shape(COMMON,x,AT.y),id:keys[i],owner:'victim',rarity:'common',hp:30,maxHp:30,shieldUntil:1,layer:i+1}));
  const A={owner:'a',sticker:{...RARE,hp:600},proposal:shape(RARE,pa.x,pa.y),shielded:shields},B={owner:'b',sticker:{...EPIC,hp:3000},proposal:shape(EPIC,pb.x,pb.y),shielded:shields};
  assert.ok(overlaps(A.proposal,start[0])&&overlaps(A.proposal,start[1])&&overlaps(B.proposal,start[1])&&overlaps(B.proposal,start[2])&&overlaps(A.proposal,B.proposal));
  const [da,db]=await Promise.all([get(w,'a','api/place',{requestId:id(),stickerId:RARE.id,...pa}),get(w,'b','api/place',{requestId:id(),stickerId:EPIC.id,...pb})]);
  assert.equal(da.status,200,JSON.stringify(da));assert.equal(db.status,200,JSON.stringify(db));
  const now=Date.now(),orders=[serial(start,[A,B],now),serial(start,[B,A],now)].map((s,i)=>({kinds:i?[s.kinds[1],s.kinds[0]]:s.kinds,hp:s.hp}));
  // The wall as it is: a row erased as fully covered was destroyed, so it reads as 0 HP.
  const real={};for(const key of keys)real[key]=hp(w,key)??0;
  for(const [owner,d] of [['a',da],['b',db]])if(d.placement)real['new-'+owner]=hp(w,d.placement.id)??0;
  const match=orders.findIndex(o=>o.kinds[0]===da.kind&&o.kinds[1]===db.kind&&Object.keys({...o.hp,...real}).every(key=>(o.hp[key]??-1)===(real[key]??-1)));
  assert.ok(match>=0,`round ${round} shields ${shields}: ${da.kind}/${db.kind} ${JSON.stringify(real)} is neither ${JSON.stringify(orders)}`);seen.add(match);
  // The two orders end differently, so the match says which of the two players got there first.
  assert.notDeepEqual(orders[0],orders[1]);
  // Coins and scores are those of that order: each sticker destroyed is paid once, to the one who destroyed it.
  const destroyed=[da,db].flatMap(d=>(d.fights||[]).filter(f=>f.destroyed).map(f=>f.id));assert.equal(new Set(destroyed).size,destroyed.length,'no sticker destroyed twice');
  for(const [owner,d] of [['a',da],['b',db]]){const theirs=(d.fights||[]).filter(f=>f.destroyed&&!f.own).length;assert.equal(d.bounty??0,theirs*BOUNTY_PER_KILL);assert.equal(row(w,owner).balance,500+theirs*BOUNTY_PER_KILL);assert.equal(row(w,owner).kills_today||0,theirs);assert.equal(row(w,owner).inventory,d.kind==='shield'?JSON.stringify({[owner==='a'?RARE.id:EPIC.id]:1}):'{}');}
 }
 // Over thirty-two rounds each of the two got there first at least once: a race, not a queue.
 assert.deepEqual([...seen].sort(),[0,1]);
});

test('a storm of pastes over one small place, replays among them: HP, coins, stickers and scores all reconcile',{skip:!sqlite},async()=>{
 // The place is the corner where four regions meet, so the stickers a paste changes lie in regions other than its own.
 const w=await wall({DISABLE_SHIELDS:'true'}),names=Array.from({length:10},(_,i)=>'storm-'+i),kit=[COMMON,COMMON,RARE,RARE,EPIC,LEGENDARY],START={[COMMON.id]:8,[RARE.id]:8,[EPIC.id]:5,[LEGENDARY.id]:3},ARENA={x:10000,y:20000};
 await players(w,Object.fromEntries(names.map(n=>[n,START])));
 const answers=[],sent=[],pick=list=>list[Math.floor(Math.random()*list.length)];
 // First, one after another, two pastes whose outcome is certain, so that the storm is never without them: a legendary
 // over four commons, and a rare that destroys a common and is spent on the rare beside it.
 const one=async(player,sticker,dx,dy)=>{const body={requestId:id(),stickerId:sticker.id,x:ARENA.x+dx,y:ARENA.y+dy,rotation:0};sent.push({player,body});const d=await get(w,player,'api/place',body);answers.push({player,body,d});return d;};
 for(const [i,[dx,dy]] of [[-50,-40],[50,-40],[-50,40],[50,40]].entries())assert.equal((await one(names[i],COMMON,dx,dy)).kind,'place');
 assert.equal((await one(names[4],LEGENDARY,0,0)).fights.length,4);
 assert.equal((await one(names[5],RARE,-62,260)).kind,'place');assert.equal((await one(names[6],COMMON,47,260)).kind,'place');
 assert.deepEqual((await one(names[7],RARE,0,260)).fights.map(f=>f.destroyed),[true,false]);
 for(let wave=0;wave<6;wave++){
  const burst=[];
  for(const player of names)for(let i=0;i<2;i++){
   // One time in five an earlier request of this player is sent again as it was.
   const old=sent.filter(s=>s.player===player),again=old.length&&Math.random()<.2?pick(old):null;
   const have=JSON.parse(row(w,player).inventory),sticker=pick(kit.filter(s=>have[s.id]>0));if(!again&&!sticker)continue;
   const body=again?.body||{requestId:id(),stickerId:sticker.id,x:ARENA.x+Math.round(Math.random()*360-180),y:ARENA.y+Math.round(Math.random()*360-180),rotation:Math.floor(Math.random()*24)*15};
   if(!again)sent.push({player,body});
   burst.push(get(w,player,'api/place',body).then(d=>answers.push({player,body,d})));
  }
  await Promise.all(burst);
 }
 // Every answer is a paste done (200), the wall having changed too often (409) or a copy already spent (400): no fault.
 for(const a of answers)assert.ok([200,400,409,429].includes(a.d.status),JSON.stringify(a.d));
 const done=new Map();   // requestId → the answer; every repeat of it must be the same answer
 for(const a of answers.filter(a=>a.d.status===200)){const {balance,inventory,...did}=a.d,key=a.player+' '+a.body.requestId;if(done.has(key))assert.deepEqual(did,done.get(key).did,'a repeated request answered differently');else done.set(key,{player:a.player,body:a.body,did});}
 const acts=[...done.values()];assert.ok(acts.length>60,`only ${acts.length} pastes went through`);
 assert.ok(acts.filter(a=>a.did.fights.length>1).length>=2,'pastes that fought several stickers');assert.ok(acts.some(a=>a.did.kind==='attack'&&a.did.fights.length>1),'a paste that destroyed some and was then spent');
 // The wall. Every sticker ever pasted, by the answers; its HP after every fight that names it.
 const born=new Map(acts.filter(a=>a.did.placement).map(a=>[a.did.placement.id,a.did.placement])),fights=new Map(),erased=new Set(acts.flatMap(a=>a.did.removed));
 for(const a of acts)for(const f of a.did.fights){assert.ok(born.has(f.id),'a fight with a sticker nobody pasted');if(!fights.has(f.id))fights.set(f.id,[]);fights.get(f.id).push(f);}
 for(const [key,p] of born){
  // Its fights, the one that left it most HP first, take it down step by step from what it was pasted with: no blow
  // was decided from a stale wall, none is lost, none lands twice.
  let left=p.hp;const list=(fights.get(key)||[]).sort((a,b)=>b.hp-a.hp);
  for(const f of list){assert.ok(left>0,'a destroyed sticker was fought again');assert.equal(f.hp,left-f.damage,`${key}: ${JSON.stringify(list)}`);assert.equal(f.destroyed,f.hp===0);assert.equal(f.maxHp,p.maxHp);left=f.hp;}
  const stored=hp(w,key);
  if(stored===undefined)assert.ok(erased.has(key)&&left===0,'a row is gone only when destroyed and named as removed');else assert.equal(stored,left,key);
 }
 assert.equal(w.db.prepare('SELECT count(*) AS n FROM placements').get().n,[...born.keys()].filter(key=>!erased.has(key)).length);
 const rows=w.db.prepare('SELECT * FROM placements').all(),live=rows.filter(r=>r.hp>0).map(r=>({...shape(byId.get(r.sticker_id),r.x,r.y,r.rotation),id:r.id}));
 assert.equal(new Set(rows.map(r=>r.layer)).size,rows.length,'every sticker has a layer of its own');
 // The rule's own mark on the wall: no live sticker lies over another live one any more. Under the old rule the
 // lower of the two would have been buried alive.
 for(const a of live)for(const b of live)if(a.id<b.id)assert.ok(!overlaps(a,b),`two live stickers overlap: ${a.id} ${b.id}`);
 // The accounts. A copy spent per paste, coins for each sticker of another player destroyed up to the cap, the scores.
 for(const player of names){
  const mine=acts.filter(a=>a.player===player),account=row(w,player),inventory={...START};
  for(const a of mine)inventory[a.body.stickerId]--;for(const key of Object.keys(inventory))if(!inventory[key])delete inventory[key];
  assert.deepEqual(JSON.parse(account.inventory),inventory,player);
  const theirs=mine.reduce((n,a)=>n+a.did.fights.filter(f=>f.destroyed&&!f.own).length,0),paid=mine.reduce((n,a)=>n+(a.did.bounty||0),0);
  assert.equal(paid,Math.min(BOUNTY_DAILY_CAP,theirs*BOUNTY_PER_KILL),player);assert.equal(account.balance,500+paid);assert.equal(account.bounty_earned||0,paid);
  assert.equal(account.kills_today||0,theirs);assert.equal(account.placed_today||0,mine.filter(a=>a.did.placement).length);
  // own is said of the player's own stickers and of no others.
  for(const a of mine)for(const f of a.did.fights)assert.equal(!!f.own,born.get(f.id).owner===player);
 }
 assert.equal(w.db.prepare('SELECT count(*) AS n FROM actions WHERE applied=1').get().n,acts.length);
 assert.ok(SHIELDED_LIMIT>0);
});
