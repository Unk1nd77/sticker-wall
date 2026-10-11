import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {createRetry,RETRY_PAUSES} from '../public/retry.js';

// What a lost connection does to the two pages: every request has a time limit, start-up asks again until it is
// answered, and the wall's «Нет соединения» follows the last answer. Both clients are read as text and their own
// functions are run on stand-ins, as in player-messages.test.mjs.
const app=await readFile('public/app.js','utf8'),xp=await readFile('public/xp.js','utf8');
const pages=[['main',app,'function remember('],['xp',xp,'function learn(']];
const OFFLINE='Нет связи с сервером. Проверь интернет и попробуй ещё раз.',SILENT='Сервер сейчас не отвечает. Попробуй ещё раз чуть позже.';
const settle=()=>new Promise(r=>setImmediate(r));
const aborted=()=>new DOMException('The operation was aborted.','AbortError');

// api() and action() of a page, with a clock that only moves when the test says so and a network the test answers by hand.
function requests(src,to){
 const timers=[],calls=[];let ids=0;
 const fetch=(url,options)=>new Promise((resolve,reject)=>{
  calls.push({url,id:options.body&&JSON.parse(options.body).requestId,signal:options.signal,resolve,reject});
  // As a browser does it: a request that is given up fails with an AbortError, which is not a TypeError.
  options.signal.addEventListener('abort',()=>reject(aborted()));
 });
 const context={fetch,sleep:async()=>{},crypto:{randomUUID:()=>`request-id-${++ids}`},TypeError,Error,Object,AbortController,
  setTimeout:(fn,ms)=>{const t={fn,ms,on:true};timers.push(t);return t;},clearTimeout:t=>{if(t)t.on=false;}};
 runInNewContext(src.slice(src.indexOf('const OFFLINE='),src.indexOf(to))+';this.api=api;this.action=action;',context);
 const outcome=promise=>promise.then(data=>({data}),error=>({error}));
 // The time limit of the request that is waiting runs out.
 const expire=async()=>{const t=timers.filter(t=>t.on).at(-1);t.on=false;t.fn();await settle();};
 const reply=(status,body)=>({ok:status<400,status,json:async()=>JSON.parse(body)});
 return {context,timers,calls,outcome,expire,reply};
}

