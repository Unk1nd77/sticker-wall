import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

// The game script may never arrive (the page came, the requests after it were lost). Each page carries a small inline
// script that says so and tries again. This is the contract between that script, the game script and the build step:
//   1. the game's module script element carries the attribute data-game (its file name does not matter);
//   2. the game script sets window.gameStarted=true once it has run;
//   3. the fallback stays inline in the page and stands before the game script.
const html={main:await readFile('public/index.html','utf8'),xp:await readFile('public/xp.html','utf8')};
const game={main:await readFile('public/app.js','utf8'),xp:await readFile('public/xp.js','utf8')};
const fallbackOf=page=>page.match(/<script data-load-fallback>\n([\s\S]*?)\n<\/script>/);
const fallback=fallbackOf(html.main)[1];
const settle=()=>new Promise(r=>setImmediate(r));

test('both pages carry the same inline fallback before a game script marked data-game, and both game scripts raise the flag',()=>{
 for(const [name,page] of Object.entries(html)){
  const found=fallbackOf(page);
  assert.ok(found,name+': the fallback is inline');
  assert.equal(found[1],fallback,name+': one script, the same in both pages');
  const scripts=[...page.matchAll(/<script\b([^>]*)>/g)].map(m=>m[1]);
  assert.equal(scripts.length,2,name+': the fallback and the game script, nothing else');
  assert.match(scripts[0],/^ data-load-fallback$/,name+': no src, no type: it runs with the page itself');
  assert.match(scripts[1],/type="module"/);assert.match(scripts[1],/ data-game(?=[\s>]|$)/,name+': the game script is found by this attribute, not by its file name');
  assert.ok(page.indexOf('<script data-load-fallback>')<page.indexOf(' data-game'),name+': the fallback stands before the game script');
  // The notices (this one, and the game's own at start-up) are styled in the page: no other file may have arrived.
  assert.match(page,/<style>[\s\S]*?\.net-notice\{[\s\S]*?\.net-notice\[hidden\]\{display:none\}[\s\S]*?\.net-notice button\{[\s\S]*?<\/style>/,name);
  assert.match(page,/<div class="net-notice" id="startupNotice" role="status" hidden><span id="startupText">Нет связи с сервером\. Пробую ещё раз…<\/span><button id="startupRetry" type="button">Повторить сейчас<\/button><\/div>/,name);
 }
 // The xp notice sits on the boot screen, which covers the page until the system has started.
 assert.match(html.xp,/<div id="boot" class="boot">[\s\S]*?id="startupNotice"[\s\S]*?<\/div><\/div>\n<div id="login"/);
 for(const [name,src] of Object.entries(game)){
  assert.equal(src.split('window.gameStarted=true;').length,2,name+': the flag is raised in one place');
  assert.ok(!/gameStarted\s*=\s*false|delete window\.gameStarted/.test(src),name+': and never taken back');
  // At the end of the script, when everything in it has run, right before the first requests go out.
  assert.match(src,/\nwindow\.gameStarted=true;\nstartup\.run\(\);/,name);
 }
 // Plain script: it must run in a browser that could not even parse the game.
 assert.ok(!/\b(let|const|async|await)\b|=>|`/.test(fallback.replace(/^\s*\/\/.*$/gm,'')),'No syntax newer than the page needs');
 assert.ok(!/import|require\(/.test(fallback.replace(/^\s*\/\/.*$/gm,'')),'No dependencies');
 for(const word of ['data-game','window.gameStarted','Игра не загрузилась: нет связи. Пробую ещё раз…','Повторить'])assert.ok(fallback.includes(word),word);
});

// The fallback on a stand-in page with a clock the test moves. stored: the count of reloads this tab already made.
function page({stored=null,storage=true,probe=()=>'ok',inBoot=false}={}){
 const store=new Map(stored===null?[]:[['sw-load-retries',String(stored)]]),timers=[],listeners={},probes=[],writes=[];
 let now=0,ids=0,reloads=0;
 const el=tag=>({tag,kids:[],attrs:{},setAttribute(k,v){this.attrs[k]=v;},appendChild(k){this.kids.push(k);k.parent=this;},remove(){this.parent.kids=this.parent.kids.filter(k=>k!==this);}});
 const body=el('body'),boot=el('div');
 const fetch=(url,options)=>{probes.push({url,options,at:now});const how=probe(probes.length);
  return typeof how!=='string'?how:how==='ok'?Promise.resolve({ok:true}):how==='refused'?Promise.resolve({ok:false}):how==='lost'?Promise.reject(new TypeError('Failed to fetch')):new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError'))));};
 const window={fetch,AbortController,addEventListener(type,fn,capture){listeners[type]={fn,capture};}};
 const sessionStorage=storage?{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>{store.set(k,String(v));writes.push(String(v));},removeItem:k=>{store.delete(k);}}
  :{getItem(){throw Error('blocked');},setItem(){throw Error('blocked');},removeItem(){throw Error('blocked');}};
 const context={window,fetch,AbortController,sessionStorage,document:{body,createElement:el,getElementById:id=>inBoot&&id==='boot'?boot:null},location:{pathname:'/',search:'',reload(){reloads++;}},
  setTimeout:(fn,ms)=>{timers.push({id:++ids,at:now+ms,fn});return ids;},clearTimeout:id=>{const i=timers.findIndex(t=>t.id===id);if(i>=0)timers.splice(i,1);},
  setInterval:(fn,ms)=>{timers.push({id:++ids,at:now+ms,fn,every:ms});return ids;},clearInterval:id=>{const i=timers.findIndex(t=>t.id===id);if(i>=0)timers.splice(i,1);},Number,String,Math};
 runInNewContext(fallback,context);
 // Time passes: every timer that falls due runs in order, and what it started (a request) gets to finish.
 async function pass(ms){
  const until=now+ms;
  for(;;){const due=timers.filter(t=>t.at<=until).sort((a,b)=>a.at-b.at)[0];if(!due)break;now=due.at;if(due.every)due.at+=due.every;else timers.splice(timers.indexOf(due),1);due.fn();await settle();}
  now=until;
 }
 const host=inBoot?boot:body;
 return {window,store,probes,listeners,pass,host,writes,get reloads(){return reloads;},get notice(){return host.kids[0]||null;},get now(){return now;},
  // The browser reports that an element failed to load.
  failed(target){listeners.error.fn({target});}};
}
const gameScript={tagName:'SCRIPT',type:'module',hasAttribute:name=>name==='data-game'};
const WAITING='Игра не загрузилась: нет связи. Пробую ещё раз…',MANUAL='Игра не загрузилась: нет связи. Проверь интернет и нажми «Повторить».';

test('a game that started in time shows nothing, reloads nothing and clears the count of reloads',async()=>{
 const p=page({stored:1});
 await p.pass(3000);p.window.gameStarted=true;
 await p.pass(120000);
 assert.equal(p.notice,null);assert.equal(p.reloads,0);assert.equal(p.probes.length,0);
 assert.equal(p.store.has('sw-load-retries'),false,'A tab that got the game starts counting from nothing next time');
});

test('a game script that failed to load is said at once; the page is reloaded after a pause, once the server answers',async()=>{
 const p=page();
 assert.equal(p.listeners.error.capture,true,'Loading errors do not bubble: they are caught on the way down');
 await p.pass(1000);
 // Other things that fail to load are not the game.
 p.failed({tagName:'IMG',hasAttribute:()=>false});p.failed({tagName:'SCRIPT',type:'',hasAttribute:()=>false});p.failed(p.window);
 assert.equal(p.notice,null);
 p.failed(gameScript);
 const notice=p.notice;
 assert.equal(notice.className,'net-notice');assert.equal(notice.attrs.role,'alert');
 assert.equal(notice.kids[0].textContent,WAITING);assert.equal(notice.kids[1].tag,'button');assert.equal(notice.kids[1].textContent,'Повторить');
 p.failed(gameScript);assert.equal(p.host.kids.length,1,'One notice');
 await p.pass(4900);assert.equal(p.probes.length,0);assert.equal(p.reloads,0,'Not at once: a pause first');
 await p.pass(200);
 assert.equal(p.probes.length,1);assert.equal(p.probes[0].url,'/');assert.equal(p.probes[0].options.method,'HEAD');assert.equal(p.probes[0].options.cache,'no-store');
 assert.equal(p.reloads,1);assert.equal(p.store.get('sw-load-retries'),'1','The reload is counted for the page that comes next');
 // The button reloads without waiting and without counting.
 const q=page();q.failed(gameScript);q.notice.kids[1].onclick();
 assert.equal(q.reloads,1);assert.equal(q.store.get('sw-load-retries'),'0');
});

test('a game script that hangs is noticed 12 seconds after the page came, also when the module element lost its mark',async()=>{
 const p=page();
 await p.pass(11900);assert.equal(p.notice,null);
 await p.pass(200);assert.equal(p.notice.kids[0].textContent,WAITING);
 await p.pass(5000);assert.equal(p.reloads,1);
 // A build that dropped data-game still gets the error of any module script.
 const q=page();q.failed({tagName:'SCRIPT',type:'module',hasAttribute:()=>false});
 assert.equal(q.notice.kids[0].textContent,WAITING);
});

test('the page never reloads in a loop: twice per tab by itself, with pauses of 5 and 15 seconds, then only by the button',async()=>{
 // Three page loads in a row in one tab, the game script failing at once every time (a file that is gone, say).
 let stored=null;const reloadedAt=[];
 for(let load=0;load<3;load++){
  const p=page({stored});p.failed(gameScript);
  await p.pass(600000);
  if(p.reloads){assert.equal(p.reloads,1);reloadedAt.push(p.probes.at(-1).at);}
  stored=Number(p.store.get('sw-load-retries'));
  if(load===2){
   assert.equal(p.reloads,0,'The third time it waits for the player');assert.equal(p.probes.length,0,'and asks the server nothing');
   assert.equal(p.notice.kids[0].textContent,MANUAL);
   p.notice.kids[1].onclick();assert.equal(p.reloads,1,'«Повторить» still reloads');
  }
 }
 assert.deepEqual(reloadedAt,[5000,15000]);assert.equal(stored,2);
 // Without sessionStorage nothing can be counted, so nothing is reloaded by itself at all.
 const blind=page({storage:false});blind.failed(gameScript);await blind.pass(600000);
 assert.equal(blind.reloads,0);assert.equal(blind.probes.length,0);assert.equal(blind.notice.kids[0].textContent,MANUAL);
});

test('no reload into a dead connection: the server is asked first, and asked again later while it does not answer',async()=>{
 // Lost, then an error page, then a request that hangs (given up after 8 seconds), then an answer.
 const p=page({probe:n=>['lost','refused','hang','ok'][n-1]});
 p.failed(gameScript);
 await p.pass(5000);assert.equal(p.probes.length,1);assert.equal(p.reloads,0);assert.equal(p.notice.kids[0].textContent,WAITING,'The notice stays: the page is still here, not the browser\'s error page');
 await p.pass(15000);assert.equal(p.probes.length,2);assert.equal(p.reloads,0);
 await p.pass(30000);assert.equal(p.probes.length,3);
 await p.pass(8000);assert.equal(p.probes[2].options.signal.aborted,true);assert.equal(p.reloads,0);
 await p.pass(30000);assert.equal(p.probes.length,4);assert.equal(p.reloads,1);
 assert.deepEqual(p.probes.map(x=>x.at),[5000,20000,50000,88000]);
});

test('a slow connection that brings the game after all: the notice goes and nothing is reloaded',async()=>{
 const p=page({stored:1,probe:()=>'hang'});
 await p.pass(12000);assert.ok(p.notice);
 await p.pass(2000);p.window.gameStarted=true;
 await p.pass(600);
 assert.equal(p.notice,null);assert.equal(p.store.has('sw-load-retries'),false);
 await p.pass(600000);
 assert.equal(p.reloads,0);assert.equal(p.probes.length,0);
 // The same when the game starts while the server is being asked: its answer reloads nothing.
 let answer;const q=page({probe:()=>new Promise(resolve=>{answer=resolve;})});
 q.failed(gameScript);await q.pass(5000);assert.equal(q.probes.length,1);
 q.window.gameStarted=true;answer({ok:true});await settle();
 assert.equal(q.reloads,0);assert.equal(q.notice,null);
 await q.pass(600000);assert.equal(q.reloads,0);assert.equal(q.probes.length,1);
});

test('on the xp page the notice is put on the boot screen, which is what the player sees until the system starts',async()=>{
 const p=page({inBoot:true});p.failed(gameScript);
 assert.equal(p.host.kids.length,1);assert.equal(p.notice.id,'loadNotice');
});
