import {WORLD_SIZE,REGION_SIZE,REGION_SPAN,stickerImageRect} from '../public/rules.js';
import {readSquares} from './wall-read.js';
// The overview: the wall seen from far away, as 64 pictures the server draws itself (the owner's decision of
// 11 October 2026, after r/place). A page zoomed far out shows these instead of loading thousands of stickers.
// Each picture is TILE_WORLD by TILE_WORLD points of the wall (4 by 4 squares) at TILE_PX by TILE_PX pixels, a PNG,
// transparent where the wall is empty: the page goes on painting its own white and its grid underneath.
// Who draws: the game's own schedule, once a minute (overviewTick). It redraws only the pictures whose part of the
// wall has changed, keeps them in the database as text, and counts every change of the list in overview_state.pass.
// What they are drawn from: an atlas of tiny sticker pictures made beforehand (scripts/build-overview-atlas.mjs,
// published as /overview-atlas/). The server never asks another site for a picture and decodes none: it only copies
// pixels. Nothing here writes anything a player owns: three tables of its own (migration 0018) and no other.
// OVERVIEW in wrangler.jsonc is the switch. Anything but "on": the schedule returns at once without asking the
// database or the folder anything, no picture is given out, and the pages go on as they did before.
export const OVERVIEW_LEVEL=1,TILE_WORLD=4000,TILE_PX=512,OVERVIEW_SCALE=TILE_WORLD/TILE_PX,TILE_SPAN=WORLD_SIZE/TILE_WORLD,TILE_COUNT=TILE_SPAN*TILE_SPAN;
// The atlas as it is published: index.json and files of ATLAS_PER_FILE stickers each. ATLAS_FORMAT is raised when
// the files are laid out another way, OVERVIEW_FORMAT when the same wall would be drawn into other pixels.
export const ATLAS_FOLDER='overview-atlas',ATLAS_FORMAT=1,ATLAS_PER_FILE=256,OVERVIEW_FORMAT=1;
// One run draws RUN_TILES pictures at most and starts none after RUN_MS: the rest wait for the next minute. A run
// holds the lock for LOCK_MS, a little under the minute between runs, so two of them never draw at once and a run
// that died does not hold the next one up. DEAD_MS without a run and the pictures are not offered any more.
export const RUN_TILES=40,RUN_MS=12000,LOCK_MS=50000,DEAD_MS=600000;
// A sticker the atlas has no picture of is drawn as a box of this colour, as large as the sticker.
export const MISSING=[200,204,212,255];
export const overviewOn=env=>env?.OVERVIEW==='on';
// Pixels of the picture for a length on the wall. A sticker of one point of the wall is still one pixel.
export const overviewPixels=length=>Math.max(1,Math.round(length/OVERVIEW_SCALE));
// What the atlas keeps of a sticker's picture `width` by `height`: the part stickerImageRect of rules.js says is
// drawn, shrunk to the pixels it takes in the overview. The page shrinks its sprites by the same rule.
export function atlasShape(sticker,width,height){const [x,y,w,h,,,dw,dh]=stickerImageRect(sticker,width,height,sticker.size);return {x,y,w,h,pw:overviewPixels(dw),ph:overviewPixels(dh)};}
// The squares a picture is drawn from: its own sixteen and the ring around them, since a sticker belongs to the
// square its centre is in and reaches into the neighbours. Fewer at the edge of the wall.
const PER_SIDE=TILE_WORLD/REGION_SIZE;
export function tileSquares(id){
 const row=Math.floor(id/TILE_SPAN),col=id%TILE_SPAN,ids=[];
 for(let r=Math.max(0,row*PER_SIDE-1);r<=Math.min(REGION_SPAN-1,(row+1)*PER_SIDE);r++)for(let c=Math.max(0,col*PER_SIDE-1);c<=Math.min(REGION_SPAN-1,(col+1)*PER_SIDE);c++)ids.push(r*REGION_SPAN+c);
 return ids;
}
const SQUARES=Array.from({length:TILE_COUNT},(_,id)=>tileSquares(id));

