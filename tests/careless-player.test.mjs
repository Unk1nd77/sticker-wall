import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

// What a careless player can do to the main client: a right click, a double tap, a slow answer after a quick one, a
// second tab, Escape twice, a phone turned mid-spin, a picture that did not load, cookies switched off. The client is
// read as text and its own functions are run on stand-ins, as in player-messages.test.mjs and connection.test.mjs.
const app=await readFile('public/app.js','utf8'),html=await readFile('public/index.html','utf8'),css=await readFile('public/wallfirst.css','utf8');
const piece=(from,to)=>{const a=app.indexOf(from),b=app.indexOf(to,a+1);assert.ok(a>=0&&b>a,`The page still has the code between «${from}» and «${to}»`);return app.slice(a,b);};
const settle=()=>new Promise(r=>setImmediate(r));
const held=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};

// ---- the wall under a mouse and under fingers ----------------------------------------------------------------
// The wall's own listeners, run on a canvas that only keeps them. now: the clock of performance.now(), moved by hand.
function wall(){
 const on={},pasted=[],picked=[];let now=10000;
 const canvas={addEventListener:(type,fn)=>{on[type]=fn;},setPointerCapture(){},classList:{add(){},remove(){}}};
 const context={canvas,window:{addEventListener:(type,fn)=>{on['window '+type]=fn;}},performance:{now:()=>now},Math,Map,
  localPoint:e=>({x:e.clientX,y:e.clientY}),world:(x,y)=>({x,y}),clampCamera(){},queueWall(){},showTarget(){},drawSoon(){},zoomTo(){},disarm(){},
  hitTest:w=>{picked.push(w);return null;},place:w=>pasted.push(w)};
 runInNewContext("let camera={x:0,y:0,zoom:1},pointer=null,hover=null,selected=null,armed=null;"+piece('let gesture=null,touches=new Map(),pinch=null;',"function hitTest(p)")
  +';this.arm=(id,from=null)=>{armed=id;armedAt=performance.now();armedFrom=from;};this.look=()=>JSON.stringify({gesture:gesture&&{moved:gesture.moved},pinch:!!pinch,touches:touches.size,camera});',context);
 context.state=()=>JSON.parse(context.look());
 const event=(o={})=>({pointerId:1,button:0,buttons:1,pointerType:'mouse',clientX:300,clientY:300,prevented:false,preventDefault(){this.prevented=true;},...o});
 const fire=(type,o)=>{const e=event(o);on[type](e);return e;};
 return {on,pasted,picked,fire,context,pass:ms=>{now+=ms;},
  tap:(o={})=>{fire('pointerdown',o);fire('pointerup',{...o,buttons:0});}};
}

test('only the main mouse button, a finger or a pen tip pastes or drags; a right or middle click does nothing',()=>{
 const w=wall();w.context.arm('pepe');w.pass(5000);
 // The right and the middle button: no gesture, no paste, and the wall does not follow the mouse afterwards.
 for(const button of [2,1,3,4]){
  w.fire('pointerdown',{button,buttons:1<<button});
  assert.equal(w.context.state().gesture,null,'button '+button+' starts nothing');
  w.fire('pointermove',{button:-1,buttons:0,clientX:600,clientY:500});
  assert.deepEqual(w.context.state().camera,{x:0,y:0,zoom:1},'The wall stays where it was');
  w.fire('pointerup',{button,buttons:0});
 }
 assert.equal(w.pasted.length,0);
 // The main button, a finger, a pen's tip: one paste each. A pen's side button (2) and its eraser (5) are not a tip.
 w.tap();w.tap({pointerType:'touch'});w.tap({pointerType:'pen'});
 assert.equal(w.pasted.length,3);
 w.tap({pointerType:'pen',button:2});w.tap({pointerType:'pen',button:5});
 assert.equal(w.pasted.length,3);
 // With an empty hand the same tap picks the sticker under it, and a right click picks nothing.
 const empty=wall();empty.tap();assert.equal(empty.picked.length,1);
 empty.tap({button:2});assert.equal(empty.picked.length,1);
});

test('a press whose release never comes ends without a paste: context menu, lost pointer, window out of focus, button let go elsewhere',()=>{
 const ends={
  'a context menu over the wall':w=>w.fire('contextmenu',{pointerType:'mouse'}),
  'a context menu in a browser that does not say what opened it':w=>w.fire('contextmenu',{pointerType:undefined}),
  'the pointer taken away':w=>w.fire('lostpointercapture'),
  'pointercancel':w=>w.fire('pointercancel'),
  'the window out of focus':w=>w.on['window blur'](),
  'the mouse moving with the main button no longer held':w=>w.fire('pointermove',{buttons:0}),
  'the main button let go while another is still down':w=>w.fire('pointermove',{buttons:2}),
 };
 for(const [name,end] of Object.entries(ends)){
  const w=wall();w.context.arm('pepe');w.pass(5000);
  w.fire('pointerdown');assert.ok(w.context.state().gesture,name);
  end(w);
  assert.deepEqual({...w.context.state(),camera:0},{gesture:null,pinch:false,touches:0,camera:0},name+': the gesture is over');
  // Whatever arrives afterwards belongs to nothing: no paste, and the wall does not move with the mouse.
  w.fire('pointermove',{buttons:0,clientX:700,clientY:600});w.fire('pointerup',{buttons:0});
  assert.equal(w.pasted.length,0,name);assert.deepEqual(w.context.state().camera,{x:0,y:0,zoom:1},name);
  // And the next press on purpose works as always.
  w.tap();assert.equal(w.pasted.length,1,name+': nothing is left switched off');
 }
 // The release that follows a normal press reports the lost capture too: that is not an end of anything.
 const w=wall();w.context.arm('pepe');w.pass(5000);
 w.fire('pointerdown');w.fire('pointerup',{buttons:0});w.fire('lostpointercapture');
 assert.equal(w.pasted.length,1);
 // A long press of a finger asks for a context menu as well: no menu, and the press stays a press that pastes on release.
 const finger=wall();finger.context.arm('pepe');finger.pass(5000);
 finger.fire('pointerdown',{pointerType:'touch'});
 assert.equal(finger.fire('contextmenu',{pointerType:'touch'}).prevented,true);
 finger.fire('pointerup',{pointerType:'touch',buttons:0});
 assert.equal(finger.pasted.length,1);
 // Leaving the wall's page ends a gesture as well.
 assert.match(app,/if\(name==='wall'\)\{resize\(\);queueWall\(\);\}else dropGesture\(\);/);
});

