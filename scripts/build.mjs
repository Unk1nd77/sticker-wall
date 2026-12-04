// The build: public/ (the sources; `wrangler dev` and the tests use them as they are) becomes dist/, which is what
// `npm run deploy` publishes. Nothing in public/ is changed.
//
// What it does, so that a visit costs a phone as few requests as possible:
//  - each page's script and every module it imports become ONE file, minified;
//  - each page's own stylesheets become ONE file, in the order the page lists them, text untouched;
//  - both get a name with a fingerprint of their contents (app.3fa9c1d2ab.js): a new version is a new name, so the
//    browser may keep such a file for a year without asking (dist/_headers says so);
//  - the pages are rewritten to point at these files. Only the `src` / `href` VALUES of the page's own tags change,
//    and the stylesheet tags that are no longer needed go; inline scripts and every other attribute stay as written;
//  - the originals that were folded into the bundles are taken out of dist/. Everything else is copied as it is:
//    the game's server reads /catalog.json, /collections.json and /retired-catalog.json from there, and the pictures
//    keep their addresses;
//  - files that lie in public/ only for the tests and the catalog scripts (NOT_PUBLISHED) are left out: no page and
//    no server asks for them, so the site has no reason to hand them to anyone;
//  - the overview atlas (public/overview-atlas/, the tiny sticker pictures the server draws the far view of the wall
//    from, see worker/overview.js) is copied as it is, after a check that it was made from this catalog.
//
// It stops with an error, and publishes nothing, when a page is not what it expects: no script tag to rewrite, a
// stylesheet that does not exist, a mention of a folded file left somewhere the build does not rewrite. And when the
// overview atlas is stale: its mark is not the one the catalog and the pictures give now (`npm run atlas` makes it anew).
//
// Run: `npm run build` (or `npm run dev:dist` to build and look at the result on port 4185).
import {build as bundle} from 'esbuild';
import {createHash} from 'node:crypto';
import {constants,realpathSync} from 'node:fs';
import {cp,lstat,readFile,readdir,rm,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {ATLAS_FOLDER} from '../worker/overview.js';
import {checkAtlas} from './build-overview-atlas.mjs';

const ROOT=fileURLToPath(new URL('..',import.meta.url));

// The pages of the site. `script` is the module the page must load (null: the page has none); `name` is what the
// page's stylesheet bundle is called. A page that is not listed here is copied as it is.
export const PAGES=[
 {page:'index.html',script:'app.js',name:'app'},
 {page:'xp.html',script:'xp.js',name:'xp'},
 {page:'privacy.html',script:null,name:'privacy'},
 {page:'testpay.html',script:'testpay.js',name:'testpay'},
 {page:'tg.html',script:'tg.js',name:'tg'},
];
// What the workers ask the folder for by name (worker/index.js, admin/tools.js), besides the pictures.
export const SERVER_FILES=['catalog.json','collections.json','retired-catalog.json'];
// Files of public/ that are not published (paths inside public/). curation-report.json is the record of the catalog's
// review: the tests and the catalog scripts read it from public/, where it stays.
export const NOT_PUBLISHED=['curation-report.json'];
// How long a browser keeps a file without asking the server again.
// Fingerprinted files never change under their name. Pictures keep their names when they are redrawn, so a week.
// Pages and the .json files get no rule: Cloudflare's own "ask every time" (max-age=0, must-revalidate) stays.
// The overview atlas gets no rule either. Its files keep their names when their contents change, so "never changes"
// would be untrue of them, and no page loads them: only the server reads them, through its own binding to the folder,
// which no cache header reaches. A browser that asks for one anyway is answered like for a .json.
export const CACHE_FOREVER='public, max-age=31536000, immutable';
export const CACHE_PICTURE='public, max-age=604800';
const PICTURE=/\.(?:png|jpe?g|webp|gif|avif|svg|ico)$/i;

const fail=message=>{throw Error('build: '+message);};
const fingerprint=bytes=>createHash('sha256').update(bytes).digest('hex').slice(0,10);
const exists=file=>stat(file).then(s=>s.isFile(),()=>false);
const escapeRe=text=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

// --- reading a page -------------------------------------------------------------------------------------------
// The inside of a start tag: attribute values may hold a ">" when they are quoted.
const INSIDE=String.raw`(?:[^>"']|"[^"]*"|'[^']*')*`;
// Comments and whole <script>/<style> elements are taken in one piece, so that text inside them that only looks
// like a tag (a string in an inline script, say) is never mistaken for one.
const PIECES=new RegExp(`<!--[\\s\\S]*?-->|<(script|style)\\b${INSIDE}>[\\s\\S]*?</\\1\\s*>|<link\\b${INSIDE}>`,'gi');

// The attributes of a start tag, read one after another: name → {value, start, end}, where start and end are the
// place of the value inside the tag's text (without the quotes).
export function attributes(tag){
 const out=new Map(),re=/\s+([^\s=>"'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
 re.lastIndex=/^<[^\s>/]+/.exec(tag)[0].length;
 for(let m;(m=re.exec(tag));){
  const value=m[2]??m[3]??m[4]??'',end=m.index+m[0].length-(m[2]!==undefined||m[3]!==undefined?1:0),name=m[1].toLowerCase();
  if(!out.has(name))out.set(name,{value,start:end-value.length,end});
 }
 return out;
}
// "/app.js?v=24", "app.js", "./app.js" → "app.js". A file on another site or in a folder is not the build's business.
const ownFile=(value,ext)=>{const m=/^(?:\.?\/)?([\w-][\w.-]*\.(js|css))(?:\?[^#]*)?$/.exec(value.trim());return m&&m[2]===ext?m[1]:null;};

// The page's own module scripts and stylesheets, with the places of their addresses in the text.
export function ownTags(html,page='the page'){
 const scripts=[],styles=[];
 for(const m of html.matchAll(PIECES)){
  if(m[0].startsWith('<!--')||m[1]?.toLowerCase()==='style')continue;
  const open=m[1]?new RegExp(`^<script\\b${INSIDE}>`,'i').exec(m[0])[0]:m[0],a=attributes(open);
  if(m[1]){
   const src=a.get('src'),file=src&&a.get('type')?.value.trim().toLowerCase()==='module'?ownFile(src.value,'js'):null;
   if(!file)continue;
   // A checksum written on the tag would be the old file's, and the browser would refuse the new one.
   if(a.has('integrity'))fail(`${page}: the script tag of ${file} carries integrity="…", which cannot survive a new file under it`);
   scripts.push({file,start:m.index+src.start,end:m.index+src.end});
  }else{
   const href=a.get('href'),rel=(a.get('rel')?.value||'').toLowerCase().split(/\s+/),file=href&&rel.includes('stylesheet')?ownFile(href.value,'css'):null;
   if(!file)continue;
   // Stylesheets that apply only sometimes (media="print", an alternate or switched-off sheet) cannot be glued
   // to the rest without changing how the page looks.
   const special=['media','title','disabled','integrity'].find(name=>a.has(name)&&!(name==='media'&&/^(all)?$/i.test(a.get(name).value.trim())))||(rel.includes('alternate')?'rel="alternate"':null);
   if(special)fail(`${page}: the stylesheet tag of ${file} carries ${special}: the build cannot fold such a file into one stylesheet`);
   styles.push({file,start:m.index+href.start,end:m.index+href.end,tagStart:m.index,tagEnd:m.index+open.length});
  }
 }
 return {scripts,styles};
}

// --- stylesheets ----------------------------------------------------------------------------------------------
// Files glued together must each be complete, or one would swallow the next; and what a file points at must still
// be there after the build. The bundle lies in the same folder as the originals did, so relative url(...) stay true.
async function checkedStyle(from,file,folded){
 const text=(await readFile(path.join(from,file),'utf8')).replace(/^\uFEFF/,''),bare=text.replace(/\/\*[\s\S]*?\*\//g,'');
 if(bare.includes('/*'))fail(`${file}: a comment is not closed`);
 for(const m of bare.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi)){
  const ref=m[1]??m[2]??m[3];
  if(/^(?:data:|https?:|\/\/|#)/i.test(ref))continue;
  const target=path.normalize(ref.replace(/[?#].*$/,'').replace(/^\//,''));
  if(target.startsWith('..')||folded.has(target)||!await exists(path.join(from,target)))fail(`${file}: url(${ref}) points at a file that will not be in dist`);
 }
 const code=bare.replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g,'""');
 const rule=/@(?:import|charset|namespace)\b/i.exec(code);
 if(rule)fail(`${file}: ${rule[0]} works only at the top of a file and would be lost in a bundle`);
 let depth=0;
 for(const c of code){if(c==='{')depth++;else if(c==='}'&&--depth<0)break;}
 if(depth)fail(`${file}: the braces do not match`);
 return `/* ${file} */\n${text}${text.endsWith('\n')?'':'\n'}`;
}

// --- _headers -------------------------------------------------------------------------------------------------
// Cloudflare reads this file from the folder it serves and adds the headers to the files it hands out itself.
// Answers made by the worker's code (/api/*) do not pass through it. A header given here replaces Cloudflare's own;
// the same header from two matching rules would be joined with a comma, so no address gets Cache-Control twice.
// No frame headers and no Content-Security-Policy here: that is the owner's decision, not taken yet.
export function headersFile(fingerprinted,pictures){
 const rules=[['/*',['X-Content-Type-Options: nosniff']],
  ...fingerprinted.map(file=>['/'+file,['Cache-Control: '+CACHE_FOREVER]]),
  ['/assets/*',['Cache-Control: '+CACHE_PICTURE]],
  ...pictures.map(file=>['/'+file,['Cache-Control: '+CACHE_PICTURE]])];
 const lines=['# Written by scripts/build.mjs on every build. Change the rules there, not here.',
  '# Files with a fingerprint in the name: a year. Pictures: a week. Pages, .json and the overview atlas: no rule, asked for every time.',
  ...rules.flatMap(([where,what])=>[where,...what.map(line=>'  '+line)])];
 // Cloudflare's limits: 100 rules, 2000 characters a line.
 if(rules.length>100)fail(`_headers would have ${rules.length} rules, Cloudflare takes 100`);
 if(lines.some(line=>line.length>2000))fail('_headers would have a line longer than 2000 characters');
 return lines.join('\n')+'\n';
}

// --- the overview atlas ---------------------------------------------------------------------------------------
// The atlas is made by hand (`npm run atlas`) and committed, so it can fall behind the catalog. checkAtlas makes the
// mark anew from the catalog files and the local pictures and compares: a stale atlas stops the build.
// An atlas may honestly say it covers only a part of the stickers (cover "local": the pictures kept in public/); the
// rest would be grey boxes in the overview. Such an atlas passes while the overview is switched off, and stops the
// build once OVERVIEW is "on" in the game's configuration: nobody is to be shown a wall of grey boxes.
// Single stickers listed as absent (the picture is gone at its source) are not "partial": they pass.
async function overviewAtlas(from,folder,config){
 const atlas=await checkAtlas(from,folder).catch(e=>fail(String(e?.message||e).replace(/^atlas: /,'')));
 const text=config?await readFile(config,'utf8').catch(()=>null):null;
 let on=false;
 if(text!==null)try{on=JSON.parse(text.replace(/^\s*\/\/.*$/gm,'')).vars?.OVERVIEW==='on';}catch{fail(`${config} could not be read to see whether the overview is switched on`);}
 if(atlas.partial&&on)fail(`the overview is switched on (OVERVIEW "on" in ${path.basename(config)}), but the atlas covers only ${atlas.stickers} of ${atlas.of} stickers (cover "${atlas.cover}"). Make the whole atlas with \`npm run atlas -- --download\`, or switch the overview off`);
 return {...atlas,on};
}

// --- the build ------------------------------------------------------------------------------------------------
// atlas: the folder of the overview atlas inside the sources, null for a site that has none. config: the game's
// configuration, read only for the OVERVIEW switch.
export async function build({from=path.join(ROOT,'public'),to=path.join(ROOT,'dist'),pages=PAGES,serverFiles=SERVER_FILES,notPublished=NOT_PUBLISHED,atlas=ATLAS_FOLDER,config=path.join(ROOT,'wrangler.jsonc')}={}){
 from=path.resolve(from);to=path.resolve(to);
 if(to===from||from.startsWith(to+path.sep)||to.startsWith(from+path.sep))fail(`the output folder ${to} must lie apart from the sources ${from}`);
 // A link is copied as a link, and the files folded into the bundles would then be removed through it: from the sources.
 if((await lstat(from)).isSymbolicLink())fail(`the sources ${from} are a link to a folder; the build needs the folder itself`);
 // The rules for the headers live in this file. A _headers among the sources would also reach `wrangler dev` and
 // the owner's tools, which serve public/ as it is.
 if(await exists(path.join(from,'_headers')))fail('public/_headers exists: the build writes dist/_headers itself, put the rule into scripts/build.mjs');
 const overview=atlas?await overviewAtlas(from,atlas,config):null;

 // 1. Read the pages and decide what goes into which bundle.
 const plans=[],folded=new Set();
 for(const spec of pages){
  const html=await readFile(path.join(from,spec.page),'utf8').catch(()=>fail(`${spec.page} is not in ${from}`)),{scripts,styles}=ownTags(html,spec.page);
  if(spec.script?scripts.length!==1||scripts[0].file!==spec.script:scripts.length)
   fail(`${spec.page}: expected ${spec.script?`exactly one <script type="module" src="/${spec.script}">`:'no module script'}, found ${scripts.length?scripts.map(s=>s.file).join(', '):'none'}`);
  if(!styles.length)fail(`${spec.page}: no <link rel="stylesheet"> of the site's own was found`);
  for(const s of styles)if(!await exists(path.join(from,s.file)))fail(`${spec.page}: the stylesheet ${s.file} is not in ${from}`);
  for(const s of styles)folded.add(s.file);
  plans.push({spec,html,script:scripts[0]||null,styles});
 }

 // 2. One script per page: the page's module with everything it imports, run in the order the browser would run
 // them. No splitting into parts: one request. The newest syntax in the sources is `??=` (ES2021), so they already
 // need a browser of that age; with target es2022 the output is today the same as with es2021 or with no target at
 // all: nothing is rewritten for older browsers, and the minifier brings in nothing newer than the sources use.
 // charset utf8 keeps the Russian text readable instead of \u escapes.
 const scriptOf=new Map();
 for(const entry of new Set(plans.filter(p=>p.script).map(p=>p.script.file))){
  const result=await bundle({absWorkingDir:from,entryPoints:[entry],bundle:true,format:'esm',splitting:false,platform:'browser',target:'es2022',
   minify:true,charset:'utf8',legalComments:'none',write:false,metafile:true,logLevel:'silent'});
  for(const w of result.warnings)console.warn(`build: ${entry}: ${w.text}`);
  const inputs=Object.keys(result.metafile.inputs).map(file=>file.replace(/\?.*$/,''));
  for(const file of inputs){
   if(path.isAbsolute(file)||file.startsWith('..')||file.includes('node_modules'))fail(`${entry} imports ${file}, which is outside ${from}`);
   folded.add(file);
  }
  scriptOf.set(entry,{bytes:Buffer.from(result.outputFiles[0].contents),inputs});
 }

 // 3. One stylesheet per page.
 for(const plan of plans)plan.css=Buffer.from((await Promise.all(plan.styles.map(s=>checkedStyle(from,s.file,folded)))).join(''));

 // 4. Copy the folder, then swap the folded originals for the bundles. If anything from here on goes wrong, the
 // half-made folder is removed: there must never be a dist/ lying around that a deploy could pick up by mistake.
 await rm(to,{recursive:true,force:true});
 try{return {...await write({from,to,plans,folded,scriptOf,serverFiles,notPublished}),atlas:overview};}
 catch(error){await rm(to,{recursive:true,force:true});throw error;}
}

async function write({from,to,plans,folded,scriptOf,serverFiles,notPublished}){
 // A file the server reads cannot be among the ones left out.
 for(const file of notPublished)if(serverFiles.includes(file)||folded.has(file))fail(`${file} is listed as not published, but the site needs it`);
 const left=new Set(notPublished.map(file=>path.normalize(file)));
 await cp(from,to,{recursive:true,mode:constants.COPYFILE_FICLONE,filter:source=>path.basename(source)!=='.DS_Store'&&!left.has(path.relative(from,source))});
 for(const file of folded)await rm(path.join(to,file));
 const written=new Map(),report=[];
 const put=async(name,ext,bytes)=>{const file=`${name}.${fingerprint(bytes)}.${ext}`;if(!written.has(file)){await writeFile(path.join(to,file),bytes);written.set(file,bytes);}return file;};
 for(const plan of plans){
  const {spec,html,script,styles}=plan,edits=[];
  const scriptFile=script?await put(path.basename(script.file,'.js'),'js',scriptOf.get(script.file).bytes):null;
  const styleFile=await put(spec.name,'css',plan.css);
  if(script)edits.push({start:script.start,end:script.end,text:'/'+scriptFile});
  edits.push({start:styles[0].start,end:styles[0].end,text:'/'+styleFile});
  // The other stylesheet tags go. A tag alone on its line takes the line with it, so no blank lines are left.
  for(const s of styles.slice(1)){
   const lineStart=html.lastIndexOf('\n',s.tagStart-1)+1,after=/^[ \t]*\r?\n/.exec(html.slice(s.tagEnd));
   edits.push(/^[ \t]*$/.test(html.slice(lineStart,s.tagStart))&&after?{start:lineStart,end:s.tagEnd+after[0].length,text:''}:{start:s.tagStart,end:s.tagEnd,text:''});
  }
  let out=html;
  for(const e of edits.sort((a,b)=>b.start-a.start))out=out.slice(0,e.start)+e.text+out.slice(e.end);
  await writeFile(path.join(to,spec.page),out);
  report.push({page:spec.page,script:scriptFile,style:styleFile,scriptSources:script?scriptOf.get(script.file).inputs:[],styleSources:styles.map(s=>s.file)});
 }

 // 5. Nothing left in dist may still ask for a file that is gone: a page the build was not told about, an inline
 // script with the old address written in it, a module outside the bundles.
 const fingerprinted=[...written.keys()].sort(),top=(await readdir(to,{withFileTypes:true})).filter(e=>e.isFile()).map(e=>e.name).sort();
 for(const file of top){
  if(!/\.(?:html|js|css)$/i.test(file)||written.has(file))continue;
  const text=await readFile(path.join(to,file),'utf8');
  for(const gone of folded)if(new RegExp(`(?<![\\w.-])${escapeRe(gone)}(?![\\w-])`).test(text))
   fail(`${file} still mentions ${gone}, which is now inside a bundle. The build rewrites only the src/href of a page's own <script type="module"> and <link rel="stylesheet"> tags, for the pages listed in PAGES`);
 }
 for(const file of serverFiles)if(!await exists(path.join(to,file)))fail(`${file}, which the server reads, is not in dist`);

 // 6. The headers. Everything under /assets/ gets the pictures' week, so only pictures may live there.
 const stray=(await readdir(path.join(to,'assets'),{recursive:true,withFileTypes:true}).catch(()=>[])).find(e=>e.isFile()&&!PICTURE.test(e.name));
 if(stray)fail(`assets/ holds ${stray.name}, which is not a picture: browsers would keep it for a week`);
 await writeFile(path.join(to,'_headers'),headersFile(fingerprinted,top.filter(file=>PICTURE.test(file))));
 return {from,to,pages:report,fingerprinted,removed:[...folded].sort()};
}

// `node scripts/build.mjs`: build and say what came out.
if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
 const done=await build(),size=async file=>{const bytes=await readFile(path.join(done.to,file));return `${file}  ${bytes.length} bytes, ${gzipSync(bytes,{level:9}).length} gzipped`;};
 for(const p of done.pages){
  console.log(p.page);
  if(p.script)console.log(`  script: ${await size(p.script)}  (was ${p.scriptSources.length} files)`);
  console.log(`  style:  ${await size(p.style)}  (was ${p.styleSources.length} files)`);
 }
 if(done.atlas)console.log(`overview atlas: ${done.atlas.stickers} of ${done.atlas.of} stickers in ${done.atlas.files} files, ${(done.atlas.bytes/1048576).toFixed(1)} MB`+(done.atlas.absent?`, ${done.atlas.absent} without a picture (grey boxes)`:'')+(done.atlas.partial?`. PARTIAL (cover "${done.atlas.cover}"): fine while the overview is off`:''));
 console.log(`dist/ is ready: ${done.fingerprinted.length} fingerprinted files, ${done.removed.length} originals folded into them.`);
}