// --- the file ---------------------------------------------------------------------------------------------------
// A PNG written by hand, as the avatar's BMP is: eight bits each of red, green, blue and opacity, rows from the top,
// every row sent as it is (filter 0), all of them packed by the platform's own deflate. Three chunks, each with its
// length before it and the CRC-32 of its name and body after it.
const CRC=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n;});
export function crc32(bytes){let c=-1;for(let i=0;i<bytes.length;i++)c=CRC[(c^bytes[i])&255]^(c>>>8);return ~c>>>0;}
export async function pngOf(rgba,width=TILE_PX,height=TILE_PX){
 const line=width*4+1,raw=new Uint8Array(line*height);
 for(let y=0;y<height;y++)raw.set(rgba.subarray(y*width*4,(y+1)*width*4),y*line+1);
 const packed=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
 const file=new Uint8Array(57+packed.length),view=new DataView(file.buffer),head=new Uint8Array(13);let at=8;
 file.set([137,80,78,71,13,10,26,10]);new DataView(head.buffer).setUint32(0,width);new DataView(head.buffer).setUint32(4,height);head[8]=8;head[9]=6;
 for(const [name,body] of [['IHDR',head],['IDAT',packed],['IEND',new Uint8Array(0)]]){
  view.setUint32(at,body.length);for(let i=0;i<4;i++)file[at+4+i]=name.charCodeAt(i);file.set(body,at+8);
  view.setUint32(at+8+body.length,crc32(file.subarray(at+4,at+8+body.length)));at+=12+body.length;
 }
 return file;
}
// Bytes as the text the database keeps (it gives a BLOB back as a list of numbers), and back.
const toText=bytes=>{let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x8000));return btoa(s);};
const toBytes=text=>{const s=atob(text),bytes=new Uint8Array(s.length);for(let i=0;i<s.length;i++)bytes[i]=s.charCodeAt(i);return bytes;};

