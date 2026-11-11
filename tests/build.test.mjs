import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,readdir,rm,stat,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {build as esbuild} from 'esbuild';
import {build,headersFile,CACHE_FOREVER,CACHE_PICTURE,NOT_PUBLISHED,SERVER_FILES} from '../scripts/build.mjs';
import {makeAtlas} from '../scripts/build-overview-atlas.mjs';
import {ATLAS_FOLDER,pngOf} from '../worker/overview.js';

// The build is run here, into a folder of its own that is removed afterwards: the tests neither need a dist/ made
// beforehand nor touch the one in the project.
const tmp=await mkdtemp(path.join(tmpdir(),'sticker-build-'));
test.after(()=>rm(tmp,{recursive:true,force:true}));
let made;
const real=()=>made??=build({to:path.join(tmp,'dist')});
const there=file=>stat(file).then(s=>s.isFile(),()=>false);
const files=async(dir,base=dir)=>(await Promise.all((await readdir(dir,{withFileTypes:true})).map(e=>e.isDirectory()?files(path.join(dir,e.name),base):[path.relative(base,path.join(dir,e.name))]))).flat().sort();
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
// What a page asks the site for, read without the build's own reader.
const scriptsOf=html=>[...html.matchAll(/<script\b[^>]*\ssrc="([^"]+)"[^>]*>/g)].map(m=>m[1]).filter(src=>src.startsWith('/')&&!src.startsWith('//'));
const stylesOf=html=>[...html.matchAll(/<link\b[^>]*\srel="stylesheet"[^>]*>/g)].map(m=>/\shref="([^"]+)"/.exec(m[0])[1]).filter(href=>href.startsWith('/')&&!href.startsWith('//'));

