// How the pages read the wall (the design of 11 October 2026). Before this a page asked the database for every sticker
// of a rectangle, with each owner's account joined to it, on every move and every seven seconds: the cost grew with
// the number of people looking. Read this way it grows with how often the wall changes.
//
// The unit is the wall square the game already has (REGION_SIZE and regionOf of public/rules.js; a sticker belongs to
// the square its centre is in). Every change of the wall already raises the version of exactly the squares whose
// stickers it changed (regions.revision) and the counter of the whole wall (world.revision), in the transaction that
// makes the change: a paste with its fights and erasures, a longer shield, a removal by the owner's tools. Nothing
// here writes anything. Four addresses, all GET, the same answer for everyone, no cookie read and none set:
//  /api/wall/rev   which squares are at which version, the overview list, the server's clock: what a page polls;
//  /api/wall/sq    up to BATCH_MAX squares, each asked for as square.version;
//  /api/wall/who   the cards of up to BATCH_MAX owners: nick, club mark, number of the avatar;
//  /api/wall/ov/…  one overview picture: answered by overview.js, which is handed the snapshot kept here.
//
// What a square holds cannot change under its version, so it is kept, and in three places. This instance's memory:
// the squares it has built, by square and version; the versions of all squares (the snapshot) for SNAPSHOT_MS; the
// owners' cards for CARD_MS. The data centre's cache (the Cache API), under addresses made here: each square under
// its number, the version it was read at and the mark, for a day; the snapshot, with the time it was read written
// inside. And the page's own memory. An address in the cache is made from numbers that were checked and from the
// mark, never from what a request wrote, and a square is stored only under the version the database gave in the same
// batch as its stickers: nothing a request says can put a wrong square under a right address.
// The cache and ctx are not there in a local run or a test: everything answers without them, only slower.
import {REGION_SIZE,REGION_SPAN,CLUB_COINS,regionOf} from '../public/rules.js';
import {overviewList,overviewTile} from './overview.js';

