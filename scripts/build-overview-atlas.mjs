// The overview atlas: every wall sticker's picture shrunk to the few pixels it takes when the wall is seen from far
// away, so that the server can draw the overview (worker/overview.js) by copying pixels, without decoding a picture
// and without asking another site for one.
//
// What it writes, into public/overview-atlas/ (committed; the build publishes the folder as it is):
//  - 000.bin, 001.bin, …: ATLAS_PER_FILE stickers each, in the catalog's order, one after another with nothing in
//    between: width × height pixels of four bytes, red, green, blue already multiplied by opacity, then opacity;
//  - index.json: for every sticker [file, where in it, width, height, the picture's own width and height]; the
//    stickers it has no picture of (`absent`, with the reason); which stickers it claims to cover (`cover`); the mark.
// A sticker's picture is its first frame, cut and shrunk as stickerImageRect of public/rules.js and the page's own
// sprites do: the longer side becomes size / OVERVIEW_SCALE pixels.
//
// The mark is a fingerprint of what the atlas was made from: its format, and for every sticker it covers the id, the
// address of the picture, the size, the cut, and for a picture kept in public/ its contents. scripts/build.mjs makes
// the same fingerprint from the catalog on every build and stops when the committed index carries another one: a
// catalog or a picture changed and this script was not run. The server puts the mark into the pictures' addresses.
//
// cover says which stickers the atlas answers for, and is part of the mark:
//   "all"    every sticker that can be on the wall (catalog.json and retired-catalog.json);
//   "local"  only those whose pictures lie in public/ (`--local`): an atlas honestly marked partial. The build takes
//            it while the overview is switched off and refuses it once OVERVIEW is "on" in wrangler.jsonc.
// Inside what it covers, a sticker whose picture is gone at its source or cannot be read is listed in `absent` and
// drawn as a grey box: the game's own pages cannot show that picture either.
//
// Run:
//   npm run atlas                 every sticker, from public/ and from the cache of downloaded pictures; nothing is
//                                 downloaded, and it stops if a picture is in neither (one the site said it does not
//                                 have is remembered as gone and does not stop it)
//   npm run atlas -- --download   the same, first downloading the pictures the cache lacks (the catalog's own
//                                 addresses on cdn.7tv.app, PARALLEL at a time, with pauses when the host says so).
//                                 The first full run is about 23 000 downloads; a rerun takes only what is new, and
//                                 asks once more for the ones that were gone
//   npm run atlas -- --local      only the pictures in public/, no cache and no network
//   npm run atlas -- --check      writes nothing: says whether the committed atlas matches the catalog
// The cache is .overview-cache/ at the top of the project, not in git: removing it costs only the download. Beside
// the pictures it holds gone.json: the stickers whose pictures the site answered 404 or 410 for, with that answer.
import {createHash} from 'node:crypto';
import {realpathSync} from 'node:fs';
import {mkdir,readFile,readdir,rename,rm,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {ATLAS_FOLDER,ATLAS_FORMAT,ATLAS_PER_FILE,OVERVIEW_SCALE,atlasShape} from '../worker/overview.js';

const ROOT=fileURLToPath(new URL('..',import.meta.url));
export const COVERS=['all','local'],CACHE='.overview-cache';
// How many pictures are asked of the other site at once, how many in a second at most, and how a request names
// itself: the project, nobody's person.
export const PARALLEL=12,PARALLEL_MAX=16,PER_SECOND=25,AGENT='StickerWall overview atlas build';
const fail=message=>{throw Error('atlas: '+message);};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const local=sticker=>!/^https?:/i.test(sticker.url);

// Every sticker that can be on the wall, in the order the atlas keeps them: the catalog, then the retired ones.
export async function wallStickers(from){
 const seen=new Set(),out=[];
 for(const file of ['catalog.json','retired-catalog.json'])for(const s of JSON.parse(await readFile(path.join(from,file),'utf8').catch(()=>fail(`${file} is not in ${from}`))))if(!seen.has(s.id)){seen.add(s.id);out.push(s);}
 return out;
}
export const coveredBy=(stickers,cover)=>cover==='all'?stickers:stickers.filter(local);
// Where a local picture lies. An address that climbs out of the folder is nobody's picture.
const localFile=(from,sticker)=>{const file=path.join(from,decodeURIComponent(sticker.url.replace(/[?#].*$/,'')));return file.startsWith(from+path.sep)?file:fail(`${sticker.id}: the address ${sticker.url} is outside ${from}`);};
// The fingerprint (see the top). A local picture that is not there counts as empty: the atlas lists it as absent.
export async function atlasMark(from,covered,cover){
 const hash=createHash('sha256').update(`atlas ${ATLAS_FORMAT}|${OVERVIEW_SCALE}|${ATLAS_PER_FILE}|${cover}\n`);
 for(const s of covered)hash.update(`${s.id}\t${s.url}\t${s.size}\t${JSON.stringify(s.renderBounds??null)}\t${local(s)?sha(await readFile(localFile(from,s)).catch(()=>'')):''}\n`);
 return hash.digest('hex').slice(0,16);
}

// The committed atlas against the catalog and against itself. Throws with the reason, or says what the atlas holds.
// Besides the mark: every sticker it covers is either in it or listed as absent, and nothing else is; every picture
// lies inside its file, the files are exactly as long as their pictures add up to, and nothing else is in the folder.
export async function checkAtlas(from,folder=ATLAS_FOLDER){
 from=path.resolve(from);
 const dir=path.join(from,folder),again='run `npm run atlas` and commit the result';
 const index=JSON.parse(await readFile(path.join(dir,'index.json'),'utf8').catch(()=>fail(`${folder}/index.json is not there: ${again}`)));
 if(index.format!==ATLAS_FORMAT||index.scale!==OVERVIEW_SCALE||index.per!==ATLAS_PER_FILE||!COVERS.includes(index.cover)||!index.s||!index.absent||!Array.isArray(index.files)||!Array.isArray(index.bytes))fail(`${folder}/index.json is of another format than this code reads: ${again}`);
 const stickers=await wallStickers(from),covered=coveredBy(stickers,index.cover),mark=await atlasMark(from,covered,index.cover);
 if(mark!==index.mark)fail(`the overview atlas does not match the catalog it claims to cover ("${index.cover}"): its mark is ${index.mark}, the catalog and the pictures now give ${mark}. A sticker was added, removed or changed, or a picture in public/ was redrawn: ${again}`);
 const ids=new Set(covered.map(s=>s.id)),used=index.files.map(()=>0);
 for(const s of covered)if(!index.s[s.id]===!(s.id in index.absent))fail(`${s.id} is ${index.s[s.id]?'both in the atlas and listed as absent':'neither in the atlas nor listed as absent'}: ${again}`);
 for(const id of [...Object.keys(index.s),...Object.keys(index.absent)])if(!ids.has(id))fail(`the atlas holds ${id}, which is not a sticker it covers: ${again}`);
 for(const [id,e] of Object.entries(index.s).sort((a,b)=>a[1][0]-b[1][0]||a[1][1]-b[1][1])){
  const [file,at,w,h,sw,sh]=e;
  if(e.length!==6||![file,at,w,h].every(Number.isInteger)||!(file>=0&&file<index.files.length)||at!==used[file]||w<1||h<1||w>64||h>64||!(sw>0)||!(sh>0))fail(`the atlas entry of ${id} makes no sense: ${again}`);
  used[file]+=w*h*4;
 }
 const listed=new Set(['index.json',...index.files]),stray=(await readdir(dir)).find(name=>!listed.has(name)&&name!=='.DS_Store');
 if(stray)fail(`${folder}/${stray} is not a file of the atlas`);
 for(const [n,name] of index.files.entries()){
  const size=await stat(path.join(dir,name)).then(s=>s.size,()=>-1);
  if(!/^\d{3}\.bin$/.test(name)||size!==used[n]||size!==index.bytes[n]||!size)fail(`${folder}/${name} is ${size<0?'missing':`${size} bytes`}, its pictures add up to ${used[n]}: ${again}`);
 }
 return {cover:index.cover,partial:index.cover!=='all',mark,stickers:Object.keys(index.s).length,absent:Object.keys(index.absent).length,of:stickers.length,files:index.files.length,bytes:used.reduce((a,b)=>a+b,0)};
}

// --- pictures from the other site -------------------------------------------------------------------------------
const cached=(cache,sticker)=>path.join(cache,sticker.id.replace(/[^\w.-]/g,'_')+(/\.(webp|png|jpe?g|gif|avif)(?:[?#]|$)/i.exec(sticker.url)?.[0].replace(/[?#]$/,'').toLowerCase()||'.bin'));
const there=file=>stat(file).then(s=>s.isFile()&&s.size>0,()=>false);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// Downloads what the cache lacks, no more than PER_SECOND requests a second. A picture the site says it does not
// have (404, 410) is noted and left: it is gone for the game's pages too. Anything else is tried TRIES times with a
// pause (`pause` ms, then four times that); when the site asks to slow down (429, 503) everyone waits as long as it
// says, seven pauses at the least. If it keeps refusing, PATIENCE times in a row, the run stops there and nothing is
// written: the pressure is not raised, and a rerun goes on from the cache.
// Returns id → reason for the pictures it could not get.
const TRIES=3,PATIENCE=25,PICTURE_MAX=25*1024*1024;
export async function download(todo,cache,{parallel=PARALLEL,perSecond=PER_SECOND,pause=1500,fetcher=fetch,log=console.log}={}){
 await mkdir(cache,{recursive:true});
 const missed=new Map();let next=0,got=0,bytes=0,trouble=0,holdUntil=0,stopped=null,said=0,turn=0;
 const one=async sticker=>{
  for(let attempt=1;attempt<=TRIES&&!stopped;attempt++){
   // Everyone's requests start one after another, 1000/perSecond ms apart, and none while the site has asked to wait.
   const now=Date.now();turn=Math.max(turn+1000/perSecond,now,holdUntil);if(turn>now)await sleep(turn-now);
   if(stopped)return;
   let reason;
   try{
    const r=await fetcher(sticker.url,{headers:{'User-Agent':AGENT,Accept:'image/*'},redirect:'follow',signal:AbortSignal.timeout(30000)});
    if(r.ok){
     const body=new Uint8Array(await r.arrayBuffer());
     if(!body.length||body.length>PICTURE_MAX){missed.set(sticker.id,`${body.length} bytes`);return;}
     const file=cached(cache,sticker);await writeFile(file+'.part',body);await rename(file+'.part',file);
     got++;bytes+=body.length;trouble=0;return;
    }
    await r.body?.cancel().catch(()=>{});
    if(r.status===404||r.status===410){missed.set(sticker.id,'gone '+r.status);trouble=0;return;}
    reason='answer '+r.status;
    if(r.status===429||r.status===503)holdUntil=Math.max(holdUntil,Date.now()+Math.min(120000,Math.max(pause*7,Number(r.headers.get('Retry-After'))*1000||0)));
   }catch(e){reason=e?.name==='TimeoutError'?'no answer in 30 s':'no connection';}
   if(++trouble>=PATIENCE){stopped=`${sticker.url}: ${reason}, the ${trouble}th refusal in a row`;return;}
   if(attempt===TRIES){missed.set(sticker.id,reason);return;}
   await sleep(pause*attempt*attempt);
  }
 };
 const worker=async()=>{while(next<todo.length&&!stopped){await one(todo[next++]);if(got+missed.size>=said+2000){said+=2000;log(`  ${got+missed.size} of ${todo.length}: ${(bytes/1048576).toFixed(0)} MB, ${missed.size} could not be had`);}}};
 await Promise.all(Array.from({length:Math.max(1,Math.min(PARALLEL_MAX,parallel))},worker));
 if(stopped)fail(`the pictures' site keeps refusing (${stopped}). Stopped after ${got} downloads; nothing was written. Wait and run again: what is in ${path.basename(cache)}/ is not asked for twice.`);
 return {missed,got,bytes};
}

// --- making the atlas -------------------------------------------------------------------------------------------
// One picture as the atlas keeps it, or the reason it has none. The first frame of an animated one; turned the way
// its file says (a photo from a phone); colours multiplied by opacity, each rounded to the nearest whole number.
async function cell(sharp,sticker,bytes){
 try{
  const meta=await sharp(bytes,{pages:1,failOn:'error'}).metadata(),turned=(meta.orientation||1)>=5;
  const width=turned?meta.pageHeight||meta.height:meta.width,height=turned?meta.width:meta.pageHeight||meta.height;
  if(!(width>0&&height>0))return {reason:'no size'};
  const shape=atlasShape(sticker,width,height),cut={left:Math.round(shape.x),top:Math.round(shape.y),width:Math.max(1,Math.round(shape.w)),height:Math.max(1,Math.round(shape.h))};
  let image=sharp(bytes,{pages:1,failOn:'error'}).rotate();
  if(cut.left||cut.top||cut.width!==width||cut.height!==height)image=image.extract(cut);
  const {data,info}=await image.resize(shape.pw,shape.ph,{fit:'fill'}).ensureAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true});
  if(info.channels!==4||info.width!==shape.pw||info.height!==shape.ph||data.length!==shape.pw*shape.ph*4)return {reason:'not four channels'};
  for(let o=0;o<data.length;o+=4){const a=data[o+3];if(a<255)for(let c=0;c<3;c++){const t=data[o+c]*a+128;data[o+c]=(t+(t>>8))>>8;}}
  return {data,w:shape.pw,h:shape.ph,sw:+shape.w.toFixed(4),sh:+shape.h.toFixed(4),animated:(meta.pages||1)>1};
 }catch(e){return {reason:'cannot be read: '+String(e?.message||e).split('\n')[0].slice(0,80)};}
}
export async function makeAtlas({from=path.join(ROOT,'public'),folder=ATLAS_FOLDER,cover='all',cache=path.join(ROOT,CACHE),fetchMissing=false,parallel=PARALLEL,pause=1500,fetcher=fetch,log=console.log}={}){
 from=path.resolve(from);
 if(!COVERS.includes(cover))fail(`cover is "all" or "local", not "${cover}"`);
 const {default:sharp}=await import('sharp');
 // Small pictures, one after another: a couple of threads are plenty and leave the machine to others.
 sharp.cache(false);sharp.concurrency(2);
 const stickers=await wallStickers(from),covered=coveredBy(stickers,cover),remote=covered.filter(s=>!local(s)),absent={},why=new Map();
 const lacking=[];for(const s of remote)if(!await there(cached(cache,s)))lacking.push(s);
 // What the site said it does not have, as an earlier run noted it. Without the flag these are taken as gone; with
 // it they are asked for once more, and the note is written anew.
 const note=path.join(cache,'gone.json'),gone=JSON.parse(await readFile(note,'utf8').catch(()=>'{}')),unknown=lacking.filter(s=>!(s.id in gone));
 let fetched=null;
 if(unknown.length&&!fetchMissing)fail(`${unknown.length} pictures are neither in public/ nor in ${path.basename(cache)}/ (the first is ${unknown[0].url}). Run with --download to fetch them, or with --local to make an atlas of the local pictures only.`);
 if(lacking.length&&fetchMissing){
  log(`downloading ${lacking.length} pictures, ${Math.min(PARALLEL_MAX,parallel)} at a time…`);fetched=await download(lacking,cache,{parallel,pause,fetcher,log});
  for(const [id,reason] of fetched.missed)why.set(id,reason);
  await writeFile(note,JSON.stringify(Object.fromEntries([...fetched.missed].filter(([,reason])=>reason.startsWith('gone ')).sort()),null,1)+'\n');
 }else for(const s of lacking)why.set(s.id,gone[s.id]);
 const s={},files=[],sizes=[],out=[];let parts=[],held=0,size=0,animated=0;
 const close=()=>{if(!held)return;out.push(Buffer.concat(parts));files.push(String(files.length).padStart(3,'0')+'.bin');sizes.push(size);parts=[];held=0;size=0;};
 const pictures=async(list,each)=>{for(let i=0;i<list.length;i+=8)await Promise.all(list.slice(i,i+8).map(each));};
 const made=new Map();
 await pictures(covered.filter(c=>!why.has(c.id)),async sticker=>{
  const bytes=await readFile(local(sticker)?localFile(from,sticker):cached(cache,sticker)).catch(()=>null);
  made.set(sticker.id,bytes?await cell(sharp,sticker,bytes):{reason:'the file is not there'});
 });
 // The index lists everything in the catalog's order, the absent ones too: the same sources give the same file.
 for(const sticker of covered){
  const c=made.get(sticker.id);
  if(!c?.data){absent[sticker.id]=c?c.reason:why.get(sticker.id);continue;}
  if(held===ATLAS_PER_FILE)close();
  s[sticker.id]=[files.length,size,c.w,c.h,c.sw,c.sh];parts.push(c.data);held++;size+=c.data.length;if(c.animated)animated++;
 }
 close();
 const index={format:ATLAS_FORMAT,scale:OVERVIEW_SCALE,per:ATLAS_PER_FILE,cover,mark:await atlasMark(from,covered,cover),stickers:Object.keys(s).length,files,bytes:sizes,absent};
 // The folder is swapped whole: no file of an older atlas stays beside the new index. The new one is made beside the
 // sources, not among them: a run that died halfway leaves nothing a build would publish.
 const dir=path.join(from,folder),fresh=path.join(path.dirname(from),`.${folder}.new`);
 await rm(fresh,{recursive:true,force:true});await mkdir(fresh,{recursive:true});
 for(const [n,name] of files.entries())await writeFile(path.join(fresh,name),out[n]);
 // One sticker a line, so a change of the catalog shows in git as the lines that changed.
 await writeFile(path.join(fresh,'index.json'),`${JSON.stringify(index).slice(0,-1)},\n"s":{\n${Object.entries(s).map(([id,e])=>`${JSON.stringify(id)}:${JSON.stringify(e)}`).join(',\n')}\n}}\n`);
 await rm(dir,{recursive:true,force:true});await rename(fresh,dir);
 return {...await checkAtlas(from,folder),animated,fetched:fetched&&{got:fetched.got,bytes:fetched.bytes,missed:fetched.missed.size},absentIds:absent};
}

// `node scripts/build-overview-atlas.mjs`: make the atlas (or only check it) and say what came out.
if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2),known=['--download','--local','--check'],odd=args.find(a=>!known.includes(a)&&!/^--parallel=\d+$/.test(a));
 const say=a=>`${a.stickers} of ${a.of} wall stickers (cover "${a.cover}"), ${a.files} files, ${(a.bytes/1048576).toFixed(2)} MB, mark ${a.mark}`+(a.absent?`; ${a.absent} have no picture and are drawn as grey boxes`:'');
 try{
  if(odd)fail(`unknown argument ${odd}. Known: ${known.join(', ')}, --parallel=N`);
  if(args.includes('--check'))console.log('the committed atlas matches the catalog: '+say(await checkAtlas(path.join(ROOT,'public'))));
  else{
   const started=Date.now(),done=await makeAtlas({cover:args.includes('--local')?'local':'all',fetchMissing:args.includes('--download'),parallel:Number(args.find(a=>a.startsWith('--parallel='))?.slice(11))||PARALLEL});
   console.log(`public/${ATLAS_FOLDER}/ is ready in ${((Date.now()-started)/1000).toFixed(0)} s: ${say(done)}; ${done.animated} animated (first frame taken).`);
   if(done.fetched)console.log(`downloaded ${done.fetched.got} pictures, ${(done.fetched.bytes/1048576).toFixed(1)} MB; ${done.fetched.missed} could not be had.`);
   const reasons={};for(const [id,reason] of Object.entries(done.absentIds))(reasons[reason.replace(/:.*$/,'')]??=[]).push(id);
   for(const [reason,ids] of Object.entries(reasons))console.log(`  no picture, ${reason}: ${ids.length} (${ids.slice(0,5).join(', ')}${ids.length>5?', …':''})`);
   if(done.partial)console.log('This atlas is PARTIAL: the build takes it only while OVERVIEW is not "on".');
  }
 }catch(e){console.error(e.message);process.exit(1);}
}
