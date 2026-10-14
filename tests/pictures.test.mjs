import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import worker from '../worker/index.js';
import {MISS_MS,ownPictures,pictureKey,servePicture} from '../worker/pictures.js';
import {bucketThere,pictureBucket,readConfig,withoutPictures} from '../scripts/deploy-worker.mjs';
import {backfill,ledgerName,uploadArgs} from '../scripts/backfill-pictures.mjs';

const SITE='https://memesticker.win';
const ID='01EZPG1FN80001SNAW00ADK2DY',ORIGIN=`https://cdn.7tv.app/emote/${ID}/4x.webp`,KEY=`7tv/${ID}/4x.webp`;
const WEBP=new Uint8Array([82,73,70,70,1,2,3,4,87,69,66,80]);
// A bucket, an edge cache and the waitUntil of a request, as small as the route needs them.
const bucket=(objects={})=>{const kept=new Map(Object.entries(objects)),log=[];return {kept,log,
 async get(key){log.push('get '+key);const o=kept.get(key);return o?{body:new Response(o.bytes).body,httpMetadata:{contentType:o.type}}:null;},
 async put(key,bytes,options){log.push('put '+key);kept.set(key,{bytes:new Uint8Array(bytes),type:options.httpMetadata.contentType,cacheControl:options.httpMetadata.cacheControl});}};};
const edge=()=>{const kept=new Map();return {kept,async match(r){const c=kept.get(r.url);return c?c.clone():undefined;},async put(r,res){kept.set(r.url,res);}};};
const context=()=>{const waits=[];return {waits,waitUntil(p){waits.push(p);},done:()=>Promise.all(waits)};};
const never=async url=>{throw Error('no request may leave for '+url);};
const origins=()=>new Map([[KEY,ORIGIN]]);
const bytesOf=async r=>new Uint8Array(await r.arrayBuffer());

test('a picture\'s key is the path of its 7tv address; the catalog\'s stickers get our address and the original is kept for the server',async()=>{
 assert.equal(pictureKey(ORIGIN),KEY);
 assert.equal(pictureKey(`https://cdn.7tv.app/emote/${ID}/4x_static.webp`),`7tv/${ID}/4x_static.webp`);
 for(const other of ['/assets/stickers/peepo-6.webp',`https://cdn.7tv.app/emote/${ID}/1x.webp`,`https://cdn.7tv.app/emote/../${ID}/4x.webp`,`http://cdn.7tv.app/emote/${ID}/4x.webp`,`https://cdn.7tv.app.evil/emote/${ID}/4x.webp`,null])assert.equal(pictureKey(other),null,String(other));
 const stickers=[{id:'7tv:'+ID,url:ORIGIN},{id:'legacy',url:'/assets/stickers/peepo-6.webp'}],kept=ownPictures(stickers);
 assert.deepEqual(stickers.map(s=>s.url),['/p/'+KEY,'/assets/stickers/peepo-6.webp']);
 assert.deepEqual([...kept],[[KEY,ORIGIN]]);
 // The real catalog: every address on another site is taken over, one key each.
 const all=[...JSON.parse(await readFile('public/catalog.json','utf8')),...JSON.parse(await readFile('public/retired-catalog.json','utf8'))];
 assert.ok(all.filter(s=>/^https?:/.test(s.url)).every(s=>pictureKey(s.url)),'a picture on another site the worker does not take over');
});

