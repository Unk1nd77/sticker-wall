// What a page knows of the wall, and how it asks for it (the design of 11 October 2026; the server's side is
// worker/wall-read.js and worker/overview.js). Both pages use this file. It draws nothing and touches no element:
// the requests and the clock are handed in, so the tests drive it with their own.
//
// The wall is read by squares of REGION_SIZE points (a sticker belongs to the square its centre is in). A poll says
// which version every square is at; the page asks only for squares whose version is above the one it holds, BATCH of
// them a request, and keeps what it was given: `cap` squares, the ones used longest ago going first and never one the
// view needs. Every square is opened into the objects the pages have always drawn, and `placements` is all of them in
// one list, lowest layer first.
// Seen from far away the wall is 64 pictures the server draws itself. The poll lists them; `see` fetches the ones a
// view needs and `pic` hands them over. With no list (the overview is switched off) or no poll at all (an older
// server during a deploy: /api/wall/rev answers 404) the page reads the wall as it did before, from /api/wall:
// `overview` and `legacy` say which.
import {REGION_SIZE,REGION_SPAN,WORLD_SIZE,RARITIES,footprintSize,regionOf} from './rules.js';

// A page shows real stickers ("near") while its window takes NEAR_SQUARES squares or fewer and a common sticker is
// at least 12 pixels; farther out it shows the server's pictures. It depends on the zoom and the window only, so
// dragging the wall never flips it. RING: a view of that many squares or fewer also loads the squares around it, so
// that a drag finds its neighbours already here.
export const NEAR_MIN_ZOOM=.13,NEAR_SQUARES=48,RING=20,BATCH=20;
// How far a sticker reaches from its centre at the very most: a tile is drawn from every square within this of it.
export const REACH=Math.max(...Object.values(RARITIES).map(r=>r.size));
// The overview: OV_SPAN by OV_SPAN pictures, each OV_WORLD points of the wall a side (worker/overview.js).
export const OV_LEVEL=1,OV_WORLD=4000,OV_SPAN=WORLD_SIZE/OV_WORLD;
// OWN_MS: how long a page remembers what its own pastes changed. CARD_MS: how long an owner's card is taken as read
// (the server keeps it as long again). LEGACY_MS: how long after a 404 the poll is not tried again. POLL_GAP: a poll
// answered less than this ago is the answer (the server's own picture of the versions is two seconds old at most).
export const OWN_MS=180000,CARD_MS=30000,LEGACY_MS=30000,POLL_GAP=1000,PICTURE_RETRY_MS=5000,PICTURE_REST_MS=15000,PICTURE_REST_MAX=300000;
const SQUARES=REGION_SPAN*REGION_SPAN,CARDS_KEPT=2000,OWNER=/^[\w.:@-]{1,80}$/;

export const nearView=(zoom,width,height)=>zoom>=NEAR_MIN_ZOOM&&(width/(zoom*REGION_SIZE)+1)*(height/(zoom*REGION_SIZE)+1)<=NEAR_SQUARES;
// The smallest zoom at which a window of this size shows real stickers, a hair above the edge itself.
export function nearZoom(width,height){const a=width/REGION_SIZE,b=height/REGION_SIZE;return Math.max(NEAR_MIN_ZOOM,2*a*b/(Math.sqrt((a+b)**2+4*a*b*(NEAR_SQUARES-1))-a-b))*1.0005;}
// The columns and rows of the grid of `size` points that a piece of wall grown by `grow` touches, kept inside the wall.
export function cellsOver(x0,y0,x1,y1,size=REGION_SIZE,grow=REACH){const last=Math.ceil(WORLD_SIZE/size)-1,cell=v=>Math.max(0,Math.min(last,Math.floor(v/size)));return {c0:cell(x0-grow),r0:cell(y0-grow),c1:cell(x1+grow),r1:cell(y1+grow)};}
// Those cells as numbers (row * span + column), the ones nearest the point first.
export function cellIds({c0,r0,c1,r1},size=REGION_SIZE,x=0,y=0){
 const span=Math.ceil(WORLD_SIZE/size),ids=[];
 for(let r=r0;r<=r1;r++)for(let c=c0;c<=c1;c++)ids.push([r*span+c,((c+.5)*size-x)**2+((r+.5)*size-y)**2]);
 return ids.sort((a,b)=>a[1]-b[1]).map(pair=>pair[0]);
}
// What a paste changed, laid over a list of stickers: the ones the server erased go, each one fought keeps the HP its
// fight left it, a shield made longer stays longer, the new sticker is added. All of it can only ever go one way (HP
// down, a shield's end up, an erased sticker never back), so laying it over a list that already has it changes nothing.
// gone: a Set of ids; left: a Map of id to HP; more: a Map of id to {shieldUntil, extensions}.
export function patched(list,{placement=null,gone,left,more}){
 const out=list.filter(q=>!gone?.has(q.id)&&q.id!==placement?.id);
 for(const q of out){
  if(left?.has(q.id))q.hp=Math.min(q.hp,left.get(q.id));
  const m=more?.get(q.id);if(m){q.shieldUntil=Math.max(q.shieldUntil,m.shieldUntil);q.extensions=Math.max(q.extensions||0,m.extensions);}
 }
 if(placement)out.push(placement);
 return out;
}
const byLayer=(a,b)=>a.layer-b.layer||(a.id<b.id?-1:a.id>b.id?1:0);
// A sticker as a square names it, [id, name, url, rarity, size, caseCost, hit box], as the pages know one.
const stickerOf=d=>{const rarity=RARITIES[d[3]]?d[3]:'common',b=d[6];return {id:d[0],name:d[1],url:d[2],rarity,size:d[4],caseCost:d[5],hp:RARITIES[rarity].hp,...(b?{hitBounds:{x:b[0],y:b[1],width:b[2],height:b[3],sourceWidth:b[4],sourceHeight:b[5]}}:{})};};