// --- the drawing ------------------------------------------------------------------------------------------------
// The stickers of `rows` that can show in picture `id`, the lowest layer first: the order they lie on the wall in.
// A sticker's picture is never larger than its size, and a pixel more is allowed for the rounding.
export function tileStickers(id,rows){
 const left=id%TILE_SPAN*TILE_WORLD,top=Math.floor(id/TILE_SPAN)*TILE_WORLD;
 return rows.filter(p=>{const reach=p.size/2+OVERVIEW_SCALE;return p.size>0&&p.x+reach>left&&p.x-reach<left+TILE_WORLD&&p.y+reach>top&&p.y-reach<top+TILE_WORLD;}).sort((a,b)=>a.layer-b.layer||(a.id<b.id?-1:a.id>b.id?1:0));
}
// The files of the atlas those stickers' pictures lie in.
export const tileFiles=(list,index)=>[...new Set(list.map(p=>index.s[p.sticker_id]?.[0]).filter(n=>n!==undefined))];
// The picture itself: TILE_PX by TILE_PX pixels, four bytes each, or null when no sticker shows in it.
// Each sticker's picture is copied from the atlas to where the page would draw it: its left edge at
// round((x − drawn width/2 − the picture's left)/OVERVIEW_SCALE), the drawn size from stickerImageRect. The atlas
// keeps colours already multiplied by opacity, so laying one picture over another is one multiplication a colour;
// at the end the colours are divided back, which is how a PNG wants them.
// A destroyed sticker is drawn like a standing one and a sticker turned long ago is drawn straight; a sticker pasted
// at another size than its picture was made for is stretched by the nearest pixel.
// sheets: the atlas files by number, as bytes. A sticker with no picture there is a box of the MISSING colour.
export function drawTile(id,list,index,sheets){
 const left=id%TILE_SPAN*TILE_WORLD,top=Math.floor(id/TILE_SPAN)*TILE_WORLD,out=new Uint8Array(TILE_PX*TILE_PX*4);let painted=false;
 for(const p of list){
  const e=index.s[p.sticker_id],sheet=e&&sheets[e[0]],has=!!sheet&&e[1]+e[2]*e[3]*4<=sheet.length;
  const [,,,,dx,dy,dw,dh]=has?stickerImageRect(null,e[4],e[5],p.size):[0,0,0,0,-p.size/2,-p.size/2,p.size,p.size];
  const px=Math.round((p.x+dx-left)/OVERVIEW_SCALE),py=Math.round((p.y+dy-top)/OVERVIEW_SCALE),tw=overviewPixels(dw),th=overviewPixels(dh);
  const x0=Math.max(0,px),x1=Math.min(TILE_PX,px+tw),y0=Math.max(0,py),y1=Math.min(TILE_PX,py+th);
  if(x0>=x1||y0>=y1)continue;
  if(!has){for(let y=y0;y<y1;y++)for(let x=x0,o=(y*TILE_PX+x0)*4;x<x1;x++,o+=4){out[o]=MISSING[0];out[o+1]=MISSING[1];out[o+2]=MISSING[2];out[o+3]=MISSING[3];}painted=true;continue;}
  const w=e[2],h=e[3],same=tw===w&&th===h;
  for(let y=y0;y<y1;y++){
   const from=e[1]+(same?y-py:Math.min(h-1,Math.floor((y-py+.5)*h/th)))*w*4;
   for(let x=x0,o=(y*TILE_PX+x0)*4;x<x1;x++,o+=4){
    const i=from+(same?x-px:Math.min(w-1,Math.floor((x-px+.5)*w/tw)))*4,a=sheet[i+3];
    if(a===255){out[o]=sheet[i];out[o+1]=sheet[i+1];out[o+2]=sheet[i+2];out[o+3]=255;painted=true;}
    else if(a){
     // What was there shows through by 255 − a of 255. (t+(t>>8))>>8 with t=v+128 is v/255 rounded, exactly.
     const k=255-a;let t;
     t=out[o]*k+128;out[o]=sheet[i]+((t+(t>>8))>>8);t=out[o+1]*k+128;out[o+1]=sheet[i+1]+((t+(t>>8))>>8);t=out[o+2]*k+128;out[o+2]=sheet[i+2]+((t+(t>>8))>>8);t=out[o+3]*k+128;out[o+3]=a+((t+(t>>8))>>8);painted=true;
    }
   }
  }
 }
 if(!painted)return null;
 for(let o=0;o<out.length;o+=4){const a=out[o+3];if(a&&a<255){out[o]=Math.min(255,Math.round(out[o]*255/a));out[o+1]=Math.min(255,Math.round(out[o+1]*255/a));out[o+2]=Math.min(255,Math.round(out[o+2]*255/a));}}
 return out;
}