test('the route: from the bucket, then from the edge cache; a year of caching, the right type, HEAD without a body',async()=>{
 const env={PICTURES:bucket({[KEY]:{bytes:WEBP,type:'image/webp'}})},cache=edge(),ctx=context();
 const r=await servePicture(new Request(SITE+'/p/'+KEY+'?x=1'),env,ctx,origins(),{cache,fetcher:never});
 assert.equal(r.status,200);assert.equal(r.headers.get('Content-Type'),'image/webp');
 assert.equal(r.headers.get('Cache-Control'),'public, max-age=31536000, immutable');assert.equal(r.headers.get('X-Content-Type-Options'),'nosniff');
 assert.deepEqual(await bytesOf(r),WEBP);await ctx.done();
 // Kept in the edge cache under the address without its query: the next asks do not reach the bucket.
 assert.deepEqual([...cache.kept.keys()],[SITE+'/p/'+KEY]);
 const again=await servePicture(new Request(SITE+'/p/'+KEY),env,context(),origins(),{cache,fetcher:never});
 assert.deepEqual(await bytesOf(again),WEBP);assert.deepEqual(env.PICTURES.log,['get '+KEY]);
 const head=await servePicture(new Request(SITE+'/p/'+KEY,{method:'HEAD'}),env,context(),origins(),{cache,fetcher:never});
 assert.equal(head.status,200);assert.equal(head.headers.get('Content-Type'),'image/webp');assert.equal((await head.arrayBuffer()).byteLength,0);
 assert.equal((await servePicture(new Request(SITE+'/p/'+KEY,{method:'POST'}),env,context(),origins(),{cache,fetcher:never})).status,405);
});

test('lazy fill: a catalog key not in the bucket yet is taken from its original address once and kept in the bucket',async()=>{
 const env={PICTURES:bucket()},asked=[];
 const fetcher=async url=>{asked.push(url);await new Promise(r=>setTimeout(r,5));return new Response(WEBP,{headers:{'Content-Type':'image/webp'}});};
 // Two pages asking at once make one request.
 const ctx=context(),[a,b]=await Promise.all([1,2].map(()=>servePicture(new Request(SITE+'/p/'+KEY),env,ctx,origins(),{cache:null,fetcher})));
 assert.deepEqual(asked,[ORIGIN]);
 for(const r of [a,b]){assert.equal(r.status,200);assert.equal(r.headers.get('Content-Type'),'image/webp');assert.deepEqual(await bytesOf(r),WEBP);}
 await ctx.done();
 const kept=env.PICTURES.kept.get(KEY);
 assert.deepEqual(kept.bytes,WEBP);assert.equal(kept.type,'image/webp');assert.equal(kept.cacheControl,'public, max-age=31536000, immutable');
 // From then on the bucket answers.
 const r=await servePicture(new Request(SITE+'/p/'+KEY),env,context(),origins(),{cache:null,fetcher:never});
 assert.deepEqual(await bytesOf(r),WEBP);
 // Without a bucket at all (published before it existed) the picture still comes, through the original site.
 const bare=await servePicture(new Request(SITE+'/p/'+KEY),{},context(),origins(),{cache:null,fetcher:async()=>new Response(WEBP,{headers:{'Content-Type':'image/webp'}})});
 assert.equal(bare.status,200);assert.deepEqual(await bytesOf(bare),WEBP);
});

test('a key the catalog does not have is refused without a request anywhere; a failed fill is a short error, kept nowhere',async()=>{
 const env={PICTURES:bucket()},cache=edge();
 for(const pathname of [`/p/7tv/01AAAAAAAAAAAAAAAAAAAAAAAA/4x.webp`,`/p/7tv/${ID}/1x.webp`,'/p/../catalog.json','/p/','/p/7tv/'+ID+'/4x.webp/']){
  const r=await servePicture(new Request(SITE+pathname),env,context(),origins(),{cache,fetcher:never});
  assert.equal(r.status,404,pathname);assert.ok(!r.headers.get('Content-Type').startsWith('image/'));
 }
 assert.deepEqual(env.PICTURES.log,[]);assert.equal(cache.kept.size,0);
 // The original site does not have it: 502, a minute at most in a browser, nothing in the bucket or the cache, and
 // the site is not asked again for a while.
 const other=`7tv/${'0'.repeat(26)}/4x.webp`,map=new Map([[other,`https://cdn.7tv.app/emote/${'0'.repeat(26)}/4x.webp`]]);let asked=0;
 const gone=async()=>{asked++;return new Response('not found',{status:404,headers:{'Content-Type':'text/plain'}});};
 const ctx=context(),r=await servePicture(new Request(SITE+'/p/'+other),env,ctx,map,{cache,fetcher:gone});await ctx.done();
 assert.equal(r.status,502);assert.equal(r.headers.get('Cache-Control'),`public, max-age=${MISS_MS/1000}`);
 assert.equal(cache.kept.size,0);assert.ok(!env.PICTURES.kept.size);
 assert.equal((await servePicture(new Request(SITE+'/p/'+other),env,context(),map,{cache,fetcher:gone})).status,502);assert.equal(asked,1);
 // Something that is no picture is not taken either.
 const page=`7tv/${'1'.repeat(26)}/4x.webp`;
 const html=await servePicture(new Request(SITE+'/p/'+page),env,context(),new Map([[page,'https://cdn.7tv.app/emote/x/4x.webp']]),{cache,fetcher:async()=>new Response('<html>',{headers:{'Content-Type':'text/html'}})});
 assert.equal(html.status,502);assert.ok(!env.PICTURES.kept.size);
});

