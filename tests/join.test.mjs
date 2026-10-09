import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// The «не робот» step from public/join.js on a stand-in page: just enough of the DOM for its small box, a stand-in for
// Cloudflare's script that arrives (or not) as the test says, and a stand-in for the widget that hands out tokens.
class El{
 constructor(tag){this.tag=tag;this.kids=[];this.style={};this.hidden=false;this.textContent='';this.parent=null;}
 append(...list){for(const k of list){this.kids.push(k);k.parent=this;}}
 remove(){if(this.parent)this.parent.kids=this.parent.kids.filter(k=>k!==this);this.parent=null;}
}
const head=new El('head'),body=new El('body');
// What the next requests for Cloudflare's script do: 'lost', 'hang' or 'load'.
let scriptPlan=[];const scripts=[];
// What the widget does each time it is asked for a token (on render and on every reset): a token, or 'fail'.
let tokenPlan=[];const rendered=[],removed=[];let resets=0;
const hand=()=>queueMicrotask(()=>{const next=tokenPlan.shift();const o=rendered.at(-1);if(next==='fail')o['error-callback']('300030');else if(next)o.callback(next);});
const widgetApi={render(slot,options){rendered.push({...options,slot});hand();return 'widget-'+rendered.length;},reset(){resets++;hand();},remove(id){removed.push(id);}};
head.append=script=>{scripts.push(script);script.parent=head;const plan=scriptPlan.shift()||'load';queueMicrotask(()=>{if(plan==='load'){globalThis.turnstile=widgetApi;script.onload();}else if(plan==='lost')script.onerror();});};
globalThis.window=globalThis;
globalThis.document={createElement:tag=>new El(tag),head,body};
const {joinAsHuman}=await import('../public/join.js');
const settle=()=>new Promise(r=>setTimeout(r,2));
// The box on the page: its text, its «Повторить сейчас» button and the slot for the widget.
const box=()=>{const b=body.kids.at(-1);return b?{text:b.kids[0].textContent,again:b.kids[1],slot:b.kids[2],el:b}:null;};
const outcome=promise=>{const o={};promise.then(account=>{o.account=account;},error=>{o.error=error;});return o;};
// Pauses long enough that only the button ends them, so each one can be looked at.
const held={pauses:[3600000]};
const LOST='Нет связи с сервером. Пробую ещё раз…',CHECKING='Проверяем, что ты не робот…';
const SCRIPT_LOST='Проверка «не робот» не загрузилась: нет связи или мешает блокировщик. Пробую ещё раз…',CHECK_FAILED='Проверка «не робот» не прошла. Пробую ещё раз…';
const fresh=()=>{rendered.length=0;removed.length=0;resets=0;tokenPlan=[];};

test('the check script that does not arrive is said plainly and asked for again, by itself or on «Повторить сейчас»',async()=>{
 scriptPlan=['lost','hang','lost','load'];tokenPlan=['token-1'];
 const sent=[];
 // Short pauses for the first two tries, then one that only the button ends.
 const o=outcome(joinAsHuman('site-key',async token=>{sent.push(token);return {nick:'Сосед',balance:500};},{pauses:[5,5,3600000],scriptLimit:20}));
 await settle();
 assert.equal(scripts.length,1);assert.equal(scripts[0].src,'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit');
 // Lost; 5 ms later asked again; that one hangs and is given up after its limit; 5 ms later the third, lost again.
 await new Promise(r=>setTimeout(r,250));
 assert.equal(scripts.length,3,'Asked for again by itself, and a request that hangs is given up');
 assert.ok(scripts.slice(0,3).every(s=>s.parent===null),'A script that did not arrive is taken off the page');
 assert.equal(box().text,SCRIPT_LOST);assert.equal(box().again.hidden,false);assert.equal(box().again.textContent,'Повторить сейчас');
 assert.equal(o.account,undefined);assert.equal(o.error,undefined,'Nothing is given up');
 // The button: the fourth request goes out at once, the message goes back to the usual one.
 box().again.onclick();
 assert.equal(box().text,CHECKING);assert.equal(box().again.hidden,true);
 await settle();
 assert.equal(scripts.length,4);
 assert.deepEqual(sent,['token-1']);assert.deepEqual(o.account,{nick:'Сосед',balance:500});
 assert.equal(rendered[0].sitekey,'site-key');assert.equal(rendered[0].appearance,'interaction-only');assert.equal(rendered[0].retry,'never','Repeats are paced here, not by the widget');
 assert.deepEqual(removed,['widget-1']);assert.equal(body.kids.length,0,'The box is gone with the account');
});