test('taking a sticker in hand is never followed by a paste nobody chose: the second tap of a double tap is dropped',()=>{
 const card={x:187,y:406};
 // The double tap the testers made: 60, 120 and 250 ms after the card was pressed, on the same spot.
 for(const gap of [0,60,120,250,499]){
  const w=wall();w.context.arm('pepe',card);w.pass(gap);
  w.tap({pointerType:'touch',clientX:card.x,clientY:card.y});
  assert.equal(w.pasted.length,0,gap+' ms after the card');
 }
 // A burst of taps on the spot: each one within the time of a double tap after the one before it. Nothing is pasted.
 let w=wall();w.context.arm('pepe',card);
 for(let i=0;i<8;i++){w.pass(180);w.tap({pointerType:'touch',clientX:card.x+i,clientY:card.y});}
 assert.equal(w.pasted.length,0);
 // After a pause the tap on the same spot is a tap on purpose: pasted at once, with no second step.
 w.pass(320);w.tap({pointerType:'touch',clientX:card.x,clientY:card.y});
 assert.equal(w.pasted.length,1);
 w.pass(40);w.tap({pointerType:'touch',clientX:card.x,clientY:card.y});
 assert.equal(w.pasted.length,2,'With the sticker in hand the next copies paste as fast as the player taps');
 // Half a second after the card the same spot pastes; a tap on another spot of the wall pastes at once.
 w=wall();w.context.arm('pepe',card);w.pass(500);w.tap({pointerType:'touch',clientX:card.x,clientY:card.y});
 assert.equal(w.pasted.length,1);
 w=wall();w.context.arm('pepe',card);w.pass(150);w.tap({clientX:card.x+200,clientY:card.y-150});
 assert.equal(w.pasted.length,1,'A click on purpose elsewhere is not held back');
 w=wall();w.context.arm('pepe',card);w.pass(150);w.tap({clientX:card.x+30,clientY:card.y+30});
 assert.equal(w.pasted.length,0,'42px from the card is still the same spot');
 // A card pressed from the keyboard has no spot: the half second holds everywhere.
 w=wall();w.context.arm('pepe',null);w.pass(300);w.tap({clientX:900,clientY:100});
 assert.equal(w.pasted.length,0);
 w.pass(400);w.tap({clientX:900,clientY:100});assert.equal(w.pasted.length,1);
 // A finger that was already on the wall when the sticker was taken (two hands) pastes nothing when it lifts.
 w=wall();w.fire('pointerdown',{pointerType:'touch',clientX:50,clientY:50});w.pass(900);w.context.arm('pepe',card);w.pass(900);
 w.fire('pointerup',{pointerType:'touch',buttons:0,clientX:50,clientY:50});
 assert.equal(w.pasted.length,0);
 // Enter on the wall waits the same half second, and a key held down pastes once, not as long as it is held.
 w=wall();w.context.arm('pepe',null);
 w.on.keydown({key:'Enter',repeat:false,preventDefault(){}});assert.equal(w.pasted.length,0);
 w.pass(600);w.on.keydown({key:'Enter',repeat:true,preventDefault(){}});assert.equal(w.pasted.length,0);
 w.on.keydown({key:'Enter',repeat:false,preventDefault(){}});assert.equal(w.pasted.length,1);
 // The page hands the spot of the press to armSticker, and a click made from the keyboard (detail 0) has none.
 assert.match(app,/const arm=e\.target\.closest\('\[data-arm\]'\);if\(arm\)armSticker\(arm\.dataset\.arm,e\.detail\?\{x:e\.clientX,y:e\.clientY\}:null\);/);
 assert.match(app,/function armSticker\(id,from=null\)\{[^\n]*armed=id;armedAt=performance\.now\(\);armedFrom=from;/);
 // No confirmation was added anywhere on the way from a tap to the request.
 assert.ok(!/confirm\(/.test(piece('async function place(p){','function card(s,owned)')));
});

test('a finger may drift 10px and still tap, a mouse 5px; further is a drag; a pinch never pastes',()=>{
 const drift=(pointerType,px)=>{const w=wall();w.context.arm('pepe');w.pass(5000);
  w.fire('pointerdown',{pointerType});w.fire('pointermove',{pointerType,clientX:300+px});w.fire('pointerup',{pointerType,buttons:0,clientX:300+px});
  return {pasted:w.pasted.length,moved:w.context.state().camera.x!==0};};
 assert.deepEqual(drift('touch',8),{pasted:1,moved:false});
 assert.deepEqual(drift('touch',10),{pasted:1,moved:false});
 assert.deepEqual(drift('touch',11),{pasted:0,moved:true});
 assert.deepEqual(drift('pen',9),{pasted:1,moved:false});
 assert.deepEqual(drift('mouse',5),{pasted:1,moved:false});
 assert.deepEqual(drift('mouse',6),{pasted:0,moved:true});
 // Two fingers, lifted one after the other in either order, with a sticker in hand.
 const w=wall();w.context.arm('pepe');w.pass(5000);
 w.fire('pointerdown',{pointerType:'touch',pointerId:1,clientX:100});w.fire('pointerdown',{pointerType:'touch',pointerId:2,clientX:200});
 assert.ok(w.context.state().pinch);
 w.fire('pointerup',{pointerType:'touch',pointerId:2,buttons:0,clientX:200});w.fire('pointerup',{pointerType:'touch',pointerId:1,buttons:0,clientX:100});
 assert.equal(w.pasted.length,0);assert.deepEqual({...w.context.state(),camera:0},{gesture:null,pinch:false,touches:0,camera:0});
});

// ---- the account on the page -----------------------------------------------------------------------------------
// The account code of the page with the rest of the page as stand-ins. Requests to api('state') wait until the test answers.
function account(){
 const nodes={},$=id=>nodes[id]??={hidden:true,disabled:false,textContent:''},reads=[],calls=[];
 const context={$,Date,Promise,TypeError,Error,Map,Object,dialog:{open:false},savePane:{update(){}},
  api:path=>{const h=held();reads.push({path,...h});return h.promise;},
  remember(){},renderNick(){},renderCases(){},renderCharge(){},renderRetention(){},updateStats(){},renderFavorites(){},renderInventory(){},toastHome:()=>calls.push('toastHome'),
  disarm:()=>{calls.push('disarm');context.set('armed',null);},armReveal:()=>calls.push('armReveal')};
 runInNewContext("let balance=0,inventory={},owner='',nick='',armed=null,daily=null,guarantee={},club=false,charge=null,collected={},serverOffset=0,accountStale=false,activeTab='wall',spinState='idle',currentCase=null,collections=[];"
  +piece('let accountSeq=0,accountShown=0,','function renderNick()')
  +";this.asked=asked;this.acceptAccount=acceptAccount;this.refreshState=refreshState;this.refused=refused;this.guestNote=guestNote;this.asking=asking;this.settled=settled;"
  +"this.see=()=>({balance,inventory,owner,guest,cookieless,accountStale,armed});this.set=(k,v)=>{if(k==='armed')armed=v;if(k==='accountStale')accountStale=v;if(k==='spinState')spinState=v;if(k==='currentCase')currentCase=v;if(k==='joinFailed')joinFailed=v;};",context);
 return {context,reads,calls,$,see:()=>JSON.parse(JSON.stringify(context.see()))};
}

test('account answers are shown in the order their requests started: a slow answer does not wipe a newer one off the page',async()=>{
 const a=account(),c=a.context;
 c.acceptAccount({balance:500,inventory:{pepe:1,doge:3},owner:'me'});
 // «Наклеить» starts, its answer is slow; «Забрать заряд» starts after it and is answered first.
 const place=held(),charge=held();
 const placed=c.asked(place.promise),charged=c.asked(charge.promise);
 charge.resolve({balance:500,inventory:{pepe:0,doge:3,free:6}});await charged;
 assert.deepEqual(a.see().inventory,{pepe:0,doge:3,free:6});
 // The late answer of the older request: it knows nothing of the six charged stickers, and changes nothing.
 place.resolve({balance:500,inventory:{pepe:0,doge:3}});await placed;
 assert.deepEqual(a.see().inventory,{pepe:0,doge:3,free:6},'The charged stickers stay on the page');
 // The two were on their way at the same time, and the order of the starts is not always the server's: the account is
 // read once more now that both have ended, and that read is what the page shows.
 await settle();
 assert.equal(a.reads.length,1);assert.equal(a.reads[0].path,'state');
 assert.equal(a.see().accountStale,true,'Until that read comes back the page knows it may be behind');
 a.reads[0].resolve({balance:510,inventory:{doge:3,free:6}});await settle();
 assert.deepEqual(a.see().inventory,{doge:3,free:6});assert.equal(a.see().balance,510);assert.equal(a.see().accountStale,false);
 assert.equal(a.reads.length,1,'One read, not a loop');
 // The other order: the older request is answered first, the newer one second. Both are shown as they come.
 const one=held(),two=held(),first=c.asked(one.promise),second=c.asked(two.promise);
 one.resolve({balance:400,inventory:{doge:2}});await first;assert.equal(a.see().balance,400);
 two.resolve({balance:300,inventory:{doge:1}});await second;assert.equal(a.see().balance,300);
 await settle();assert.equal(a.reads.length,2,'They overlapped: one read after the last of them');
 a.reads[1].resolve({balance:300,inventory:{doge:1}});await settle();
 // Requests one after another, never two at once: nothing is read again, an action costs one request as before.
 for(const balance of [290,280,270]){const h=held(),p=c.asked(h.promise);h.resolve({balance,inventory:{doge:1}});await p;await settle();}
 assert.equal(a.reads.length,2);assert.equal(a.see().balance,270);
 // A refused request among overlapping ones ends like any other; the read follows the last of them.
 const bad=held(),good=held(),p1=c.asked(bad.promise).catch(e=>e.message),p2=c.asked(good.promise);
 bad.reject(Error('Стена только что изменилась. Попробуй ещё раз.'));assert.equal(await p1,'Стена только что изменилась. Попробуй ещё раз.');
 assert.equal(a.reads.length,2,'Not while the other one is still on its way');
 good.resolve({balance:260,inventory:{doge:1}});await p2;await settle();
 assert.equal(a.reads.length,3);
 // That read is lost: the doubt stays, and the wall's next good read asks again (loadWall, tested in connection.test.mjs).
 a.reads[2].reject(new TypeError('Нет связи с сервером. Проверь интернет и попробуй ещё раз.'));await settle();
 assert.equal(a.see().accountStale,true);assert.equal(a.reads.length,3);
 assert.match(app,/if\(accountStale\)refreshState\(\)\.catch\(\(\)=>\{\}\);/);
 // Every action of the page goes through this order, and nothing accepts an account answer past it.
 for(const call of ["asked(action('place',{stickerId:id,x:p.x,y:p.y,rotation}))","asked(action('extend',{placementId:extending}))","asked(action('charge',{}))","asked(action(free?'daily':'open',{collectionId:currentCase.id}))","asked(api('nick',{nick:next}))"])assert.ok(app.includes(call),call);
 // Nothing shows an account answer past this order: besides asked() and the state read, only start-up, sign-in and the
 // «не робот» step call acceptAccount, each with the newest thing known about this browser.
 const calls=[...app.matchAll(/acceptAccount\(([^)]*)\)/g)].map(m=>m[1]).filter(arg=>arg&&arg!=='d,seq=++accountSeq').sort();
 assert.deepEqual(calls,["await api('state'",'d','d','d','d,seq','state']);
 assert.match(app,/changed:async\(d,how\)=>\{if\(d\)acceptAccount\(d\);await refreshState\(\)\.catch\(\(\)=>\{\}\);/);
 assert.ok(!/action\([^\n;]*\);acceptAccount\(/.test(app),'No action shows its answer by itself');
});

test('a state read clears the doubt only when nothing was started after it, and never runs on a timer',async()=>{
 const a=account(),c=a.context;
 c.acceptAccount({balance:500,inventory:{pepe:1},owner:'me'});
 // A read alone: the account is as the server has it.
 c.set('accountStale',true);
 let r=c.refreshState();a.reads[0].resolve({balance:500,inventory:{pepe:1}});await r;
 assert.equal(a.see().accountStale,false);
 // A read, and an action that starts after it and is lost twice (action() sets accountStale): the read coming back
 // says nothing about that action, so the doubt stays.
 r=c.refreshState();
 const lost=held(),action=c.asked(lost.promise).catch(()=>{});
 c.set('accountStale',true);lost.reject(new TypeError('lost twice'));await action;
 a.reads[1].resolve({balance:500,inventory:{pepe:1}});await r;
 assert.equal(a.see().accountStale,true);
 // They overlapped, so one more read follows; when it comes back alone the doubt goes.
 await settle();assert.equal(a.reads.length,3);
 a.reads[2].resolve({balance:500,inventory:{}});await settle();
 assert.equal(a.see().accountStale,false);assert.deepEqual(a.see().inventory,{});
 // An older read that comes back after a newer answer was shown changes nothing.
 const slow=c.refreshState(),quick=held(),act=c.asked(quick.promise);
 quick.resolve({balance:351,inventory:{doge:1}});await act;
 a.reads[3].resolve({balance:500,inventory:{}});await slow;
 assert.equal(a.see().balance,351);
 // The only timer that may read the account is the countdown to the next free case, when it has run out.
 const timers=[...app.matchAll(/setInterval\(([^\n]*?)\},(\d+)\)/g)].filter(m=>/refreshState|api\('state'\)/.test(m[1]));
 assert.equal(timers.length,1);assert.match(timers[0][1],/daily\.nextAt&&now\(\)>=daily\.nextAt\)refreshState\(\)/);assert.equal(timers[0][2],'30000');
});

test('a refusal reads the account again, a lost request does not; coming back to the window reads it once',async()=>{
 const a=account(),c=a.context;
 c.acceptAccount({balance:500,inventory:{pepe:1},owner:'me'});c.set('armed','pepe');
 // Another tab pasted the last copy: here the card still says ×1, and the server refuses.
 c.refused(Error('Этого стикера больше нет в инвентаре'));
 assert.equal(a.reads.length,1);
 a.reads[0].resolve({balance:500,inventory:{pepe:0}});await settle();
 assert.deepEqual(a.see().inventory,{pepe:0});assert.equal(a.see().armed,null,'The sticker that is gone leaves the hand');assert.deepEqual(a.calls,['disarm']);
 // No connection is not a refusal: nothing is asked on top of it (after two losses the wall's next good read asks).
 c.refused(new TypeError('Нет связи с сервером. Проверь интернет и попробуй ещё раз.'));
 assert.equal(a.reads.length,1);
 // Pasting and extending a shield say so after their message; opening a case and the charge read the account as before.
 assert.match(app,/\n \}catch\(e\)\{toast\(e\.message\);refused\(e\);\}\n finally\{busy=false;drawSoon\(\);\}\n\}/);
 assert.match(app,/\}catch\(err\)\{toast\(err\.message\);refused\(err\);\}finally\{extending=null;/);
 assert.match(app,/armReveal\(\);await refreshState\(\)\.catch\(\(\)=>\{\}\);if\(spinState==='idle'&&dialog\.open\)armReveal\(\);\}/);
 // Looking at the window again: the tab was hidden, or another window had the focus. Both signs together are one read.
 let now=50000,walls=0,states=0;const listeners={},doc={hidden:false,addEventListener:(type,fn)=>{listeners[type]=fn;}};
 const context={document:doc,window:{addEventListener:(type,fn)=>{listeners['window '+type]=fn;}},performance:{now:()=>now},startup:{run(){}},loadWall:()=>walls++,refreshState:()=>{states++;return Promise.resolve();}};
 runInNewContext("let owner='me';"+piece('let lookedAt=-1e9;','// Start-up does not give up.')+";this.guest=()=>{owner='';};",context);
 listeners['window focus']();assert.deepEqual([walls,states],[1,1]);
 listeners.visibilitychange();listeners['window focus']();assert.deepEqual([walls,states],[1,1],'A tab switched to gives both signs: one read');
 now+=1500;listeners['window focus']();assert.deepEqual([walls,states],[2,2],'The other window was used meanwhile: read again');
 now+=5000;doc.hidden=true;listeners.visibilitychange();listeners['window focus']();assert.deepEqual([walls,states],[2,2],'Nothing is read for a tab nobody sees');
 doc.hidden=false;listeners.visibilitychange();assert.deepEqual([walls,states],[3,3]);
 // Before the game has started there is no account to read: start-up does its own asking.
 now+=5000;context.guest();listeners['window focus']();assert.deepEqual([walls,states],[3,3]);
});