for(const [name,src,to] of pages){
 test(`${name}: a request that is not answered in time is a lost connection, said in the same plain words`,async()=>{
  const {context,timers,calls,outcome,expire,reply}=requests(src,to);
  // A read waits 10 seconds, anything sent 15.
  let r=outcome(context.api('state'));await settle();
  assert.equal(timers.length,1);assert.equal(timers[0].ms,10000);assert.equal(calls[0].signal.aborted,false);
  await expire();
  assert.equal(calls[0].signal.aborted,true,'The request itself is given up, not just forgotten');
  r=await r;assert.equal(r.error.message,OFFLINE);assert.ok(r.error instanceof TypeError,'The same kind of failure as no network: action() repeats on it');
  r=outcome(context.api('nick',{nick:'Сосед'}));await settle();
  assert.equal(timers.at(-1).ms,15000);
  await expire();assert.equal((await r).error.message,OFFLINE);
  // The limit covers the body too: an answer that started and then stalled is the network again, not «сервер не отвечает».
  r=outcome(context.api('wall?x=1'));await settle();
  calls.at(-1).resolve({ok:true,status:200,json:()=>new Promise((_,reject)=>calls.at(-1).signal.addEventListener('abort',()=>reject(aborted())))});await settle();
  await expire();
  r=await r;assert.equal(r.error.message,OFFLINE);assert.ok(r.error instanceof TypeError);
  // An answer in time stops the clock: nothing is left running, and nothing is given up afterwards.
  r=outcome(context.api('state'));await settle();
  calls.at(-1).resolve(reply(200,'{"balance":7}'));
  assert.equal((await r).data.balance,7);
  assert.ok(timers.every(t=>!t.on),'No time limit outlives its request');assert.equal(calls.at(-1).signal.aborted,false);
  // An answer that is not JSON is still the server's trouble, not the connection's.
  r=outcome(context.api('state'));await settle();
  calls.at(-1).resolve(reply(502,'<html>Bad Gateway</html>'));
  r=await r;assert.equal(r.error.message,SILENT);assert.ok(!(r.error instanceof TypeError));
 });

 test(`${name}: an action that ran out of time is sent once more with the same request id`,async()=>{
  const {context,timers,calls,outcome,expire,reply}=requests(src,to);
  // The first request may have reached the server: the repeat carries the same id, and the server answers an id once.
  let r=outcome(context.action('place',{stickerId:'s',x:1,y:2}));await settle();
  assert.equal(calls.length,1);assert.equal(timers[0].ms,15000);
  await expire();
  assert.equal(calls.length,2,'One repeat');
  assert.ok(calls[0].id&&calls[0].id===calls[1].id,'The repeat carries the same request id');
  assert.deepEqual(calls.map(c=>c.url),['/api/place','/api/place']);
  calls[1].resolve(reply(200,'{"kind":"place","balance":351}'));
  assert.equal((await r).data.balance,351);
  assert.ok(!context.accountStale,'Answered on the repeat: the answer itself says what the account is now');
  // When the repeat runs out of time too, the player is told that nobody knows whether it happened, and nothing is sent a third time.
  r=outcome(context.action('open',{collectionId:'pepe-1'}));await settle();
  await expire();await expire();
  r=await r;assert.equal(r.error.message,'Связь пропала, и неизвестно, выполнилось ли действие. Проверь монеты и стикеры, прежде чем повторять.');assert.ok(r.error instanceof TypeError);
  assert.equal(calls.length,4);assert.equal(calls[2].id,calls[3].id);assert.notEqual(calls[2].id,calls[0].id,'A new action has a new id');
  assert.ok(timers.every(t=>!t.on));
  // Nobody here knows now whether the case was opened: the account is to be read again when the connection is back.
  assert.equal(context.accountStale,true);
  // A refusal is an answer: nothing is in doubt after it.
  context.accountStale=false;
  r=outcome(context.action('open',{collectionId:'pepe-1'}));await settle();
  calls.at(-1).resolve(reply(400,'{"error":"Недостаточно монет"}'));
  assert.equal((await r).error.message,'Недостаточно монет');assert.equal(context.accountStale,false);assert.equal(calls.length,5);
 });
}

// A clock for createRetry: timers are kept, and the test fires them.
function clock(){
 const timers=[];let next=0;
 return {timers,setTimer:(fn,ms)=>{const id=++next;timers.push({id,fn,ms});return id;},clearTimer:id=>{const i=timers.findIndex(t=>t.id===id);if(i>=0)timers.splice(i,1);},
  fire:async()=>{const [t]=timers.splice(0,1);t.fn();await settle();}};
}

test('start-up asks again after 2, 4, 8, 15 seconds and then every 30, one attempt and one timer at a time, and starts once',async()=>{
 assert.deepEqual(RETRY_PAUSES,[2000,4000,8000,15000,30000]);
 const {timers,setTimer,clearTimer,fire}=clock();
 let attempts=0,release=null;const done=[],waits=[],tries=[];
 const retry=createRetry({attempt:()=>{attempts++;return new Promise((resolve,reject)=>{release={resolve,reject};});},done:a=>done.push(a),trying:n=>tries.push(n),waiting:(e,ms)=>waits.push([e.message,ms]),setTimer,clearTimer});
 retry.run();retry.run();retry.run();
 assert.equal(attempts,1,'Two calls that overlap are one attempt');
 for(const pause of [2000,4000,8000,15000,30000,30000,30000]){
  release.reject(Error('lost'));await settle();
  assert.equal(timers.length,1,'One timer');assert.equal(timers[0].ms,pause);assert.deepEqual(waits.at(-1),['lost',pause]);assert.equal(retry.waiting,true);
  const before=attempts;await fire();assert.equal(attempts,before+1);assert.equal(timers.length,0);
 }
 assert.deepEqual(tries,[0,1,2,3,4,5,6,7],'Each attempt is announced with the number of failures before it');
 // «Повторить сейчас» in the middle of a pause: the next attempt starts at once and the pause's timer is gone.
 release.reject(Error('lost'));await settle();
 assert.equal(timers.length,1);
 retry.run();assert.equal(timers.length,0,'No timer left behind to start a second attempt later');
 retry.run();assert.equal(attempts,9,'Pressing again while that attempt runs does nothing');
 // The answer: the game starts with it, exactly once, and nothing runs after that.
 release.resolve('the first two answers');await settle();
 assert.deepEqual(done,['the first two answers']);assert.equal(retry.finished,true);assert.equal(retry.waiting,false);
 retry.run();retry.run();await settle();
 assert.equal(attempts,9);assert.equal(done.length,1);assert.equal(timers.length,0);
});

