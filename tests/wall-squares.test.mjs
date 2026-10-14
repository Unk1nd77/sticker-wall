import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import worker from '../worker/index.js';
import admin from '../admin/index.js';
import {forgetAttempts} from '../admin/tools.js';
import {readSquares,squareRead,forgetWall,SQUARE_FALLEN,SNAPSHOT_MS,BATCH_MAX,CARD_MS,SQUARES} from '../worker/wall-read.js';
import {overviewTick,overviewTile,overviewList} from '../worker/overview.js';
import {READ_LIMIT,READ_WINDOW_MS} from '../worker/rate-limit.js';
import {RARITIES,CLUB_COINS,REGION_SIZE,REGION_SPAN,regionOf,footprintSize,extendPrice} from '../public/rules.js';
import {ownPictures} from '../worker/pictures.js';

// The wall read by squares (worker/wall-read.js): /api/wall/rev, /api/wall/sq and /api/wall/who on the real worker,
// with the owner's tools on the same database. SQLite with every migration applied, in D1's shape: each call yields,
// a batch is one transaction that answers with one result per statement. A Map stands in for the data centre's cache
// (the Cache API) and keeps what the real one would keep; the clock every part of the server reads is held still and
// moved by hand. What is held here: the answers field by field; that the squares a page has gathered are the wall,
// after every kind of change; that nothing a request says can put a wrong square into a cache; what a flood costs.
const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
const migrations=await Promise.all((await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort().map(async f=>[f,(await readFile('drizzle/'+f,'utf8')).replaceAll('--> statement-breakpoint','')]));
const KEY='test-only-owner-key-0123456789',TOOLS='https://tools.example',SITE='https://wall.example',SIGHT='0016_paste_sight.sql';
// without: migrations the database has not had yet. jitter: each call waits 0 to 2 ms, so requests sent together
// overtake one another. log: every statement sent, alone or in a batch, how many rows the reads gave back, and the
// squares each read of squares asked about.
async function wall(extra={},{without=[],jitter=false}={}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:'),log={batches:[],squares:[],single:[],rows:0,count(){return this.single.length+this.batches.reduce((n,b)=>n+b.length,0);}};
 for(const [file,sql] of migrations)if(!without.includes(file))db.exec(sql);
 const pause=jitter?()=>new Promise(r=>setTimeout(r,Math.floor(Math.random()*3))):()=>Promise.resolve();
 const one=(sql,args)=>{if(!/^\s*SELECT|RETURNING/i.test(sql))return {results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}};const results=db.prepare(sql).all(...args);log.rows+=results.length;return {results,meta:{}};};
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){log.single.push(sql);await pause();return db.prepare(sql).get(...args)??null;},async all(){log.single.push(sql);await pause();return one(sql,args);},async run(){log.single.push(sql);await pause();return one(sql,args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){log.batches.push(list.map(s=>s.sql));const asked=list.filter(s=>/FROM regions WHERE id IN/.test(s.sql)).flatMap(s=>s.args);if(asked.length)log.squares.push(asked);await pause();db.exec('BEGIN');try{const out=list.map(s=>one(s.sql,s.args));db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 forgetWall();forgetAttempts();
 // What the worker leaves to finish after an answer (writing to the cache) is gathered, and a test waits for it.
 const ctx={jobs:[],waitUntil(job){this.jobs.push(job);}};
 return {db,log,ctx,settle:()=>Promise.all(ctx.jobs.splice(0)),env:{LOCAL_PREVIEW:'true',SIM_GRANT:'true',ASSETS:{fetch:asset},DB,...extra},tools:{ADMIN_KEY:KEY,ASSETS:{fetch:asset},DB,MAIN_URL:SITE}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const id=()=>crypto.randomUUID();
// The clock held still. Everything the server calls time (the game's clock, the snapshot's age, a card's, a cache
// entry's) reads Date.now, so moving this moves all of them together.
function stopped(t,start=Date.UTC(2026,9,11,12)){const real=Date.now;assert.match(String(real),/native code/,'the clock is stopped once a test');let now=start;Date.now=()=>now;t.after(()=>{Date.now=real;delete globalThis.caches;});return {get now(){return now;},pass(ms){now+=ms;return now;}};}
// The data centre's cache as the Cache API behaves: an entry is kept under its whole address, only if the answer
// says it may be kept (a max-age, and neither no-store nor private nor a cookie), and for as long as it says.
function edge(){
 const kept=new Map(),calls={match:0,put:0};
 const address=key=>{const url=new URL(typeof key==='string'?key:key.url);assert.match(url.protocol,/^https?:$/);return url.href;};
 const cache={kept,calls,keys:()=>[...kept.keys()].sort(),
  async match(key){calls.match++;const url=address(key),entry=kept.get(url);if(!entry)return undefined;if(Date.now()>=entry.until){kept.delete(url);return undefined;}return new Response(entry.body,{headers:entry.headers});},
  async put(key,response){
   calls.put++;const url=address(key),rule=response.headers.get('Cache-Control')||'',age=/(?:^|[\s,])(?:s-maxage|max-age)=(\d+)/.exec(rule),body=await response.text();
   if(response.status!==200||response.headers.has('Set-Cookie')||/no-store|no-cache|private/.test(rule)||!age||!Number(age[1]))return;
   kept.set(url,{body,headers:[...response.headers],until:Date.now()+Number(age[1])*1000});}};
 globalThis.caches={default:cache};return cache;
}
// The game as a local preview player (no addresses, no limits per address), and a read of the wall by anyone at all:
// the answer as sent, as read, and where it came from.
const ask=(w,player,route,body)=>worker.fetch(new Request('http://127.0.0.1/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),w.env,w.ctx);
const get=async(w,player,route,body)=>{const r=await ask(w,player,route,body);return {status:r.status,...await r.json()};};
const opened=async r=>{const text=await r.text();return {status:r.status,from:r.headers.get('X-Wall'),headers:r.headers,text,body:JSON.parse(text)};};
const read=async(w,route)=>opened(await ask(w,'anyone',route));
// The game in the production shape: players are cookies, addresses come in CF-Connecting-IP.
const visit=(w,ip,route,{cookie,headers={},method='GET'}={})=>worker.fetch(new Request(SITE+'/'+route,{method,headers:{'CF-Connecting-IP':ip,...(cookie?{Cookie:'sw_session='+cookie}:{}),...headers}}),w.env,w.ctx);
// The owner's tools, signed in; a session that ran out while the clock was moved is opened again.
const call=(w,route,{body,cookie}={})=>admin.fetch(new Request(TOOLS+route,{method:body!==undefined?'POST':'GET',headers:{'CF-Connecting-IP':'203.0.113.9',...(body!==undefined?{'Content-Type':'application/json',Origin:TOOLS}:{}),...(cookie?{Cookie:cookie}:{})},body:body!==undefined?JSON.stringify(body):undefined}),w.tools);
function owner(w){
 let cookie;const signIn=async()=>{const r=await call(w,'/login',{body:{key:KEY}});assert.equal(r.status,200,await r.clone().text());cookie=r.headers.get('Set-Cookie').split(';')[0];};
 return async(route,body)=>{if(!cookie)await signIn();let r=await call(w,route,{body,cookie});if(r.status===401){await signIn();r=await call(w,route,{body,cookie});}assert.equal(r.status,200,route+' '+await r.clone().text());return r.json();};
}
const catalog=JSON.parse(await readFile('public/catalog.json','utf8')),retired=JSON.parse(await readFile('public/retired-catalog.json','utf8')),cases=JSON.parse(await readFile('public/collections.json','utf8')).sort((a,b)=>a.cost-b.cost);
// The server hands out its own address of every picture on another site (worker/pictures.js): so do the files here.
ownPictures([...catalog,...retired]);
const costOf=new Map(cases.map(c=>[c.id,c.cost])),caseCost=s=>costOf.get(s.collectionId)||cases[0].cost;
// One sticker of each rarity from the cheapest case, none of them an alias of another picture; more of a kind with n.
const of=(rarity,n=0,from=cases[0])=>catalog.filter(s=>!s.caseExcluded&&s.collectionId===from.id&&s.rarity===rarity&&(!s.visualIdentity||s.visualIdentity===s.id))[n];
const COMMON=of('common'),RARE=of('rare'),EPIC=of('epic'),LEGENDARY=of('legendary'),MYTHIC=of('mythic'),RETIRED=retired[0];
// A sticker as a square names it, written from the catalog files by this test's own hand.
const hit=s=>s.hitBounds?[s.hitBounds.x,s.hitBounds.y,s.hitBounds.width,s.hitBounds.height,s.hitBounds.sourceWidth,s.hitBounds.sourceHeight]:null;
const named=s=>[s.id,s.name,s.url,s.rarity,s.size,caseCost(s),hit(s)];
async function players(w,hands,balance){for(const [p,inventory] of Object.entries(hands)){await get(w,p,'api/state');w.db.prepare('UPDATE accounts SET inventory=?,balance=coalesce(?,balance),revision=revision+1 WHERE id=?').run(JSON.stringify(inventory),balance??null,p);}}
const paste=(w,player,sticker,x,y)=>get(w,player,'api/place',{requestId:id(),stickerId:sticker.id,x,y});
// A sticker put on the wall by hand the way the game leaves one: above everything before it, with its square and the
// wall's counter moved in the same transaction. (Stickers pasted before a rule changed are made this way: turned
// ones, retired ones.) bump:false is a sticker written past the game, which nothing here should ever do.
function put(w,sticker,x,y,{hp=RARITIES[sticker.rarity].hp,owner='hand',rotation=0,shield=1,placed=1,key=id(),bump=true}={}){
 w.db.exec('BEGIN');
 const layer=(w.db.prepare('SELECT revision FROM world WHERE id=1').get()?.revision||0)+1;
 w.db.prepare('INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(key,sticker.id,owner,x,y,sticker.size,rotation,hp,RARITIES[sticker.rarity].hp,shield,placed,layer);
 w.db.prepare('INSERT INTO world (id,revision) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision').run(layer);
 if(bump)w.db.prepare('INSERT INTO regions (id,revision) VALUES (?,1) ON CONFLICT(id) DO UPDATE SET revision=revision+1').run(regionOf(x,y));
 w.db.exec('COMMIT');return key;
}
const COLUMNS='id,sticker_id,owner,x,y,size,hp,max_hp,shield_until,placed_at,layer,extensions,rotation';
// What the squares must hold, read straight from the table: every sticker that stands, and of the destroyed ones of
// each square the SQUARE_FALLEN freshest (the bound the squares are sent with). Lowest layer first.
function truth(w){
 const fallen=new Map();
 return w.db.prepare(`SELECT ${COLUMNS} FROM placements ORDER BY layer DESC`).all().filter(r=>{if(r.hp>0)return true;const sq=regionOf(r.x,r.y),n=(fallen.get(sq)||0)+1;fallen.set(sq,n);return n<=SQUARE_FALLEN;}).map(r=>({...r})).reverse();
}
// The stickers of a square as rows of the table again.
const unpacked=sq=>sq.p.map(p=>({id:p[0],sticker_id:sq.s[p[1]][0],owner:sq.o[p[2]],x:p[3],y:p[4],size:p[5],hp:p[6],max_hp:p[7],shield_until:p[8],placed_at:p[9],layer:p[10],extensions:p[11],rotation:p[12]??0}));
// A page as public/wall-data.js is to be: it keeps squares by number, sends back the w and p it was last given, and
// asks for a square only when the poll shows a version above the one it holds, BATCH_MAX squares a request.
function page(w,reader=read){
 const held=new Map();let last=null;
 return {held,get last(){return last;},
  async sync(){
   const rev=(await reader(w,'api/wall/rev'+(last?`?w=${last.w}&p=${last.p}`:''))).body;if(rev.same)return rev;
   if(last&&rev.c!==last.c)held.clear();
   last=rev;const want=rev.r.filter(([sq,v])=>!(held.get(sq)?.v>=v));
   for(let i=0;i<want.length;i+=BATCH_MAX){const answer=await reader(w,'api/wall/sq?q='+want.slice(i,i+BATCH_MAX).map(([sq,v])=>sq+'.'+v).join(','));assert.equal(answer.status,200,answer.text);for(const sq of answer.body.sq)held.set(sq.id,sq);}
   return rev;
  },
  rows:()=>[...held.values()].flatMap(unpacked).sort((a,b)=>a.layer-b.layer)};
}
function rng(seed){let a=seed>>>0;return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const AT={x:9000,y:20000};   // the corner of four wall squares, clear of the club quarter
// Of the batches sent, the ones that read stickers.
const wallReads=batches=>batches.filter(b=>b.some(sql=>/FROM placements/.test(sql)));

test('the answers, field by field: the poll, a square with a sticker of today, a turned one, a retired one, a longer shield; the cards',{skip:!sqlite},async t=>{
 const clock=stopped(t),w=await wall();
 await players(w,{ann:{[MYTHIC.id]:1}},1e6);
 // A wall nobody has touched.
 const empty=await read(w,'api/wall/rev');
 assert.equal(empty.status,200);assert.equal(empty.from,'db');
 assert.deepEqual(Object.keys(empty.body),['now','c','w','p','r','ov']);assert.deepEqual({...empty.body,c:0},{now:clock.now,c:0,w:0,p:0,r:[],ov:null});
 assert.match(empty.body.c,/^[0-9a-f]{8}$/);const mark=empty.body.c;
 for(const [name,value] of [['Cache-Control','no-store'],['X-Content-Type-Options','nosniff'],['Content-Type','application/json'],['Set-Cookie',null]])assert.equal(empty.headers.get(name),value,name);
 // A square nothing has ever changed is at version 0 and empty, and says so in the same shape as any other.
 const untouched=await read(w,'api/wall/sq?q=5.0');
 assert.equal(untouched.text,`{"c":"${mark}","sq":[{"id":5,"v":0,"w":0,"cut":0,"o":[],"s":[],"p":[]}]}`);
 assert.equal(untouched.headers.get('Cache-Control'),'no-store');assert.equal(untouched.headers.get('Content-Type'),'application/json');
 // A paste, at a place that is not a whole number: it is sent as it is kept.
 const x=AT.x+523.5,y=AT.y+490.25,square=regionOf(x,y),placed=(await paste(w,'ann',MYTHIC,x,y)).placement;
 assert.equal(placed.layer,1);clock.pass(SNAPSHOT_MS);
 const rev=await read(w,'api/wall/rev');
 assert.deepEqual(rev.body,{now:clock.now,c:mark,w:1,p:0,r:[[square,1]],ov:null});
 const one=(await read(w,`api/wall/sq?q=${square}.1&c=${mark}`)).body;
 assert.deepEqual(Object.keys(one),['c','sq']);assert.equal(one.c,mark);assert.equal(one.sq.length,1);
 assert.deepEqual(Object.keys(one.sq[0]),['id','v','w','cut','o','s','p']);
 assert.deepEqual(one.sq[0],{id:square,v:1,w:1,cut:0,o:['ann'],s:[named(MYTHIC)],p:[[placed.id,0,0,x,y,MYTHIC.size,placed.hp,placed.maxHp,placed.shieldUntil,placed.placedAt,1,0]]});
 // The short form of a sticker is enough for the page to work out the footprint the server weighs fights with, and
 // what the full answer of /api/wall sent besides (w, h, ox, oy) follows from it.
 assert.ok(MYTHIC.hitBounds);const [sid,name,url,rarity,size,cost,box]=one.sq[0].s[0];
 assert.deepEqual([sid,name,url,rarity,size,cost],[MYTHIC.id,MYTHIC.name,MYTHIC.url,'mythic',RARITIES.mythic.size,cases[0].cost]);
 const again={hitBounds:{x:box[0],y:box[1],width:box[2],height:box[3],sourceWidth:box[4],sourceHeight:box[5]}};
 assert.deepEqual(footprintSize(again,size),footprintSize(MYTHIC,MYTHIC.size));
 assert.deepEqual((({w,h,ox,oy})=>({w,h,ox,oy}))(placed),footprintSize(again,size));
 // A mark that is not the server's, and words nobody asked for, change nothing in the answer.
 assert.equal((await read(w,`api/wall/sq?q=${square}.1&c=ffffffff&junk=1`)).text,JSON.stringify(one));
 // Two stickers from before: one pasted turned (before 10 October 2026) and since destroyed, its shield kept with a
 // fraction of a millisecond; one that has been retired from the cases. The turned one has its angle as a thirteenth
 // number; nothing else has one. The retired one is named from the retired catalog: no hit box, the cheapest case.
 const turned=put(w,COMMON,x+300,y,{owner:'old-timer',rotation:-37.5,hp:0,shield:1760000000000.5,placed:1759999000000});
 const gone=put(w,RETIRED,x-300,y+10,{owner:'old-timer'});
 assert.ok(RETIRED.retired&&!RETIRED.hitBounds&&!catalog.some(s=>s.id===RETIRED.id));assert.equal(regionOf(x+300,y),square);assert.equal(regionOf(x-300,y+10),square);
 clock.pass(SNAPSHOT_MS);
 assert.deepEqual((await read(w,'api/wall/rev')).body.r,[[square,3]]);
 const three=(await read(w,`api/wall/sq?q=${square}.3`)).body.sq[0];
 assert.deepEqual(three,{id:square,v:3,w:3,cut:0,o:['ann','old-timer'],s:[named(MYTHIC),named(COMMON),named(RETIRED)],p:[
  [placed.id,0,0,x,y,MYTHIC.size,placed.hp,placed.maxHp,placed.shieldUntil,placed.placedAt,1,0],
  [turned,1,1,x+300,y,COMMON.size,0,RARITIES.common.hp,1760000000000.5,1759999000000,2,0,-37.5],
  [gone,2,1,x-300,y+10,RETIRED.size,RARITIES[RETIRED.rarity].hp,RARITIES[RETIRED.rarity].hp,1,1,3,0]]});
 assert.deepEqual(three.s[2],[RETIRED.id,RETIRED.name,RETIRED.url,RETIRED.rarity,RETIRED.size,cases[0].cost,null]);
 assert.deepEqual(three.p.map(p=>p.length),[12,13,12]);
 // A longer shield: the square moves to its next version and carries the new end and the count of extensions.
 const longer=await get(w,'ann','api/extend',{requestId:id(),placementId:placed.id});
 assert.equal(longer.kind,'extend');assert.equal(longer.extensions,1);assert.ok(longer.shieldUntil>placed.shieldUntil);assert.equal(longer.price,extendPrice('mythic',cases[0].cost,0));
 clock.pass(SNAPSHOT_MS);
 const after=await read(w,'api/wall/rev');assert.deepEqual([after.body.w,after.body.r],[4,[[square,4]]]);
 const four=(await read(w,`api/wall/sq?q=${square}.4`)).body.sq[0];
 assert.deepEqual(four.p[0],[placed.id,0,0,x,y,MYTHIC.size,placed.hp,placed.maxHp,longer.shieldUntil,placed.placedAt,1,1]);assert.deepEqual([four.v,four.w,four.p.length],[4,4,3]);
 // The poll of a page that already has all this: a few bytes. Either number off, or one of them missing, and it is whole.
 const same=await read(w,'api/wall/rev?w=4&p=0');
 assert.equal(same.text,`{"now":${clock.now},"c":"${mark}","w":4,"p":0,"same":1}`);
 for(const query of ['?w=3&p=0','?w=4&p=1','?w=4','?p=0','?w=04&p=0','?w=4&p='])assert.deepEqual(Object.keys((await read(w,'api/wall/rev'+query)).body),['now','c','w','p','r','ov'],query);
 // Several squares in one answer come in the order asked, each at the version it is at, which may be above the one
 // asked for; a square named twice is one square.
 const far=regionOf(AT.x-2500,AT.y);put(w,RARE,AT.x-2500,AT.y);
 const both=(await read(w,`api/wall/sq?q=${far}.1,${square}.2,7.0,${far}.9`)).body.sq;
 assert.deepEqual(both.map(sq=>[sq.id,sq.v,sq.p.length]),[[far,1,1],[square,4,3],[7,0,0]]);
 // The cards. Only what is true is sent: a member of the club has c, an account that shows a picture has a.
 const nick=w.db.prepare('SELECT nick FROM accounts WHERE id=?').get('ann').nick;
 const who=await read(w,'api/wall/who?o=ann,old-timer,nobody');
 assert.equal(who.text,JSON.stringify({who:{ann:{n:nick}}}));assert.equal(who.from,'db');assert.equal(who.headers.get('Cache-Control'),'no-store');assert.equal(who.headers.get('Set-Cookie'),null);
 w.db.prepare('UPDATE accounts SET purchased=?,avatar=3,avatar_made=3 WHERE id=?').run(CLUB_COINS,'ann');
 clock.pass(CARD_MS);
 assert.equal((await read(w,'api/wall/who?o=nobody,ann')).text,JSON.stringify({who:{ann:{n:nick,c:1,a:3}}}));
 w.db.prepare('UPDATE accounts SET purchased=?,avatar=0 WHERE id=?').run(CLUB_COINS-1,'ann');clock.pass(CARD_MS);
 assert.equal((await read(w,'api/wall/who?o=ann,ann')).text,JSON.stringify({who:{ann:{n:nick}}}));
 // Nothing in a square is the server's clock: it holds the moments themselves, and the clock comes with the poll.
 for(const text of [JSON.stringify(four),untouched.text])assert.doesNotMatch(text,/"(?:now|serverNow)"/);
});

test('what a page has gathered square by square is the wall, after every paste, fight, erasure, longer shield and removal by the owner; a square never changes without its version, nor a version without the wall\'s counter',{skip:!sqlite},async t=>{
 // The game is the same every run. WALL_SEED=<number> plays another one (what must happen in a game is then not asked for).
 const SEED=20261011,seed=Number(process.env.WALL_SEED)||SEED;
 const clock=stopped(t),cache=edge(),w=await wall(),tools=owner(w),rand=rng(seed),pick=list=>list[Math.floor(rand()*list.length)];
 // Stickers of every strength, from two cases (their shields differ in length), a few for each of five players.
 const pool=[COMMON,of('common',1),of('common',2),of('common',0,cases[1]),RARE,of('rare',1),EPIC,LEGENDARY,MYTHIC],names=['p1','p2','p3','p4','p5'];
 assert.ok(pool.every(Boolean));
 await players(w,Object.fromEntries(names.map(p=>[p,Object.fromEntries(pool.map(s=>[s.id,1000]))])),1e9);
 // Two stickers that were there before: a retired one and a turned one.
 put(w,RETIRED,AT.x-200,AT.y-200,{owner:'old-timer'});put(w,COMMON,AT.x+200,AT.y+200,{owner:'old-timer',rotation:20});
 const world=()=>w.db.prepare('SELECT revision FROM world WHERE id=1').get()?.revision||0,regions=()=>new Map(w.db.prepare('SELECT id,revision FROM regions').all().map(r=>[r.id,r.revision]));
 // Every square's stickers as the table has them, all of them, in one text a square.
 const contents=()=>{const by=new Map();for(const r of w.db.prepare(`SELECT ${COLUMNS} FROM placements ORDER BY layer`).all()){const sq=regionOf(r.x,r.y);by.set(sq,(by.get(sq)||'')+JSON.stringify(r));}return by;};
 const seen=page(w),did={place:0,conquer:0,attack:0,shield:0,erased:0,extend:0,removed:0,swept:0,blocked:0,quiet:0,refused:0};
 for(let step=0;step<320;step++){
  const before={world:world(),regions:regions(),contents:contents()},roll=rand();let quiet=false;
  if(roll<.64){
   // Most pastes land in a patch small enough for them to meet: fights, conquests, shields, and stickers buried whole.
   // One paste in five is a big sticker right on a destroyed one, which buries it.
   const tight=rand()<.7,dead=rand()<.2?w.db.prepare('SELECT x,y FROM placements WHERE hp<=0 ORDER BY layer').all():[],on=dead.length?pick(dead):null;
   const d=on?await paste(w,pick(names),pick([EPIC,LEGENDARY,MYTHIC]),on.x,on.y):await paste(w,pick(names),pick(pool),AT.x+(rand()-.5)*(tight?500:2400),AT.y+(rand()-.5)*(tight?500:2400));
   if(d.status===200){did[d.kind]++;if(d.removed?.length)did.erased++;}else{did.refused++;assert.ok([403,409,429].includes(d.status),JSON.stringify(d));}
  }else if(roll<.76){
   const mine=w.db.prepare('SELECT id,owner FROM placements WHERE hp>0 AND shield_until>? AND owner IN (SELECT value FROM json_each(?)) ORDER BY layer').all(clock.now,JSON.stringify(names));
   if(mine.length){const target=pick(mine),d=await get(w,target.owner,'api/extend',{requestId:id(),placementId:target.id});if(d.status===200)did.extend++;else did.refused++;}
  }else if(roll<.84){
   const all=w.db.prepare('SELECT id FROM placements ORDER BY layer').all();
   if(all.length){assert.equal((await tools('/api/remove',{placementId:pick(all).id})).removed,1);did.removed++;}
  }else if(roll<.86){
   const all=w.db.prepare('SELECT DISTINCT sticker_id FROM placements ORDER BY sticker_id').all();
   if(all.length){assert.ok((await tools('/api/remove',{stickerId:pick(all).sticker_id})).removed>=1);did.swept++;}
  }else if(roll<.88){
   // A player blocked with everything of theirs taken off the wall, and let back in for the rest of the game.
   const player=pick(names);await tools('/api/block',{account:player,blocked:true,removeStickers:true});await tools('/api/block',{account:player,blocked:false});did.blocked++;
  }else if(roll<.94){
   // What changes a player and not the wall: a new nick, an avatar taken off, a block that leaves the stickers up.
   const player=pick(names),kind=Math.floor(rand()*3);quiet=true;did.quiet++;
   if(kind===0)assert.equal((await get(w,player,'api/nick',{nick:'Имя_'+step})).status,200);
   else if(kind===1)await tools('/api/avatar/reset',{account:player});
   else{await tools('/api/block',{account:player,blocked:true});await tools('/api/block',{account:player,blocked:false});}
  }
  // Time goes on: seconds, minutes, now and then long enough for every shield to run out. A shield that runs out
  // changes no square: the square holds the moment it ends.
  clock.pass(rand()<.08?200*3600000:rand()<.2?8*3600000:rand()<.5?3000+rand()*60000:60000+rand()*2400000);
  const now={world:world(),regions:regions(),contents:contents()};
  // A square whose stickers changed in any way moved to a higher version, and no version ever went down.
  for(const sq of new Set([...before.contents.keys(),...now.contents.keys()]))if(before.contents.get(sq)!==now.contents.get(sq))assert.ok((now.regions.get(sq)||0)>(before.regions.get(sq)||0),`step ${step}: square ${sq} changed at version ${now.regions.get(sq)}`);
  let moved=false;for(const [sq,v] of now.regions){assert.ok(v>=(before.regions.get(sq)||0));if(v!==(before.regions.get(sq)||0))moved=true;}
  // And a version never moves without the wall's counter moving: that is what lets a poll trust the counter alone.
  if(moved)assert.ok(now.world>before.world,`step ${step}: a square moved and the wall's counter did not`);
  assert.ok(now.world>=before.world);
  if(quiet)assert.deepEqual([now.world,[...now.regions]],[before.world,[...before.regions]],`step ${step}: nothing on the wall changed`);
  // The page looks again once the snapshot has run out, and holds the wall.
  clock.pass(SNAPSHOT_MS+1);const sent=w.log.batches.length,rev=await seen.sync();await w.settle();
  assert.ok(wallReads(w.log.batches.slice(sent)).every(b=>b.length<=4),'a request for squares is one batch of four statements at most');
  assert.equal(seen.last.w,now.world,`step ${step}`);assert.deepEqual(seen.last.r,[...now.regions].filter(([,v])=>v>0).sort((a,b)=>a[0]-b[0]),`step ${step}`);
  if(rev.same)assert.equal(now.world,before.world);
  assert.deepEqual(seen.rows(),truth(w),`step ${step}`);
  // Every square with a sticker in it is one the poll lists: a page that asks only for those misses nothing.
  for(const sq of now.contents.keys())assert.ok(seen.held.has(sq),`step ${step}: square ${sq} holds stickers and is not listed`);
  // Now and then the worker starts anew: its memory is gone, the data centre's cache is not.
  if(step%23===22)forgetWall();
 }
 // The game was a game: everything that can happen to a square did.
 if(seed===SEED)for(const [kind,n] of Object.entries(did))if(kind!=='refused')assert.ok(n>0,`${kind}: ${JSON.stringify(did)}`);
 assert.ok(w.db.prepare('SELECT count(*) AS n FROM placements WHERE hp<=0').get().n>0&&w.db.prepare('SELECT count(*) AS n FROM placements WHERE hp>0').get().n>0);
 // A page that opens only now gets the same wall, from what memory and the cache still hold and the database for the
 // rest; so does one that opens on a worker with no memory and no cache at all.
 const late=page(w);await late.sync();assert.deepEqual(late.rows(),truth(w));
 forgetWall();const cached=page(w),asked=w.log.batches.length;await cached.sync();assert.deepEqual(cached.rows(),truth(w));
 assert.ok(wallReads(w.log.batches.slice(asked)).length<=1&&cache.calls.match>0);
 forgetWall();delete globalThis.caches;w.ctx=undefined;const bare=page(w);await bare.sync();assert.deepEqual(bare.rows(),truth(w));
 // And the check has teeth. A sticker written past the game, with no version moved, is what it is there to catch: the
 // page is not told, and holds a wall that is not the wall. So is one taken away with nothing moved at all.
 put(w,COMMON,AT.x+50,AT.y+50,{bump:false});clock.pass(SNAPSHOT_MS+1);assert.equal((await bare.sync()).same,undefined);assert.notDeepEqual(bare.rows(),truth(w));
 w.db.prepare('UPDATE regions SET revision=revision+1 WHERE id=?').run(regionOf(AT.x+50,AT.y+50));clock.pass(SNAPSHOT_MS+1);
 w.db.prepare('INSERT INTO world (id,revision) VALUES (1,1) ON CONFLICT(id) DO UPDATE SET revision=revision+1').run();await bare.sync();assert.deepEqual(bare.rows(),truth(w));
 w.db.prepare('DELETE FROM placements WHERE id=(SELECT id FROM placements ORDER BY layer DESC LIMIT 1)').run();clock.pass(SNAPSHOT_MS+1);assert.equal((await bare.sync()).same,1);assert.notDeepEqual(bare.rows(),truth(w));
 t.diagnostic(`random game ${seed}: ${JSON.stringify(did)}, ${truth(w).length} stickers in ${seen.held.size} squares, ${cache.kept.size} cache entries`);
});

test('nothing a request says gets into the cache: an address there is made of checked numbers and the mark, and a square is kept only under the version the database gave with it',{skip:!sqlite},async t=>{
 const clock=stopped(t),cache=edge(),w=await wall(),ip='198.51.100.61';
 await players(w,{ann:{[COMMON.id]:5}});
 const a=regionOf(AT.x+500,AT.y+500),b=regionOf(AT.x-500,AT.y+500),c=regionOf(AT.x+500,AT.y-500);
 await paste(w,'ann',COMMON,AT.x+500,AT.y+500);await paste(w,'ann',COMMON,AT.x-500,AT.y+500);await paste(w,'ann',COMMON,AT.x+500,AT.y-500);
 const look=async route=>opened(await visit(w,ip,route)),mark=(await look('api/wall/rev')).body.c;await w.settle();
 const key=(sq,v)=>`${SITE}/api/wall/sq/${sq}?v=${v}&c=${mark}`,SNAPSHOT=`${SITE}/api/wall/snapshot?c=${mark}`;
 assert.deepEqual(cache.keys(),[SNAPSHOT]);
 // Read from the database once, then from memory; on a worker that has just started, from the cache.
 const first=await look(`api/wall/sq?q=${a}.1`);await w.settle();
 assert.equal(first.from,'db');assert.deepEqual(cache.keys(),[key(a,1),SNAPSHOT].sort());
 const entry=cache.kept.get(key(a,1));assert.equal(new Headers(entry.headers).get('Cache-Control'),'public, max-age=86400');assert.equal(first.text,`{"c":"${mark}","sq":[${entry.body}]}`);
 assert.equal(first.headers.get('Cache-Control'),'no-store');
 const reads=()=>wallReads(w.log.batches).length,once=reads();
 const second=await look(`api/wall/sq?q=${a}.1`);assert.equal(second.from,'memo');assert.equal(second.text,first.text);
 forgetWall();const third=await look(`api/wall/sq?q=${a}.1`);assert.equal(third.from,'edge');assert.equal(third.text,first.text);assert.equal(reads(),once);
 // Words a request adds, a mark of its own, a version that never was, an address shaped like a cache address: none
 // of them makes an entry, and each is answered with the server's own mark or refused.
 for(const route of [`api/wall/sq?q=${a}.1&c=evil&v=77&id=${b}`,`api/wall/sq?q=${a}.77`,`api/wall/sq?q=${a}.1&q=${b}.5`,`api/wall/rev?c=evil&v=9&junk=${'x'.repeat(200)}`,`api/wall/rev?w=1&p=0&c=zz`,`api/wall/who?o=ann&v=7&c=evil`]){const r=await look(route);await w.settle();assert.equal(r.status,200,route);if(r.body.c)assert.equal(r.body.c,mark);}
 for(const route of [`api/wall/sq/${a}?v=1&c=${mark}`,`api/wall/sq/${a}?v=77&c=evil`,`api/wall/snapshot?c=${mark}`,'api/wall/sq/','api/wall/'])assert.equal((await look(route)).status,404,route);
 for(const route of [`api/wall/sq?q=${a}.1%26c%3Devil`,`api/wall/sq?q=${a}.1/../7`,`api/wall/sq?q=${a}.1%3Fv=2`])assert.equal((await look(route)).status,400,route);
 await w.settle();assert.deepEqual(cache.keys(),[key(a,1),SNAPSHOT].sort());
 // The database is at version 18 of a square and a request names 17: the answer is 18, and 18 is the only version
 // of it there is an entry for.
 w.db.prepare('UPDATE regions SET revision=16 WHERE id=?').run(b);await paste(w,'ann',COMMON,AT.x-700,AT.y+700);await paste(w,'ann',COMMON,AT.x-300,AT.y+300);
 assert.equal(w.db.prepare('SELECT revision FROM regions WHERE id=?').get(b).revision,18);
 forgetWall();const late=await look(`api/wall/sq?q=${b}.17`);await w.settle();
 assert.deepEqual([late.from,late.body.sq[0].v,late.body.sq[0].p.length],['db',18,3]);
 assert.deepEqual(cache.keys().filter(k=>k.includes(`/sq/${b}?`)),[key(b,18)]);
 // What lies in the cache under a square's address and is not that square at that version is not given out.
 forgetWall();cache.kept.set(key(c,1),{...cache.kept.get(key(b,18))});
 const guarded=await look(`api/wall/sq?q=${c}.1`);assert.deepEqual([guarded.from,guarded.body.sq[0].id,guarded.body.sq[0].p.length],['db',c,1]);
 forgetWall();cache.kept.set(key(c,1),{...cache.kept.get(key(b,18)),body:'<html>'});assert.equal((await look(`api/wall/sq?q=${c}.1`)).body.sq[0].id,c);
 // The snapshot. A worker that has just started takes the copy in the cache while it is younger than SNAPSHOT_MS by
 // the time written inside it; an older one is still lying there and is not used.
 await w.settle();forgetWall();clock.pass(SNAPSHOT_MS+1);
 const fresh=await look('api/wall/rev');await w.settle();assert.equal(fresh.from,'db');
 forgetWall();clock.pass(SNAPSHOT_MS-1);const copy=await look('api/wall/rev');assert.equal(copy.from,'edge');assert.deepEqual({...copy.body,now:0},{...fresh.body,now:0});
 forgetWall();clock.pass(1);assert.ok(cache.kept.has(SNAPSHOT));const stale=await look('api/wall/rev');assert.equal(stale.from,'db');await w.settle();
 // A copy that knows less than this worker already does (a lower counter) is not taken either, nor one that is no snapshot.
 const held=JSON.parse(cache.kept.get(SNAPSHOT).body);clock.pass(SNAPSHOT_MS+1);
 cache.kept.set(SNAPSHOT,{...cache.kept.get(SNAPSHOT),body:JSON.stringify({...held,at:clock.now,w:held.w-1,r:[]}),until:clock.now+60000});
 const kept=await look('api/wall/rev');assert.equal(kept.from,'db');assert.deepEqual(kept.body.r,fresh.body.r);await w.settle();
 for(const body of ['{"at":"now"}','[]','not json',JSON.stringify({...held,at:clock.now+SNAPSHOT_MS+1,r:[['x',1]]})]){
  forgetWall();clock.pass(SNAPSHOT_MS+1);cache.kept.set(SNAPSHOT,{...cache.kept.get(SNAPSHOT),body,until:clock.now+60000});
  const r=await look('api/wall/rev');assert.equal(r.from,'db',body);assert.deepEqual(r.body.r,fresh.body.r);await w.settle();
 }
 // With no cache and nothing to hand a late job to, every answer is the same, only read from the database.
 const with_=[await look(`api/wall/sq?q=${a}.1,${b}.18,${c}.1`),await look('api/wall/who?o=ann')].map(r=>r.text);
 forgetWall();delete globalThis.caches;w.ctx=undefined;clock.pass(CARD_MS);
 const bare=[await look(`api/wall/sq?q=${a}.1,${b}.18,${c}.1`),await look('api/wall/who?o=ann')];
 // (A square says which count of the wall it was read at: the same stickers at the same version, read later.)
 const timeless=text=>text.replace(/"w":\d+/g,'"w":0');
 assert.deepEqual(bare.map(r=>timeless(r.text)),with_.map(timeless));assert.deepEqual(bare.map(r=>r.from),['db','db']);assert.deepEqual(bare[0].body.sq.map(sq=>sq.w),[5,5,5]);assert.equal((await look('api/wall/rev')).from,'db');assert.equal((await look('api/wall/rev')).from,'memo');
});

test('a square that everyone asks for at once is read once, and a flood of made-up versions costs one read in two seconds',{skip:!sqlite},async t=>{
 const clock=stopped(t);
 for(const cached of [true,false]){
  const cache=cached?edge():(delete globalThis.caches,null),w=await wall({}, {jitter:true});
  await players(w,{ann:{[COMMON.id]:5}});await paste(w,'ann',COMMON,AT.x+500,AT.y+500);
  const sq=regionOf(AT.x+500,AT.y+500),reads=()=>wallReads(w.log.batches).length,all=()=>w.log.batches.length+w.log.single.length;
  forgetWall();assert.equal(reads(),0);
  // 200 requests for one square, all on their way before the first is answered.
  const crowd=await Promise.all(Array.from({length:200},()=>read(w,`api/wall/sq?q=${sq}.1`)));await w.settle();
  assert.equal(reads(),1,cached?'with the cache':'without it');assert.ok(crowd.every(r=>r.status===200&&r.text===crowd[0].text));assert.equal(crowd[0].body.sq[0].p.length,1);
  assert.ok(crowd.every(r=>r.from==='db'));
  if(cached)assert.equal(cache.calls.put,1,'and written to the cache once');
  // The same crowd asking for different squares among them, some shared: each square is still read once.
  forgetWall();const others=[sq,sq+1,sq+2,sq+REGION_SPAN];w.log.squares.length=0;
  const mixed=await Promise.all(Array.from({length:120},(_,i)=>read(w,'api/wall/sq?q='+[others[i%4],others[(i+1)%4]].map(n=>n+(n===sq?'.1':'.0')).join(','))));
  assert.ok(mixed.every(r=>r.status===200&&r.body.sq.length===2));// (With the cache the first of them is not read at all: its entry is still there.)
  assert.deepEqual(w.log.squares.flat().sort((a,b)=>a-b),others.filter(n=>!cached||n!==sq).sort((a,b)=>a-b),'each square read once');
  // 200 versions the square has never reached, one after another. The first is read (the database says the square
  // is not there yet, which no page's request would be told) and for SNAPSHOT_MS after that the rest are answered
  // with what is held: the database is not asked again, and the cache is searched once.
  await w.settle();const quiet=reads(),searched=cache?.calls.match;
  for(let v=2;v<202;v++){const r=await read(w,`api/wall/sq?q=${sq}.${v}`);assert.equal(r.body.sq[0].v,1);assert.equal(r.from,v===2?'db':'memo');}
  assert.equal(reads()-quiet,1);if(cached)assert.equal(cache.calls.match-searched,1);
  // The same flood all at once after the two seconds: one read.
  clock.pass(SNAPSHOT_MS);const flood=reads();await Promise.all(Array.from({length:200},(_,i)=>read(w,`api/wall/sq?q=${sq}.${1000+i}`)));assert.equal(reads(),flood+1);
  // And kept up for ten seconds, a new version every 50 ms: one read in each two seconds, five in all.
  const from=reads();for(let i=0;i<200;i++){clock.pass(50);await read(w,`api/wall/sq?q=${sq}.${5000+i}`);}
  assert.ok(reads()-from<=5,`${reads()-from} reads in ten seconds`);assert.ok(reads()-from>=4);
  // A real change is not held back by that for longer than the poll takes to learn of it. While the flood's two
  // seconds last a true new version waits like a made-up one; once the snapshot kept here knows the square has
  // moved, the next request for it is read at once.
  clock.pass(SNAPSHOT_MS);assert.deepEqual((await read(w,'api/wall/rev')).body.r,[[sq,1]]);
  clock.pass(1500);await paste(w,'ann',COMMON,AT.x+700,AT.y+700);
  const primed=await read(w,`api/wall/sq?q=${sq}.99999`);assert.deepEqual([primed.from,primed.body.sq[0].v],['db',2]);
  await paste(w,'ann',COMMON,AT.x+300,AT.y+300);
  for(const v of [3,99999]){const waits=await read(w,`api/wall/sq?q=${sq}.${v}`);assert.deepEqual([waits.from,waits.body.sq[0].v],['memo',2],String(v));}
  clock.pass(500);assert.deepEqual((await read(w,'api/wall/rev')).body.r,[[sq,3]]);
  const told=await read(w,`api/wall/sq?q=${sq}.3`);assert.deepEqual([told.from,told.body.sq[0].v,told.body.sq[0].p.length],['db',3,3]);
  // An older version asked for by number gets the newest this worker holds: an answer may be newer than asked.
  const older=await read(w,`api/wall/sq?q=${sq}.1`);assert.deepEqual([older.from,older.body.sq[0].v],['memo',3]);
  // With no flood there is nothing to wait for. A page names versions a poll gave it: each is read the moment it is
  // asked for, one straight after another, and the square costs as many reads as it has had changes.
  await paste(w,'ann',COMMON,AT.x+100,AT.y+100);const fourth=await read(w,`api/wall/sq?q=${sq}.4`);assert.deepEqual([fourth.from,fourth.body.sq[0].v],['db',4]);
  await paste(w,'ann',COMMON,AT.x+900,AT.y+900);const fifth=await read(w,`api/wall/sq?q=${sq}.5`);assert.deepEqual([fifth.from,fifth.body.sq[0].v,fifth.body.sq[0].p.length],['db',5,5]);
  const steady=reads();for(let i=0;i<50;i++)assert.equal((await read(w,`api/wall/sq?q=${sq}.${1+i%5}`)).body.sq[0].v,5);assert.equal(reads(),steady);
  // The poll: 200 at once when the snapshot has run out renew it once (the wall has changed: a look at the two
  // counters, then one read of the squares' versions), and until it runs out again nothing is asked.
  clock.pass(SNAPSHOT_MS);await w.settle();const polls=all(),single=w.log.single.length,answers=await Promise.all(Array.from({length:200},()=>read(w,'api/wall/rev')));
  assert.equal(all()-polls,2);assert.equal(w.log.single.length,single);assert.ok(answers.every(r=>r.text===answers[0].text&&r.from==='db'));assert.deepEqual(answers[0].body.r,[[sq,5]]);
  clock.pass(SNAPSHOT_MS-1);for(let i=0;i<50;i++)assert.equal((await read(w,'api/wall/rev')).from,'memo');assert.equal(all()-polls,2);
  // Nothing has changed: looking again is the two counters, two rows, not the table of squares; for 200 at once too.
  clock.pass(1);const rows=w.log.rows,looks=all();assert.ok((await Promise.all(Array.from({length:200},()=>read(w,'api/wall/rev')))).every(r=>r.from==='db'));
  assert.equal(all()-looks,1);assert.ok(w.log.rows-rows<=2,`${w.log.rows-rows} rows`);
 }
});

test('the mark is the same for the same catalog on a worker that has just started, and changes with the epoch or with anything a square says of a sticker',{skip:!sqlite},async t=>{
 stopped(t);const w=await wall(),mark=(await read(w,'api/wall/rev')).body.c;
 // The catalog as the server builds it for a paste: every sticker a wall can hold, the retired ones too, each with
 // the price of its case.
 const book=list=>({cheapest:cases[0].cost,wallById:new Map(list.map(s=>[s.id,{...s,caseCost:caseCost(s)}]))}),all=[...retired,...catalog];
 const fresh=await import('../worker/wall-read.js?a-worker-that-has-just-started');
 assert.notEqual(fresh.squareRead,squareRead);
 const markOf=async(cat,env={},module=fresh)=>(await opened(await module.squareRead(new Request(SITE+'/api/wall/rev'),{DB:w.env.DB,...env},undefined,{cat}))).body.c;
 assert.equal(await markOf(book(all)),mark);
 assert.equal(await markOf(book(all),{},await import('../worker/wall-read.js?and-another')),mark);
 // No epoch is epoch 0; another epoch is another mark (the launch wipe raises it).
 assert.equal(await markOf(book(all),{WALL_EPOCH:'0'}),mark);assert.equal(await markOf(book(all),{WALL_EPOCH:''}),mark);
 const next=await markOf(book(all),{WALL_EPOCH:'1'});assert.notEqual(next,mark);assert.match(next,/^[0-9a-f]{8}$/);
 assert.equal((await read({...w,env:{...w.env,WALL_EPOCH:'1'}},'api/wall/rev')).body.c,next);
 // Anything a square says of a sticker changes it; what a square does not say (how popular the sticker is) does not.
 const changed=change=>book(all.map(s=>s.id===MYTHIC.id?change({...s}):s));
 assert.equal(await markOf(changed(s=>({...s,popularity:1,creator:'x'}))),mark);
 const marks=[mark,next];
 for(const change of [s=>({...s,url:s.url+'?2'}),s=>({...s,name:s.name+'!'}),s=>({...s,rarity:'legendary'}),s=>({...s,size:s.size+1}),s=>({...s,hitBounds:{...s.hitBounds,width:s.hitBounds.width-1}}),s=>({...s,collectionId:cases.at(-1).id})]){const other=await markOf(changed(change));assert.ok(!marks.includes(other),String(change));marks.push(other);}
 assert.notEqual(await markOf(book(all.slice(1))),mark);
});

test('the clock is stamped on every answer of the poll and never kept with it',{skip:!sqlite},async t=>{
 const clock=stopped(t),cache=edge(),w=await wall();
 const first=await read(w,'api/wall/rev');clock.pass(700);const second=await read(w,'api/wall/rev');clock.pass(700);const third=await read(w,'api/wall/rev?w=0&p=0');
 assert.deepEqual([first.from,second.from,third.from],['db','memo','memo']);assert.deepEqual([second.body.now-first.body.now,third.body.now-second.body.now],[700,700]);assert.equal(third.body.same,1);
 // Nor is it in the copy the cache holds: a worker that takes the copy stamps its own.
 await w.settle();forgetWall();clock.pass(500);const copy=await read(w,'api/wall/rev');assert.equal(copy.from,'edge');assert.equal(copy.body.now,clock.now);
 for(const entry of cache.kept.values())assert.doesNotMatch(entry.body,/"now"/);
 // The game's clock, not the machine's: a local run with the clock sped up polls the same fast time it plays by.
 const fast={...w,env:{...w.env,TIME_SCALE:'60',TIME_ANCHOR:String(clock.now-3600000)}};
 assert.equal((await read(fast,'api/wall/rev')).body.now,(await get(fast,'ann','api/state')).serverNow);
});

test('a pile of 5 000 destroyed stickers under three that stand: all three are sent, the 300 freshest of the pile, and the square says it was cut',{skip:!sqlite},async t=>{
 const clock=stopped(t),w=await wall(),x=AT.x+400,y=AT.y+400,sq=regionOf(x,y);
 w.db.exec('BEGIN');const insert=w.db.prepare('INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) VALUES (?,?,?,?,?,?,0,?,?,1,1,?)');
 const live=[];let layer=0;
 // The first that stands lies under the whole pile, the second in the middle of it, the third on top.
 const stand=()=>{const key=id();insert.run(key,RARE.id,'keeper',x+live.length*130,y+200,RARE.size,RARITIES.rare.hp,RARITIES.rare.hp,++layer);live.push(key);};
 stand();for(let i=0;i<5000;i++){if(i===2500)stand();insert.run('pile-'+String(i).padStart(4,'0'),COMMON.id,'piler',x+i*.01,y,COMMON.size,0,RARITIES.common.hp,++layer);}stand();
 w.db.prepare('INSERT INTO world (id,revision) VALUES (1,?)').run(layer);w.db.prepare('INSERT INTO regions (id,revision) VALUES (?,?)').run(sq,layer);w.db.exec('COMMIT');
 const rows=w.log.rows,sent=w.log.count(),answer=await read(w,`api/wall/sq?q=${sq}.${layer}`),square=answer.body.sq[0];
 assert.deepEqual([square.v,square.w,square.cut],[layer,layer,1]);
 const standing=square.p.filter(p=>p[6]>0),destroyed=square.p.filter(p=>p[6]<=0);
 assert.deepEqual(standing.map(p=>p[0]).sort(),[...live].sort());assert.equal(destroyed.length,SQUARE_FALLEN);assert.equal(SQUARE_FALLEN,300);
 assert.deepEqual(destroyed.map(p=>p[0]),Array.from({length:300},(_,i)=>'pile-'+(4700+i)));
 assert.deepEqual(square.p.map(p=>p[10]),square.p.map(p=>p[10]).slice().sort((a,b)=>a-b),'lowest layer first');
 assert.deepEqual(unpacked(square),truth(w));
 // One batch of four statements, and of the 5 003 rows of the square the database handed over 304 and the two versions.
 assert.equal(w.log.batches.length,1);assert.equal(w.log.count()-sent,4);assert.equal(w.log.rows-rows,3+SQUARE_FALLEN+1+2);
 // Each statement goes by the index made for it, and no part of it looks through the table.
 for(const sql of w.log.batches[0].filter(s=>/FROM placements/.test(s))){
  assert.match(sql,/INDEXED BY placements_(standing|fallen)/);
  const plan=w.db.prepare('EXPLAIN QUERY PLAN '+sql).all(sq,0,1e300).map(r=>r.detail).join('\n');
  assert.match(plan,/SEARCH placements USING INDEX placements_(standing|fallen)/);assert.doesNotMatch(plan,/SCAN placements/);
 }
 // Exactly 300 destroyed: all of them are sent and nothing was cut. One more, and the oldest is left out.
 const next=sq+1,nx=x+REGION_SIZE;for(let i=0;i<SQUARE_FALLEN;i++)put(w,COMMON,nx+i*.01,y,{hp:0,key:'edge-'+i});
 const full=(await read(w,`api/wall/sq?q=${next}.${SQUARE_FALLEN}`)).body.sq[0];assert.deepEqual([full.p.length,full.cut],[SQUARE_FALLEN,0]);
 put(w,COMMON,nx+5,y,{hp:0,key:'edge-more'});clock.pass(SNAPSHOT_MS);
 const over=(await read(w,`api/wall/sq?q=${next}.${SQUARE_FALLEN+1}`)).body.sq[0];assert.deepEqual([over.p.length,over.cut,over.p[0][0],over.p.at(-1)[0]],[SQUARE_FALLEN,1,'edge-1','edge-more']);
 // Twenty such squares in one request are still one batch, and what it reads is bounded by the squares, not the wall.
 const twenty=Array.from({length:BATCH_MAX},(_,i)=>sq+REGION_SPAN*2+i);w.log.batches.length=0;const was=w.log.rows;
 assert.equal((await read(w,'api/wall/sq?q='+twenty.map(n=>n+'.0').join(','))).body.sq.length,BATCH_MAX);
 assert.equal(w.log.batches.length,1);assert.equal(w.log.batches[0].length,4);assert.equal(w.log.rows-was,1);
});

test('a database that has not had the migration of the two indexes still answers, with the same squares',{skip:!sqlite},async t=>{
 stopped(t);const answers=[];
 for(const without of [[],[SIGHT]]){
  const w=await wall({}, {without});
  assert.equal(w.db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name IN ('placements_standing','placements_fallen')").get().n,without.length?0:2);
  const rand=rng(7),keys=[];for(let i=0;i<120;i++)keys.push(put(w,[COMMON,RARE,EPIC][i%3],AT.x+(rand()-.5)*1900,AT.y+(rand()-.5)*1900,{hp:i%4?30:0,key:'k'+i}));
  const squares=[...new Set(w.db.prepare('SELECT x,y FROM placements').all().map(r=>regionOf(r.x,r.y)))].sort((a,b)=>a-b);assert.equal(squares.length,4);
  const answer=await read(w,'api/wall/sq?q='+squares.map(n=>n+'.1').join(','));assert.equal(answer.status,200);
  assert.deepEqual(answer.body.sq.flatMap(unpacked).sort((a,b)=>a.layer-b.layer),truth(w));
  // With the indexes: one batch. Without: the same statements a second time, with no index named.
  const sent=wallReads(w.log.batches);assert.equal(sent.length,without.length?2:1);
  assert.match(sent[0].join(' '),/INDEXED BY placements_standing/);assert.doesNotMatch(sent.at(-1).join(' '),without.length?/INDEXED BY/:/^$/);
  answers.push(answer.text.replace(/"c":"[0-9a-f]{8}"/,''));
  assert.equal((await read(w,'api/wall/rev')).body.r.length,4);assert.deepEqual((await read(w,'api/wall/who?o=hand')).body,{who:{}});
 }
 assert.equal(answers[0],answers[1]);
});

test('a database without the club and avatar columns still gives the cards, with the nicks',{skip:!sqlite},async t=>{
 stopped(t);const w=await wall({}, {without:migrations.map(m=>m[0]).filter(f=>f>='0012')});
 w.db.prepare("INSERT INTO accounts (id,balance,inventory,revision,migrated,nick) VALUES ('early',1,'{}',0,0,'Ранний_1')").run();
 w.db.prepare("INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) VALUES ('p1',?,'early',100,100,92,0,30,30,1,1,1)").run(COMMON.id);
 assert.deepEqual((await read(w,'api/wall/who?o=early')).body,{who:{early:{n:'Ранний_1'}}});
 // And the square: a row without the count of extensions is a sticker never extended.
 assert.deepEqual((await read(w,'api/wall/sq?q=0.0')).body.sq[0].p,[['p1',0,0,100,100,92,30,30,1,1,1,0]]);
});

test('the reads count against the ceiling per address, and a request that makes no sense is refused before anything is read',{skip:!sqlite},async t=>{
 stopped(t);const cache=edge(),w=await wall(),ip='198.51.100.71',other='198.51.100.72';
 await players(w,{ann:{[COMMON.id]:1}});await paste(w,'ann',COMMON,AT.x+500,AT.y+500);const sq=regionOf(AT.x+500,AT.y+500);
 assert.equal((await visit(w,other,'api/wall/rev')).status,200);await w.settle();
 // Nothing is read for a request that is not one: not the database, not the cache.
 const sent=w.log.count(),searched=cache.calls.match;
 const wrong={sq:['','?q=','?q=1','?q=1.','?q=.1','?q=1.1.1','?q=01.1','?q=1.01','?q=1024.1','?q=-1.1','?q=1.-1','?q=1.1,','?q=,1.1','?q=1.1,,2.2','?q=1.1e3','?q=%201.1','?q=1.1;2.2','?q=1.9999999999999999','?q=1.1x','?q=0x1.1','?q=١.١','?v=1&id=1','?q='+Array.from({length:BATCH_MAX+1},(_,i)=>i+'.1').join(','),'?q='+'1.1,'.repeat(400)+'1.1'],
  who:['','?o=','?o=a%20b','?o=a/b','?o=a,,b','?o=a,','?o=,a','?o='+'a'.repeat(81),'?o=%D0%B0%D0%BD%D0%BD','?o=a%27%20OR%201=1','?o=<x>','?id=ann','?o='+Array.from({length:BATCH_MAX+1},(_,i)=>'p'+i).join(',')]};
 for(const [route,list] of Object.entries(wrong))for(const query of list){const r=await visit(w,other,`api/wall/${route}${query}`);assert.equal(r.status,400,route+query);assert.deepEqual(await r.json(),{error:'Неверный запрос'});assert.equal(r.headers.get('Cache-Control'),'no-store');assert.equal(r.headers.get('X-Content-Type-Options'),'nosniff');}
 assert.equal(w.log.count(),sent);assert.equal(cache.calls.match,searched);
 // The most that is one: BATCH_MAX squares, BATCH_MAX accounts, the longest version and the longest account name.
 assert.equal((await opened(await visit(w,other,'api/wall/sq?q='+Array.from({length:BATCH_MAX},(_,i)=>i+'.999999999999999').join(',')))).body.sq.length,BATCH_MAX);
 assert.equal((await visit(w,other,'api/wall/who?o='+Array.from({length:BATCH_MAX},(_,i)=>'x'.repeat(78)+String(i).padStart(2,'0')).join(','))).status,200);
 assert.deepEqual((await opened(await visit(w,other,'api/wall/who?o=__proto__,constructor,ann'))).body,{who:{ann:{n:w.db.prepare('SELECT nick FROM accounts WHERE id=?').get('ann').nick}}});
 // Only GET; nothing else finds anything here.
 for(const method of ['POST','PUT','DELETE','HEAD'])for(const route of ['api/wall/rev','api/wall/sq?q=1.1','api/wall/who?o=ann'])assert.equal((await visit(w,other,route,{method})).status,404,method+' '+route);
 // The ceiling is the one the old wall read has, and the same count: READ_LIMIT reads a minute from one address, of
 // whichever kind. Past it every address here answers the same refusal as /api/wall, and asks nothing of the database.
 const routes=['api/wall/rev','api/wall/rev?w=1&p=0',`api/wall/sq?q=${sq}.1`,'api/wall/who?o=ann','api/wall/ov/1/5?v=1&m=x','api/wall?x=100&y=100&width=100&height=100'];
 for(let i=0;i<READ_LIMIT;i++){const r=await visit(w,ip,routes[i%routes.length]);if(r.status!==(i%routes.length===4?404:200))assert.fail(`read ${i} of ${routes[i%routes.length]} answered ${r.status}`);}
 const used=w.log.count(),refusal={error:'Слишком много запросов с этого адреса. Попробуй через минуту.'};
 for(const route of [...routes,'api/wall/nothing','api/wall/sq?q=wrong']){
  const r=await visit(w,ip,route);assert.equal(r.status,429,route);assert.deepEqual(await r.json(),refusal);
  const wait=Number(r.headers.get('Retry-After'));assert.ok(wait>=1&&wait<=READ_WINDOW_MS/1000);assert.equal(r.headers.get('Cache-Control'),'no-store');if(route.startsWith('api/wall/'))assert.equal(r.headers.get('Set-Cookie'),null);
 }
 assert.equal(w.log.count(),used,'a refused read costs no statement');
 // Nobody else notices, and nothing was written about it.
 assert.equal((await visit(w,other,'api/wall/rev')).status,200);assert.equal(w.db.prepare("SELECT count(*) AS n FROM rate_limits WHERE owner NOT LIKE 'ann%' AND owner NOT LIKE 'ip-%'").get().n,0);
 // Local preview has no addresses to count: the bots and the load test read as much as they like.
 for(let i=0;i<READ_LIMIT+20;i++)if((await ask(w,'reader','api/wall/rev')).status!==200)assert.fail('local read '+i);
});

test('the cards name only those whose stickers are on the wall: an account without one cannot be told from no account at all',{skip:!sqlite},async t=>{
 const clock=stopped(t),w=await wall(),tools=owner(w);
 await players(w,{ann:{[COMMON.id]:1},idle:{[COMMON.id]:1},leaver:{[COMMON.id]:1}});await paste(w,'ann',COMMON,AT.x+500,AT.y+500);await paste(w,'leaver',COMMON,AT.x-500,AT.y+500);
 const nick=p=>w.db.prepare('SELECT nick FROM accounts WHERE id=?').get(p).nick;
 const idle=await read(w,'api/wall/who?o=idle'),nobody=await read(w,'api/wall/who?o=nobody-at-all');
 assert.equal(idle.text,'{"who":{}}');assert.equal(nobody.text,idle.text);assert.deepEqual([idle.status,nobody.status,idle.from,nobody.from],[200,200,'db','db']);
 for(const name of ['Content-Type','Cache-Control','X-Wall'])assert.equal(idle.headers.get(name),nobody.headers.get(name));
 // Asked again, both are answered from memory alike; asked with others, both are simply not there.
 assert.deepEqual([(await read(w,'api/wall/who?o=idle')).from,(await read(w,'api/wall/who?o=nobody-at-all')).from],['memo','memo']);
 assert.deepEqual((await read(w,'api/wall/who?o=idle,ann,nobody-at-all,leaver')).body,{who:{ann:{n:nick('ann')},leaver:{n:nick('leaver')}}});
 // One statement for all the accounts of a request, found by the index on a sticker's owner, and no other table.
 const sent=w.log.single.length;clock.pass(CARD_MS);await read(w,'api/wall/who?o=idle,ann,nobody-at-all,leaver');
 assert.equal(w.log.single.length-sent,1);const sql=w.log.single.at(-1);assert.match(sql,/EXISTS \(SELECT 1 FROM placements p WHERE p\.owner=a\.id\)/);
 assert.match(w.db.prepare('EXPLAIN QUERY PLAN '+sql).all('a','b','c','d').map(r=>r.detail).join('\n'),/placements_owner/);
 // A player whose stickers the owner took off has no card once the old one has run out; a blocked player whose
 // stickers stay up keeps a card (the nick is on the wall for all to see).
 await tools('/api/remove',{owner:'leaver'});await tools('/api/block',{account:'ann',blocked:true});
 assert.ok((await read(w,'api/wall/who?o=leaver')).body.who.leaver,'kept for CARD_MS');
 clock.pass(CARD_MS);assert.deepEqual((await read(w,'api/wall/who?o=leaver,ann')).body,{who:{ann:{n:nick('ann')}}});
});

test('after the owner removes a sticker the next poll past two seconds shows the square moved and the square is without it; after an avatar is taken off the card loses it when it runs out',{skip:!sqlite},async t=>{
 const clock=stopped(t);edge();const w=await wall(),tools=owner(w);
 await players(w,{ann:{[COMMON.id]:2},bob:{[RARE.id]:1}});
 const mine=(await paste(w,'ann',COMMON,AT.x+500,AT.y+500)).placement,theirs=(await paste(w,'bob',RARE,AT.x+700,AT.y+700)).placement,sq=regionOf(AT.x+500,AT.y+500);
 clock.pass(SNAPSHOT_MS);const seen=page(w);await seen.sync();assert.deepEqual(seen.rows().map(r=>r.id),[mine.id,theirs.id]);assert.deepEqual(seen.last.r,[[sq,2]]);
 assert.equal((await tools('/api/remove',{placementId:theirs.id})).removed,1);
 // Within the two seconds a poll may still be the old one (it says so: from memory); past them it is the new one.
 clock.pass(SNAPSHOT_MS-1);const old=await read(w,'api/wall/rev');assert.deepEqual([old.from,old.body.w,old.body.r],['memo',2,[[sq,2]]]);
 clock.pass(1);const rev=await seen.sync();assert.deepEqual([rev.w,rev.r],[3,[[sq,3]]]);assert.deepEqual(seen.rows().map(r=>r.id),[mine.id]);
 assert.deepEqual(seen.held.get(sq).o,['ann']);
 // The version before is still what it was for whoever asks for it by number: it was true of that moment.
 assert.equal((await read(w,`api/wall/sq?q=${sq}.2`)).body.sq[0].v,3,'this worker already holds a newer one and gives that');
 // A block with the stickers taken off: the same, in the same transaction.
 await tools('/api/block',{account:'ann',blocked:true,removeStickers:true});clock.pass(SNAPSHOT_MS);
 const empty=await seen.sync();assert.deepEqual([empty.w,empty.r],[4,[[sq,4]]]);assert.deepEqual(seen.rows(),[]);assert.deepEqual(seen.held.get(sq).p,[]);
 // An avatar. The card lives CARD_MS here: within it the old picture's number may still be given, past it never.
 await get(w,'bob','api/state');await get(w,'bob','api/sim-grant',{coins:5000});w.db.prepare("UPDATE accounts SET inventory=? WHERE id='bob'").run(JSON.stringify({[RARE.id]:1}));
 await paste(w,'bob',RARE,AT.x-500,AT.y-500);
 const pixels=Buffer.from(Uint8Array.from({length:32*32*3},(_,i)=>i&255)).toString('base64'),set=await get(w,'bob','api/avatar',{requestId:id(),pixels});assert.equal(set.avatar.rev,1);
 const nick=w.db.prepare("SELECT nick FROM accounts WHERE id='bob'").get().nick;
 const shown=await read(w,'api/wall/who?o=bob');assert.deepEqual([shown.from,shown.body],['db',{who:{bob:{n:nick,a:1}}}]);
 const world=w.db.prepare('SELECT revision FROM world WHERE id=1').get().revision,regions=JSON.stringify(w.db.prepare('SELECT * FROM regions ORDER BY id').all());
 assert.equal((await tools('/api/avatar/reset',{account:'bob'})).reset,true);
 clock.pass(CARD_MS-1);const kept=await read(w,'api/wall/who?o=bob');assert.deepEqual([kept.from,kept.body.who.bob.a],['memo',1]);
 clock.pass(1);const gone=await read(w,'api/wall/who?o=bob');assert.deepEqual([gone.from,gone.body],['db',{who:{bob:{n:nick}}}]);
 // Taking a picture off moved nothing on the wall: no square and not the counter.
 assert.equal(w.db.prepare('SELECT revision FROM world WHERE id=1').get().revision,world);assert.equal(JSON.stringify(w.db.prepare('SELECT * FROM regions ORDER BY id').all()),regions);
 // The picture itself is no longer given out by the game either (that is the avatar address's own rule).
 assert.equal((await ask(w,'anyone','api/avatar?id=bob&v=1')).status,404);
});

test('the reads have no player behind them: no cookie is read, none is set, no account is made, and nothing at all is written',{skip:!sqlite},async t=>{
 stopped(t);edge();const w=await wall({TURNSTILE_SECRET:'secret',TURNSTILE_SITE_KEY:'site',GOOGLE_CLIENT_ID:'client.apps.googleusercontent.com'}),ip='198.51.100.81';
 put(w,COMMON,AT.x+500,AT.y+500,{owner:'someone'});const sq=regionOf(AT.x+500,AT.y+500),routes=['api/wall/rev','api/wall/rev?w=1&p=0',`api/wall/sq?q=${sq}.1`,'api/wall/who?o=someone','api/wall/ov/1/5?v=1&m=x','api/wall/nothing','api/wall/sq?q=wrong'];
 const tables=w.db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(r=>r.name),dump=()=>JSON.stringify(tables.map(name=>w.db.prepare(`SELECT * FROM ${name}`).all()));
 const before=dump(),cookie='ab'.repeat(32);
 // A new visitor (the old wall read gives one a cookie), a visitor with a cookie, a page of another site, a sign-in pointer.
 assert.match((await visit(w,ip,'api/wall?x=100&y=100&width=100&height=100')).headers.get('Set-Cookie')||'',/^sw_session=/);
 const quiet=dump();assert.equal(quiet,before);
 for(const route of routes){
  const answers=[];
  for(const options of [{},{cookie},{cookie:'not-a-cookie'},{headers:{'Sec-Fetch-Site':'cross-site',Origin:'https://evil.example'}},{cookie,headers:{'Sec-Fetch-Site':'same-origin'}}]){
   const r=await visit(w,ip,route,options);assert.equal(r.headers.get('Set-Cookie'),null,route);assert.equal(r.headers.get('Cache-Control'),'no-store',route);assert.equal(r.headers.get('X-Content-Type-Options'),'nosniff',route);assert.match(r.headers.get('Content-Type'),/^application\/json/,route);
   answers.push(r.status+(await r.text()).replace(/"now":\d+/,''));
  }
  assert.equal(new Set(answers).size,1,route+': the same answer whoever asks');
 }
 await w.settle();assert.equal(dump(),before);
 // No statement these reads sent could have written: every one is a SELECT.
 for(const sql of [...w.log.single,...w.log.batches.flat()])assert.match(sql,/^\s*SELECT\b/i);
});

test('the overview\'s rows reach its list every time the snapshot is looked at, its list is what the poll gives out, and its picture address is handed the snapshot',{skip:!sqlite},async t=>{
 // The three tables of the overview as its migration is to make them (the design's text), made here by hand on a
 // database that has not had that migration: one without them and one with them are both read. The list and the
 // picture are this test's own, put in overview.js's place.
 const clock=stopped(t),w=await wall({}, {without:migrations.map(m=>m[0]).filter(f=>/overview/.test(f))}),cat={cheapest:cases[0].cost,wallById:new Map([[COMMON.id,{...COMMON,caseCost:caseCost(COMMON)}]])};
 const calls=[],handed=[],overview={list:(rows,now,state,env)=>{calls.push({rows,now,state,env});return state&&now-state.started_at<600000&&rows.length?{m:'e5f6a7b8',t:rows.map(r=>[r.id,r.v,r.w])}:null;},tile:(request,env,ctx,snapshot)=>{handed.push(snapshot);return new Response('picture',{status:200});}};
 const poll=async(query='')=>opened(await squareRead(new Request(SITE+'/api/wall/rev'+query),w.env,w.ctx,{cat,clock:()=>clock.now,overview}));
 const none=await poll();assert.deepEqual([none.body.p,none.body.ov],[0,null]);assert.deepEqual(calls.at(-1),{rows:[],now:clock.now,state:null,env:w.env});
 // Without the tables the snapshot's batch fails once and is read without them; it is not tried again for a minute.
 assert.deepEqual(w.log.batches.map(b=>b.length),[4,2]);
 clock.pass(SNAPSHOT_MS);put(w,COMMON,AT.x+500,AT.y+500);await poll();clock.pass(SNAPSHOT_MS);put(w,COMMON,AT.x+600,AT.y+600);await poll();
 assert.deepEqual(w.log.batches.map(b=>b.length),[4,2,1,2,1,2]);
 w.db.exec(`CREATE TABLE overview_tiles (id integer PRIMARY KEY NOT NULL, sig integer NOT NULL, v integer NOT NULL, w integer NOT NULL, crc integer NOT NULL DEFAULT 0, mark text NOT NULL, drawn_at integer NOT NULL, bytes integer NOT NULL DEFAULT 0);
  CREATE TABLE overview_png (id integer PRIMARY KEY NOT NULL, png text NOT NULL);
  CREATE TABLE overview_state (id integer PRIMARY KEY NOT NULL, pass integer NOT NULL DEFAULT 0, started_at integer NOT NULL DEFAULT 0);`);
 clock.pass(60000);const bare=await poll();assert.deepEqual([bare.body.p,bare.body.ov],[0,null]);assert.deepEqual(calls.at(-1).state,null);
 // The cron has run and drawn two pictures: the list is in the poll, and p is its counter.
 const draw=(pass,rows)=>{w.db.prepare('INSERT INTO overview_state (id,pass,started_at) VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET pass=excluded.pass,started_at=excluded.started_at').run(pass,clock.now);for(const [tile,v,at] of rows)w.db.prepare("INSERT INTO overview_tiles (id,sig,v,w,mark,drawn_at,bytes) VALUES (?,1,?,?,'e5f6a7b8',?,100) ON CONFLICT(id) DO UPDATE SET v=excluded.v,w=excluded.w").run(tile,v,at,clock.now);};
 draw(1,[[27,2,2],[35,1,2]]);clock.pass(SNAPSHOT_MS);
 const drawn=await poll();assert.deepEqual([drawn.body.p,drawn.body.ov],[1,{m:'e5f6a7b8',t:[[27,2,2],[35,1,2]]}]);
 assert.deepEqual(calls.at(-1).rows.map(r=>({...r})),[{id:27,sig:1,v:2,w:2,crc:0,mark:'e5f6a7b8',drawn_at:clock.now-SNAPSHOT_MS,bytes:100},{id:35,sig:1,v:1,w:2,crc:0,mark:'e5f6a7b8',drawn_at:clock.now-SNAPSHOT_MS,bytes:100}]);
 assert.deepEqual({...calls.at(-1).state},{id:1,pass:1,started_at:clock.now-SNAPSHOT_MS});
 assert.equal((await poll('?w=2&p=1')).body.same,1);
 // A new pass: a page that sends the old one gets the whole answer, with the new list.
 draw(2,[[27,3,3]]);clock.pass(SNAPSHOT_MS);const next=await poll('?w=2&p=1');assert.deepEqual([next.body.p,next.body.ov.t],[2,[[27,3,3],[35,1,2]]]);
 // The picture's address is handed the snapshot the poll is answered from, as it is, and its answer goes out untouched.
 const picture=await squareRead(new Request(SITE+'/api/wall/ov/1/27?v=3&m=e5f6a7b8'),w.env,w.ctx,{cat,overview});
 assert.equal(await picture.text(),'picture');assert.equal(handed.length,1);assert.deepEqual(handed[0].ov,next.body.ov);assert.deepEqual([handed[0].w,handed[0].p,handed[0].pass,handed[0].r],[2,2,2,next.body.r]);
 // The cron stops. Nothing changes in the database, so the snapshot is never read whole again; the list is still
 // made anew at every look, with the time of the look, and goes to null by itself. p goes to 0 with it, so a page
 // that sends back what it had is told.
 const asked=calls.length;clock.pass(SNAPSHOT_MS);await poll();clock.pass(SNAPSHOT_MS);await poll();assert.equal(calls.length,asked+2);assert.ok(calls.at(-1).now>calls.at(-2).now);
 clock.pass(600000);const dead=await poll('?w=2&p=2');assert.deepEqual([dead.body.p,dead.body.ov,dead.body.same],[0,null,undefined]);
 assert.equal((await poll('?w=2&p=0')).body.same,1);
 // It starts again and has nothing new to draw: the list is back, and so is the whole answer for that page.
 w.db.prepare('UPDATE overview_state SET started_at=? WHERE id=1').run(clock.now);clock.pass(SNAPSHOT_MS);
 const back=await poll('?w=2&p=0');assert.deepEqual([back.body.p,back.body.ov.t.length],[2,2]);
 // A list that throws is no list, and the wall is still read.
 const broken=await opened(await squareRead(new Request(SITE+'/api/wall/rev'),w.env,w.ctx,{cat,overview:{...overview,list:()=>{throw Error('broken');}}}));
 clock.pass(SNAPSHOT_MS);const thrown=await opened(await squareRead(new Request(SITE+'/api/wall/rev'),w.env,w.ctx,{cat,overview:{...overview,list:()=>{throw Error('broken');}}}));
 assert.equal(broken.status,200);assert.deepEqual([thrown.status,thrown.body.ov,thrown.body.p,thrown.body.w],[200,null,0,2]);
});

test('the overview\'s place in the worker: with no overview the cron does nothing, the poll says null and no picture address answers',{skip:!sqlite},async t=>{
 stopped(t);const w=await wall({OVERVIEW:'off'});
 assert.equal(typeof worker.scheduled,'function');assert.equal(typeof worker.fetch,'function');
 assert.equal(await worker.scheduled({cron:'* * * * *',scheduledTime:Date.now()},w.env,w.ctx),undefined);assert.equal(await overviewTick(w.env),undefined);
 assert.equal(w.log.count(),0,'switched off, the cron asks the database nothing');
 assert.equal(overviewList([],Date.now()),null);
 const rev=await read(w,'api/wall/rev');assert.deepEqual([rev.body.ov,rev.body.p],[null,0]);
 for(const route of ['api/wall/ov/1/5?v=1&m=e5f6a7b8','api/wall/ov/1/64','api/wall/ov/','api/wall/ov/2/5?v=1&m=x']){
  const r=await ask(w,'anyone',route);assert.equal(r.status,404,route);assert.equal(r.headers.get('Cache-Control'),'no-store',route);assert.equal(r.headers.get('Set-Cookie'),null);
 }
 const direct=await overviewTile(new Request(SITE+'/api/wall/ov/1/5?v=1&m=x'),w.env,w.ctx,{ov:null});assert.equal(direct.status,404);assert.equal(direct.headers.get('Cache-Control'),'no-store');
 // A cron that throws does not leave the worker as a bare exception.
 const lines=[],real=console.error;console.error=(...parts)=>lines.push(parts.join(' '));
 try{await worker.scheduled({},{...w.env,get OVERVIEW(){throw Error('no settings');}},w.ctx);}finally{console.error=real;}
});

test('readSquares: one batch for any number of squares, the rows as the table has them, the versions and the counter of the same moment',{skip:!sqlite},async t=>{
 stopped(t);const w=await wall(),rand=rng(3);
 for(let i=0;i<400;i++)put(w,[COMMON,RARE,EPIC,MYTHIC][i%4],4000+rand()*5000,4000+rand()*5000,{hp:i%3?30:0,key:'r'+String(i).padStart(3,'0'),owner:'o'+i%7,rotation:i%50?0:15});
 w.db.prepare("UPDATE placements SET extensions=2 WHERE id='r001'").run();
 const world=w.db.prepare('SELECT revision FROM world WHERE id=1').get().revision,table=w.db.prepare('SELECT * FROM placements ORDER BY layer').all().map(r=>({...r}));
 // The 36 squares an overview picture is drawn from (its sixteen and the ring around them), in one call.
 const ids=[];for(let row=3;row<9;row++)for(let col=3;col<9;col++)ids.push(row*REGION_SPAN+col);
 w.log.batches.length=0;const got=await readSquares(w.env.DB,ids);
 assert.equal(w.log.batches.length,1);assert.equal(w.log.single.length,0);assert.equal(w.log.batches[0].length,1+3*2,'thirty squares a statement');
 for(const sql of w.log.batches[0])assert.ok((sql.match(/\?/g)||[]).length<=100,'no statement binds more than D1 takes');
 assert.deepEqual(Object.keys(got),['w','squares']);assert.equal(got.w,world);assert.deepEqual(got.squares.map(sq=>sq.id),ids);
 for(const sq of got.squares){
  assert.deepEqual(Object.keys(sq),['id','v','cut','rows']);assert.equal(sq.cut,false);
  assert.equal(sq.v,w.db.prepare('SELECT revision FROM regions WHERE id=?').get(sq.id)?.revision||0);
  assert.deepEqual(sq.rows.map(r=>({...r})),table.filter(r=>regionOf(r.x,r.y)===sq.id));
 }
 assert.deepEqual(Object.keys(got.squares.flatMap(sq=>sq.rows)[0]),['id','sticker_id','owner','x','y','size','rotation','hp','max_hp','shield_until','placed_at','layer','extensions']);
 assert.equal(got.squares.flatMap(sq=>sq.rows).length,table.filter(r=>ids.includes(regionOf(r.x,r.y))).length);assert.ok(got.squares.flatMap(sq=>sq.rows).length>300);
 // The whole wall in one call, a square named twice, none at all; a number that is no square is the caller's mistake.
 const whole=await readSquares(w.env.DB,Array.from({length:SQUARES},(_,i)=>i));assert.equal(whole.squares.length,SQUARES);assert.deepEqual(whole.squares.flatMap(sq=>sq.rows).map(r=>({...r})).sort((a,b)=>a.layer-b.layer),table);
 assert.deepEqual((await readSquares(w.env.DB,[ids[0],ids[0],ids[1]])).squares.map(sq=>sq.id),[ids[0],ids[1]]);
 assert.deepEqual(await readSquares(w.env.DB,[]),{w:world,squares:[]});
 for(const bad of [[-1],[SQUARES],[1.5],['7'],[NaN],[null]])await assert.rejects(readSquares(w.env.DB,bad),RangeError,JSON.stringify(bad));
 // The corner squares and the edges of the wall: a centre on the very border belongs where regionOf puts it.
 const edges=[[0,0],[31999.5,31999.5],[32000,32000],[0,32000],[1000,1000],[999.999,1000],[16000,0]];for(const [x,y] of edges)put(w,COMMON,x,y,{key:`e${x}:${y}`});
 const corners=await readSquares(w.env.DB,[...new Set(edges.map(([x,y])=>regionOf(x,y)))]);
 for(const [x,y] of edges)assert.ok(corners.squares.find(sq=>sq.id===regionOf(x,y)).rows.some(r=>r.id===`e${x}:${y}`),`${x}:${y}`);
});

test('the sources: the paste and the commit read the wall themselves and know nothing of this file; this file writes nothing and reads no cookie',async()=>{
 const index=await readFile('worker/index.js','utf8'),source=await readFile('worker/wall-read.js','utf8'),code=source.split('\n').filter(line=>!/^\s*\/\//.test(line)).join('\n');
 // What decides a fight is read inside the action, through sight(), from the database: never from a square, a
 // snapshot or a cache.
 const block=(from,to)=>{const start=index.indexOf(from),end=index.indexOf(to,start);assert.ok(start>0&&end>start,from);return index.slice(start,end+to.length);};
 const mutate=block('async function mutate(','async function handle('),place=block("if(u.pathname==='/api/place'){",'},guarded));'),extend=block("if(u.pathname==='/api/extend'){",'},[regionOf(target.x,target.y)]));');
 for(const [name,text] of [['mutate',mutate],['/api/place',place],['/api/extend',extend]]){assert.ok(text.length>500,name);assert.doesNotMatch(text,/wall-read|squareRead|readSquares|overview|caches/i,name);}
 assert.match(place,/await sight\(db,guarded,proposal\)/);
 // The squares an action changes are named in one way, `touched`, and only these two actions name any. Both guard
 // squares, and the commit moves the wall's counter exactly when squares are guarded: no square moves without it.
 assert.equal(index.match(/\btouched:/g).length,3);assert.equal(place.match(/\btouched:/g).length,2);assert.equal(extend.match(/\btouched:/g).length,1);
 assert.match(mutate,/\.\.\.\(plan\.touched\|\|\[\]\)\.map\(id=>db\.prepare\(`INSERT INTO regions /);assert.match(mutate,/\.\.\.\(guarded\.length\?\[db\.prepare\(`INSERT INTO world /);
 // The new reads are answered before any session is made, like the catalog and the check that the site is alive.
 const fetch=index.slice(index.indexOf('export default {async fetch('));
 assert.ok(fetch.indexOf("startsWith('/api/wall/'))return await handle(request,env,{preview:")>0&&fetch.indexOf("startsWith('/api/wall/'))return await handle(request,env,{preview:")<fetch.indexOf('userSession(request,env)'));
 // And inside, after the ceiling per address and before anything that knows of sessions, accounts or the database.
 const door=index.indexOf("if(u.pathname.startsWith('/api/wall/')){if(client)ceiling(readLimit(client,Date.now()));return await squareRead(request,env,ctx,{cat,clock});}");
 assert.ok(door>index.indexOf('const ceiling=wait=>')&&door<index.indexOf("if(u.pathname==='/api/avatar'&&request.method==='GET'){")&&door<index.indexOf('SELECT account FROM session_links WHERE session=?'));
 // The old read of the wall is where it was, for pages opened before and for far views.
 assert.match(index,/wallRead=u\.pathname==='\/api\/wall'&&request\.method==='GET'/);assert.match(index,/ORDER BY layer DESC LIMIT 10000\) p LEFT JOIN accounts a/);
 // Nothing here writes, reads a cookie or sets one.
 assert.doesNotMatch(code,/\b(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/);assert.doesNotMatch(code,/cookie/i);assert.doesNotMatch(code,/\.run\(/);
 // The square is spelt as the paste, the owner's tools and the two indexes spell it.
 const spelt=text=>text.match(/min\(\$\{REGION_SPAN-1\},max\(0,CAST\(y\/\$\{REGION_SIZE\} AS INTEGER\)\)\)\*\$\{REGION_SPAN\}\+min\(\$\{REGION_SPAN-1\},max\(0,CAST\(x\/\$\{REGION_SIZE\} AS INTEGER\)\)\)/g)||[];
 assert.equal(spelt(index).length,1);assert.equal(spelt(code).length,1);assert.equal(spelt(await readFile('admin/tools.js','utf8')).length,1);
 const written=`min(${REGION_SPAN-1},max(0,CAST(y/${REGION_SIZE} AS INTEGER)))*${REGION_SPAN}+min(${REGION_SPAN-1},max(0,CAST(x/${REGION_SIZE} AS INTEGER)))`;
 assert.equal(migrations.find(m=>m[0]===SIGHT)[1].split(written).length,3,'both indexes of the migration');
 // The numbers the pages and the overview are written against, and an account as an address may name one.
 assert.deepEqual([SQUARE_FALLEN,SNAPSHOT_MS,BATCH_MAX,CARD_MS,SQUARES],[300,2000,20,30000,1024]);
 assert.equal(index.match(/const AVATAR_OWNER=(\/.+?\/);/)[1],code.match(/const OWNER=(\/.+?\/),/)[1]);
 // Every writer of the wall there is: the paste and the longer shield through the one commit, and the owner's
 // removal. Each bumps the squares it changes and the counter in its own transaction. A new writer must be added here.
 const writers=async file=>[...(await readFile(file,'utf8')).matchAll(/(INSERT INTO|UPDATE|DELETE FROM) (placements|regions|world)\b/g)].map(m=>m[1]+' '+m[2]).sort();
 assert.deepEqual(await writers('worker/index.js'),['DELETE FROM placements','INSERT INTO placements','INSERT INTO regions','INSERT INTO world','UPDATE placements','UPDATE placements','UPDATE placements']);
 assert.deepEqual(await writers('admin/tools.js'),['DELETE FROM placements','INSERT INTO regions','INSERT INTO world']);
 for(const file of (await readdir('worker')).filter(f=>!['index.js'].includes(f)))assert.deepEqual(await writers('worker/'+file),[],file);
 for(const file of (await readdir('admin')).filter(f=>f.endsWith('.js')&&f!=='tools.js'))assert.deepEqual(await writers('admin/'+file),[],file);
});

test('how much is sent: a square of 120 stickers that stand and 300 destroyed, and the poll of a wall touched everywhere',{skip:!sqlite},async t=>{
 stopped(t);const w=await wall(),rand=rng(11),hex=n=>Array.from({length:n},()=>Math.floor(rand()*16).toString(16)).join('');
 // As production has them: accounts are 64 hex characters, stickers are of many kinds and lie at places with fractions.
 const owners=Array.from({length:40},()=>hex(64)),kinds=catalog.filter(s=>!s.caseExcluded).filter((_,i)=>i%331===0).slice(0,60),x0=AT.x,y0=AT.y,sq=regionOf(x0+1,y0+1);
 w.db.exec('BEGIN');const insert=w.db.prepare('INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer,extensions) VALUES (?,?,?,?,?,?,0,?,?,?,?,?,?)');
 for(let i=0;i<420;i++){const s=kinds[Math.floor(rand()*kinds.length)],live=i>=300,placed=1760000000000+i*61000;insert.run(id(),s.id,owners[Math.floor(rand()*owners.length)],x0+Math.round(rand()*99900)/100,y0+Math.round(rand()*99900)/100,s.size,live?RARITIES[s.rarity].hp-(i%5?0:7):0,RARITIES[s.rarity].hp,placed+900000,placed,1200000+i*3,i%9?0:1);}
 w.db.prepare('INSERT INTO world (id,revision) VALUES (1,2345678)').run();
 for(let i=0;i<SQUARES;i++)w.db.prepare('INSERT INTO regions (id,revision) VALUES (?,?)').run(i,i===sq?4321:1+Math.floor(rand()*rand()*20000));
 w.db.exec('COMMIT');
 const square=await read(w,`api/wall/sq?q=${sq}.4321`),rev=await read(w,'api/wall/rev'),same=await read(w,`api/wall/rev?w=2345678&p=0`),old=await read(w,`api/wall?x=${x0+500}&y=${y0+500}&width=200&height=200`);
 assert.deepEqual([square.body.sq[0].p.length,square.body.sq[0].p.filter(p=>p[6]>0).length,square.body.sq[0].cut],[420,120,0]);assert.equal(rev.body.r.length,SQUARES);assert.equal(old.body.placements.length,420);
 const size=text=>[Buffer.byteLength(text),gzipSync(text).length],[raw,packed]=size(square.text),[pollRaw,pollPacked]=size(rev.text),[oldRaw,oldPacked]=size(old.text);
 t.diagnostic(`a square of 120 standing + 300 destroyed: ${raw} bytes, ${packed} gzip (${Math.round(raw/420)} a sticker); the same 420 from /api/wall: ${oldRaw} bytes, ${oldPacked} gzip (${Math.round(oldRaw/420)} a sticker)`);
 t.diagnostic(`the poll of a wall with all ${SQUARES} squares touched: ${pollRaw} bytes, ${pollPacked} gzip; unchanged: ${Buffer.byteLength(same.text)} bytes`);
 // Loose bounds, so that a format that grows by half does not pass unnoticed.
 assert.ok(raw<150000&&packed<45000,`${raw} ${packed}`);assert.ok(raw<oldRaw/2);assert.ok(pollRaw<14000&&pollPacked<6000,`${pollRaw} ${pollPacked}`);assert.ok(Buffer.byteLength(same.text)<80);
});
