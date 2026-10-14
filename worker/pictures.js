// The stickers' pictures, served by the game itself (the owner's decision of 14 October 2026). The catalog files keep
// each picture's address on the site it came from (cdn.7tv.app); a player's browser is never sent there. It is given
// an address on this site instead, /p/<key>, and this worker answers it: from the edge cache, else from the R2 bucket
// (binding PICTURES), else, once, from the original address, keeping what came in the bucket for every next time.
// So a slow 7tv, an emote deleted there or a provider that blocks 7tv no longer leaves a player with empty squares.
//
// The key is the original address's own path: https://cdn.7tv.app/emote/<id>/4x.webp is 7tv/<id>/4x.webp, both in
// the bucket and after /p/. A 7tv picture never changes under its id, so neither does ours under its key, and the
// answer may be kept for a year. Pictures of the catalog that already lie in the site's own folder (/assets/...) keep
// their addresses: they are ours already. An address of any other form would stay as it is (there is none today).
//
// Only a key the catalog has is answered: anything else is a 404 with no request made anywhere, so nobody can make
// the worker fetch what they like or fill the bucket with what the game does not use. The route stands before every
// limit kept per player or per address: a view of the wall asks for dozens of pictures at once.
export const PICTURE_PATH='/p/';
// 7tv's ids are ULIDs: 26 characters of digits and capital letters. The two sizes the catalog uses.
const SEVENTV=/^https:\/\/cdn\.7tv\.app\/emote\/([0-9A-Z]{26})\/(4x|4x_static)\.webp$/;
const TYPES={webp:'image/webp',png:'image/png',gif:'image/gif',avif:'image/avif',jpg:'image/jpeg'};
// The largest picture taken from the original site. The biggest of the catalog today is under 100 KB.
export const PICTURE_MAX=8*1024*1024;
// How long a picture the original site would not give is not asked for again by this instance, and how long a
// browser waits before asking us again: short, so a picture that comes back is soon seen.
export const MISS_MS=60000;
const KEEP='public, max-age=31536000, immutable';
// Only this site's own pages may show the pictures; opened by itself one can run nothing.
const headersOf=type=>({'Content-Type':type,'Cache-Control':KEEP,'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; sandbox"});
const refusal=(status,text,keep='no-store')=>new Response(text,{status,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':keep,'X-Content-Type-Options':'nosniff'}});

// The key of an original address, or null for an address this worker does not take over.
export function pictureKey(url){const m=SEVENTV.exec(typeof url==='string'?url:'');return m?`7tv/${m[1]}/${m[2]}.webp`:null;}
export const pictureUrl=key=>PICTURE_PATH+key;
const typeOf=key=>TYPES[/\.(\w+)$/.exec(key)?.[1]]||'application/octet-stream';

// Gives every sticker whose picture is on another site the address on this one, in place, and returns key → original
// address: what the route may fill from, and the list of keys it answers.
export function ownPictures(stickers){
 const origins=new Map();
 for(const s of stickers){const key=pictureKey(s.url);if(!key)continue;origins.set(key,s.url);s.url=pictureUrl(key);}
 return origins;
}

// Fills under way in this instance, by key (two pages asking for one new picture make one request), and the keys the
// original site recently would not give, with the time until which they are not asked for again.
const filling=new Map(),missed=new Map();
async function fill(key,origin,env,ctx,fetcher){
 const until=missed.get(key);
 if(until>Date.now())return null;
 if(until)missed.delete(key);
 let flight=filling.get(key);
 if(!flight){
  flight=(async()=>{
   try{
    const r=await fetcher(origin,{headers:{Accept:'image/*'},redirect:'follow',signal:AbortSignal.timeout(15000)});
    const type=(r.headers.get('Content-Type')||'').split(';')[0].trim().toLowerCase(),length=Number(r.headers.get('Content-Length'))||0;
    if(!r.ok||!Object.values(TYPES).includes(type)||length>PICTURE_MAX){await r.body?.cancel().catch(()=>{});throw Error(`${r.status} ${type}`);}
    const bytes=await r.arrayBuffer();
    if(!bytes.byteLength||bytes.byteLength>PICTURE_MAX)throw Error(`${bytes.byteLength} bytes`);
    // The bucket is written after the answer has gone; a failed write only means the next request fills again.
    if(env.PICTURES)ctx?.waitUntil?.(env.PICTURES.put(key,bytes.slice(0),{httpMetadata:{contentType:type,cacheControl:KEEP}}).catch(e=>console.error('StickerWall pictures: keeping',key,e?.message||e)));
    return {bytes,type};
   }catch{missed.set(key,Date.now()+MISS_MS);if(missed.size>5000)missed.delete(missed.keys().next().value);return null;}
   finally{filling.delete(key);}
  })();
  filling.set(key,flight);
 }
 return flight;
}

// The answer to GET (or HEAD) /p/<key>. origins: what ownPictures returned for the catalog. cache: the edge cache
// (caches.default; none in the tests), fetcher: how the original site is asked (fetch; a stand-in in the tests).
export async function servePicture(request,env,ctx,origins,{cache=globalThis.caches?.default,fetcher=fetch}={}){
 if(request.method!=='GET'&&request.method!=='HEAD')return refusal(405,'Method not allowed');
 const u=new URL(request.url),key=u.pathname.slice(PICTURE_PATH.length),origin=origins.get(key);
 // A key the catalog does not have: nothing is asked of anyone. Kept a minute, like any refusal of the site's folder.
 if(!origin)return refusal(404,'Not found','public, max-age=60');
 const head=request.method==='HEAD',plain=new Request(u.origin+PICTURE_PATH+key),out=r=>head?new Response(null,{status:r.status,headers:r.headers}):r;
 const kept=cache&&await cache.match(plain).catch(()=>null);
 if(kept)return out(kept);
 let body=null,type=typeOf(key);
 const stored=env.PICTURES&&await env.PICTURES.get(key).catch(e=>{console.error('StickerWall pictures: reading',key,e?.message||e);return null;});
 if(stored){body=stored.body;type=stored.httpMetadata?.contentType||type;}
 else{
  const got=await fill(key,origin,env,ctx,fetcher);
  // The original site would not give it: an error a browser keeps a minute, and no cache keeps at all.
  if(!got)return refusal(502,'Picture unavailable',`public, max-age=${MISS_MS/1000}`);
  body=got.bytes;type=got.type;
 }
 const response=new Response(body,{headers:headersOf(type)});
 if(cache)ctx?.waitUntil?.(cache.put(plain,response.clone()).catch(()=>{}));
 return out(response);
}