for(const [name,src] of pages){
 test(`${name}: start-up shows a plain notice with «Повторить сейчас», tries again by itself, and starts the game once without a reload`,async()=>{
  const {timers,setTimer,clearTimer,fire}=clock();
  const nodes={},$=id=>nodes[id]??={hidden:true,disabled:false,textContent:''},listeners={};
  let answers=[],asked=[];const started=[];
  const api=path=>{asked.push(path);const a=answers.shift();return a instanceof Error?Promise.reject(a):Promise.resolve(a);};
  const context={$,api,start:a=>started.push(a),createRetry:o=>createRetry({...o,setTimer,clearTimer}),window:{addEventListener:(type,fn)=>{listeners[type]=fn;}},Promise,TypeError,Error};
  const from=src.indexOf('const startup=createRetry('),end="window.addEventListener('online',()=>startup.run());";
  assert.ok(from>0&&src.indexOf(end,from)>from&&src.indexOf(end,from)-from<900,'The start-up wiring is one short block');
  // As the page does it: the wiring, then the first attempt.
  assert.match(src,/window\.gameStarted=true;\nstartup\.run\(\);/);
  answers=[new TypeError(OFFLINE),{state:1}];
  runInNewContext(src.slice(from,src.indexOf(end,from)+end.length)+';startup.run();this.startup=startup;',context);
  assert.equal($('#startupRetry').disabled,true,'While an attempt runs the button is off');
  await settle();
  assert.deepEqual(asked,['catalog','state'],'The two first requests, together');
  assert.equal($('#startupNotice').hidden,false);assert.equal($('#startupText').textContent,'Нет связи с сервером. Пробую ещё раз…');assert.equal($('#startupRetry').disabled,false);
  assert.equal(timers.length,1);assert.equal(timers[0].ms,2000);
  // By itself, two seconds later: this time the server answers with an error page.
  answers=[{catalog:1},Error(SILENT)];await fire();
  assert.equal(asked.length,4);assert.equal($('#startupText').textContent,'Сервер сейчас не отвечает. Пробую ещё раз…');assert.equal(timers[0].ms,4000);
  // The button, pressed twice; and the browser saying the connection is back, in the same moment.
  answers=[new TypeError(OFFLINE),new TypeError(OFFLINE)];
  $('#startupRetry').onclick();$('#startupRetry').onclick();listeners.online();
  assert.equal(asked.length,6,'One attempt, not three');assert.equal(timers.length,0);
  await settle();
  assert.equal(timers.length,1);assert.equal(timers[0].ms,8000);assert.equal(started.length,0);
  // The answers come: the game gets both and starts.
  answers=[{catalog:1},{state:1}];await fire();
  assert.deepEqual(JSON.parse(JSON.stringify(started)),[[{catalog:1},{state:1}]]);
  assert.equal(timers.length,0);
  $('#startupRetry').onclick();listeners.online();await settle();
  assert.equal(asked.length,8,'Nothing is asked again after the start');assert.equal(started.length,1,'It starts once');
  // The start itself takes the notice away; nothing in it reloads the page.
  assert.match(src,/async function start\(\[cat,state\]\)\{\n? ?\$\('#startupNotice'\)\.hidden=true;/);
  assert.ok(!/location\.reload|location\.href\s*=/.test(src),'The page is never reloaded by the game script');
  // Looking at the tab again is one more reason to try at once.
  assert.match(src,/addEventListener\('visibilitychange',\(\)=>\{if\((!document\.hidden\)\{startup\.run\(\);|document\.hidden\)return;startup\.run\(\);)/);
 });
}

// The old read of the wall, /api/wall: what the main page uses far out while the server offers no pictures, and at
// every zoom while the server has no squares.
test('main: the wall\'s «Нет соединения» appears after a failed read and goes with the next good one; a read that was outrun changes nothing',async()=>{
 const sign={hidden:true,textContent:'Подключение…',style:{}},waiting=[];
 const api=()=>new Promise((resolve,reject)=>waiting.push({resolve,reject}));
 let stateReads=0;
 const context={$:()=>sign,api,visibleTiles:()=>({x0:0,y0:0,x1:1,y1:1,span:512}),remember(){},drawSoon(){},showTarget(){},revsUnder:()=>0,Math,Date,Promise,
  // As the page's own: a state read that succeeds is the account as the server has it.
  refreshState:()=>{stateReads++;context.stale(false);return Promise.resolve();}};
 runInNewContext('let wallSerial=0,wallGood=0,wallLoading=0,accountStale=false,bakedZoom=1,placements=[],placementsVersion=0,loadedRect=null,serverOffset=0,wallMode="old";'+app.slice(app.indexOf('async function loadWall(){'),app.indexOf('function queueWall()'))+';this.loadWall=loadWall;this.state=()=>({wallLoading,placements,wallSerial});this.stale=v=>{accountStale=v;};this.near=()=>{wallMode="near";};',context);
 const good=n=>({placements:[n],stickers:[],serverNow:Date.now()});
 // A read that fails (lost, or out of time: api() says both the same way).
 let a=context.loadWall();assert.equal(context.state().wallLoading,1);
 waiting[0].reject(new TypeError(OFFLINE));await a;
 assert.equal(sign.hidden,false);assert.equal(sign.textContent,'Нет соединения');assert.equal(context.state().wallLoading,0);
 // The next good one takes the sign away.
 a=context.loadWall();waiting[1].resolve(good(1));await a;
 assert.equal(sign.hidden,true);assert.deepEqual(context.state().placements,[1]);
 // A slow read is still waiting when a newer one comes back: the old one failing afterwards is not news.
 const slow=context.loadWall(),fresh=context.loadWall();assert.equal(context.state().wallLoading,2);
 waiting[3].resolve(good(2));await fresh;
 waiting[2].reject(new TypeError(OFFLINE));await slow;
 assert.equal(sign.hidden,true,'No false alarm from a read that was already outrun');assert.equal(context.state().wallLoading,0);
 // The other way round: the newer one fails, then the older one arrives after all. The connection works: the sign
 // goes, and the wall keeps what it shows (the older answer is for a view that may have moved).
 const older=context.loadWall(),newer=context.loadWall();
 waiting[5].reject(new TypeError(OFFLINE));await newer;assert.equal(sign.hidden,false);
 waiting[4].resolve(good(3));await older;
 assert.equal(sign.hidden,true);assert.deepEqual(context.state().placements,[2]);
 // After an action that was lost twice the first good read of the wall also asks for the account, once.
 assert.equal(stateReads,0);
 context.stale(true);
 a=context.loadWall();waiting[6].reject(new TypeError(OFFLINE));await a;assert.equal(stateReads,0,'Not while the connection is still down');
 a=context.loadWall();waiting[7].resolve(good(4));await a;assert.equal(stateReads,1);
 a=context.loadWall();waiting[8].resolve(good(5));await a;assert.equal(stateReads,1);
 assert.match(app,/async function refreshState\(\)\{const seq=asking\(\);try\{acceptAccount\(await api\('state'\),seq\);if\(seq===accountSeq\)accountStale=false;\}finally\{settled\(\);\}\}/);
 // The timer does not start a read on top of one that is still on its way, and nothing shows a toast or a dialog for it.
 assert.match(app,/&&!busy&&!wallLoading\)\{sync\(\);showTarget\(\);\}\},7000\)/);
 assert.ok(!/toast\(/.test(app.slice(app.indexOf('async function loadWall(){'),app.indexOf('function queueWall()'))));
 // An answer that finds the tiles painted another way meanwhile (the wall was brought near, the squares took over)
 // still says the connection works, and is not shown.
 a=context.loadWall();context.near();waiting[9].resolve(good(6));await a;assert.equal(sign.hidden,true);assert.deepEqual(context.state().placements,[5]);
});

// Read by squares, the sign follows the poll: sync() of the main page on a stand-in for wall-data.js.
test('main: read by squares, «Нет соединения» follows the poll; a server without squares is read the old way; far out without pictures the old read is asked only when something under it changed',async()=>{
 const sign={hidden:true,textContent:'Подключение…',style:{}},polls=[],asked=[];let stateReads=0,fresh=false,olds=0,changes=0,empties=0;
 const wall={legacy:false,overview:false,offset:1234,poll:()=>new Promise((resolve,reject)=>polls.push({resolve,reject})),load:(ids,ring)=>{asked.push(['squares',ids,ring]);return wall.loading||Promise.resolve();},see:(ids,once)=>{asked.push([once?'spare':'pictures',ids]);return Promise.resolve();}};
 const context={$:()=>sign,wall,drawSoon(){},setMode(){},viewSquares:()=>({ids:[1,2],ring:[3]}),farView:()=>({ids:[27,28],soft:false}),spareView:()=>[9],stampEmpties(){empties++;},wallChanged(){changes++;},oldFresh:()=>fresh,loadWall:async()=>{olds++;},
  refreshState:()=>{stateReads++;context.stale(false);return Promise.resolve();},Math,Promise};
 runInNewContext('let wallSerial=0,wallGood=0,wallLoading=0,accountStale=false,serverOffset=0,wallMode="near",camera={zoom:1},way="near";const modeAt=()=>way;'
  +app.slice(app.indexOf('function wallHeard(serial){'),app.indexOf('\n',app.indexOf('function wallHeard(serial){')))+app.slice(app.indexOf('async function sync(ask=true){'),app.indexOf('// The old read: every sticker of the view'))
  +';this.sync=sync;this.state=()=>({wallLoading,serverOffset});this.stale=v=>{accountStale=v;};this.way=(to,mode=to)=>{way=to;wallMode=mode;};',context);
 const told=(o={})=>({changed:[],same:false,reset:false,legacy:false,...o});
 // A poll that fails: the sign. Nothing is asked for after it.
 let a=context.sync();assert.equal(context.state().wallLoading,1);
 polls[0].reject(new TypeError(OFFLINE));await a;
 assert.equal(sign.hidden,false);assert.equal(sign.textContent,'Нет соединения');assert.equal(asked.length,0);assert.equal(context.state().wallLoading,0);
 // The next good one takes it away, sets the server's clock, and the squares of the view and its ring are asked for.
 a=context.sync();polls[1].resolve(told({changed:[1]}));await a;
 assert.equal(sign.hidden,true);assert.equal(context.state().serverOffset,1234);assert.deepEqual(asked,[['squares',[1,2],[3]]]);assert.equal(changes,1);assert.equal(empties,1);
 // «Nothing changed» is an answer like any other, and nothing is painted again for it.
 a=context.sync();polls[2].resolve(told({same:true}));await a;assert.equal(sign.hidden,true);assert.equal(changes,1);
 // A slow poll is still waiting when a newer one comes back: the old one failing afterwards is not news.
 const slow=context.sync(),quick=context.sync();polls[4].resolve(told());await quick;polls[3].reject(new TypeError(OFFLINE));await slow;
 assert.equal(sign.hidden,true,'No false alarm from a poll that was already outrun');
 // The poll answers and the squares do not come: that is a lost connection too, until the next poll is answered.
 wall.loading=Promise.reject(new TypeError(OFFLINE));a=context.sync();polls[5].resolve(told());await a;assert.equal(sign.hidden,false);
 wall.loading=null;a=context.sync();polls[6].resolve(told({same:true}));await a;assert.equal(sign.hidden,true);
 // Dragging and zooming ask for what the view lacks without a poll, and say nothing about the connection either way.
 asked.length=0;await context.sync(false);assert.equal(polls.length,7);assert.deepEqual(asked,[['squares',[1,2],[3]]]);
 // After an action that was lost twice the first good poll also asks for the account, once.
 context.stale(true);a=context.sync();polls[7].reject(new TypeError(OFFLINE));await a;assert.equal(stateReads,0,'Not while the connection is still down');
 a=context.sync();polls[8].resolve(told());await a;assert.equal(stateReads,1);
 a=context.sync();polls[9].resolve(told());await a;assert.equal(stateReads,1);
 // With an overview a near view also wants, once, the pictures around it for the small copy of the wall; a far view wants its pictures.
 wall.overview=true;asked.length=0;a=context.sync();polls[10].resolve(told());await a;assert.deepEqual(asked,[['squares',[1,2],[3]],['spare',[9]]]);
 context.way('far');asked.length=0;a=context.sync();polls[11].resolve(told());await a;assert.deepEqual(asked,[['pictures',[27,28]],['spare',[9]]]);
 // Far out with no overview: the old read, but only when a square under it has changed since it was last made.
 wall.overview=false;context.way('old');asked.length=0;
 a=context.sync();polls[12].resolve(told());await a;assert.equal(olds,1);assert.equal(asked.length,0);
 fresh=true;a=context.sync();polls[13].resolve(told());await a;assert.equal(olds,1,'Nothing under the view changed: the poll was all it cost');
 fresh=false;a=context.sync();polls[14].resolve(told({changed:[5]}));await a;assert.equal(olds,2);
 // The wall is on its way far out and its tiles are still the near ones: the old read waits for the tiles (the end of the zoom asks again).
 context.way('old','near');a=context.sync();polls[15].resolve(told());await a;assert.equal(olds,2);
 // A server without squares (404 from the poll, during a deploy or after a rollback): no sign, no clock from the poll, the old read.
 wall.legacy=true;context.way('old');sign.hidden=true;const offset=context.state().serverOffset;wall.offset=999;
 a=context.sync();polls[16].resolve(told({legacy:true}));await a;assert.equal(olds,3);assert.equal(sign.hidden,true);assert.equal(context.state().serverOffset,offset);
});

test('xp: the status bar says «Нет соединения» after a failed read and «Стена онлайн» after the next good one',async()=>{
 const sign={textContent:'Подключение…'},waiting=[];let stateReads=0;
 const api=path=>path==='state'?(stateReads++,Promise.resolve({mine:0})):new Promise((resolve,reject)=>waiting.push({resolve,reject}));
 const context={$:()=>sign,api,learn(){},announce(){},syncProps(){},drawSoon(){},showTip(){},Math,Date,acceptAccount:()=>context.stale(false)};
 runInNewContext('let wallSerial=0,wallGood=0,wallLoading=0,accountStale=false,placements=[],serverOffset=0,spotlight=null,armed=null,hover=null,pointer=null,pin=null,gesture=null,viewWidth=800,viewHeight=600,camera={x:16000,y:16000,zoom:1};'+xp.slice(xp.indexOf('async function loadWall(){'),xp.indexOf('function queueWall()'))+';this.loadWall=loadWall;this.state=()=>({wallLoading,placements});this.stale=v=>{accountStale=v;};',context);
 const good=n=>({placements:[{id:n}],stickers:[],serverNow:Date.now()});
 let a=context.loadWall();waiting[0].reject(new TypeError(OFFLINE));await a;
 assert.equal(sign.textContent,'Нет соединения');assert.equal(context.state().wallLoading,0);
 a=context.loadWall();waiting[1].resolve(good(1));await a;
 assert.equal(sign.textContent,'Стена онлайн');
 const slow=context.loadWall(),fresh=context.loadWall();
 waiting[3].resolve(good(2));await fresh;waiting[2].reject(new TypeError(OFFLINE));await slow;
 assert.equal(sign.textContent,'Стена онлайн','No false alarm from a read that was already outrun');
 const older=context.loadWall(),newer=context.loadWall();
 waiting[5].reject(new TypeError(OFFLINE));await newer;assert.equal(sign.textContent,'Нет соединения');
 waiting[4].resolve(good(3));await older;
 assert.equal(sign.textContent,'Стена онлайн');assert.equal(context.state().placements[0].id,2);assert.equal(context.state().wallLoading,0);
 // After an action that was lost twice the first good read of the wall also asks for the account, once.
 assert.equal(stateReads,0);
 context.stale(true);
 a=context.loadWall();waiting[6].reject(new TypeError(OFFLINE));await a;assert.equal(stateReads,0);
 a=context.loadWall();waiting[7].resolve(good(4));await a;await settle();assert.equal(stateReads,1);
 a=context.loadWall();waiting[8].resolve(good(5));await a;await settle();assert.equal(stateReads,1);
 // A full state is the one answer that counts this player's stickers on the wall: it is the account as the server has it.
 assert.match(xp,/ if\(d\.mine!==undefined\)\{myPlaced=d\.mine\|\|0;accountStale=false;\}/);
 // And after a lost connection the page does not claim that the sticker was kept: it cannot know.
 assert.match(xp,/fail\(failTitle\(e,'Не удалось наклеить'\),e instanceof TypeError\?e\.message:e\.message\+' Стикер не списан\.'\)/);
 // After an answer lost twice no dialog of XP says that the action did not happen: the title turns neutral.
 for(const title of ['Стикеры не получены','Защита не продлена','Кейс не открылся','Не удалось наклеить'])assert.ok(xp.includes("fail(failTitle(e,'"+title+"'),"),title);
 assert.match(xp,/const failTitle=\(e,title\)=>e\?\.message===UNSURE\?'Нет ответа от сервера':title;/);
 assert.match(xp,/&&!busy&&!wallLoading\)loadWall\(\);\},7000\)/);
 assert.ok(!/fail\(|balloon\(/.test(xp.slice(xp.indexOf('async function loadWall(){'),xp.indexOf('function queueWall()'))));
});