test('a join request lost on the way is sent again with the same token until it is answered',async()=>{
 fresh();tokenPlan=['token-a'];
 const sent=[];let answers=[new TypeError('lost'),new TypeError('lost'),{nick:'Сосед'}];
 const o=outcome(joinAsHuman('site-key',async token=>{sent.push(token);const a=answers.shift();if(a instanceof Error)throw a;return a;},held));
 await settle();
 assert.equal(scripts.length,4,'The script that arrived is not fetched again');
 assert.deepEqual(sent,['token-a']);assert.equal(box().text,LOST);assert.equal(box().again.hidden,false);
 box().again.onclick();await settle();
 assert.deepEqual(sent,['token-a','token-a'],'The same token: the first request may have created the account already, and the server then answers without checking it again');
 assert.equal(box().text,LOST);assert.equal(o.error,undefined);
 box().again.onclick();await settle();
 assert.deepEqual(sent,['token-a','token-a','token-a']);assert.equal(resets,0);
 assert.deepEqual(o.account,{nick:'Сосед'});assert.equal(body.kids.length,0);assert.deepEqual(removed,['widget-1']);
});

test('the pause between tries grows: 2, 4, 8, 15 seconds, then every 30',async()=>{
 fresh();tokenPlan=['token-a'];
 const real=globalThis.setTimeout,pauses=[];
 // Every timer is recorded and started at once, so the whole row of pauses passes in a moment.
 globalThis.setTimeout=(fn,ms,...rest)=>{if(ms>=1000)pauses.push(ms);return real(fn,ms>=1000?0:ms,...rest);};
 try{
  let lost=7;
  const o=outcome(joinAsHuman('site-key',async()=>{if(lost-->0)throw new TypeError('lost');return {nick:'Сосед'};}));
  await new Promise(r=>real(r,150));
  assert.deepEqual(pauses,[2000,4000,8000,15000,30000,30000,30000]);assert.deepEqual(o.account,{nick:'Сосед'});
 }finally{globalThis.setTimeout=real;}
});

test('the server\'s own refusal ends it with the server\'s words; a refusal of a token sent twice asks for a new token once',async()=>{
 fresh();tokenPlan=['token-a'];
 let sent=[];
 let o=outcome(joinAsHuman('site-key',async token=>{sent.push(token);throw Error('Проверка не пройдена. Обнови страницу и попробуй ещё раз.');},held));
 await settle();
 assert.equal(o.error.message,'Проверка не пройдена. Обнови страницу и попробуй ещё раз.');assert.deepEqual(sent,['token-a'],'Nothing is repeated after a refusal');
 assert.equal(body.kids.length,0);assert.deepEqual(removed,['widget-1']);
 // Lost, then refused on the repeat: the lost request may have spent the token. One new token, and its answer is final.
 fresh();tokenPlan=['token-a','token-b'];sent=[];
 let answers=[new TypeError('lost'),Error('Проверка не пройдена.'),{nick:'Сосед'}];
 o=outcome(joinAsHuman('site-key',async token=>{sent.push(token);const a=answers.shift();if(a instanceof Error)throw a;return a;},held));
 await settle();box().again.onclick();await settle();
 assert.deepEqual(sent,['token-a','token-a','token-b']);assert.equal(resets,1);assert.deepEqual(o.account,{nick:'Сосед'});
 fresh();tokenPlan=['token-a','token-b'];sent=[];
 answers=[new TypeError('lost'),Error('Проверка не пройдена.'),Error('Слишком много запросов.')];
 o=outcome(joinAsHuman('site-key',async token=>{sent.push(token);throw answers.shift();},held));
 await settle();box().again.onclick();await settle();
 assert.deepEqual(sent,['token-a','token-a','token-b']);assert.equal(o.error.message,'Слишком много запросов.');assert.equal(body.kids.length,0);
});

