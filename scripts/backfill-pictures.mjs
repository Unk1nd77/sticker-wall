// Fills the picture bucket (r2_buckets in wrangler.jsonc, worker/pictures.js) with every catalog sticker's picture,
// so that no player's first look at a sticker has to wait for the original site. Not needed for the game to work:
// the worker fills the bucket by itself, one picture at a time, the first time a picture is asked for.
//
// For each picture the worker takes over (the catalog's and the retired ones' addresses on cdn.7tv.app):
//  1. its file: from .picture-cache/ (this script's own downloads), else from the overview atlas's cache
//     (.overview-cache/, the same files: scripts/build-overview-atlas.mjs downloads the catalog's own addresses), else
//     downloaded from the original address into .picture-cache/: PARALLEL at a time, no more than PER_SECOND requests
//     a second, three tries with growing pauses, everyone waiting when the site asks to slow down (429, 503). A picture
//     the site says it does not have (404, 410) is noted and not asked for again in this run;
//  2. uploaded with `wrangler r2 object put` (the owner's wrangler login, no other key) under the key the worker
//     looks for, with the type and the year-long cache rule the worker answers with;
//  3. written down in .picture-cache/uploaded-<target>.txt. A rerun skips what is written there: stopping is safe,
//     and running again goes on where it stopped.
// At the end it says how many pictures are in the bucket, how many could not be had (and why, in
// .picture-cache/failed.json), and how many bytes the bucket holds.
//
// Run:
//   node scripts/backfill-pictures.mjs                    into the local bucket of `wrangler dev` (wrangler's own folder)
//   node scripts/backfill-pictures.mjs --persist-to DIR   into the local bucket of `wrangler dev --persist-to DIR`
//   node scripts/backfill-pictures.mjs --remote           into the real bucket on Cloudflare (once it exists)
//   --limit N        only the first N pictures not uploaded yet (a trial)
//   --parallel N     pictures worked on at once (default 6)
//   --seed DIR       where the overview atlas's cache is (default .overview-cache/ at the top of the project)
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,realpathSync} from 'node:fs';
import {appendFile,mkdir,readFile,rename,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {PICTURE_MAX,pictureKey} from '../worker/pictures.js';
import {pictureBucket,readConfig} from './deploy-worker.mjs';

const ROOT=fileURLToPath(new URL('..',import.meta.url));
export const CACHE='.picture-cache',SEED='.overview-cache',PARALLEL=6,PER_SECOND=10,TRIES=3,AGENT='StickerWall picture backfill';
const KEEP='public, max-age=31536000, immutable';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const fail=message=>{throw Error('pictures: '+message);};

// Every picture the worker takes over: key, original address and the sticker it was first found on, each key once.
export async function pictureList(from=path.join(ROOT,'public')){
 const seen=new Map();
 for(const file of ['catalog.json','retired-catalog.json'])for(const s of JSON.parse(await readFile(path.join(from,file),'utf8'))){
  const key=pictureKey(s.url);if(key&&!seen.has(key))seen.set(key,{key,origin:s.url,id:s.id});
 }
 return [...seen.values()];
}
// Where a picture's file lies in this script's cache, and in the overview atlas's (named by the sticker, see cached()
// in scripts/build-overview-atlas.mjs).
export const cacheFile=(cache,key)=>path.join(cache,...key.split('/'));
export const seedFile=(seed,p)=>path.join(seed,p.id.replace(/[^\w.-]/g,'_')+'.webp');
const size=file=>stat(file).then(s=>s.isFile()&&s.size>0?s.size:0,()=>0);

// The record of what was uploaded where: one line per picture, its key and its size. A local bucket is named by its folder.
export const ledgerName=(remote,persist)=>remote?'uploaded-remote.txt':`uploaded-local-${createHash('sha256').update(persist?path.resolve(persist):'(wrangler default)').digest('hex').slice(0,8)}.txt`;
export async function readLedger(file){
 const done=new Map();
 for(const line of (await readFile(file,'utf8').catch(()=>'')).split('\n')){const [key,bytes]=line.split('\t');if(key)done.set(key,Number(bytes)||0);}
 return done;
}

// Downloads one picture into the cache. Returns {file, bytes} or {reason}. `pace` keeps the requests apart.
async function download(p,cache,pace,fetcher){
 const file=cacheFile(cache,p.key);let reason='';
 for(let attempt=1;attempt<=TRIES;attempt++){
  await pace.turn();
  try{
   const r=await fetcher(p.origin,{headers:{'User-Agent':AGENT,Accept:'image/*'},redirect:'follow',signal:AbortSignal.timeout(30000)});
   if(r.ok){
    const type=(r.headers.get('Content-Type')||'').split(';')[0].trim();
    const body=new Uint8Array(await r.arrayBuffer());
    if(!type.startsWith('image/'))return {reason:'not a picture: '+type};
    if(!body.length||body.length>PICTURE_MAX)return {reason:`${body.length} bytes`};
    await mkdir(path.dirname(file),{recursive:true});await writeFile(file+'.part',body);await rename(file+'.part',file);
    return {file,bytes:body.length};
   }
   await r.body?.cancel().catch(()=>{});
   if(r.status===404||r.status===410)return {reason:'gone '+r.status};
   reason='answer '+r.status;
   if(r.status===429||r.status===503)pace.hold(Number(r.headers.get('Retry-After'))*1000||10000);
  }catch(e){reason=e?.name==='TimeoutError'?'no answer in 30 s':'no connection';}
  if(attempt<TRIES)await sleep(1500*attempt*attempt);
 }
 return {reason};
}

// Requests to the original site start one after another, 1000/perSecond ms apart, and none while it asked to wait.
function pacer(perSecond){
 let next=0,holdUntil=0;
 return {
  async turn(){const now=Date.now();next=Math.max(next+1000/perSecond,now,holdUntil);if(next>now)await sleep(next-now);},
  hold(ms){holdUntil=Math.max(holdUntil,Date.now()+Math.min(120000,Math.max(10000,ms)));},
 };
}

// No more than n at once inside: enter() waits for a place, leave() gives it back.
function gateOf(n){
 let inside=0;const waiting=[];
 return {async enter(){if(inside<n){inside++;return;}await new Promise(r=>waiting.push(r));},leave(){const next=waiting.shift();if(next)next();else inside--;}};
}

// `wrangler r2 object put` for one picture. Resolves to '' on success, else the end of what wrangler said.
const WRANGLER=path.join(ROOT,'node_modules','wrangler','bin','wrangler.js');
export function uploadArgs({bucket,key,file,remote,persist}){
 return ['r2','object','put',`${bucket}/${key}`,'--file',file,'--content-type','image/webp','--cache-control',KEEP,...(remote?['--remote']:['--local',...(persist?['--persist-to',persist]:[])])];
}
function wrangler(args){
 return new Promise(resolve=>{
  const [cmd,pre]=existsSync(WRANGLER)?[process.execPath,[WRANGLER]]:['npx',['wrangler']];
  const child=spawn(cmd,[...pre,...args],{cwd:ROOT,stdio:['ignore','pipe','pipe'],env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
  let said='';const keep=d=>{said=(said+d).slice(-2000);};
  child.stdout.on('data',keep);child.stderr.on('data',keep);
  child.on('error',e=>resolve(String(e?.message||e)));
  child.on('close',code=>resolve(code===0?'':said.trim().split('\n').slice(-3).join(' ').slice(0,300)||'exit '+code));
 });
}

export async function backfill({remote=false,persist=null,limit=Infinity,parallel=PARALLEL,perSecond=PER_SECOND,cache=path.join(ROOT,CACHE),seed=path.join(ROOT,SEED),from=path.join(ROOT,'public'),bucket,fetcher=fetch,upload=wrangler,log=console.log}={}){
 bucket??=pictureBucket(readConfig(await readFile(path.join(ROOT,'wrangler.jsonc'),'utf8')))||fail('wrangler.jsonc names no bucket for PICTURES');
 await mkdir(cache,{recursive:true});
 const ledger=path.join(cache,ledgerName(remote,persist)),done=await readLedger(ledger),all=await pictureList(from);
 const todo=all.filter(p=>!done.has(p.key)).slice(0,limit),failed=new Map(),pace=pacer(perSecond);
 log(`${all.length} pictures in the catalog, ${done.size} already in the bucket (${remote?'remote':'local'} "${bucket}"), ${todo.length} to do now.`);
 let next=0,stored=0,bytes=0,downloaded=0,seeded=0,uploadTrouble=0;
 // Uploads at once: into the real bucket as many as pictures are worked on; into a local one a single one, since
 // wrangler processes writing one local bucket at the same moment trip over each other.
 const gate=gateOf(remote?parallel:1);
 const one=async p=>{
  let file=cacheFile(cache,p.key),n=await size(file);
  if(!n){const s=seedFile(seed,p);if((n=await size(s))){file=s;seeded++;}}
  if(!n){const got=await download(p,cache,pace,fetcher);if(got.reason){failed.set(p.key,{id:p.id,origin:p.origin,reason:got.reason});return;}file=got.file;n=got.bytes;downloaded++;}
  let said='';
  await gate.enter();
  try{
   for(let attempt=1;attempt<=TRIES;attempt++){
    said=await upload(uploadArgs({bucket,key:p.key,file,remote,persist}));
    if(!said)break;
    if(attempt<TRIES)await sleep(2000*attempt*attempt);
   }
  }finally{gate.leave();}
  if(said){failed.set(p.key,{id:p.id,origin:p.origin,reason:'upload: '+said});
   // Every upload refused in a row: the bucket or the login is wrong, not one picture. Stop rather than go on refusing.
   if(++uploadTrouble>=10)fail(`wrangler refused ${uploadTrouble} uploads in a row, the last: ${said}`);return;}
  uploadTrouble=0;await appendFile(ledger,`${p.key}\t${n}\n`);done.set(p.key,n);stored++;bytes+=n;
  if(stored%250===0)log(`  ${stored} of ${todo.length} uploaded, ${(bytes/1048576).toFixed(1)} MB`);
 };
 await Promise.all(Array.from({length:Math.max(1,parallel)},async()=>{while(next<todo.length)await one(todo[next++]);}));
 if(failed.size)await writeFile(path.join(cache,'failed.json'),JSON.stringify(Object.fromEntries(failed),null,1)+'\n');
 const total=[...done.values()].reduce((a,b)=>a+b,0);
 return {all:all.length,inBucket:done.size,stored,bytes,downloaded,seeded,failed,total};
}

if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
 const o={};
 for(let i=2;i<process.argv.length;i++){const a=process.argv[i];if(a==='--remote')o.remote=true;else if(['--limit','--parallel','--persist-to','--seed'].includes(a)&&process.argv[i+1]!==undefined)o[a]=process.argv[++i];else fail(`unknown option ${a}`);}
 if(o.remote&&o['--persist-to'])fail('--persist-to is for the local bucket only');
 const r=await backfill({remote:!!o.remote,persist:o['--persist-to']||null,limit:o['--limit']?Number(o['--limit']):Infinity,parallel:o['--parallel']?Number(o['--parallel']):PARALLEL,seed:o['--seed']?path.resolve(o['--seed']):undefined});
 console.log(`\nUploaded now: ${r.stored} (${(r.bytes/1048576).toFixed(1)} MB; ${r.seeded} from the overview cache, ${r.downloaded} downloaded).`);
 console.log(`In the bucket: ${r.inBucket} of ${r.all} pictures, ${(r.total/1048576).toFixed(1)} MB.`);
 console.log(`Could not be had: ${r.failed.size}`+(r.failed.size?` (all in ${CACHE}/failed.json):`:'.'));
 for(const [key,f] of [...r.failed].slice(0,20))console.log(`  ${key}  ${f.reason}`);
 process.exit(r.failed.size&&!r.stored?1:0);
}