test('the catalog and the cases hand out our addresses (the wall: wall-squares, curated-api); /p/ is answered by the worker before any limit',async()=>{
 const assets={async fetch(request){const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});}};
 const kept=bucket({[KEY]:{bytes:WEBP,type:'image/webp'}}),env={ASSETS:assets,PICTURES:kept};
 const seen=[];
 for(let page=0;page<3;page++){const r=await worker.fetch(new Request(SITE+'/api/catalog?page='+page),env,context());assert.equal(r.status,200);const d=await r.json();
  seen.push(...d.stickers.map(s=>s.url),...d.collections.flatMap(c=>[...c.preview.map(s=>s.url),...(c.hero?[c.hero.catalogUrl,c.hero.sourceUrl]:[])]));}
 assert.ok(seen.length>100);assert.ok(seen.some(u=>u.startsWith('/p/7tv/')));
 assert.ok(!seen.some(u=>u.includes('cdn.7tv.app')),seen.find(u=>u.includes('cdn.7tv.app')));
 // The route through the worker itself: no session, no cookie, no outbound request for an unknown key.
 const was=globalThis.fetch;globalThis.fetch=never;
 try{
  const r=await worker.fetch(new Request(SITE+'/p/'+KEY,{headers:{'CF-Connecting-IP':'203.0.113.1'}}),env,context());
  assert.equal(r.status,200);assert.equal(r.headers.get('Set-Cookie'),null);assert.deepEqual(await bytesOf(r),WEBP);
  for(let i=0;i<80;i++)assert.equal((await worker.fetch(new Request(SITE+'/p/'+KEY,{headers:{'CF-Connecting-IP':'203.0.113.1'}}),env,context())).status,200);
  assert.equal((await worker.fetch(new Request(SITE+'/p/7tv/01AAAAAAAAAAAAAAAAAAAAAAAA/4x.webp'),env,context())).status,404);
 }finally{globalThis.fetch=was;}
 const config=readConfig(await readFile('wrangler.jsonc','utf8'));
 assert.equal(pictureBucket(config),'sticker-pictures');assert.ok(config.assets.run_worker_first.includes('/p/*'));
 assert.ok(!(await import('node:fs')).existsSync('public/p'));
});

test('publishing before the bucket exists: the worker goes out without the binding, everything else as configured',async()=>{
 const text=await readFile('wrangler.jsonc','utf8'),config=readConfig(text),spare=readConfig(withoutPictures(text));
 assert.equal(spare.r2_buckets,undefined);
 const {r2_buckets,...rest}=config;assert.ok(r2_buckets.length);assert.deepEqual(spare,rest);
 assert.equal(bucketThere({status:0,stdout:'{"name":"sticker-pictures","location":"EEUR"}'},'sticker-pictures'),true);
 for(const answer of [{status:1,stdout:''},{status:0,stdout:'not json'},{status:0,stdout:'{"name":"other"}'},{status:null,stdout:''}])assert.equal(bucketThere(answer,'sticker-pictures'),false);
 // dist is what goes out, either way.
 const script=await readFile('scripts/deploy-worker.mjs','utf8');
 assert.equal(script.match(/'deploy',(?:'-c',SPARE_CONFIG,)?'--assets','\.\/dist'/g).length,2);
 assert.match(await readFile('.gitignore','utf8'),/^\/wrangler\.no-pictures\.jsonc$/m);
});