test('a token too old to be sent again is replaced by a new one',async()=>{
 fresh();tokenPlan=['token-old','token-new'];
 const sent=[],answers=[new TypeError('lost'),{nick:'Сосед'}];
 const o=outcome(joinAsHuman('site-key',async token=>{sent.push(token);const a=answers.shift();if(a instanceof Error)throw a;return a;},{...held,tokenLife:0}));
 await settle();box().again.onclick();await settle();
 assert.deepEqual(sent,['token-old','token-new']);assert.equal(resets,1);assert.deepEqual(o.account,{nick:'Сосед'});
});

test('a check that did not go through is tried again, five times at most, and then ends as it always did',async()=>{
 fresh();tokenPlan=['fail','fail','token-a'];
 const sent=[];
 let o=outcome(joinAsHuman('site-key',async token=>{sent.push(token);return {nick:'Сосед'};},held));
 await settle();
 assert.equal(box().text,CHECK_FAILED);assert.equal(box().again.hidden,false);assert.equal(resets,0);
 box().again.onclick();await settle();
 assert.equal(resets,1);assert.equal(box().text,CHECK_FAILED);
 box().again.onclick();await settle();
 assert.equal(resets,2);assert.deepEqual(sent,['token-a']);assert.deepEqual(o.account,{nick:'Сосед'});
 // Six failures in a row: not a connection any more. The same words as before, and the box does not stay on the wall.
 fresh();tokenPlan=['fail','fail','fail','fail','fail','fail'];
 o=outcome(joinAsHuman('site-key',async()=>({nick:'Сосед'}),held));
 for(let i=0;i<5;i++){await settle();assert.equal(o.error,undefined,'try '+i);box().again.onclick();}
 await settle();
 assert.equal(o.error.message,'Проверка не пройдена. Обнови страницу и попробуй ещё раз.');assert.equal(resets,5);assert.equal(body.kids.length,0);assert.deepEqual(removed,['widget-1']);
});

test('the step keeps its place in both clients: same call, same module, and no site key is still said at once',async()=>{
 await assert.rejects(joinAsHuman('',async()=>({})),{message:'Проверка «не робот» не настроена на сервере.'});
 assert.equal(body.kids.length,0);
 const call=/if\(state\.guest\)joinAsHuman\(state\.siteKey,token=>api\('join',\{token\}\)\)\.then\(d=>\{acceptAccount\(d\);/;
 // The main client makes the same call from a function of its own, which also checks that the session stuck (tests/careless-player.test.mjs).
 const calls={'public/app.js':/if\(state\.guest\)join\(state\.siteKey\);\}[\s\S]*?\n joinAsHuman\(siteKey,token=>\{asking\(\);return api\('join',\{token\}\)\.finally\(settled\);\}\)\.then\(async d=>\{/,'public/xp.js':call};
 for(const file of ['public/app.js','public/xp.js']){const src=await readFile(file,'utf8');assert.match(src,/import \{joinAsHuman\} from '\.\/join\.js';/,file);assert.match(src,calls[file],file);}
 // The message of a lost join request is the one start-up shows.
 for(const file of ['public/index.html','public/xp.html'])assert.ok((await readFile(file,'utf8')).includes(LOST),file);
 assert.ok((await readFile('public/join.js','utf8')).includes(`'${LOST}'`));
});