test('a sticker taken in hand while another is being pasted stays in hand when the first answer comes',()=>{
 // The hand is emptied by the answer only when the sticker it holds is the one that was pasted and has no copies left.
 assert.match(app,/\n  if\(armed===id\)\{if\(!\(inventory\[id\]>0\)\)disarm\(\);else \$\('#armedStats'\)\.textContent=/);
 assert.ok(!/\n  if\(!\(inventory\[id\]>0\)\)disarm\(\);/.test(app));
 // The account itself empties the hand only of a sticker that has no copies.
 const a=account(),c=a.context;
 c.acceptAccount({balance:1,inventory:{first:1,second:2},owner:'me'});c.set('armed','second');
 c.acceptAccount({balance:1,inventory:{first:0,second:2}});
 assert.equal(a.see().armed,'second');assert.deepEqual(a.calls,[]);
 c.acceptAccount({balance:1,inventory:{first:0,second:0}});
 assert.equal(a.see().armed,null);
});

test('the open case dialog follows the account: coins that arrive switch its button on',()=>{
 const a=account(),c=a.context;
 c.acceptAccount({guest:true,owner:'visitor',balance:0,inventory:{}});
 assert.deepEqual(a.calls,[],'No dialog, nothing to redraw');
 c.dialog.open=true;c.set('currentCase',{id:'pepe-1',cost:149});
 c.acceptAccount({owner:'visitor',balance:50000,inventory:{pepe:1}});
 assert.deepEqual(a.calls,['armReveal']);assert.equal(a.see().guest,false);
 // Not while the reel runs or a prize is shown: those states own the button.
 for(const state of ['spinning','won','loading','error']){c.set('spinState',state);c.acceptAccount({balance:1,inventory:{}});}
 assert.deepEqual(a.calls,['armReveal']);
 // The button itself: a guest is told what it waits for, a player sees the price or that coins are short.
 const button={disabled:false,textContent:''};
 const context={$:()=>button,num:String,freeNow:()=>false,guestNote:()=>'Секунду: проверяем, что ты не робот…'};
 runInNewContext("let guest=true,balance=0,currentCase={id:'pepe-1',cost:149};"+piece('function armReveal(){','// Where the reel stands:')+";this.arm=(g,b)=>{guest=g;balance=b;armReveal();};",context);
 context.arm(true,0);assert.deepEqual({...button},{disabled:true,textContent:'Секунду: проверяем, что ты не робот…'});
 context.arm(false,50000);assert.deepEqual({...button},{disabled:false,textContent:'Открыть за 149 ◎'});
 context.arm(false,100);assert.deepEqual({...button},{disabled:true,textContent:'Недостаточно монет'});
 assert.match(app,/if\(spinState==='idle'&&\(guest\|\|!freeNow\(currentCase\)&&balance<currentCase\.cost\)\)return armReveal\(\);/);
});

test('a browser that keeps no cookies is told so once, instead of «Готово!» and then a refusal of every action',async()=>{
 // What the page needs for the «не робот» step, as stand-ins; the server's answers are given by the test.
 function page({cookieEnabled=true,owner='visitor-1'}={}){
  const toasts=[],notice={hidden:true},nodes={'#cookieNotice':notice,'#leadersDialog':{open:false},'#cookieClose':{}},o={toasts,notice,accepted:[],reads:0,joins:0,state:null,told:0};
  const context={$:id=>nodes[id],navigator:{cookieEnabled},num:String,dialog:{open:false},Promise,
   toast:m=>toasts.push(m),asking(){},settled(){},showLeaders(){},armReveal(){},
   api:()=>{o.joins++;return o.joined;},
   joinAsHuman:async(siteKey,join)=>join('token'),
   acceptAccount:d=>{o.accepted.push(d);context.be(d);},
   refreshState:async()=>{o.reads++;if(o.state instanceof Error)throw o.state;context.be(o.state);},
   needCookies:()=>{o.told++;notice.hidden=false;}};
  runInNewContext(`let owner=${JSON.stringify(owner)},guest=true,balance=0,joinFailed=false,spinState='idle',currentCase=null;`+piece('function join(siteKey){',"$('#cookieClose').onclick")
   +";this.join=join;this.be=d=>{owner=d.owner;guest=!!d.guest;if(d.balance!==undefined)balance=d.balance;};this.see=()=>({owner,guest,balance,joinFailed});",context);
  o.context=context;return o;
 }
 // Cookies kept: the answer is for the session the page started as. The account is shown and the player is told.
 let p=page();p.joined=Promise.resolve({owner:'visitor-1',balance:50000});
 p.context.join('site-key');await settle();
 assert.deepEqual(p.toasts,['Готово! На счету 50000 монет и стартовый набор стикеров.']);assert.equal(p.reads,0,'No extra request for a browser that works');assert.equal(p.notice.hidden,true);
 // Cookies not kept: the answer is for one more new session, and the state read after it is a guest again.
 p=page();p.joined=Promise.resolve({owner:'visitor-2',balance:50000});p.state={owner:'visitor-3',guest:true,balance:0};
 p.context.join('site-key');await settle();
 assert.equal(p.reads,1);assert.equal(p.told,1);assert.equal(p.notice.hidden,false);
 assert.deepEqual(p.toasts,[],'No «Готово!» for an account the browser cannot come back to');assert.deepEqual(p.accepted,[]);assert.equal(p.context.see().balance,0);
 // Another session, but the browser does keep cookies (two first requests raced): the read shows the same new account.
 p=page();p.joined=Promise.resolve({owner:'visitor-2',balance:50000});p.state={owner:'visitor-2',balance:50000};
 p.context.join('site-key');await settle();
 assert.equal(p.told,0);assert.deepEqual(p.toasts,['Готово! На счету 50000 монет и стартовый набор стикеров.']);
 // That read lost: nobody knows yet, and the account of the answer is shown as before.
 p=page();p.joined=Promise.resolve({owner:'visitor-2',balance:50000});p.state=new TypeError('lost');
 p.context.join('site-key');await settle();
 assert.equal(p.told,0);assert.equal(p.accepted.length,1);assert.equal(p.toasts.length,1);
 // A browser that says itself that cookies are off: told at once, and no account is made that it could never reach again.
 p=page({cookieEnabled:false});p.joined=Promise.resolve({owner:'x'});
 p.context.join('site-key');await settle();
 assert.equal(p.told,1);assert.equal(p.joins,0);assert.deepEqual(p.toasts,[]);
 // The step failed for good: said as before, and the page remembers it for what it tells a guest.
 p=page();p.joined=Promise.reject(Error('Проверка не пройдена. Обнови страницу и попробуй ещё раз.'));
 p.context.join('site-key');await settle();
 assert.deepEqual(p.toasts,['Проверка не пройдена. Обнови страницу и попробуй ещё раз.']);assert.equal(p.context.see().joinFailed,true);

 // The account code notices the same thing on its own: a guest who is a guest again under another id.
 const a=account(),c=a.context;
 c.acceptAccount({guest:true,owner:'visitor-1',balance:0,inventory:{}});
 assert.equal(a.$('#cookieNotice').hidden,true);
 c.acceptAccount({guest:true,owner:'visitor-1',balance:0,inventory:{}});
 assert.equal(a.see().cookieless,false,'The same guest twice is a browser that keeps its cookie');
 c.acceptAccount({guest:true,owner:'visitor-7',balance:0,inventory:{}});
 assert.equal(a.see().cookieless,true);assert.equal(a.$('#cookieNotice').hidden,false);
 assert.deepEqual(a.calls,['toastHome'],'The notice is put where it can be seen, like any message (an open dialog would hide it)');
 assert.equal(c.guestNote(),'Нужны cookie: разреши их для этого сайта и обнови страницу.');
 // Said once: closing the notice is final for this page, whatever is read later.
 a.$('#cookieNotice').hidden=true;c.acceptAccount({guest:true,owner:'visitor-9',balance:0,inventory:{}});
 assert.equal(a.$('#cookieNotice').hidden,true);
 // A player who signs out becomes a guest once: that is not a browser without cookies.
 const b=account();b.context.acceptAccount({owner:'me',balance:5,inventory:{}});b.context.acceptAccount({guest:true,owner:'visitor-1',balance:0,inventory:{}});
 assert.equal(b.see().cookieless,false);
 // The notice is a plain sentence in the page, with a button to close it.
 assert.match(html,/<div class="net-notice" id="cookieNotice" role="alert" hidden><span>[^<]*cookie[^<]*Разреши cookie для этого сайта и обнови страницу\.<\/span><button id="cookieClose" type="button">Понятно<\/button><\/div>/);
});

test('leaders opened by a guest show one plain line, not a refusal under empty headings',async()=>{
 const nodes={},$=id=>nodes[id]??={innerHTML:'',open:false,showModal(){this.open=true;},classList:{list:new Set(),add(c){this.list.add(c);},remove(c){this.list.delete(c);}}};
 const asked=[];let answer;
 const context={$,showDialog:d=>{if(!d.open)d.showModal();},esc:String,num:String,remember(){},standing:()=>'1 ч',stickers:new Map(),api:(path)=>{asked.push(path);return answer;},guestNote:()=>'Нужны cookie: разреши их для этого сайта и обнови страницу.'};
 runInNewContext("let guest=true,cookieless=false,joinFailed=false;"+piece('async function showLeaders(){',"$('#chargeButton').onclick")+";this.showLeaders=showLeaders;this.be=(g,c)=>{guest=g;cookieless=!!c;};",context);
 await context.showLeaders();
 assert.equal($('#leadersDialog').open,true);assert.deepEqual(asked,[],'Nothing is asked that the server would refuse');
 assert.equal($('#leadersList').innerHTML,'<li class="none">Лидеры появятся через секунду — сразу после проверки «не робот».</li>');
 assert.equal($('#killersList').innerHTML,'');assert.ok($('#leadersDialog').classList.list.has('plain'));
 // The step done: the lists are read and the headings come back.
 context.be(false);answer=Promise.resolve({stickers:[],today:{killers:[{nick:'Сосед',n:3}],pasters:[]},leaders:[]});
 await context.showLeaders();
 assert.deepEqual(asked,['leaders']);assert.ok(!$('#leadersDialog').classList.list.has('plain'));
 assert.match($('#killersList').innerHTML,/Сосед/);assert.match($('#pastersList').innerHTML,/Сегодня ещё никто не клеил\./);
 // A failed read is one plain line as well, with nothing stale left under the headings.
 answer=Promise.reject(Error('Сервер сейчас не отвечает. Попробуй ещё раз чуть позже.'));
 await context.showLeaders();
 assert.equal($('#leadersList').innerHTML,'<li class="none">Сервер сейчас не отвечает. Попробуй ещё раз чуть позже.</li>');assert.equal($('#killersList').innerHTML,'');
 assert.ok($('#leadersDialog').classList.list.has('plain'));
 // A browser without cookies is told that, not «через секунду».
 context.be(true,true);await context.showLeaders();
 assert.match($('#leadersList').innerHTML,/Нужны cookie/);
 assert.match(css,/\.leaders-dialog\.plain \.leaders-title,\.leaders-dialog\.plain \.day\{display:none\}/);
 // When the «не робот» step ends with the dialog open, the lists are read by themselves.
 assert.match(app,/монет и стартовый набор стикеров\.`\);if\(\$\('#leadersDialog'\)\.open\)showLeaders\(\);/);
});

// ---- messages, pictures, the charge, searches ------------------------------------------------------------------
test('a message is put where it can be seen: inside the open dialog, the whole-screen wall, or the page',()=>{
 const element=name=>({name,kids:[],append(node){node.parentNode?.kids.splice(node.parentNode.kids.indexOf(node),1);node.parentNode=this;this.kids.push(node);}});
 const body=element('body'),dialogA=element('rules'),dialogB=element('report'),wallOnScreen=element('wall');
 const toastNode={parentNode:null,textContent:'',classList:{set:new Set(),add(c){this.set.add(c);},remove(c){this.set.delete(c);},toggle(c,on){on?this.set.add(c):this.set.delete(c);}}},cookieNode={parentNode:null};
 body.append(toastNode);body.append(cookieNode);
 let open=[],full=null,timers=0;
 const context={$:id=>id==='#cookieNotice'?cookieNode:toastNode,document:{body,querySelectorAll:()=>open,get fullscreenElement(){return full;}},setTimeout:()=>++timers,clearTimeout(){}};
 runInNewContext('let toastTimer;'+piece('let toastAction=null;','// What the player reads when the request itself failed.')+';this.toast=toast;this.toastHome=toastHome;',context);
 context.toast('Наклеен');assert.equal(toastNode.parentNode,body);assert.equal(toastNode.textContent,'Наклеен');assert.ok(toastNode.classList.set.has('show'));
 // A dialog is open: a toast left in the page would be painted under it.
 open=[dialogB];context.toast('Нет связи с сервером. Проверь интернет и попробуй ещё раз.');
 assert.equal(toastNode.parentNode,dialogB);assert.deepEqual(body.kids,[]);assert.equal(cookieNode.parentNode,dialogB,'The notice about cookies travels with it');
 // The dialog closes with the message still up: it goes back to the page and stays on screen.
 open=[];context.toastHome();assert.equal(toastNode.parentNode,body);assert.ok(toastNode.classList.set.has('show'));
 // The wall on the whole screen: only that element is shown, so the message goes into it. A dialog over it wins.
 full=wallOnScreen;context.toast('Это квартал клуба');assert.equal(toastNode.parentNode,wallOnScreen);
 open=[dialogA,dialogB];context.toastHome();assert.equal(toastNode.parentNode,dialogB,'The dialog opened last');
 open=[];full=null;context.toastHome();assert.equal(toastNode.parentNode,body);
 // The page moves it when a dialog opens or closes and when the whole screen is entered or left.
 assert.match(app,/const carouselDialogObserver=new MutationObserver\(\(\)=>\{featuredAutoplay\.refresh\(\);document\.body\.classList\.toggle\('modal-open',!!document\.querySelector\('dialog\[open\]'\)\);toastHome\(\);\}\);/);
 assert.match(app,/document\.addEventListener\('fullscreenchange',\(\)=>\{renderWholeScreen\(\);toastHome\(\);\}\);/);
 // In those places it stands at the bottom of the screen, whatever the page under it says about the strip.
 assert.match(css,/dialog \.toast,\.wall-viewport:fullscreen \.toast\{bottom:24px!important;/);
 // On the whole screen an empty hand has a plain way back to the strip, and the button says what it does now.
 assert.match(html,/<button id="fullscreenLeave" class="fullscreen-leave" type="button" hidden>Выбрать стикер — выйти из полного экрана<\/button>/);
 assert.match(app,/function renderWholeScreen\(\)\{const on=!!wholeScreen\(\);\$\('#fullscreen'\)\.setAttribute\('aria-label',on\?'Выйти из полного экрана':'На весь экран'\);\$\('#fullscreenLeave'\)\.hidden=!on\|\|!!armed;\}/);
 for(const fn of ['armSticker','disarm'])assert.match(app,new RegExp(`function ${fn}\\([^\\n]*renderWholeScreen\\(\\);`),fn);
});

test('a picture that did not load is asked for again after 4 s, 15 s, a minute, then every two; the wall says so meanwhile',()=>{
 let now=1000;const made=[],sign={hidden:true,textContent:''},listeners={};
 class Picture{constructor(){this.complete=false;this.naturalWidth=0;made.push(this);}set src(url){this.url=url;}arrive(){this.complete=true;this.naturalWidth=128;this.onload();}fail(){this.complete=true;this.onerror();}}
 const context={Image:Picture,images:new Map(),performance:{now:()=>now},imageArrived(){},drawSoon(){},Math,Set,$:()=>sign,window:{addEventListener:(type,fn)=>{listeners[type]=fn;}},
  stickers:new Map([['a',{id:'a',url:'/a.webp'}],['b',{id:'b',url:'/b.webp'}]]),placements:[{stickerId:'a'},{stickerId:'a'},{stickerId:'b'}]};
 runInNewContext(piece('const PICTURE_RETRY=','function drawSoon()')+';this.image=image;this.pictureWatch=pictureWatch;',context);
 const a=context.stickers.get('a'),b=context.stickers.get('b'),asked=()=>made.filter(p=>p.url==='/a.webp').length;
 // Asked for once however often the wall is drawn; while it is on its way the wall says nothing for three seconds.
 context.image(a);context.image(a);context.image(b);assert.equal(made.length,2);
 context.pictureWatch();assert.equal(sign.hidden,true);
 now+=3500;context.pictureWatch();assert.equal(sign.hidden,false);assert.equal(sign.textContent,'Картинки стикеров загружаются…');
 made[1].arrive();made[0].fail();
 context.pictureWatch();assert.equal(sign.textContent,'Не все картинки загрузились. Пробую ещё раз…');assert.equal(sign.hidden,false);
 // The pauses: nothing before each one is over, one request when it is, however many times a second the wall looks.
 for(const pause of [4000,15000,60000,120000,120000]){
  const before=asked();
  now+=pause-100;for(let i=0;i<5;i++){context.pictureWatch();context.image(a);}
  assert.equal(asked(),before,`Not before ${pause} ms are over`);
  now+=100;for(let i=0;i<5;i++){context.pictureWatch();context.image(a);}
  assert.equal(asked(),before+1,`Once after ${pause} ms`);
  assert.equal(sign.hidden,false,'The sign does not blink while the picture is asked for again');
  made.at(-1).fail();
 }
 assert.equal(made.filter(p=>p.url==='/b.webp').length,1,'A picture that arrived is never asked for again');
 // The connection is back: no waiting out the pause.
 listeners.online();context.pictureWatch();assert.equal(asked(),7);
 // It arrives: the sign goes, and the wall draws the picture (a tile with a blank square is painted again).
 made.at(-1).arrive();context.pictureWatch();
 assert.equal(sign.hidden,true);assert.equal(context.image(a).naturalWidth,128);
 assert.match(app,/else\{loaded=false;t\.fillStyle='#f4efff';/);
 assert.match(app,/setInterval\(\(\)=>\{if\(activeTab==='wall'&&!document\.hidden\)\{showTarget\(\);pictureWatch\(\);drawSoon\(\);\}\},1000\);/);
 // Only pictures of stickers on the loaded part of the wall are asked for again.
 context.placements.length=0;made.length=0;context.images.get('b').failed=true;context.images.get('b').retryAt=0;
 context.pictureWatch();assert.equal(made.length,0);
 assert.match(html,/<span class="live-pill" id="picturesState" hidden><\/span>/);
});

test('the charge is asked for once: its button stays off until the answer, whatever the clock redraws',async()=>{
 const button={hidden:false,disabled:false,textContent:'',title:'',classList:{toggle(){}}},toasts=[],sent=[];let renders=0,states=0;
 const context={$:()=>button,Math,String,toast:m=>toasts.push(m),eventLog(){},setInterval(){},now:()=>1000,
  action:(path)=>{const h=held();sent.push({path,...h});return h.promise;},asked:p=>p.then(d=>{context.take(d);return d;}),
  refreshState:()=>{states++;return Promise.resolve();}};
 runInNewContext(piece('let charge=null,chargeBusy=false;','const shieldTimes=')+piece("$('#chargeButton').onclick=async()=>{","$('#headerLeaders').onclick")
  +";this.take=d=>{if(d.charge)charge=d.charge;};this.set=c=>{charge=c;renderCharge();};this.tick=renderCharge;this.press=()=>$('#chargeButton').onclick();",context);
 context.set({ready:6,max:6,every:600000,nextAt:0});
 assert.equal(button.disabled,false);assert.equal(button.textContent,'Забрать заряд: 6 шт.');
 // Pressed: off at once, and the once-a-second redraw does not switch it back on while the request is on its way.
 const first=context.press();
 assert.equal(button.disabled,true);
 for(let i=0;i<3;i++)context.tick();
 assert.equal(button.disabled,true,'The clock redraws the text, not the state');
 // A second tap gets through no button and sends nothing.
 await context.press();assert.equal(sent.length,1);
 sent[0].resolve({stickers:[1,2,3,4,5,6],charge:{ready:0,max:6,every:600000,nextAt:601000}});await first;
 assert.deepEqual(toasts,['Заряд: +6 шт. в инвентаре.'],'The success message is not replaced by a refusal of a second request');
 assert.equal(button.disabled,true,'Nothing to take now');assert.match(button.textContent,/^Бесплатный стикер через 10:00$/);
 // A lost request: the button comes back.
 context.set({ready:2,max:6,every:600000,nextAt:0});
 const second=context.press();sent[1].reject(new TypeError('Нет связи с сервером. Проверь интернет и попробуй ещё раз.'));await second;
 assert.equal(button.disabled,false);assert.equal(toasts.at(-1),'Нет связи с сервером. Проверь интернет и попробуй ещё раз.');
});

test('a search is trimmed and bounded: a space left by a phone keyboard changes nothing, a pasted book breaks nothing',()=>{
 const context={};
 runInNewContext(piece('const SEARCH_MAX=100,query=',"$('#headerSearchForm').onsubmit")+';this.query=query;this.max=SEARCH_MAX;',context);
 const said=value=>context.query({value});
 assert.equal(said('pepe '),'pepe');assert.equal(said('  sad   pepe\t the  frog \n'),'sad pepe the frog');assert.equal(said('     '),'');
 assert.equal(said('ж'.repeat(20000)).length,100);assert.equal(said(' '+'a'.repeat(99)+' b'),'a'.repeat(99),'Cut after trimming, and no space left at the cut');
 // The four boxes take no more than that themselves, and every search reads its box through the same function.
 for(const id of ['headerSearch','inventorySearch','caseSearch','catalogSearch'])assert.match(html,new RegExp(`<input id="${id}" type="search" maxlength="100" `),id);
 assert.equal(context.max,100);
 for(const use of ["$('#catalogSearch').value=query($('#headerSearch'));","const q=query($('#inventorySearch')).toLowerCase(),","const q=query($('#caseSearch')).toLowerCase(),","q=catalogAsked=query($('#catalogSearch')),"])assert.ok(app.includes(use),use);
 assert.ok(!/\$\('#(?:catalog|inventory|case|header)Search'\)\.value[,;.)]/.test(app.replace("$('#catalogSearch').value=query($('#headerSearch'));",'').replace("$('#catalogSearch').value='';",'')),'No search reads its box raw');
 // Typing that changes nothing in the search (a space) asks the server nothing.
 assert.match(app,/if\(id==='catalogSearch'&&query\(\$\('#catalogSearch'\)\)===catalogAsked\)return;catalogPage=0;/);
});

// ---- the case dialog ---------------------------------------------------------------------------------------------
test('the case dialog cannot be left while the reel runs, and the reel stops under the marker at any size',()=>{
 // Escape twice (or Back twice) closes a dialog whatever `cancel` said: it is put back at once, and the end of the reel
 // opens it itself if it is closed all the same. «Открыть кейс» during the reel shows the reel instead of doing nothing.
 const listeners={};let shown=0;
 const dialog={open:true,addEventListener:(type,fn)=>{listeners[type]=fn;},showModal(){this.open=true;shown++;},close(){this.open=false;listeners.close();}};
 const closing=app.slice(app.indexOf("dialog.addEventListener('close',"),app.indexOf('\n',app.indexOf("dialog.addEventListener('close',")));
 const context={dialog};
 runInNewContext("let spinState='spinning';"+closing+";this.be=s=>{spinState=s;};",context);
 dialog.close();assert.equal(dialog.open,true,'Closed by the browser, open again before the player sees it gone');assert.equal(shown,1);
 for(const state of ['won','idle','loading','error']){context.be(state);dialog.open=true;dialog.close();assert.equal(dialog.open,false,state+': the player may leave');}
 assert.equal(shown,1);
 assert.match(app,/async function openCase\(id\)\{if\(spinState==='spinning'\)\{if\(!dialog\.open\)dialog\.showModal\(\);return;\}/);
 assert.match(app,/sleep\(duration\+300\)\]\);if\(!dialog\.open\)dialog\.showModal\(\);track\.style\.transform=`translateX\(\$\{reelStops\(\)\.end\}px\)`;spinAnimation\.cancel\(\);spinAnimation=null;spinState='won';/);

 // The reel: thirty stickers in a row, the prize is the 25th. The stop is measured from the page as it is.
 const layout={shell:900,item:154,gap:12,pad:30};
 const children=Array.from({length:30},(_,i)=>({get offsetLeft(){return layout.pad+i*(layout.item+layout.gap);},get offsetWidth(){return layout.item;}}));
 const track={children,style:{transform:''},parentElement:{get clientWidth(){return layout.shell;}}};
 let resized=null;const frames=[];
 class ResizeObserver{constructor(fn){resized=fn;}observe(node){assert.equal(node,track.parentElement);}}
 const reel={dialog:{open:true},$:()=>track,ResizeObserver};
 runInNewContext("let spinState='idle',spinAnimation=null;"+piece('let reelIndex=-1;','async function spinCurrentCase(){')
  +";this.stops=reelStops;this.frames=reelFrames;this.be=(s,i,a)=>{spinState=s;reelIndex=i;spinAnimation=a;};",reel);
 // Under the marker: the centre of the prize is the centre of the box.
 const under=()=>{const end=Number(/translateX\((-?[\d.]+)px\)/.exec(frames.at(-1)?.at(-1).transform||track.style.transform)[1]);return children.findIndex(c=>c.offsetLeft+end<=layout.shell/2&&c.offsetLeft+c.offsetWidth+end>=layout.shell/2);};
 reel.be('spinning',24,{effect:{setKeyframes:f=>frames.push(f)}});
 frames.push(reel.frames(reel.stops()));
 assert.equal(under(),24);assert.equal(frames[0].length,3);assert.equal(frames[0][1].offset,.96);
 // The phone is turned while the reel runs: narrower box, smaller stickers. The running animation gets new stops.
 Object.assign(layout,{shell:356,item:130,gap:12,pad:30});
 const stale=Number(/translateX\((-?[\d.]+)px\)/.exec(frames[0].at(-1).transform)[1]);
 assert.notEqual(children.findIndex(c=>c.offsetLeft+stale<=layout.shell/2&&c.offsetLeft+c.offsetWidth+stale>=layout.shell/2),24,'The stop counted at the start is now another sticker');
 resized();
 assert.equal(frames.length,2);assert.equal(under(),24,'After the turn the marker is on the prize again');
 // Turned back when the reel has stopped: the reel at rest is moved.
 reel.be('won',24,null);Object.assign(layout,{shell:774,item:154});frames.length=0;
 resized();assert.equal(under(),24);assert.match(track.style.transform,/^translateX\(-?[\d.]+px\)$/);
 // A closed dialog has no sizes to measure, and a dialog with no reel yet has nothing to move.
 reel.dialog.open=false;track.style.transform='kept';resized();assert.equal(track.style.transform,'kept');
 reel.dialog.open=true;reel.be('idle',-1,null);resized();assert.equal(track.style.transform,'kept');
 assert.match(app,/reelIndex=-1;\$\('#reelTrack'\)\.style\.transform='translateX\(0\)';\$\('#reelTrack'\)\.innerHTML='';/);
 assert.match(app,/spinAnimation=track\.animate\(reelFrames\(reelStops\(\)\),\{duration,easing:'cubic-bezier\(\.10,\.74,\.12,1\)',fill:'forwards'\}\);/);
});

// ---- the page's styles -------------------------------------------------------------------------------------------
test('long names wrap, a dialog keeps its scroll to itself, and a phone on its side gets the wall with everything in reach',()=>{
 // Names without spaces (the catalog has 100-character ones) in the card over the wall and in the complaint dialog.
 assert.match(css,/\.target-info strong,#reportName,\.event-log li\{overflow-wrap:anywhere\}/);
 // A dialog scrolled past its end does not scroll the page, and the page behind an open dialog does not scroll.
 assert.match(css,/\ndialog\{overscroll-behavior:contain\}\nbody\.modal-open\{overflow:hidden\}/);
 // «Нет соединения» is readable: dark red on pale red, not red on mint.
 const luminance=hex=>{const c=hex.slice(1).match(/../g).map(s=>parseInt(s,16)/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722;};
 const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
 const pill=/#connectionState\{background:(#[0-9a-f]{6});border-color:#[0-9a-f]{6};color:(#[0-9a-f]{6})!important\}/.exec(css);
 assert.ok(pill&&contrast(pill[1],pill[2])>=4.5,'the sign «Нет соединения»');
 const pictures=/#picturesState\{background:(#[0-9a-f]{6});border-color:#[0-9a-f]{6};color:(#[0-9a-f]{6})\}/.exec(css);
 assert.ok(pictures&&contrast(pictures[1],pictures[2])>=4.5,'the sign about pictures');
 // The wall-first layout (the wall fills the window, nothing to scroll) is also what a phone on its side gets, at any
 // width from 560px: there the stacked wall was taller than the window, and a finger on the wall scrolls nothing.
 assert.match(css,/@media \(min-width:901px\),\(min-width:560px\) and \(max-height:520px\)\{\n  body\[data-view=wall\]\{overflow:hidden;--strip:132px;--side:306px\}/);
 assert.match(css,/#view-wall\{position:fixed;inset:var\(--head,62px\) 0 0 0;/);
 // The case card is never taller than the room above the strip, and scrolls inside itself when it has more to show.
 assert.match(css,/#view-wall \.sidebar\{[^}]*max-height:calc\(100% - var\(--strip\) - 50px\);/);
 assert.match(css,/#view-wall \.case-carousel-window\{overflow:hidden auto;/);
 // On a low window: a low strip, the map beside the wall buttons, the bar of the sticker in hand beside the map and clear of the card.
 const low=css.slice(css.indexOf('@media (min-width:560px) and (max-height:520px){'));
 for(const rule of ['body[data-view=wall]{--strip:78px}','#view-wall .minimap-wrap{left:62px;bottom:calc(var(--strip) + 22px)}','#view-wall .placement-tools{left:178px;transform:none;bottom:calc(var(--strip) + 22px);max-width:calc(100% - var(--side) - 202px)}','#view-wall .sidebar .activity-panel{display:none}'])assert.ok(low.includes(rule),rule);
 // Below 901px the header is one row there, and the wall starts under it.
 assert.match(css,/@media \(min-width:560px\) and \(max-width:900px\) and \(max-height:520px\)\{\n  body\{--head:50px\}\n  body\[data-view=wall\]\{--side:204px\}\n  \.topbar\{[^}]*height:50px;/);
 // Nothing here draws anything new over the wall for good: the two new pieces are hidden until they have something to say.
 assert.match(html,/id="picturesState" hidden/);assert.match(html,/id="fullscreenLeave"[^>]* hidden>/);
 // The narrowest phones keep all six menu items; a window narrower than 320px does not scroll sideways.
 assert.match(css,/@media\(max-width:359px\)\{\.topbar \.nav\{gap:4px\}\.nav-link\{font-size:10\.5px\}\}\n@media\(max-width:319px\)\{body\{min-width:0\}\.nick-button strong\{max-width:56px\}\.topbar \.balance\{gap:5px;padding:0 6px 0 8px\}\}/);
});