test('the backfill: local by default, the overview cache first, downloads the rest politely, resumes, reports what failed',async()=>{
 assert.deepEqual(uploadArgs({bucket:'b',key:KEY,file:'/f.webp',remote:false,persist:null}),['r2','object','put','b/'+KEY,'--file','/f.webp','--content-type','image/webp','--cache-control','public, max-age=31536000, immutable','--local']);
 assert.deepEqual(uploadArgs({bucket:'b',key:KEY,file:'/f.webp',remote:false,persist:'/x'}).slice(-3),['--local','--persist-to','/x']);
 assert.deepEqual(uploadArgs({bucket:'b',key:KEY,file:'/f.webp',remote:true,persist:null}).slice(-1),['--remote']);
 assert.notEqual(ledgerName(true),ledgerName(false));assert.notEqual(ledgerName(false,'/a'),ledgerName(false,'/b'));
 const root=await mkdtemp(path.join(tmpdir(),'pictures-')),from=path.join(root,'public'),seed=path.join(root,'seed'),cache=path.join(root,'cache');
 await mkdir(from);await mkdir(seed);
 const ids=['A','B','C','D'].map(c=>c.repeat(26));
 await writeFile(path.join(from,'catalog.json'),JSON.stringify([...ids.slice(0,3).map(id=>({id:'7tv:'+id,url:`https://cdn.7tv.app/emote/${id}/4x.webp`})),{id:'legacy',url:'/assets/a.webp'}]));
 await writeFile(path.join(from,'retired-catalog.json'),JSON.stringify([{id:'7tv:'+ids[3],url:`https://cdn.7tv.app/emote/${ids[3]}/4x_static.webp`},{id:'7tv:'+ids[0],url:`https://cdn.7tv.app/emote/${ids[0]}/4x.webp`}]));
 await writeFile(path.join(seed,`7tv_${ids[0]}.webp`),WEBP);
 const asked=[],uploads=[];
 const fetcher=async url=>{asked.push(url);return url.includes(ids[2])?new Response('',{status:404}):new Response(WEBP,{headers:{'Content-Type':'image/webp'}});};
 const upload=async args=>{uploads.push(args);return '';};
 const r=await backfill({from,seed,cache,bucket:'b',fetcher,upload,perSecond:1000,log(){}});
 assert.equal(r.all,4);assert.equal(r.stored,3);assert.equal(r.seeded,1);assert.equal(r.downloaded,2);assert.equal(r.total,3*WEBP.length);
 assert.deepEqual([...r.failed.keys()],[`7tv/${ids[2]}/4x.webp`]);assert.equal(r.failed.get(`7tv/${ids[2]}/4x.webp`).reason,'gone 404');
 // The overview cache's file was not downloaded again, and nothing went remote.
 assert.ok(!asked.some(u=>u.includes(ids[0])));assert.ok(uploads.every(a=>a.includes('--local')&&!a.includes('--remote')));
 assert.deepEqual(uploads.map(a=>a[3]).sort(),[`b/7tv/${ids[0]}/4x.webp`,`b/7tv/${ids[1]}/4x.webp`,`b/7tv/${ids[3]}/4x_static.webp`]);
 assert.ok(JSON.parse(await readFile(path.join(cache,'failed.json'),'utf8'))[`7tv/${ids[2]}/4x.webp`]);
 // A second run uploads nothing new: only the one that failed is tried again.
 asked.length=0;uploads.length=0;
 const again=await backfill({from,seed,cache,bucket:'b',fetcher,upload,perSecond:1000,log(){}});
 assert.equal(again.stored,0);assert.equal(again.inBucket,3);assert.equal(uploads.length,0);assert.deepEqual(asked,[`https://cdn.7tv.app/emote/${ids[2]}/4x.webp`]);
});