test('a lost request leaves nothing switched off: every busy flag and every disabled button comes back',()=>{
 // Pasting: the flag that stops a second paste (and the wall refresh) is cleared whatever the request did.
 for(const src of [app,xp])assert.match(src,/async function place\([pw]\)\{\n if\(busy\|\|!armed\)return;\n busy=true;[\s\S]*?\n finally\{busy=false;drawSoon\(\);\}\n\}/);
 // Main: extending a shield, a report, the charge, a case whose contents did not load, an opening that failed.
 assert.match(app,/finally\{extending=null;targetHtml='';showTarget\(\);/);
 assert.match(app,/\}catch\(error\)\{toast\(error\.message\);\}finally\{button\.disabled=false;\}/);
 assert.match(app,/catch\(e\)\{toast\(e\.message\);await refreshState\(\)\.catch\(\(\)=>\{\}\);\}finally\{chargeBusy=false;renderCharge\(\);\}\};/);
 assert.match(app,/\}catch\(e\)\{if\(seq!==caseSerial\|\|!dialog\.open\)return;spinState='error';\$\('#caseDescription'\)\.textContent=e\.message;\$\('#revealButton'\)\.textContent='Повторить загрузку';\$\('#revealButton'\)\.disabled=false;\}\}/);
 assert.match(app,/if\(spinState==='error'\)return openCase\(currentCase\.id\);/);
 // (After «Открыть ещё» the dialog also drops what is left of the last prize: its button and its lines.)
 assert.match(app,/\}catch\(e\)\{spinState='idle';dialog\.classList\.remove\('spinning'\);\$\('#openAgainButton'\)\.hidden=true;\$\('#winnerReveal'\)\.hidden=true;\$\('#caseDescription'\)\.textContent=e\.message;\$\('#viewCaseContents'\)\.disabled=false;\$\('#dialogClose'\)\.disabled=false;armReveal\(\);/);
 // XP: the charge, an extension, the wizard, the leaders' button, a report.
 assert.match(xp,/\}finally\{chargeBusy=false;renderCharge\(\);\}/);
 assert.match(xp,/\}finally\{propsBusy=false;renderProps\(\);\}/);
 assert.match(xp,/\}catch\(e\)\{\n  wizard='pick';renderWizard\(\);/);
 assert.match(xp,/\}finally\{if\(serial===leadersSerial\)button\.disabled=false;\}/);
 assert.match(xp,/ finally\{button\.disabled=false;\}/);
});