// --- the atlas, as the server holds it --------------------------------------------------------------------------
// index.json says, for every sticker it has, [file, where in it, width, height, the picture's own width and height].
// It is read once an instance; a file is read the first time a sticker of it is drawn, and kept. The folder ignores
// the name of the site in an address, and the schedule has no request to take one from.
const ATLAS=`https://wall.invalid/${ATLAS_FOLDER}/`;
const shelf=(env,name)=>env.ASSETS.fetch(new Request(ATLAS+name)).then(r=>{if(!r.ok)throw Error(`the overview atlas has no ${name} (${r.status})`);return r;});
let indexPromise=null,marked=null;const sheets=[],loading=new Map();
function atlasIndex(env){
 return indexPromise??=shelf(env,'index.json').then(r=>r.json()).then(index=>{
  if(index?.format!==ATLAS_FORMAT||index.scale!==OVERVIEW_SCALE||!index.s||!Array.isArray(index.files)||!/^[0-9a-f]{16}$/.test(index.mark||''))throw Error('the overview atlas is not of the format this server reads');
  return index;
 }).catch(e=>{indexPromise=null;throw e;});
}
async function atlasSheets(env,index,files){
 await Promise.all(files.filter(n=>!sheets[n]).map(n=>{
  if(!loading.has(n))loading.set(n,shelf(env,index.files[n]).then(r=>r.arrayBuffer()).then(bytes=>{sheets[n]=new Uint8Array(bytes);}).finally(()=>loading.delete(n)));
  return loading.get(n);
 }));
 return sheets;
}
// The mark of the pictures: eight hex characters that change when the same wall would be drawn otherwise: another
// atlas, another way of drawing, or a new WALL_EPOCH (raised with the launch wipe). A picture's address carries it.
async function markOf(env,index){
 const text=`overview ${OVERVIEW_FORMAT}|${env.WALL_EPOCH||'1'}|${index.mark}`;
 if(marked?.text!==text)marked={text,mark:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))).subarray(0,4),x=>x.toString(16).padStart(2,'0')).join('')};
 return marked.mark;
}
// The tests start each case with an instance that remembers nothing.
export function overviewForget(){indexPromise=null;marked=null;sheets.length=0;loading.clear();flying.clear();last='';}
// The error log is the owner's: a fault that repeats every minute is written once an instance, a new one once more.
let last='';
const tell=(where,e)=>{const line=`${where}: ${e?.message||e}`;if(line===last)return;last=line;try{console.error('StickerWall overview',line);}catch{}};