// SQUARE_FALLEN: how many destroyed stickers of one square are sent, the freshest. SNAPSHOT_MS: how long the versions
// of the squares are taken as read. BATCH_MAX: squares, or owners, in one request. CARD_MS: how long an owner's card
// is kept here (a page keeps it as long again, so a changed nick or avatar is seen within a minute).
export const SQUARE_FALLEN=300,SNAPSHOT_MS=2000,BATCH_MAX=20,CARD_MS=30000;
export const SQUARES=REGION_SPAN*REGION_SPAN;
// Squares kept in memory, and the most characters they may take together: a square is 100 KB at its very worst.
const MEMO_SQUARES=300,MEMO_CHARS=8e6,CARDS_KEPT=5000;
// A square in the data centre's cache: a day. The snapshot there is judged by the time written inside it, never by
// this number, which only has to be long enough for the cache to take the entry at all.
const EDGE_SQUARE='public, max-age=86400',EDGE_SNAPSHOT='public, max-age=60';
// The number of this format. Raise it when what a square or an answer holds changes shape: the mark changes with it,
// and every page and every cache entry made before is dropped.
const FORMAT=1;
// How long the overview's tables are taken as missing after a read of them failed (a database that has not had their
// migration): meanwhile the snapshot is read without them, and the poll says there is no overview.
const OVERVIEW_RETRY_MS=60000;
const HEADERS={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
// X-Wall says where an answer came from: memo (this instance's memory), edge (the data centre's cache), db.
const answer=(text,from)=>new Response(text,{headers:{...HEADERS,'X-Wall':from}});
const missing=()=>new Response('{"error":"Не найдено"}',{status:404,headers:HEADERS});
// A refusal written for whoever asked, in the shape the server's own errorResponse turns into an answer.
const refuse=(message,status=400)=>{throw Object.assign(new Error(message),{status,shown:true});};

// --- the database ------------------------------------------------------------------------------------------------
// SQUARE is regionOf in SQL, spelt as worker/index.js (sight), admin/tools.js and the two indexes of migration 0016
// spell it: an index on an expression serves only a query that writes the expression the same way.
const SQUARE=`min(${REGION_SPAN-1},max(0,CAST(y/${REGION_SIZE} AS INTEGER)))*${REGION_SPAN}+min(${REGION_SPAN-1},max(0,CAST(x/${REGION_SIZE} AS INTEGER)))`;
const columnOf=square=>{const c=square%REGION_SPAN;return [c?c*REGION_SIZE:-1e300,c<REGION_SPAN-1?(c+1)*REGION_SIZE:1e300];};
// Squares in one statement: three values each, and the database takes a hundred values a statement.
const PER_STATEMENT=30;
// D1 takes five parts in one UNION ALL and refuses the sixth («too many terms in compound SELECT»; measured on the
// local D1 of wrangler 4.143, while SQLite under the tests takes five hundred and never shows it). So the parts are
// joined five at a time, and those groups five at a time again: no level of the statement is wider than five, the
// rows are the same, and the values are still bound in the order the parts were written.
const UNION_MAX=5;
export function unionAll(parts){
 while(parts.length>UNION_MAX){const groups=[];for(let i=0;i<parts.length;i+=UNION_MAX)groups.push(`SELECT * FROM (${parts.slice(i,i+UNION_MAX).join(' UNION ALL ')})`);parts=groups;}
 return parts.join(' UNION ALL ');
}
// What the squares `ids` hold now, in ONE batch (one transaction, so everything in the answer is of one moment):
// the counter of the wall, the versions of these squares, every sticker of theirs that stands and the SQUARE_FALLEN
// freshest destroyed ones of each. The stickers that stand are a statement of their own with no limit: a pile of
// destroyed ones, however high, can push none of them out and costs SQUARE_FALLEN rows and one more.
// The same shape as sight() of worker/index.js: the two indexes of migration 0016 by name, and for a database that
// has not had that migration the same statements again without the names (the same rows from the old index, slower;
// the range on x is the square's own column, says nothing new and is there for that index to go by).
//
// ids: square numbers, whole and from 0 to SQUARES-1, any count (a repeated one is read once).
// Answers {w, squares}:
//  w        world.revision as the batch saw it (0 for a wall nobody has touched);
//  squares  one entry for each id, in the order asked: {id, v, cut, rows}
//   v       regions.revision of the square (0 for a square nothing has ever changed);
//   cut     true when destroyed stickers were left out (the square has more than SQUARE_FALLEN of them);
//   rows    the rows of `placements` as the database has them, every column (id, sticker_id, owner, x, y, size,
//           rotation, hp, max_hp, shield_until, placed_at, layer, extensions), lowest layer first.
// The overview is drawn from this and so will /api/wall be: the answer keeps this shape.
export async function readSquares(db,ids){
 ids=[...new Set(ids)];
 if(ids.some(id=>!Number.isInteger(id)||id<0||id>=SQUARES))throw new RangeError('readSquares: not a wall square');
 const parts=[];for(let i=0;i<ids.length;i+=PER_STATEMENT)parts.push(ids.slice(i,i+PER_STATEMENT));
 const marks=part=>part.map(()=>'?').join(','),ranges=part=>part.flatMap(id=>[id,...columnOf(id)]);
 const read=by=>db.batch([db.prepare('SELECT revision FROM world WHERE id=1'),
  ...parts.map(part=>db.prepare(`SELECT id,revision FROM regions WHERE id IN (${marks(part)})`).bind(...part)),
  ...parts.map(part=>db.prepare(unionAll(part.map(()=>`SELECT * FROM placements${by('placements_standing')} WHERE ${SQUARE}=? AND hp>0 AND x>=? AND x<?`))).bind(...ranges(part))),
  ...parts.map(part=>db.prepare(unionAll(part.map(()=>`SELECT * FROM (SELECT * FROM placements${by('placements_fallen')} WHERE ${SQUARE}=? AND hp<=0 AND x>=? AND x<? ORDER BY layer DESC LIMIT ${SQUARE_FALLEN+1})`))).bind(...ranges(part)))]);
 const out=await read(name=>` INDEXED BY ${name}`).catch(()=>read(()=>'')),n=parts.length,rows=from=>out.slice(from,from+n).flatMap(o=>o.results);
 const squares=new Map(ids.map(id=>[id,{id,v:0,cut:false,rows:[],fallen:[]}]));
 for(const r of rows(1))squares.get(r.id).v=r.revision;
 for(const r of rows(1+n))squares.get(regionOf(r.x,r.y))?.rows.push(r);
 for(const r of rows(1+2*n))squares.get(regionOf(r.x,r.y))?.fallen.push(r);
 // One row more than is sent was asked for: that is how a square with exactly SQUARE_FALLEN is told from a fuller one.
 return {w:out[0].results[0]?.revision||0,squares:[...squares.values()].map(({fallen,...sq})=>{
  fallen.sort((a,b)=>b.layer-a.layer);sq.cut=fallen.length>SQUARE_FALLEN;
  sq.rows=[...sq.rows,...fallen.slice(0,SQUARE_FALLEN)].sort((a,b)=>a.layer-b.layer||(a.id<b.id?-1:a.id>b.id?1:0));return sq;})};
}

// --- the mark ----------------------------------------------------------------------------------------------------
// A square names each sticker it uses once, in a short form: what a page needs to draw it and to weigh a fight.
// The hit box is sent only where footprintSize (public/rules.js) would use it.
const hitOf=b=>b&&b.width>0&&b.height>0&&b.sourceWidth>0&&b.sourceHeight>0?[b.x,b.y,b.width,b.height,b.sourceWidth,b.sourceHeight]:null;
const slim=s=>[s.id,s.name,s.url,s.rarity,s.size,s.caseCost,hitOf(s.hitBounds)];
// The mark: eight characters that change when anything a kept square may hold has changed without the wall changing.
// A hash of the format's number, the epoch (env.WALL_EPOCH: raised by hand when the wall is wiped) and the short form
// of every sticker a wall can hold, the retired ones too. It is part of every cache address, and a page that is told
// a new mark drops the squares it has. The same catalog gives the same mark in every instance and after every
// deploy, so a deploy that changes no sticker empties no cache. Made once for a catalog.
const marks=new WeakMap();
async function markOf(cat,env){
 const epoch=String(env.WALL_EPOCH||'0'),kept=marks.get(cat);
 if(kept?.epoch===epoch)return kept.mark;
 const lines=[FORMAT,epoch];for(const s of cat.wallById.values())lines.push(JSON.stringify(slim(s)));
 const mark=crypto.subtle.digest('SHA-256',new TextEncoder().encode(lines.join('\n'))).then(d=>Array.from(new Uint8Array(d,0,4),x=>x.toString(16).padStart(2,'0')).join(''));
 marks.set(cat,{epoch,mark});mark.catch(()=>marks.delete(cat));
 return mark;
}

// --- squares -----------------------------------------------------------------------------------------------------
// memo: the squares this instance has built or fetched, as the text they are sent as, by square and version; the
// one used longest ago goes first. latest: for each square the highest version seen, when the database was last
// asked about it (0: never, the version came from the cache), and whether the request that had it asked was wrong:
// it named a version the square has not reached. flying: the reads of the database under way, by square.
const memo=new Map(),latest=new Map(),flying=new Map();let memoChars=0;
const memoKey=(id,v)=>id+'.'+v;
function recall(id,v){const key=memoKey(id,v),text=memo.get(key);if(text!==undefined){memo.delete(key);memo.set(key,text);}return text;}
function remember(id,v,text){
 const key=memoKey(id,v),was=memo.get(key);if(was!==undefined){memoChars-=was.length;memo.delete(key);}
 memo.set(key,text);memoChars+=text.length;
 for(const [old,kept] of memo){if(memo.size<=MEMO_SQUARES&&memoChars<=MEMO_CHARS||old===key)break;memo.delete(old);memoChars-=kept.length;}
}
// A square as it is sent. o: the owners it names; s: the stickers it names, in the short form; p: its stickers, lowest
// layer first, each pointing into s and o. x, y and the rest go as the database keeps them. A sticker pasted turned
// before 10 October 2026 has its angle as one more number at the end; everything pasted since has none.
// A sticker the catalog does not know any more (there is none: a retired one stays in retired-catalog.json) is sent
// the way the server itself weighs it: a common with the whole square as its footprint.
function squareText(sq,w,cat){
 const o=[],s=[],owners=new Map(),defs=new Map();
 const p=sq.rows.map(r=>{
  let i=defs.get(r.sticker_id),j=owners.get(r.owner);
  if(i===undefined){defs.set(r.sticker_id,i=s.length);const known=cat.wallById.get(r.sticker_id);s.push(known?slim(known):[r.sticker_id,'','','common',r.size,cat.cheapest,null]);}
  if(j===undefined){owners.set(r.owner,j=o.length);o.push(r.owner);}
  const row=[r.id,i,j,r.x,r.y,r.size,r.hp,r.max_hp,r.shield_until,r.placed_at,r.layer,r.extensions||0];if(r.rotation)row.push(r.rotation);return row;});
 return JSON.stringify({id:sq.id,v:sq.v,w,cut:sq.cut?1:0,o,s,p});
}
// What this instance can give for a square asked at version v without asking anyone. The newest version it holds,
// when that is the one asked or a newer one (an answer may be newer than asked, the page keeps what it is given).
// Failing that, the very version asked, if it is still kept.
// A version above the newest held is read from the database: a page names only versions a poll gave it, the
// database has reached every one of those, so such a read always brings something new and there are no more of them
// than the square has changes. A request that names a version the square has NOT reached is not a page's. It gets
// its read, and for SNAPSHOT_MS after it every further request for a version above the newest held is answered with
// that newest one: a flood of made-up versions costs one read of a square in SNAPSHOT_MS, not one a request. Within
// that time a true new version waits too, unless the snapshot kept here already knows the square has moved.
function held(id,v,now){
 const seen=latest.get(id);
 if(seen&&(seen.v>=v||(seen.wrong&&now-seen.at<SNAPSHOT_MS&&now>=seen.at&&!(shot?.revOf[id]>seen.v)))){const text=recall(id,seen.v);if(text!==undefined)return text;}
 return recall(id,v);
}
// The squares asked for, as texts in the order asked, and where the slowest of them came from. Memory first; then the
// data centre's cache, by the address of exactly the version asked; then one batch for all that are still missing.
// A square another request is already reading is waited for, not read again: any number of requests for one square
// arriving together cost one batch. What the cache gives back is taken only if it starts as that very square does.
async function squaresOf(db,cat,mark,asked,cache,origin,later){
 const texts=new Map(),edge=(id,v)=>`${origin}/api/wall/sq/${id}?v=${v}&c=${mark}`;let from='memo',need=[];
 for(const [id,v] of asked){const text=held(id,v,Date.now());if(text===undefined)need.push([id,v]);else texts.set(id,text);}
 if(need.length&&cache){
  const found=await Promise.all(need.map(([id,v])=>cache.match(edge(id,v)).then(r=>r?r.text():null).catch(()=>null)));
  need=need.filter(([id,v],i)=>{
   if(!(typeof found[i]==='string'&&found[i].startsWith(`{"id":${id},"v":${v},`)))return true;
   remember(id,v,found[i]);if(!(latest.get(id)?.v>=v))latest.set(id,{v,at:0,wrong:false});texts.set(id,found[i]);from='edge';return false;});
 }
 // From here to the batch's start nothing waits: of requests that arrive together one reads and the rest find its read.
 const waits=[],read=[];
 for(const [id,v] of need){
  const text=held(id,v,Date.now()),job=flying.get(id);
  if(text!==undefined)texts.set(id,text);else if(job)waits.push(job.then(done=>texts.set(id,done.get(id))));else read.push([id,v]);
 }
 if(read.length){
  const named=new Map(read),job=readSquares(db,[...named.keys()]).then(({w,squares})=>{
   const done=new Map(),at=Date.now();
   for(const sq of squares){
    // A square read again and found as it was (the same stickers at the same count of the wall) is in the cache already.
    const text=squareText(sq,w,cat),fresh=memo.get(memoKey(sq.id,sq.v))!==text;
    done.set(sq.id,text);remember(sq.id,sq.v,text);latest.set(sq.id,{v:sq.v,at,wrong:named.get(sq.id)>sq.v});
    if(cache&&fresh)later(()=>cache.put(edge(sq.id,sq.v),new Response(text,{headers:{'Content-Type':'application/json','Cache-Control':EDGE_SQUARE}})));
   }
   return done;
  }),clear=()=>{for(const id of named.keys())if(flying.get(id)===job)flying.delete(id);};
  for(const id of named.keys())flying.set(id,job);job.then(clear,clear);
  waits.push(job.then(done=>{for(const id of named.keys())texts.set(id,done.get(id));}));
 }
 if(waits.length){await Promise.all(waits);from='db';}
 return {text:`{"c":"${mark}","sq":[${asked.map(([id])=>texts.get(id)).join(',')}]}`,from};
}

// --- the snapshot ------------------------------------------------------------------------------------------------
// The versions of all squares, read at one moment and taken as read for SNAPSHOT_MS: what every poll is answered
// from. at: when it was read; w: world.revision; r: every square above version 0 as [square, version], lowest square
// first; revOf: the same by square number; pass, state, tiles: the overview's counter, its row of overview_state and
// the rows of overview_tiles (nothing, 0 and none while the database has no such tables); ov: what overviewList made
// of them, the overview list of the poll or null; p: the counter as the poll gives it, 0 while there is no overview,
// so a page that sends back the w and p it has is told at once when an overview appears or goes.
let shot=null,renewing=null,blind=0;
const WORLD='SELECT revision FROM world WHERE id=1',STATE='SELECT * FROM overview_state WHERE id=1';
// One batch: `core` always, `overview` with it unless the overview's tables were lately found missing. Any failure
// with them in is tried again without, and if that answers the tables are left alone for OVERVIEW_RETRY_MS.
async function look(db,core,overview){
 const now=Date.now();
 if(now>=blind||now<blind-OVERVIEW_RETRY_MS)try{return await db.batch([...core,...overview]);}catch{const out=await db.batch(core);blind=Date.now()+OVERVIEW_RETRY_MS;return out;}
 return db.batch(core);
}
// The overview list is made anew every time the snapshot is looked at again, not only when it is read whole: it goes
// to null by itself when the overview's cron has stopped (overview.js decides, from the state and the time).
function dress(raw,env,list){
 const revOf=raw.revOf||(()=>{const all=new Float64Array(SQUARES);for(const [id,v] of raw.r)if(id>=0&&id<SQUARES)all[id]=v;return all;})();
 let ov=null;try{ov=list(raw.tiles,Date.now(),raw.state,env)||null;}catch{}
 const pass=raw.state?.pass||0,p=ov?pass:0;
 return {at:raw.at,w:raw.w,r:raw.r,state:raw.state,tiles:raw.tiles,revOf,rText:raw.rText||JSON.stringify(raw.r),pass,ov,p,ovText:JSON.stringify(ov)};
}
const snapshotLike=s=>s&&Number.isFinite(s.at)&&Number.isInteger(s.w)&&Array.isArray(s.r)&&Array.isArray(s.tiles)&&s.r.every(pair=>Array.isArray(pair)&&Number.isInteger(pair[0])&&Number.isInteger(pair[1]));
// A snapshot that has run out is made good in the cheapest way that works. A copy another instance of this data
// centre put in the cache less than SNAPSHOT_MS ago (by the time inside it, and never one older than what is held).
// Else two rows of the database, the wall's counter and the overview's: if both are what the snapshot has, nothing
// has changed (every change of a square moves the wall's counter) and it stands for SNAPSHOT_MS more. Only else the
// whole of it: the counter, all the squares' versions and the overview's rows, in one batch.
async function renew(db,env,cache,key,later,list){
 const kept=cache?await cache.match(key).then(r=>r?r.json():null).catch(()=>null):null;
 if(snapshotLike(kept)&&Math.abs(Date.now()-kept.at)<SNAPSHOT_MS&&!(shot&&kept.w<shot.w)){shot=dress({at:Math.min(kept.at,Date.now()),w:kept.w,r:kept.r,state:kept.state||null,tiles:kept.tiles},env,list);return 'edge';}
 const at=Date.now(),first=o=>o?.results?.[0]||null;
 const same=shot?await look(db,[db.prepare(WORLD)],[db.prepare(STATE)]).then(out=>(first(out[0])?.revision||0)===shot.w&&(first(out[1])?.pass||0)===shot.pass?{state:first(out[1])}:null):null;
 if(same)shot=dress({...shot,at,state:same.state},env,list);
 else{
  const out=await look(db,[db.prepare(WORLD),db.prepare('SELECT id,revision FROM regions WHERE revision>0 ORDER BY id')],[db.prepare(STATE),db.prepare('SELECT * FROM overview_tiles ORDER BY id')]);
  shot=dress({at,w:first(out[0])?.revision||0,r:out[1].results.map(r=>[r.id,r.revision]),state:first(out[2]),tiles:out[3]?.results||[]},env,list);
 }
 const made=shot;
 if(cache)later(()=>cache.put(key,new Response(`{"at":${made.at},"w":${made.w},"r":${made.rText},"state":${JSON.stringify(made.state)},"tiles":${JSON.stringify(made.tiles)}}`,{headers:{'Content-Type':'application/json','Cache-Control':EDGE_SNAPSHOT}})));
 return 'db';
}
// The snapshot to answer from, and where it came from. Requests that find it run out together renew it once.
function snapshotOf(db,env,cache,key,later,list){
 const now=Date.now();
 if(shot&&now-shot.at<SNAPSHOT_MS&&now>=shot.at)return {shot,from:'memo'};
 if(!renewing){renewing=renew(db,env,cache,key,later,list).then(from=>({shot,from}));const over=()=>{renewing=null;};renewing.then(over,over);}
 return renewing;
}

// --- owners' cards -----------------------------------------------------------------------------------------------
// A square names its owners by account only. What is shown next to a nick comes from here, when a page is about to
// show it: n the nick, c: 1 for a member of the club, a: the number of the avatar's picture (left out for the cat).
// Only an account with a sticker on the wall has a card. Every other name, an account without stickers and one that
// does not exist alike, is simply not in the answer: nothing here tells whether an account exists, and an account is
// no secret to those who see its stickers. A card is kept CARD_MS, the absence of one as long: a nick, a club mark
// or an avatar changed or taken off by the owner's tools bumps nothing on the wall and is seen when the card runs out.
// The club mark and the avatar are columns of later migrations: a database without them still gives the nicks.
const OWNER=/^[\w.:@-]{1,80}$/,cards=new Map();
async function cardsOf(db,ids){
 const now=Date.now(),known=new Map(),need=[];
 for(const id of ids){const card=cards.get(id);if(card&&now-card.at<CARD_MS&&now>=card.at)known.set(id,card.view);else need.push(id);}
 if(need.length){
  const read=more=>db.prepare(`SELECT a.id,a.nick${more} FROM accounts a WHERE a.id IN (${need.map(()=>'?').join(',')}) AND EXISTS (SELECT 1 FROM placements p WHERE p.owner=a.id)`).bind(...need).all();
  const rows=new Map((await read(',a.purchased,a.avatar').catch(()=>read(',a.purchased')).catch(()=>read(''))).results.map(r=>[r.id,r])),at=Date.now();
  for(const id of need){
   const r=rows.get(id),view=r?{n:r.nick||'',...((r.purchased||0)>=CLUB_COINS?{c:1}:{}),...(r.avatar>0?{a:r.avatar}:{})}:null;
   cards.delete(id);cards.set(id,{at,view});known.set(id,view);
  }
  for(const old of cards.keys()){if(cards.size<=CARDS_KEPT)break;cards.delete(old);}
 }
 return {text:JSON.stringify({who:Object.fromEntries(ids.filter(id=>known.get(id)).map(id=>[id,known.get(id)]))}),from:need.length?'db':'memo'};
}

// --- the requests ------------------------------------------------------------------------------------------------
// q of /api/wall/sq: one to BATCH_MAX squares as square.version, both written the one way a whole number is written.
// A square named twice is one square, at the higher of its versions. Anything else is a wrong request.
const ASKED=/^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,14})$/;
function askedOf(q){
 const parts=typeof q==='string'&&q.length<=BATCH_MAX*21?q.split(','):[],want=new Map();
 if(!parts.length||parts.length>BATCH_MAX)return null;
 for(const part of parts){const m=ASKED.exec(part),id=m?Number(m[1]):SQUARES;if(id>=SQUARES)return null;want.set(id,Math.max(want.get(id)||0,Number(m[2])));}
 return [...want];
}
// o of /api/wall/who: one to BATCH_MAX accounts, each as an address may name one (AVATAR_OWNER of worker/index.js).
function ownersOf(o){
 const parts=typeof o==='string'&&o.length<=BATCH_MAX*81?o.split(','):[];
 return parts.length&&parts.length<=BATCH_MAX&&parts.every(part=>OWNER.test(part))?[...new Set(parts)]:null;
}
// Every address under /api/wall/. cat: the catalog as the server has loaded it (its wallById is what a paste is
// weighed with). clock: the game's clock. cache: the data centre's cache, found by itself where there is one.
// overview: the two doors of overview.js this file goes through (a test puts its own in their place).
// The server counts each request against the ceiling of reads per address before it gets here (worker/index.js).
// A request that makes no sense is refused before anything is read.
export async function squareRead(request,env,ctx,{cat,clock=Date.now,cache=globalThis.caches?.default,overview={list:overviewList,tile:overviewTile}}={}){
 const u=new URL(request.url),path=u.pathname.slice('/api/wall/'.length),db=env.DB;
 if(request.method!=='GET')return missing();
 // What may finish after the answer has gone: writing to the cache. It never fails a request.
 const later=job=>{const run=Promise.resolve().then(job).catch(()=>{});ctx?.waitUntil?.(run);};
 if(path==='sq'){
  const asked=askedOf(u.searchParams.get('q'));if(!asked)refuse('Неверный запрос');
  const {text,from}=await squaresOf(db,cat,await markOf(cat,env),asked,cache,u.origin,later);
  return answer(text,from);
 }
 if(path==='who'){
  const ids=ownersOf(u.searchParams.get('o'));if(!ids)refuse('Неверный запрос');
  const {text,from}=await cardsOf(db,ids);
  return answer(text,from);
 }
 if(path!=='rev'&&!path.startsWith('ov/'))return missing();
 const mark=await markOf(cat,env),{shot:seen,from}=await snapshotOf(db,env,cache,`${u.origin}/api/wall/snapshot?c=${mark}`,later,overview.list);
 if(path!=='rev')return overview.tile(request,env,ctx,seen);
 // The clock is stamped on each answer, never kept with the snapshot. A page that sends back the w and p it was
 // last given gets a few bytes when both still stand.
 const same=u.searchParams.get('w')===String(seen.w)&&u.searchParams.get('p')===String(seen.p);
 return answer(`{"now":${clock()},"c":"${mark}","w":${seen.w},"p":${seen.p}${same?',"same":1':`,"r":${seen.rText},"ov":${seen.ovText}`}}`,from);
}
// For tests: everything this instance remembers of the wall is forgotten.
export function forgetWall(){memo.clear();memoChars=0;latest.clear();flying.clear();cards.clear();shot=null;renewing=null;blind=0;}