// fetch(path): the answer of GET /api/<path>, read as JSON. It fails with an error whose `status` is the server's
// when the server refused, and with a TypeError when the connection did (the pages' own api() does both).
// now(): this device's clock. cap: squares kept. pictures: overview pictures kept. picture(url): a promise of the
// picture at that address, as whatever the page draws with; without it no picture is ever asked for.
// learn(list): stickers a square named, in the short form; a page keeps one only if it knows no fuller.
// changed(): something a page draws from has changed. carded(): an owner's card has come.
// pictured(id,pic,key): an overview picture has come (a page that keeps a small copy of the wall stamps it there).
export function createWall({fetch,now=Date.now,cap=150,pictures=24,picture=null,learn=()=>{},changed=()=>{},carded=()=>{},pictured=()=>{}}){
 // revs: the version of every square, as the polls have said. held: the squares here, by number: {id, v, w, cut,
 // list, used}. flying: the squares asked for and not yet answered, with the version asked. pinned: the squares of
 // the view, which are never dropped.
 const revs=new Float64Array(SQUARES),held=new Map(),flying=new Map();
 let mark='',w=-1,p=0,ov=null,heard=false,heardAt=0,offset=0,legacy=false,legacyAt=0,polling=null,version=0,flat=null,tick=0,pinned=new Set();
 // own: what this page's own pastes changed, for OWN_MS: {at, layer, placement, gone, left, more}.
 const own=[];
 const touch=()=>{flat=null;version++;};
 const ownNow=()=>{const t=now();while(own.length&&!(t-own[0].at<OWN_MS&&t>=own[0].at))own.shift();return own;};

 // A square as the server sends it becomes the list the pages draw: every sticker with its place, its HP, its shield
 // and its footprint (what /api/wall sent for each, less the owner's nick: that is on the owner's card).
 function open(sq){
  const defs=sq.s.map(stickerOf);learn(defs);
  return sq.p.map(r=>{const s=defs[r[1]];return {...footprintSize(s,r[5]),id:r[0],stickerId:s.id,rarity:s.rarity,owner:sq.o[r[2]],extensions:r[11]||0,x:r[3],y:r[4],size:r[5],rotation:r[12]||0,hp:r[6],maxHp:r[7],shieldUntil:r[8],placedAt:r[9],layer:r[10]};});
 }
 // A square that has come is kept, unless a newer one is here already. The copy the server gave may be older than
 // this page's own paste (another player changed the square a moment before, and the answer was read then): every
 // own paste whose layer is above the count of the wall the square was read at is laid over it again. A square read
 // at that count or later has the paste in it, or has the truth about what became of it.
 function keep(sq){
  const old=held.get(sq.id);if(old&&old.v>sq.v)return;
  let list=open(sq),laid=false;
  for(const e of ownNow())if(e.layer>sq.w){const mine=e.placement&&regionOf(e.placement.x,e.placement.y)===sq.id?e.placement:null;list=patched(list,{...e,placement:mine});laid=laid||!!mine;}
  if(laid)list.sort(byLayer);
  held.set(sq.id,{id:sq.id,v:sq.v,w:sq.w,cut:sq.cut,list,used:++tick});
 }
 function trim(){
  if(held.size<=cap)return;
  for(const sq of [...held.values()].filter(sq=>!pinned.has(sq.id)).sort((a,b)=>a.used-b.used)){if(held.size<=cap)break;held.delete(sq.id);}
 }
 // A new mark: the stickers themselves have changed (a new catalog, a wipe), and nothing kept under the old one is
 // right any more. The versions the polls gave stay: they are the wall's, not the mark's.
 function marked(c){if(c===mark)return false;const first=!mark;mark=c;if(first)return false;held.clear();flying.clear();touch();return true;}

 // --- the poll -------------------------------------------------------------------------------------------------
 // Answers {changed, same, reset, legacy}: the squares whose version rose, whether nothing at all had changed,
 // whether everything kept was dropped, whether the server has no such address. Polls asked together are one.
 function take(d){
  const reset=marked(d.c),risen=[],was=ov,first=!heard||legacy;
  offset=d.now-now();heard=true;heardAt=now();legacy=false;
  if(!d.same){
   // An answer may be older than the last (another instance of the server, whose picture is two seconds behind):
   // then it raises nothing and its list of pictures is not the newer one.
   for(const [id,v] of d.r)if(id>=0&&id<SQUARES&&v>revs[id]){revs[id]=v;risen.push(id);}
   if(d.w>=w){w=d.w;p=d.p;ov=d.ov?{m:d.ov.m,tiles:new Map(d.ov.t.map(t=>[t[0],{v:t[1],w:t[2],key:d.ov.m+'.'+t[1]}]))}:null;}
  }
  if(first||risen.length||reset||!d.same&&(was||ov))touch();
  return {changed:risen,same:!!d.same,reset,legacy:false};
 }
 function poll(){
  if(polling)return polling;
  const t=now();
  if(legacy&&t-legacyAt<LEGACY_MS&&t>=legacyAt)return Promise.resolve({changed:[],same:false,reset:false,legacy:true});
  if(heard&&t-heardAt<POLL_GAP&&t>=heardAt)return Promise.resolve({changed:[],same:true,reset:false,legacy:false});
  const over=()=>{polling=null;};
  polling=fetch(heard?`wall/rev?w=${w}&p=${p}`:'wall/rev').then(take,e=>{
   if(e?.status!==404)throw e;
   // No such address: a server from before the squares. Everything is read the old way until it answers again.
   const first=!legacy;legacy=true;legacyAt=now();if(first)touch();
   return {changed:[],same:false,reset:false,legacy:true};
  });
  polling.then(over,over);
  return polling;
 }

 // --- squares --------------------------------------------------------------------------------------------------
 // has: the square can be drawn from (it is here at some version, or the poll says nothing was ever pasted in it).
 // fresh: and it is at the version the poll gave.
 const has=id=>heard&&(revs[id]===0||held.has(id)),fresh=id=>heard&&(revs[id]===0||held.get(id)?.v>=revs[id]);
 // The squares `ids` (the view's, nearest first) and `spare` (the ring around it) are wanted: whichever of them the
 // poll has at a higher version than is held is asked for, BATCH a request, unless that version is already on its
 // way. The view's go in requests of their own, so that what is on screen does not wait for what is beside it.
 // Resolves when the view's requests are answered; fails if one of them failed (nothing is lost: what is still
 // missing is asked for by the next call). The ring comes when it comes.
 function load(ids,spare=[]){
  pinned=new Set(ids);
  if(!heard||legacy)return Promise.resolve();
  const lack=list=>{const need=[];for(const id of list){const have=held.get(id),v=revs[id];if(have)have.used=++tick;if(v>0&&!(have?.v>=v)&&!(flying.get(id)>=v))need.push([id,v]);}return need;};
  const jobs=fetched(lack(ids));
  for(const job of fetched(lack(spare)))job.catch(()=>{});
  return Promise.all(jobs).then(()=>{});
 }
 function fetched(need){
  const jobs=[];
  for(let i=0;i<need.length;i+=BATCH){
   const part=need.slice(i,i+BATCH),asked=mark,over=()=>{for(const [id,v] of part)if(flying.get(id)===v)flying.delete(id);};
   for(const [id,v] of part)flying.set(id,v);
   const job=fetch(`wall/sq?q=${part.map(([id,v])=>id+'.'+v).join(',')}&c=${mark}`).then(d=>{
    // Asked under a mark the page has dropped since: not kept. Answered under another mark than was asked: the
    // server's stickers have changed, everything kept goes and this answer is the first under the new mark.
    if(asked!==mark)return;
    marked(d.c);
    for(const sq of d.sq)if(sq.id>=0&&sq.id<SQUARES)keep(sq);
    trim();touch();changed();
   });
   job.then(over,over);jobs.push(job);
  }
  return jobs;
 }

 // --- this page's own pastes -----------------------------------------------------------------------------------
 // What the answer to a paste says has changed is shown at once and remembered for OWN_MS. placement: the new
 // sticker, if one was pasted (its layer is the count of the wall at that moment); gone: ids the server erased;
 // left: [id, HP] of every sticker fought. An answer without a new sticker carries no count: what it changed is laid
 // over every square that comes for OWN_MS, which is right whenever it is done (see patched).
 function lay(e){
  const q=e.placement,home=q?regionOf(q.x,q.y):-1;
  for(const sq of held.values())if(sq.id===home)sq.list=patched(sq.list,e).sort(byLayer);else if(sq.list.some(s=>e.gone.has(s.id)||e.left.has(s.id)||e.more.has(s.id)))sq.list=patched(sq.list,{...e,placement:null});
  // A square nothing was ever pasted in has no entry: this sticker is its first.
  if(q&&!held.has(home)&&heard&&revs[home]===0)held.set(home,{id:home,v:0,w:0,cut:0,list:[q],used:++tick});
  touch();changed();
 }
 function pasted({placement=null,gone=[],left=[]}){const e={at:now(),layer:placement?placement.layer:Infinity,placement,gone:new Set(gone),left:new Map(left),more:new Map()};ownNow().push(e);lay(e);}
 // A shield this page has just made longer: the same, for the two numbers the answer gave.
 function extended(id,shieldUntil,extensions){const e={at:now(),layer:Infinity,placement:null,gone:new Set(),left:new Map(),more:new Map([[id,{shieldUntil,extensions}]])};ownNow().push(e);lay(e);}

 // --- owners' cards --------------------------------------------------------------------------------------------
 // who(owner): the card, {n, c, a}: nick, 1 for a member of the club, the number of the avatar's picture. null: the
 // server has no card for this account. undefined: not known yet; it is asked for (the accounts asked about in one
 // turn go in one request, BATCH at most) and carded() is called when it comes. A card older than CARD_MS is still
 // given, and asked for again.
 const cards=new Map(),wanted=new Set();let asking=false;
 function who(id){
  const card=cards.get(id),t=now();
  if(!card||!(t-card.at<CARD_MS&&t>=card.at)){
   if(!OWNER.test(id)){cards.set(id,{at:t,view:null});return null;}
   if(!wanted.has(id)){wanted.add(id);if(!asking){asking=true;Promise.resolve().then(ask);}}
  }
  return card?card.view:undefined;
 }
 function ask(){
  asking=false;
  const ids=[...wanted].filter(id=>!cards.get(id)?.asked);
  for(let i=0;i<ids.length;i+=BATCH){
   const part=ids.slice(i,i+BATCH);
   for(const id of part){const card=cards.get(id);cards.set(id,{at:card?.at??-Infinity,view:card?.view,asked:true});}
   fetch('wall/who?o='+part.map(encodeURIComponent).join(',')).then(d=>{
    const t=now();for(const id of part){cards.delete(id);cards.set(id,{at:t,view:d.who?.[id]||null});wanted.delete(id);}
    for(const old of cards.keys()){if(cards.size<=CARDS_KEPT)break;cards.delete(old);}
    carded(part);
   },()=>{
    // Not answered: what was known stays, and the next look at the card asks again, a few seconds from now.
    const t=now();for(const id of part){const card=cards.get(id);cards.set(id,{at:t-CARD_MS+PICTURE_RETRY_MS,view:card?.view});wanted.delete(id);}
   });
  }
 }

 // --- the overview's pictures ----------------------------------------------------------------------------------
 // pics: the pictures here, by their number: {key, pic, used}; key is the mark and the picture's version together.
 // given: the key each picture was last handed to the page under (pictured). A view of more pictures than are kept
 // is not held whole: each picture is fetched, handed over once and let go, and the page draws from its own copy.
 const pics=new Map(),coming=new Map(),given=new Map(),missed=new Map();let fixed=new Set();
 // When the pictures do not come (the address refuses, or the connection to it is gone) a page must neither show a
 // grey wall for good nor ask again at every poll. strikes: looks in a row from which not one picture came. From the
 // second on the overview is not offered until `rest`, so the page draws the far wall the old way meanwhile; the wait
 // doubles from a quarter of a minute to five minutes, and the first picture that comes ends it.
 let strikes=0,rest=0;
 // The pictures `ids` are wanted, nearest first. once: only those the page has never been handed, at any version
 // (pictures around a near view, for the page's small copy of the wall). Resolves when the ones asked for have come.
 function see(ids,once=false){
  if(!ov||!picture||legacy||now()<rest)return Promise.resolve();
  const whole=!once&&ids.length<=pictures,jobs=[];let came=0,lost=0;
  if(!once)fixed=whole?new Set(ids):new Set();
  for(const id of ids){
   const t=ov.tiles.get(id);if(!t)continue;
   const have=pics.get(id),key=t.key,miss=missed.get(id);
   if(have?.key===key){have.used=++tick;continue;}
   if(once?given.has(id)||coming.has(id):!whole&&given.get(id)===key)continue;
   if(coming.get(id)===key||miss?.key===key&&now()-miss.at<PICTURE_RETRY_MS&&now()>=miss.at)continue;
   coming.set(id,key);
   const over=()=>{if(coming.get(id)===key)coming.delete(id);};
   const job=picture(`/api/wall/ov/${OV_LEVEL}/${id}?v=${t.v}&m=${ov.m}`).then(pic=>{
    came++;pics.set(id,{key,pic,used:++tick});given.set(id,key);
    if(pics.size>pictures)for(const [old] of [...pics].sort((a,b)=>a[1].used-b[1].used)){if(pics.size<=pictures)break;if(!fixed.has(old))pics.delete(old);}
    touch();pictured(id,pic,key);changed();
   },()=>{lost++;missed.set(id,{key,at:now()});});
   job.then(over,over);jobs.push(job);
  }
  return Promise.all(jobs).then(()=>{
   if(came){strikes=0;rest=0;}
   else if(lost&&++strikes>1){rest=now()+Math.min(PICTURE_REST_MS*2**(strikes-2),PICTURE_REST_MAX);touch();changed();}
  });
 }

 return {
  poll,load,has,fresh,pasted,extended,who,see,
  // Every sticker of every square here, lowest layer first. The same list until something changes.
  get placements(){if(!flat){flat=[];for(const sq of held.values())for(const q of sq.list)flat.push(q);flat.sort(byLayer);}return flat;},
  // Raised by every change of anything a page draws from.
  get version(){return version;},
  // The mark and the count of the wall as last polled, and how far the server's clock is ahead of this device's.
  get mark(){return mark;},get w(){return w;},get offset(){return offset;},
  // heard: a poll has been answered. legacy: the server has no squares, read /api/wall. overview: the far view has
  // pictures; without them, read /api/wall when far out.
  get heard(){return heard;},get legacy(){return legacy;},get overview(){return !!ov&&!legacy&&now()>=rest;},
  rev:id=>revs[id],
  // The squares kept, for the tests and for a page's own count.
  get size(){return held.size;},square:id=>held.get(id)||null,
  // This page's stickers of the last OWN_MS that it pasted itself, lowest layer first.
  get recent(){return ownNow().filter(e=>e.placement).map(e=>e.placement);},
  // An overview picture as the list has it: {v, w, key}; w is the count of the wall it was last checked at. null: the
  // list has none, that part of the wall is empty. pic: the picture itself if it is here, {pic, key}, at whatever
  // version (a newer one is asked for by the next `see`). seen: the key it was last handed to the page under.
  tile:id=>ov?.tiles.get(id)||null,pic:id=>pics.get(id)||null,seen:id=>given.get(id),
  get kept(){return pics.size;},
 };
}