test('each built page asks for one script and one stylesheet, under names made from their contents',async()=>{
 const {to,pages,fingerprinted}=await real();
 for(const [page,script,style] of [['index.html',/^\/app\.[0-9a-f]{10}\.js$/,/^\/app\.[0-9a-f]{10}\.css$/],['xp.html',/^\/xp\.[0-9a-f]{10}\.js$/,/^\/xp\.[0-9a-f]{10}\.css$/],['privacy.html',null,/^\/privacy\.[0-9a-f]{10}\.css$/]]){
  const html=await readFile(path.join(to,page),'utf8'),source=await readFile('public/'+page,'utf8'),scripts=scriptsOf(html),styles=stylesOf(html);
  if(script){assert.equal(scripts.length,1,page);assert.match(scripts[0],script);}else assert.deepEqual(scripts,[],page);
  assert.equal(styles.length,1,page);assert.match(styles[0],style);
  // The name is a fingerprint of what is inside: another text can never come under the same name.
  for(const address of [...scripts,...styles]){const bytes=await readFile(path.join(to,address));assert.equal(address.split('.').at(-2),sha(bytes).slice(0,10),address);assert.ok(fingerprinted.includes(address.slice(1)));}
  // Nothing else on the page has moved: without its stylesheet lines and the script's address it is the source, byte for byte.
  const bare=text=>text.replace(/^[ \t]*<link\b[^>]*\srel="stylesheet"[^>]*>\r?\n/gm,'').replace(/(<script\b[^>]*\ssrc=")\/[^"]*(")/g,'$1$2');
  assert.equal(bare(html),bare(source),page);
  assert.equal(stylesOf(source).length>=1,true);assert.equal(pages.find(p=>p.page===page).styleSources.length,stylesOf(source).length);
 }
 // The stylesheet of the main page is its seven files in the order the page lists them, each one whole.
 const index=await readFile('public/index.html','utf8'),css=await readFile(path.join(to,stylesOf(await readFile(path.join(to,'index.html'),'utf8'))[0]),'utf8');let at=0;
 for(const href of stylesOf(index)){const text=await readFile('public'+href.replace(/\?.*$/,''),'utf8'),found=css.indexOf(text,at);assert.ok(found>=at,href);at=found+text.length;}
});

test('one script per client: every module is inside, nothing is left to fetch, the Russian text is readable',async()=>{
 const {to,pages,removed}=await real();
 // The modules a page loads, followed through the sources by hand.
 const reach=async entry=>{const seen=new Set(),todo=[entry];while(todo.length){const file=todo.pop();if(seen.has(file))continue;seen.add(file);for(const [,next] of (await readFile('public/'+file,'utf8')).matchAll(/^import\s[^'"]*['"]\.\/([^'"?]+)(?:\?[^'"]*)?['"]/gm))todo.push(next);}return [...seen].sort();};
 for(const [page,entry] of [['index.html','app.js'],['xp.html','xp.js']]){
  const report=pages.find(p=>p.page===page),modules=await reach(entry),file=path.join(to,report.script),text=await readFile(file,'utf8');
  assert.ok(modules.length>=5,entry);assert.deepEqual([...report.scriptSources].sort(),modules);
  for(const module of modules){assert.ok(removed.includes(module));assert.ok(!await there(path.join(to,module)),module+' is gone from dist');}
  // A real parser looks at the bundle: it is one module that imports nothing, neither at the top nor on the fly.
  const parsed=await esbuild({entryPoints:[file],bundle:true,write:false,metafile:true,format:'esm',logLevel:'silent'}),inputs=Object.values(parsed.metafile.inputs);
  assert.equal(inputs.length,1);assert.deepEqual(inputs[0].imports,[]);
  assert.ok(!/\bfrom\s*["']\.{0,2}\//.test(text));assert.ok(!/\bimport\s*["']/.test(text));
  // Minified, and the text is still text.
  assert.ok(text.length<(await Promise.all(modules.map(m=>readFile('public/'+m,'utf8')))).join('').length);
  assert.match(text,/[а-яё]{6,}/i);assert.ok(!/\\u04[0-9a-f]{2}/i.test(text));
  // The pictures the script names by address are where it expects them.
  const pictures=[...new Set([...text.matchAll(/["'`](\/assets\/[\w\-./]+\.(?:webp|png|jpe?g))["'`]/g)].map(m=>m[1]))];
  assert.ok(pictures.length>=20);for(const address of pictures)assert.ok(await there(path.join(to,address)),address);
 }
 // What is left beside the bundles are only the files no page loads.
 const top=(await readdir(to)).filter(f=>/\.(js|css)$/.test(f)).sort(),source=(await readdir('public')).filter(f=>/\.(js|css)$/.test(f));
 assert.deepEqual(top,[...(await real()).fingerprinted,...source.filter(f=>!removed.includes(f))].sort());
});

test('what the servers read from the folder, and every picture, stays at its address',async()=>{
 const {to}=await real(),asked=new Set();let places=0;
 // Every place where a worker asks the folder for a file is one of four known kinds: a list of names, a picture
 // under /assets/, the visitor's own request passed on, or a file of the overview atlas (worker/overview.js, which
 // reads index.json there and the files it names). A new kind must be checked against the build by hand.
 let atlasPlaces=0;
 for(const file of [...(await readdir('worker')).map(f=>'worker/'+f),...(await readdir('admin')).map(f=>'admin/'+f)].filter(f=>f.endsWith('.js'))){
  const text=await readFile(file,'utf8');
  for(const m of text.matchAll(/ASSETS\.fetch\(/g)){
   places++;
   const before=text.slice(Math.max(0,m.index-300),m.index),after=text.slice(m.index,m.index+60);
   const list=/\[((?:'[\w.-]+',?)+)\]\.map\(\w+=>env\.$/.exec(before);
   if(list)for(const name of list[1].replaceAll("'",'').split(','))asked.add(name);
   else if(file==='worker/overview.js'&&/^ASSETS\.fetch\(new Request\(ATLAS\+name\)\)/.test(after)&&text.includes("const ATLAS=`https://wall.invalid/${ATLAS_FOLDER}/`;"))atlasPlaces++;
   else assert.ok(/^ASSETS\.fetch\(request\)/.test(after)||/^ASSETS\.fetch\(new Request\(u\.origin\+u\.pathname\)\)/.test(after)&&before.includes('/^\\/assets\\/'),`${file}: an unknown request to the folder: ${after}`);
  }
 }
 assert.ok(places>=4);assert.deepEqual([...asked].sort(),['catalog.json','collections.json','retired-catalog.json']);
 for(const name of [...asked,'case-heroes.js','logo-mark.png','.assetsignore'])assert.deepEqual(await readFile(path.join(to,name)),await readFile('public/'+name),name);
 // The atlas is published whole and untouched, under the names its index gives: the index and every file it lists.
 assert.equal(atlasPlaces,1);assert.equal(ATLAS_FOLDER,'overview-atlas');
 const atlas=await files('public/'+ATLAS_FOLDER),index=JSON.parse(await readFile(`public/${ATLAS_FOLDER}/index.json`,'utf8'));
 assert.deepEqual(await files(path.join(to,ATLAS_FOLDER)),atlas);assert.deepEqual(atlas.filter(f=>f!=='.DS_Store'),[...index.files,'index.json'].sort());
 for(const f of atlas)assert.equal(sha(await readFile(path.join(to,ATLAS_FOLDER,f))),sha(await readFile(`public/${ATLAS_FOLDER}/${f}`)),f);
 const pictures=await files('public/assets'),built=await files(path.join(to,'assets'));
 assert.ok(pictures.length>1500);assert.deepEqual(built,pictures.filter(f=>path.basename(f)!=='.DS_Store'));
 for(const f of built)assert.equal((await stat(path.join(to,'assets',f))).size,(await stat('public/assets/'+f)).size,f);
 for(const f of [built[0],built.at(-1),'stickers/peepo-6.webp','stickers/cat-0.png'])assert.deepEqual(await readFile(path.join(to,'assets',f)),await readFile('public/assets/'+f),f);
 // Everything a built page points at on this site is there.
 for(const page of ['index.html','xp.html','privacy.html'])for(const [,address] of (await readFile(path.join(to,page),'utf8')).matchAll(/\s(?:src|href)="(\/[^"/][^"]*|\/)"/g)){
  const file=address.replace(/[?#].*$/,'');
  assert.ok(file==='/'||await there(path.join(to,file))||await there(path.join(to,file+'.html')),`${page}: ${address}`);
 }
});

test('what lies in public/ only for the tests and the catalog scripts is not published',async()=>{
 const {to}=await real();
 // The record of the catalog's review: no page and no server asks for it, so the site does not hand it out.
 assert.deepEqual(NOT_PUBLISHED,['curation-report.json']);
 for(const name of NOT_PUBLISHED){assert.ok(await there('public/'+name),name+' stays among the sources, where the tests read it');assert.ok(!await there(path.join(to,name)),name+' is not in dist');}
 assert.ok(!(await files(to)).some(file=>path.basename(file)==='curation-report.json'));
 // Nothing that is published asks for it: not a page, not a bundle, not the servers.
 for(const file of (await readdir(to)).filter(f=>/\.(html|js|css)$/.test(f)))assert.ok(!(await readFile(path.join(to,file),'utf8')).includes('curation-report'),file);
 for(const file of [...(await readdir('worker')).map(f=>'worker/'+f),...(await readdir('admin')).map(f=>'admin/'+f)].filter(f=>f.endsWith('.js')))assert.ok(!(await readFile(file,'utf8')).includes('curation-report'),file);
 // Everything else at the top of public/ is still there, under its own name or inside a bundle.
 const {removed}=await real(),top=(await readdir('public',{withFileTypes:true})).filter(e=>e.isFile()&&e.name!=='.DS_Store').map(e=>e.name);
 for(const name of top)assert.equal(await there(path.join(to,name)),!NOT_PUBLISHED.includes(name)&&!removed.includes(name),name);
 // A file the servers read can never be left out by mistake: the build stops, and leaves no folder behind.
 assert.ok(!SERVER_FILES.some(name=>NOT_PUBLISHED.includes(name)));
 const bad=path.join(tmp,'left-out');
 await assert.rejects(build({to:bad,notPublished:['catalog.json']}),/catalog\.json is listed as not published, but the site needs it/);assert.ok(!await stat(bad).then(()=>true,()=>false));
 await assert.rejects(build({to:bad,notPublished:['app.js']}),/app\.js is listed as not published/);
});

// Cloudflare's way of reading _headers, as its documentation and its code describe it: a rule is an address where
// "*" stands for anything and ":name" for one piece of a path; every matching rule adds its headers; the same
// header from two rules is joined with a comma.
function readHeaders(text){
 const rules=[];
 for(const line of text.split('\n')){
  if(!line.trim()||line.trim().startsWith('#'))continue;
  if(/^\s/.test(line)){const at=line.indexOf(':');rules.at(-1).headers.push([line.slice(0,at).trim().toLowerCase(),line.slice(at+1).trim()]);}
  else rules.push({where:line.trim(),headers:[]});
 }
 for(const rule of rules)rule.re=new RegExp('^'+rule.where.split('*').map(part=>part.replace(/[-/\\^$+?.()|[\]{}]/g,'\\$&')).join('.*').replace(/:[A-Za-z]\w*/g,'[^/]+')+'$');
 return {rules,of(pathname){const out={};for(const rule of rules)if(rule.re.test(pathname))for(const [name,value] of rule.headers)out[name]=name in out?out[name]+', '+value:value;return out;}};
}

test('_headers: a year for the fingerprinted files, a week for pictures, nothing for pages, catalog files and /api',async()=>{
 const {to,fingerprinted}=await real(),text=await readFile(path.join(to,'_headers'),'utf8'),headers=readHeaders(text);
 assert.equal(CACHE_FOREVER,'public, max-age=31536000, immutable');assert.equal(CACHE_PICTURE,'public, max-age=604800');
 assert.equal(fingerprinted.length,9);
 for(const file of fingerprinted)assert.equal(headers.of('/'+file)['cache-control'],CACHE_FOREVER,file);
 // Pages and the catalog files are asked for every time, as before: no rule gives them a Cache-Control at all.
 for(const address of ['/','/index.html','/xp','/xp.html','/privacy','/privacy.html','/testpay','/testpay.html','/tg','/tg.html','/catalog.json','/collections.json','/retired-catalog.json','/curation-report.json','/case-heroes.js','/favicon.ico','/app.js','/app.css'])
  assert.equal(headers.of(address)['cache-control'],undefined,address);
 // The game's answers are made by the worker and do not pass through this file; still, no rule is aimed at them.
 for(const address of ['/api/state','/api/wall','/api/join','/api/assets/x.png'])assert.equal(headers.of(address)['cache-control'],undefined,address);
 assert.ok(!headers.rules.some(rule=>/api/i.test(rule.where)));
 // The only rules with a "*": the type guard for everything and the pictures' folder.
 assert.deepEqual(headers.rules.filter(rule=>/[*:]/.test(rule.where)).map(rule=>[rule.where,rule.headers]),[['/*',[['x-content-type-options','nosniff']]],['/assets/*',[['cache-control',CACHE_PICTURE]]]]);
 for(const address of ['/assets/stickers/cat-0.png','/assets/cases/v3/cats-1.webp','/logo-mark.png'])assert.equal(headers.of(address)['cache-control'],CACHE_PICTURE,address);
 // Every file that is served: the type guard, and at most one of the two cache times, never two glued together.
 for(const file of await files(to)){
  const got=headers.of('/'+file);
  assert.equal(got['x-content-type-options'],'nosniff',file);
  assert.ok([undefined,CACHE_FOREVER,CACHE_PICTURE].includes(got['cache-control']),file);
  if(/\.(html|json)$/.test(file))assert.equal(got['cache-control'],undefined,file);
  if(/\.(webp|png|jpe?g)$/.test(file))assert.equal(got['cache-control'],CACHE_PICTURE,file);
 }
 // The overview atlas keeps its files' names when their contents change, and only the server reads it: no cache
 // time at all, neither the year nor the week. It is not in the pictures' folder, which would give it the week.
 const atlas=(await files(to)).filter(file=>file.startsWith(ATLAS_FOLDER+path.sep));
 assert.ok(atlas.length>=2);assert.ok(atlas.some(file=>file.endsWith('.bin')));
 for(const file of atlas)assert.deepEqual(headers.of('/'+file.split(path.sep).join('/')),{'x-content-type-options':'nosniff'},file);
 assert.ok(!headers.rules.some(rule=>rule.where.includes(ATLAS_FOLDER)));assert.ok(!(await files(path.join(to,'assets'))).some(file=>file.endsWith('.bin')));
 // Not decided by the owner yet, so not here.
 assert.ok(!/frame|content-security-policy/i.test(text));
 // Cloudflare's limits.
 assert.ok(headers.rules.length<=100);assert.ok(text.split('\n').every(line=>line.length<=2000));
 assert.throws(()=>headersFile(Array.from({length:120},(_,i)=>`f${i}.js`),[]),/100/);
 // The sources carry no _headers: `wrangler dev` and the owner's tools serve public/ as it is, with no long caching.
 assert.ok(!await there('public/_headers'));
});

test('the same sources give the same build',async()=>{
 const first=await real(),second=await build({to:path.join(tmp,'again')});
 assert.deepEqual(second.fingerprinted,first.fingerprinted);assert.deepEqual(second.pages,first.pages);
 const list=await files(first.to);assert.deepEqual(await files(second.to),list);
 for(const file of list.filter(f=>!f.includes(path.sep)))assert.equal(sha(await readFile(path.join(second.to,file))),sha(await readFile(path.join(first.to,file))),file);
});

// A small site of its own, with what the real pages have or are about to get: inline scripts around the module
// script, extra attributes on it, text that only looks like a tag.
const PAGE=`<!doctype html>
<html lang="ru"><head>
<meta charset="utf-8">
<!-- <link rel="stylesheet" href="/ghost.css"> a comment is not a tag -->
<link rel="preload" href="/pic.png" as="image">
<link rel="stylesheet" href="https://fonts.example/font.css">
<link rel="stylesheet" href="/a.css?v=7">
  <link  data-x="1>2" href='b.css' rel="stylesheet" >
<style>.x{background:url(/pic.png)} /* <link rel="stylesheet" href="/ghost.css"> */</style>
<script>window.started=false;var looksLikeATag='<script type="module" src="/ghost.js"><\\/script><link rel="stylesheet" href="/ghost.css">';</script>
</head><body data-view="wall">
<script src="https://other.example/lib.js"></script>
<div id="app"></div><script type="module" data-main="1" src="/main.js?v=24" onerror="window.failed=true" crossorigin></script>
<script>
// Watches the module script and the flag it sets.
var s=document.querySelector('script[data-main]');s.addEventListener('error',function(){document.body.dataset.broken='1';});
setTimeout(function(){if(!window.started)document.body.dataset.slow='1';},8000);
</script>
</body></html>
`;
const SITE={'page.html':PAGE,
 'main.js':"import {a} from './dep.js?v=3';\nimport {b} from './other.js';\ndocument.title=a+b+' Привет, стена';window.started=true;\n",
 'dep.js':"export const a='A';\n",'other.js':"import {a} from './dep.js?v=3';\nexport const b=a+'B';\n",
 'a.css':'.a { color: red; }','b.css':'.b { background: url(pic.png); }\n.c { background: url("/pic.png?v=2"); }\n',
 'pic.png':'not really a picture','assets/p.webp':'nor this','data.json':'{"ok":true}','.DS_Store':'junk'};
let sites=0;
async function site(changes={}){
 const from=path.join(tmp,'site'+(++sites));
 for(const [name,text] of Object.entries({...SITE,...changes})){if(text===null)continue;await mkdir(path.dirname(path.join(from,name)),{recursive:true});await writeFile(path.join(from,name),text);}
 // The small site has no overview atlas, and the build is told so.
 return {from,to:from+'-out',pages:[{page:'page.html',script:'main.js',name:'main'}],serverFiles:['data.json'],atlas:null};
}

test('a page keeps its inline scripts and every attribute: only the addresses of its own script and stylesheets change',async()=>{
 const options=await site(),done=await build(options),[page]=done.pages,html=await readFile(path.join(options.to,'page.html'),'utf8');
 assert.match(page.script,/^main\.[0-9a-f]{10}\.js$/);assert.match(page.style,/^main\.[0-9a-f]{10}\.css$/);
 // Three changes and not a byte more: the script's address, the first stylesheet's address, the second stylesheet's line.
 assert.equal(html,PAGE.replace('/main.js?v=24','/'+page.script).replace('/a.css?v=7','/'+page.style).replace(`  <link  data-x="1>2" href='b.css' rel="stylesheet" >\n`,''));
 for(const kept of ['data-main="1"','onerror="window.failed=true"',' crossorigin>',"document.querySelector('script[data-main]')",'window.started=false',"if(!window.started)document.body.dataset.slow='1'",'https://other.example/lib.js','https://fonts.example/font.css','<link rel="preload" href="/pic.png" as="image">','/ghost.js','<body data-view="wall">'])assert.ok(html.includes(kept),kept);
 const script=await readFile(path.join(options.to,page.script),'utf8'),style=await readFile(path.join(options.to,page.style),'utf8');
 assert.ok(script.includes('Привет, стена'));assert.ok(script.includes('window.started=!0')||script.includes('window.started=true'));assert.ok(!/\bimport\b/.test(script));
 assert.ok(style.indexOf('.a { color: red; }')<style.indexOf('.b { background: url(pic.png); }'));assert.ok(style.indexOf('.a { color: red; }')>=0);
 assert.deepEqual(done.removed,['a.css','b.css','dep.js','main.js','other.js']);
 assert.deepEqual(await files(options.to),['_headers','assets/p.webp','data.json',page.style,page.script,'page.html','pic.png'].sort());
 const headers=readHeaders(await readFile(path.join(options.to,'_headers'),'utf8'));
 assert.equal(headers.of('/'+page.script)['cache-control'],CACHE_FOREVER);assert.equal(headers.of('/pic.png')['cache-control'],CACHE_PICTURE);assert.equal(headers.of('/page')['cache-control'],undefined);
 // The sources are as they were.
 for(const [name,text] of Object.entries(SITE))assert.equal(await readFile(path.join(options.from,name),'utf8'),text,name);
});

test('the build stops, and leaves no folder behind, when a page is not what it expects',async()=>{
 const refuses=async(changes,message,extra={})=>{const options={...await site(changes),...extra};await assert.rejects(build(options),message);assert.ok(!await there(path.join(options.to,'page.html')),'no half-made folder: '+message);};
 // The script tag it has to rewrite is not there, or loads something else, or there are two.
 await refuses({'page.html':PAGE.replace(/<script type="module"[^>]*><\/script>/,'')},/page\.html: expected exactly one <script type="module" src="\/main\.js">, found none/);
 await refuses({'page.html':PAGE.replace('/main.js?v=24','/other.js')},/expected exactly one <script type="module" src="\/main\.js">, found other\.js/);
 await refuses({'page.html':PAGE.replace('</body>','<script type="module" src="/other.js"></script></body>')},/found main\.js, other\.js/);
 await refuses({'page.html':PAGE.replace(' type="module" data-main',' data-main')},/found none/);
 // No stylesheet, or one that does not exist.
 await refuses({'page.html':PAGE.replace('<link rel="stylesheet" href="/a.css?v=7">\n','').replace(/ {2}<link {2}data-x[^\n]*\n/,'')},/no <link rel="stylesheet">/);
 await refuses({'page.html':PAGE.replace('/a.css?v=7','/missing.css')},/the stylesheet missing\.css is not in/);
 // A stylesheet that applies only sometimes, or a checksum on a tag whose file is about to change.
 await refuses({'page.html':PAGE.replace('href="/a.css?v=7"','href="/a.css?v=7" media="print"')},/stylesheet tag of a\.css carries media/);
 await refuses({'page.html':PAGE.replace('<link rel="stylesheet" href="/a.css?v=7">','<link rel="alternate stylesheet" href="/a.css?v=7">')},/a\.css carries (title|rel="alternate")/);
 await refuses({'page.html':PAGE.replace(' data-main="1"',' data-main="1" integrity="sha384-abc"')},/script tag of main\.js carries integrity/);
 // An old address written where the build does not rewrite: inside an inline script, or on a page it was not told about.
 await refuses({'page.html':PAGE.replace("window.started=false;","window.started=false;var again='/main.js';")},/page\.html still mentions main\.js/);
 await refuses({'second.html':'<link rel="stylesheet" href="/a.css">'},/second\.html still mentions a\.css/);
 await refuses({'loose.js':"import './dep.js';"},/loose\.js still mentions dep\.js/);
 // Stylesheets that cannot be glued together safely, or that point at a file the build takes away.
 await refuses({'b.css':'@import "a.css";\n.b{}'},/b\.css: @import/);
 await refuses({'a.css':'.a { color: red;'},/a\.css: the braces do not match/);
 await refuses({'a.css':'.a{} /* never closed'},/a\.css: a comment is not closed/);
 await refuses({'a.css':'.a { background: url(gone.png); }'},/a\.css: url\(gone\.png\)/);
 await refuses({'a.css':'.a { background: url(b.css); }'},/a\.css: url\(b\.css\)/);
 // A module that is not there, a file the server needs that is not there, a picture folder with something else in it.
 await refuses({'dep.js':null},/dep\.js/);
 await refuses({'data.json':null},/data\.json, which the server reads, is not in dist/);
 await refuses({'assets/notes.txt':'x'},/assets\/ holds notes\.txt/);
 // Headers are the build's to write, and the output never lands among the sources.
 await refuses({'_headers':'/*\n  X-Test: 1\n'},/_headers exists/);
 const inside=await site();await assert.rejects(build({...inside,to:path.join(inside.from,'dist')}),/must lie apart/);
 const same=await site();await assert.rejects(build({...same,to:same.from}),/must lie apart/);assert.ok(await there(path.join(same.from,'page.html')));
 // Sources reached through a link: nothing is built and nothing of the sources is removed (it happened once, in a scratch copy).
 const real=await site(),link=real.from+'-link';await symlink(real.from,link);
 await assert.rejects(build({...real,from:link}),/are a link to a folder/);assert.ok(await there(path.join(real.from,'page.html')));assert.ok(!await stat(real.to).then(()=>true,()=>false));
});

test('publishing builds first and takes dist; the local site and the owner\'s tools still serve the sources',async()=>{
 const scripts=JSON.parse(await readFile('package.json','utf8')).scripts,strip=text=>JSON.parse(text.replace(/^\s*\/\/.*$/gm,''));
 // The build, then the migrations, then the code with dist as its folder. A failed build stops the chain before the database is touched.
 assert.equal(scripts.deploy,'node scripts/build.mjs && wrangler d1 migrations apply sticker-wall --remote && node scripts/deploy-worker.mjs');
 assert.equal(scripts.build,'node scripts/build.mjs');
 // With a route in the configuration `wrangler dev` would tell the worker it runs on the domain, and the local preview
 // mode (it asks for localhost) would switch off without a word: both local commands name localhost themselves.
 assert.equal(scripts.dev,'wrangler dev --port 4173 --local-upstream localhost:4173 --upstream-protocol http');
 assert.equal(scripts['dev:dist'],'node scripts/build.mjs && wrangler dev --assets ./dist --port 4185 --local-upstream localhost:4185 --upstream-protocol http');
 assert.ok(!/dist|build/.test(scripts['deploy:admin']));assert.ok(!/dist|build/.test(scripts['admin:dev']));
 // --assets replaces only the folder: the binding and "the worker answers /api first" come from the configuration,
 // which goes on naming public/, so `wrangler dev` and the launch configurations serve the sources as before.
 const main=strip(await readFile('wrangler.jsonc','utf8')),own=strip(await readFile('admin/wrangler.jsonc','utf8'));
 assert.deepEqual(main.assets,{directory:'./public',binding:'ASSETS',run_worker_first:['/api/*','/p/*']});
 assert.equal(own.assets.directory,'../public');
 // With routes in the configuration wrangler switches workers.dev off unless told otherwise.
 assert.ok(main.routes.length);assert.equal(main.workers_dev,true);
 assert.match(await readFile('.gitignore','utf8'),/^dist\/$/m);
});

test('the overview atlas: checked against the catalog before anything is written; a stale one stops the build, a partial one passes only while the overview is off',async()=>{
 // The real one: made from this catalog, whole, and the overview is switched on in the configuration.
 const {atlas}=await real();
 assert.deepEqual({cover:atlas.cover,partial:atlas.partial,on:atlas.on},{cover:'all',partial:false,on:true});
 assert.ok(atlas.stickers>24000&&atlas.stickers+atlas.absent===atlas.of&&atlas.files>=90);
 // A small site with two stickers: the picture of one lies in the folder, the other's on another site. An atlas of
 // the local pictures only says so itself (cover "local"), and the build takes it at its word.
 const picture=await pngOf(Uint8Array.from({length:32*32*4},(_,i)=>[255,0,0,255][i%4]),32,32);
 const stickers=[{id:'a',name:'a',url:'/assets/a.png',rarity:'common',size:92},{id:'r',name:'r',url:'https://pictures.example/r/4x.webp',rarity:'common',size:92}];
 const made=async(changes={})=>{const options={...await site({'catalog.json':JSON.stringify(stickers),'retired-catalog.json':'[]','assets/a.png':picture}),atlas:ATLAS_FOLDER,config:null};await makeAtlas({from:options.from,cover:'local',cache:options.from+'-cache',log(){}});for(const [name,text] of Object.entries(changes))await writeFile(path.join(options.from,name),text);return options;};
 const good=await made(),done=await build(good);
 assert.deepEqual({cover:done.atlas.cover,partial:done.atlas.partial,stickers:done.atlas.stickers,of:done.atlas.of,on:done.atlas.on},{cover:'local',partial:true,stickers:1,of:2,on:false});
 assert.deepEqual((await files(good.to)).filter(f=>f.startsWith(ATLAS_FOLDER)),[`${ATLAS_FOLDER}/000.bin`,`${ATLAS_FOLDER}/index.json`]);
 assert.equal((await stat(path.join(good.to,ATLAS_FOLDER,'000.bin'))).size,12*12*4);
 // The same site with the overview switched on: a wall of grey boxes is not published.
 const config=async vars=>{const file=path.join(tmp,`wrangler-${++sites}.jsonc`);await writeFile(file,` // a comment line, as the real file has them\n{"name":"x",\n "vars":${JSON.stringify(vars)}}\n`);return file;};
 const refuses=async(options,message)=>{await assert.rejects(build(options),message);assert.ok(!await stat(options.to).then(()=>true,()=>false),'no half-made folder: '+message);};
 await refuses({...await made(),config:await config({OVERVIEW:'on'})},/the overview is switched on \(OVERVIEW "on" in wrangler-\d+\.jsonc\), but the atlas covers only 1 of 2 stickers \(cover "local"\)/);
 assert.equal((await build({...await made(),config:await config({OVERVIEW:'off'})})).atlas.on,false);
 assert.equal((await build({...await made(),config:await config({START_BALANCE:'50000'})})).atlas.on,false);
 assert.equal((await build({...await made(),config:path.join(tmp,'no-such-file.jsonc')})).atlas.on,false);
 const broken=path.join(tmp,'broken.jsonc');await writeFile(broken,'{"vars":');await refuses({...await made(),config:broken},/could not be read to see whether the overview is switched on/);
 // The catalog moved on and the atlas was not made again: a size changed, a local sticker added, a picture redrawn.
 const stale=/the overview atlas does not match the catalog it claims to cover[^]*npm run atlas/;
 await refuses(await made({'catalog.json':JSON.stringify(stickers.map(s=>s.id==='a'?{...s,size:124}:s))}),stale);
 await refuses(await made({'catalog.json':JSON.stringify([...stickers,{id:'b',name:'b',url:'/assets/a.png',rarity:'common',size:92}])}),stale);
 await refuses(await made({'assets/a.png':await pngOf(Uint8Array.from({length:32*32*4},(_,i)=>[0,255,0,255][i%4]),32,32)}),stale);
 // A sticker on the other site is not this atlas's to answer for: adding one changes nothing.
 assert.equal((await build(await made({'catalog.json':JSON.stringify([...stickers,{id:'q',name:'q',url:'https://pictures.example/q/4x.webp',rarity:'common',size:92}])}))).atlas.of,3);
 // No atlas at all, a file of it lost, a stray file in its folder.
 const none=await made();await rm(path.join(none.from,ATLAS_FOLDER),{recursive:true});await refuses(none,/overview-atlas\/index\.json is not there/);
 const cut=await made();await writeFile(path.join(cut.from,ATLAS_FOLDER,'000.bin'),'short');await refuses(cut,/000\.bin is 5 bytes/);
 await refuses(await made({[ATLAS_FOLDER+'/notes.txt']:'x'}),/notes\.txt is not a file of the atlas/);
 // The real configuration is the one the real build reads, and a deploy with the overview on would need the whole atlas.
 // On since 12 October 2026, when the owner moved to the paid plan; with it on, the build accepts only an atlas of the whole wall.
 assert.deepEqual(JSON.parse((await readFile('wrangler.jsonc','utf8')).replace(/^\s*\/\/.*$/gm,'')).vars.OVERVIEW,'on');
 assert.equal(JSON.parse(await readFile('package.json','utf8')).scripts.atlas,'node scripts/build-overview-atlas.mjs');
 assert.match(JSON.parse(await readFile('package.json','utf8')).devDependencies.sharp,/^\^?0\.35\./);
 assert.match(await readFile('.gitignore','utf8'),/^\/\.overview-cache\/$/m);
});