// --- the schedule -----------------------------------------------------------------------------------------------
// The lock and the heartbeat in one statement: it writes the time of this run unless another run wrote its own less
// than LOCK_MS ago, and only a run that wrote gets a row back. The first run ever makes the row.
// A run after DEAD_MS of silence finds pictures that may be long out of date: it takes the mark away, so they are not
// offered until a run has seen the whole wall again (see the end of overviewTick), and moves the counter.
const LOCK="INSERT INTO overview_state (id,pass,started_at,mark) VALUES (1,1,?,'') ON CONFLICT(id) DO UPDATE SET pass=pass+(started_at<?),mark=CASE WHEN started_at<? THEN '' ELSE mark END,started_at=excluded.started_at WHERE started_at<? RETURNING pass,mark";
// Every change of what overviewList would say goes with this statement in one batch: the pages' poll rereads the list
// only when the counter has moved.
const PASS='UPDATE overview_state SET pass=pass+1 WHERE id=1';
// One run, called by the server's `scheduled` (worker/index.js). Switched off it returns at once, having asked
// nothing. Otherwise it says what it did, for the tests: {ran:false} when another run holds the lock or when it could
// not start; else how many pictures it drew and how many are left for the next.
// Nothing is thrown: a fault is written to the log and the next minute tries again.
export async function overviewTick(env,ctx){
 if(!overviewOn(env)||!env.DB)return;
 const db=env.DB,started=Date.now();
 try{
  const index=await atlasIndex(env),mark=await markOf(env,index);
  const lock=await db.prepare(LOCK).bind(started,started-DEAD_MS,started-DEAD_MS,started-LOCK_MS).first();
  if(!lock)return {ran:false,busy:true};
  const [regions,kept]=await db.batch([db.prepare('SELECT id,revision FROM regions WHERE revision>0'),db.prepare('SELECT id,sig,v,w,crc,mark,drawn_at,bytes FROM overview_tiles')]);
  // A picture is out of date when the revisions of its squares add up to another number than when it was drawn (they
  // only ever grow), or when it was drawn under another mark. A part of the wall nobody has touched has no row.
  const revision=new Map(regions.results.map(r=>[r.id,r.revision])),rows=new Map(kept.results.map(t=>[t.id,t])),dirty=[];
  for(let id=0;id<TILE_COUNT;id++){const sig=SQUARES[id].reduce((sum,square)=>sum+(revision.get(square)||0),0),old=rows.get(id);if(old?old.sig!==sig||old.mark!==mark:sig!==0)dirty.push({id,old,at:old?.drawn_at||0});}
  // The one that has waited longest goes first, so under a load no part of the wall is passed over twice in a row.
  dirty.sort((a,b)=>a.at-b.at||a.id-b.id);
  let drawn=0,changed=0;
  for(const {id,old} of dirty){
   if(drawn>=RUN_TILES||Date.now()-started>=RUN_MS)break;
   changed+=await redraw(env,db,index,mark,id,old);drawn++;
  }
  // The pictures are offered under a mark once a run leaves nothing behind that has waited DEAD_MS or was never
  // drawn: from the first whole pass on, and again after a silence or a new atlas.
  const left=dirty.slice(drawn);
  if(lock.mark!==mark&&left.every(t=>t.at>=started-DEAD_MS))await db.batch([db.prepare('UPDATE overview_state SET mark=? WHERE id=1').bind(mark),db.prepare(PASS)]);
  return {ran:true,drawn,changed,left:left.length,mark};
 }catch(e){tell('the run',e);return {ran:false,failed:true};}
}
// Draws one picture from the wall as it is now and writes down what came of it. Returns 1 when the list changed.
// The wall is read with the pages' own reader (readSquares of wall-read.js): every standing sticker of the picture's
// squares and the freshest destroyed ones of each, the squares' revisions and world.revision, all of one moment.
// The CRC kept is of the pixels: a picture that came out the same is not even packed, only its row says it was checked
// (sig, w). A new one gets a number higher than any it had: world.revision as read with its stickers, or one more
// than the last when the wall did not move and only the atlas did. So a number never names two pictures, and a
// browser may keep one for good.
async function redraw(env,db,index,mark,id,old){
 const {w,squares}=await readSquares(db,SQUARES[id]),sig=squares.reduce((sum,square)=>sum+square.v,0),list=tileStickers(id,squares.flatMap(square=>square.rows));
 const pixels=drawTile(id,list,index,await atlasSheets(env,index,tileFiles(list,index))),now=Date.now();
 const row=(v,crc,bytes)=>db.prepare('INSERT INTO overview_tiles (id,sig,v,w,crc,mark,drawn_at,bytes) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET sig=excluded.sig,v=excluded.v,w=excluded.w,crc=excluded.crc,mark=excluded.mark,drawn_at=excluded.drawn_at,bytes=excluded.bytes').bind(id,sig,v,w,crc,mark,now,bytes);
 if(!pixels){
  // Nothing shows here: no picture is kept, and the row stays to say the place has been looked at.
  const listed=old?.bytes>0;
  await db.batch([row(old?.v||0,0,0),db.prepare('DELETE FROM overview_png WHERE id=?').bind(id),...(listed?[db.prepare(PASS)]:[])]);
  return listed?1:0;
 }
 const crc=crc32(pixels);
 if(old?.bytes>0&&old.crc===crc){
  const moved=old.w!==w;
  await db.batch([row(old.v,crc,old.bytes),...(moved?[db.prepare(PASS)]:[])]);
  return moved?1:0;
 }
 const png=await pngOf(pixels);
 await db.batch([row(Math.max(w,(old?.v||0)+1),crc,png.length),db.prepare('INSERT INTO overview_png (id,png) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET png=excluded.png').bind(id,toText(png)),db.prepare(PASS)]);
 return 1;
}

// --- the list for the poll --------------------------------------------------------------------------------------
// The `ov` of /api/wall/rev: {m, t:[[picture, its number, world.revision it was last checked at], …]}, by picture.
// A picture that is not listed is an empty part of the wall. null, and the pages do without pictures: switched off,
// no state (no run yet, or a database without migration 0018), no whole pass yet, or no run for DEAD_MS.
// The poll's reader (wall-read.js) calls it every time it looks at its snapshot again, every two seconds or so.
// rows: the rows of overview_tiles by id. state: the row of overview_state, or nothing. now: the real time,
// Date.now(), not the game's clock, which a local preview can speed up. The poll gives out the state's `pass` with
// it; every change of what this would say moves that counter (PASS above), or the time alone decides it.
export function overviewList(rows,now,state,env){
 if(!overviewOn(env)||!state?.mark||!(now-state.started_at<=DEAD_MS))return null;
 return {m:state.mark,t:(rows||[]).filter(r=>r.bytes>0).map(r=>[r.id,r.v,r.w])};
}

// --- one picture ------------------------------------------------------------------------------------------------
// GET /api/wall/ov/1/{picture}?v={number}&m={mark}. The answer is the same for everyone and carries no cookie.
// A picture never changes under its address, so a browser may keep it for a year; only this site's pages may show it,
// and opened by itself it can run nothing (as the avatar, see worker/index.js).
// Only the addresses the list names just now are answered: 64 at most. Any other, and every address while the
// overview is off, is «не найдено» before the database is asked anything, so nobody can make it work by guessing.
// snapshot: what the poll last read (wall-read.js), with the list above in its `ov`; the list itself is taken too.
const TILE_HEADERS={'Content-Type':'image/png','Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; sandbox"};
const TILE_PATH=new RegExp(`^/api/wall/ov/${OVERVIEW_LEVEL}/(0|[1-9]\\d?)$`),PNG_TEXT=/^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/;
const gone=()=>Response.json({error:'Не найдено'},{status:404,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
// Many pages ask for a new picture in the same second: one read serves them all.
const flying=new Map();
export async function overviewTile(request,env,ctx,snapshot){
 try{
  const u=new URL(request.url),found=TILE_PATH.exec(u.pathname),id=found?Number(found[1]):-1,v=u.searchParams.get('v')||'',m=u.searchParams.get('m')||'';
  if(request.method!=='GET'||!overviewOn(env)||!env.DB||!(id>=0&&id<TILE_COUNT)||!/^[1-9]\d{0,15}$/.test(v)||!/^[0-9a-f]{8}$/.test(m))return gone();
  // The edge's own store, under an address made here from the three checked values and from nothing the visitor
  // wrote otherwise. A picture found there was the right one once and cannot have changed.
  const cache=globalThis.caches?.default,key=new Request(`${u.origin}/api/wall/ov/${OVERVIEW_LEVEL}/${id}?v=${v}&m=${m}`);
  const held=cache?await cache.match(key).catch(()=>null):null;
  if(held){const headers=new Headers(held.headers);headers.set('X-Wall','edge');return new Response(held.body,{headers});}
  const ov=snapshot&&typeof snapshot==='object'?'ov' in snapshot?snapshot.ov:snapshot:null,entry=ov?.m===m&&Array.isArray(ov.t)?ov.t.find(t=>t[0]===id):null;
  if(!entry||String(entry[1])!==v)return gone();
  const name=id+'.'+v;
  if(!flying.has(name))flying.set(name,env.DB.prepare('SELECT p.png FROM overview_png p JOIN overview_tiles t ON t.id=p.id WHERE p.id=? AND t.v=? AND t.bytes>0').bind(id,Number(v)).first().then(row=>typeof row?.png==='string'&&PNG_TEXT.test(row.png)?toBytes(row.png):null).finally(()=>flying.delete(name)));
  const png=await flying.get(name);
  if(!png)return gone();
  if(cache){const put=cache.put(key,new Response(png,{headers:TILE_HEADERS})).catch(()=>{});if(ctx?.waitUntil)ctx.waitUntil(put);}
  return new Response(png,{headers:{...TILE_HEADERS,'X-Wall':'db'}});
 }catch(e){tell('a picture',e);return gone();}
}
