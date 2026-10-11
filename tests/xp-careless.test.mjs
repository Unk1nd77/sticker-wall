import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {SHIELDED_LIMIT,WORLD_SIZE,corners} from '../public/rules.js';

// What a careless player does to the XP client, and what the page must do about it: the wrong mouse button, a key
// held down, a window dragged off the screen, a second tab, a space after the word in a search field, a browser that
// keeps no storage. The client is read as text and its own functions are run on stand-ins, as in xp-messages.test.mjs.
const xp=await readFile('public/xp.js','utf8'),html=await readFile('public/xp.html','utf8'),css=await readFile('public/xp.css','utf8');
const worker=await readFile('worker/index.js','utf8'),mainHtml=await readFile('public/index.html','utf8'),app=await readFile('public/app.js','utf8');
const between=(from,to)=>{const a=xp.indexOf(from),b=xp.indexOf(to,a+from.length);assert.ok(a>=0&&b>a,'not found in xp.js: '+from+' … '+to);return xp.slice(a,b);};
const settle=()=>new Promise(r=>setImmediate(r));
// Numbers are grouped with a no-break space; the tests read them with a plain one.
const plain=text=>text.replace(/\s/g,' ');

test('xp: a sticker pasted past the limit of protected ones is said to be without protection, and the status line promises protection only when it is certain',()=>{
 const context={SHIELDED_LIMIT};
 runInNewContext(between('const num=','const RARITY_NAME=')+'let myPlaced=0;'+between('let lastBare=','let gesture=null')+';this.note=BARE_NOTE;this.free=(mine,bare,s)=>{myPlaced=mine;lastBare=bare;return freeSpot(s);};',context);
 assert.equal(SHIELDED_LIMIT,30);
 assert.equal(context.note,'Под защитой уже 30 стикеров — этот наклеен без защиты.');
 const epic={shieldHours:24,hp:3000},free=(...a)=>plain(context.free(...a));
 // Fewer stickers on the wall than the limit: the protection cannot fail, whatever the last answer was.
 assert.equal(free(0,false,epic),'Свободно: защита 24 ч, сила 3 000. Уйдёт 1 штука.');
 assert.equal(free(SHIELDED_LIMIT-1,true,epic),'Свободно: защита 24 ч, сила 3 000. Уйдёт 1 штука.');
 // From the limit on the page does not know how many are still protected: the promise carries its condition.
 assert.equal(free(SHIELDED_LIMIT,false,epic),'Свободно: сила 3 000, защита 24 ч — если под защитой меньше 30 твоих стикеров. Уйдёт 1 штука.');
 // After an answer that came back without protection it is not promised.
 assert.equal(free(SHIELDED_LIMIT+1,true,epic),'Свободно: сила 3 000. Защиты не будет, пока под ней 30 твоих стикеров. Уйдёт 1 штука.');
 // The answer decides, as in the main client: a placement whose protection ends at the server's «now» has none.
 assert.match(xp,/ lastBare=d\.placement\.shieldUntil<=d\.serverNow;\n/);
 assert.match(xp,/else if\(lastBare\)balloon\('Наклеен без защиты',BARE_NOTE\);/);
 // A victory has its own balloon, and there is one balloon at a time: the note goes into it, after the reward
 // (what the balloon says of the fights is in fight-messages.test.mjs).
 assert.match(xp,/ if\(d\.kind==='conquer'\)balloon\([^\n]*\+reward\+\(lastBare\?' '\+BARE_NOTE:''\)\);\n   else if\(lastBare\)balloon\('Наклеен без защиты',BARE_NOTE\);/);
 // The number is the game's own, and another account starts without the memory of this one's last answer.
 assert.match(xp,/import \{[^}]*\bSHIELDED_LIMIT\b[^}]*\} from '\.\/rules\.js';/);
 assert.match(xp,/const saveChanged=async\(d,how\)=>\{\n lastBare=false;/);
 assert.match(app,/d\.placement\.shieldUntil<=d\.serverNow/,'The main client reads the same sign');
});

// The wall's pointer handlers on a stand-in canvas. world() is the screen point moved by the camera, at zoom 1.
// scene.under: the sticker under a point of the wall, for the page's hitTest (one and the same, unless a test says).
// scene.fight: the places where the sticker in hand would fight (none, unless a test names them), as the rules would
// judge a paste there, cut down to what the gestures ask of them. said: every line the status bar was given.
// The sticker in hand is 92 points across. pass(ms) moves the clock of performance.now().
function wall(){
 const handlers={},win={},placed=[],opened=[],classes=new Set(),said=[],scene={under:()=>({id:'sticker'}),fight:null,narrow:false,scrolled:0,balloon:{hidden:false}};let clock=10000;
 const canvas={addEventListener:(type,fn)=>{handlers[type]=fn;},setPointerCapture(){},classList:{add:c=>classes.add(c),remove:c=>classes.delete(c)}};
 const context={canvas,Math,addEventListener:(type,fn)=>{(win[type]??=[]).push(fn);},localPoint:e=>({x:e.x,y:e.y}),camera:{x:16000,y:16000,zoom:1},clampCamera(){},queueWall(){},
  $:id=>id==='#balloon'?scene.balloon:{scrollIntoView(){scene.scrolled++;}},num:String,hitTest:w=>scene.under(w),showTip(){},previewStatus:w=>said.push('под пальцем '+w.x+','+w.y),drawSoon(){},openProps:id=>opened.push(id),
  place:w=>{placed.push({x:w.x,y:w.y});context.sent();},performance:{now:()=>clock},proposal:w=>w,outside:w=>!!scene.outside?.(w),barred:w=>!!scene.barred?.(w),now:()=>0,stickers:new Map([['sticker-1',{size:92}]]),
  placementOutcome:p=>{const f=scene.fight?.(p);return f==='shield'?{kind:'shield',target:{}}:f?{kind:'conquer',fights:[{}]}:{kind:'place',fights:[]};},
  status:t=>said.push(t),forecast:w=>`Прогноз для ${w.x},${w.y}.`,narrow:{get matches(){return scene.narrow;}}};
 context.zoomTo=z=>{context.camera.zoom=z;};context.world=(x,y)=>({x:x+context.camera.x,y:y+context.camera.y});
 runInNewContext("let pointer=null,hover=null,armed=null,placements=[];const ARMED_STATUS='Щёлкни по стене, куда клеить.';"+between('let gesture=null,pinch=null;',"canvas.addEventListener('pointerleave'")
  +';this.arm=v=>{armed=v;};this.busy=()=>!!gesture||!!pinch||touches.size>0;'
  // What place() does with an answer that put a sticker on the wall, and with a paste the moment it is sent (fight-messages.test.mjs).
  +'this.justPasted=id=>{fresh={id,until:performance.now()+FRESH_GUARD};};this.guard=FRESH_GUARD;this.sent=()=>{pin=null;};this.pin=()=>pin&&pin.x+","+pin.y;this.unpin=unpin;this.call=PIN_CALL;',context);
 const send=(type,e={})=>handlers[type]({pointerId:1,pointerType:'mouse',button:0,buttons:type==='pointerup'?0:1,x:100,y:100,...e});
 return {context,send,win,placed,opened,classes,said,scene,camera:()=>({...context.camera}),pass:ms=>{clock+=ms;},
  tap:(x,y,o={})=>{send('pointerdown',{x,y,...o});send('pointerup',{x,y,...o});}};
}

test('xp: only the main mouse button, a finger or a pen pastes and drags the wall',()=>{
 const {context,send,placed,opened,classes,camera}=wall();
 // A sticker in hand: a right click and a middle click paste nothing.
 context.arm('sticker-1');
 for(const [button,buttons] of [[2,2],[1,4]]){send('pointerdown',{button,buttons});send('pointerup',{button});}
 assert.equal(placed.length,0);assert.equal(context.busy(),false);
 // The main button does, at the point of the click.
 send('pointerdown');send('pointerup');
 assert.deepEqual(placed,[{x:16100,y:16100}]);
 // A finger and a pen's tip are a main button too.
 for(const pointerType of ['touch','pen']){send('pointerdown',{pointerType,pointerId:7});send('pointerup',{pointerType,pointerId:7});}
 assert.equal(placed.length,3);
 // Nothing in hand: the same buttons open a sticker's sheet, or do not.
 context.arm(null);
 send('pointerdown',{button:2,buttons:2});send('pointerup',{button:2});assert.equal(opened.length,0);
 send('pointerdown');send('pointerup');assert.deepEqual(opened,['sticker']);
 // A right press whose release the context menu took, then the mouse moves with no button held: the wall stays.
 const before=camera();
 send('pointerdown',{button:2,buttons:2});
 for(let i=1;i<=6;i++)send('pointermove',{buttons:0,x:100+i*20,y:100+i*10});
 assert.deepEqual(camera(),before);assert.ok(!classes.has('panning'));assert.equal(context.busy(),false);
 // The main button still drags it, and a drag is not a click.
 send('pointerdown');send('pointermove',{x:150});
 assert.equal(camera().x,before.x-50);assert.ok(classes.has('panning'));
 send('pointerup',{x:150});
 assert.ok(!classes.has('panning'));assert.equal(opened.length,1);assert.equal(placed.length,3);
 // Two buttons at once: the right one pressed during a drag and let go last releases nothing onto the wall.
 context.arm('sticker-1');
 send('pointerdown');send('pointermove',{buttons:3});send('pointermove',{buttons:2});send('pointerup',{button:2});
 assert.equal(placed.length,3);assert.equal(context.busy(),false);
});

test('xp: a press on the sticker just pasted pastes nothing for 0.7 s after its answer; anywhere else, and after that, it pastes at once',()=>{
 // The sticker «new» was pasted a moment ago around 16300,16300 (300,300 on the screen); everything else is older.
 const scene=()=>{const w=wall();w.context.arm('sticker-1');w.scene.under=p=>Math.abs(p.x-16300)<=40&&Math.abs(p.y-16300)<=40?{id:'new'}:{id:'old'};w.context.justPasted('new');return w;};
 assert.equal(wall().context.guard,700);
 // The second click of a double click and the second tap of a double tap, a few points off: the testers' timings
 // (two clicks 0.45 s apart burned both copies), at once, and at the last millisecond of the guard.
 for(const pointerType of ['mouse','touch'])for(const gap of [0,90,200,450,699]){
  const w=scene();w.pass(gap);w.tap(306,296,{pointerType});assert.equal(w.placed.length,0,`${pointerType}, ${gap} ms after the answer`);
 }
 // A paste on purpose somewhere else, 200 ms after: at once, also over an older sticker of the player's own.
 let w=scene();w.pass(200);w.tap(450,300);assert.deepEqual(w.placed,[{x:16450,y:16300}]);
 // A row of quick pastes at different places: every one goes.
 w=scene();for(let i=0;i<6;i++){w.pass(120);w.tap(420+i*90,560);}assert.equal(w.placed.length,6);
 // On the same sticker after the guard: a paste on purpose.
 for(const gap of [700,900,3000]){w=scene();w.pass(gap);w.tap(300,300);assert.equal(w.placed.length,1,gap+' ms after the answer');}
 // A burst of clicks on it pastes nothing, however long; after a pause the press is a press on purpose.
 w=scene();for(let i=0;i<12;i++){w.pass(250);w.tap(300+i,300);}assert.equal(w.placed.length,0);
 w.pass(299);w.tap(300,300);assert.equal(w.placed.length,0);w.pass(300);w.tap(300,300);assert.equal(w.placed.length,1);
 // Nothing in hand: the click opens the sticker's sheet whatever was pasted when.
 w=scene();w.context.arm(null);w.tap(300,300);assert.deepEqual(w.opened,['new']);
 // While a paste is on its way nothing is pasted at all, and its answer starts the guard in the same step.
 assert.match(xp,/async function place\(w\)\{\n if\(busy\|\|!armed\)return;\n busy=true;/);
 assert.match(xp,/if\(d\.placement\)\{placements\.push\(\{ownerClub:club,extensions:0,\.\.\.d\.placement\}\);fresh=\{id:d\.placement\.id,until:performance\.now\(\)\+FRESH_GUARD\};\}/);
});

test('xp: under a finger a paste into a fight takes two taps and the status bar says so; a free place, a mouse and the keyboard paste at once',()=>{
 // Stickers stand around 16300,16300 and 16600,16300 (300,300 and 600,300 on the screen): a paste that touches them fights.
 const fights=p=>Math.abs(p.x-16300)<=60&&Math.abs(p.y-16300)<=60||Math.abs(p.x-16600)<=60&&Math.abs(p.y-16300)<=60;
 const scene=()=>{const w=wall();w.context.arm('sticker-1');w.scene.fight=fights;w.scene.under=()=>null;return w;},finger=(w,x,y)=>w.tap(x,y,{pointerType:'touch',pointerId:7});
 const WAIT='Прогноз для 16310,16290. Коснись стикера ещё раз, чтобы наклеить.';
 assert.equal(wall().context.call,'Коснись стикера ещё раз, чтобы наклеить.');
 // A free place: one tap, one paste, nothing waits.
 let w=scene();finger(w,100,500);assert.deepEqual(w.placed,[{x:16100,y:16500}]);assert.equal(w.context.pin(),null);
 // A fight: the first tap sends nothing and pins the sticker to that place of the wall. The status bar says what the
 // paste will do, in the words of its forecast for that place, and that one more tap makes it.
 w=scene();finger(w,310,290);
 assert.equal(w.placed.length,0);assert.equal(w.context.pin(),'16310,16290');assert.equal(w.said.at(-1),WAIT);
 // The second tap, a few points off: the paste goes out for the pinned place, not for where that finger landed.
 w.pass(600);finger(w,322,301);assert.deepEqual(w.placed,[{x:16310,y:16290}]);assert.equal(w.context.pin(),null,'Sent: nothing waits any more');
 // The second tap of a double tap confirms nothing, nor does a burst; after a pause the tap is a tap on purpose.
 w=scene();finger(w,310,290);for(const gap of [60,150,299,299,299]){w.pass(gap);finger(w,310,290);assert.equal(w.placed.length,0,gap+' ms');assert.equal(w.said.at(-1),WAIT);}
 w.pass(300);finger(w,310,290);assert.deepEqual(w.placed,[{x:16310,y:16290}]);
 // A pen cannot hover either: two taps. A mouse can: its click pastes into a fight at once.
 w=scene();w.tap(310,290,{pointerType:'pen'});assert.equal(w.placed.length,0);assert.equal(w.context.pin(),'16310,16290');
 w=scene();w.tap(310,290);assert.deepEqual(w.placed,[{x:16310,y:16290}]);assert.equal(w.context.pin(),null);
 // A sticker waits and a mouse click pastes elsewhere: the paste is sent, nothing waits.
 w=scene();finger(w,310,290);w.tap(100,500);assert.equal(w.placed.length,1);assert.equal(w.context.pin(),null);
 // No fight: a place the page knows to be protected, the club quarter for a stranger, the grey past the edge. The
 // tap is answered as before (by the server, or by the page's own refusal in place()).
 for(const no of [{fight:()=>'shield'},{fight:fights,barred:()=>true},{fight:fights,outside:()=>true}]){w=scene();Object.assign(w.scene,no);finger(w,310,290);assert.equal(w.placed.length,1);assert.equal(w.context.pin(),null);}
 // A tap anywhere else moves on: on a free place it pastes at once and the wait is over; on another fight it pins there.
 w=scene();finger(w,310,290);w.pass(600);finger(w,100,500);assert.deepEqual(w.placed,[{x:16100,y:16500}]);assert.equal(w.context.pin(),null);
 w=scene();finger(w,310,290);w.pass(600);finger(w,600,300);assert.equal(w.placed.length,0);assert.equal(w.context.pin(),'16600,16300');
 assert.equal(w.said.at(-1),'Прогноз для 16600,16300. Коснись стикера ещё раз, чтобы наклеить.');
 // A finger drags the wall: the pin is a place on the wall and stays. While the finger is down the status bar follows
 // it, as it always did; with the finger up it says again what waits.
 w=scene();finger(w,310,290);w.pass(600);
 w.send('pointerdown',{x:500,y:500,pointerType:'touch',pointerId:7});w.send('pointermove',{x:560,y:540,pointerType:'touch',pointerId:7});
 assert.match(w.said.at(-1),/^под пальцем /);
 w.send('pointerup',{x:560,y:540,pointerType:'touch',pointerId:7});
 assert.equal(w.placed.length,0);assert.equal(w.context.pin(),'16310,16290');assert.equal(w.said.at(-1),WAIT);
 // The sticker is drawn 60 to the right and 40 down now: a tap on it there pastes at the pinned place.
 w.pass(600);finger(w,372,331);assert.deepEqual(w.placed,[{x:16310,y:16290}]);
 // Two fingers zoom the wall: the pin stays, and the bar says it again when they lift.
 w=scene();finger(w,310,290);
 for(const [id,x] of [[5,60],[6,140]])w.send('pointerdown',{pointerType:'touch',pointerId:id,x});
 w.send('pointermove',{pointerType:'touch',pointerId:6,x:180});w.send('pointerup',{pointerType:'touch',pointerId:5,x:60});w.send('pointerup',{pointerType:'touch',pointerId:6,x:180});
 assert.equal(w.placed.length,0);assert.equal(w.context.pin(),'16310,16290');assert.equal(w.said.at(-1),WAIT);
 // Scrolled out of sight: a tap where it used to be on the screen is a tap on another place of the wall. Here that
 // place is free: the sticker is pasted there, on purpose, and never at the pin nobody can see.
 w=scene();finger(w,310,290);w.pass(600);w.context.camera.x+=2000;
 finger(w,310,290);assert.deepEqual(w.placed,[{x:18310,y:16290}]);assert.equal(w.context.pin(),null);
 // A press that ended without a lift (the browser took it): the wait stays, and the bar says it.
 w=scene();finger(w,310,290);w.send('pointerdown',{x:100,y:500,pointerType:'touch',pointerId:7});w.send('pointercancel',{pointerType:'touch',pointerId:7});
 assert.equal(w.context.pin(),'16310,16290');assert.equal(w.said.at(-1),WAIT);
 // The sticker just pasted is guarded first: a tap on it within the guard neither pastes nor pins.
 w=scene();w.scene.under=p=>fights(p)?{id:'new'}:null;w.context.justPasted('new');w.pass(200);finger(w,310,290);
 assert.equal(w.placed.length,0);assert.equal(w.context.pin(),null);
 // On a phone the status bar may lie below the screen: it is brought into sight when a paste starts to wait. Not on a desktop.
 // A balloon left from before goes: it stands just where the bar comes to.
 w=scene();w.scene.narrow=true;finger(w,310,290);assert.equal(w.scene.scrolled,1);assert.equal(w.scene.balloon.hidden,true);
 w=scene();finger(w,310,290);assert.equal(w.scene.scrolled,0);assert.equal(w.scene.balloon.hidden,false);
 assert.match(css,/\n#placementStatus\{scroll-margin:8px 0 calc\(var\(--bar\) \+ 34px\)\}\n/);
 // The wait ended from outside (another window, the page hidden): the bar is back to what it says of a sticker in hand.
 w.context.unpin();assert.equal(w.context.pin(),null);assert.equal(w.said.at(-1),'Щёлкни по стене, куда клеить.');
 // It goes when its paste is sent, when the sticker leaves the hand or another is taken, when another window comes
 // in front of the wall (on a phone, where windows lie one under another, only a dialog) or the wall's own is put
 // away, and when the page is hidden.
 assert.match(xp,/async function place\(w\)\{\n if\(busy\|\|!armed\)return;\n busy=true;pin=null;\n/);
 assert.match(xp,/function disarm\(\)\{armed=null;pin=null;/);
 assert.match(xp,/\n armed=id;enterArmed=enterHeld;\n pin=null;\n/);
 assert.match(xp,/\n if\(id!=='wall'&&\(!narrow\.matches\|\|el\.classList\.contains\('dialog'\)\)\)unpin\(\);\n/);
 for(const fn of ['closeWin','minWin'])assert.match(xp,new RegExp(`function ${fn}\\(id\\)\\{[^\\n]*if\\(id==='wall'\\)unpin\\(\\);placeBalloon\\(\\);\\}`),fn);
 assert.match(xp,/\ndocument\.addEventListener\('visibilitychange',\(\)=>\{if\(document\.hidden\)unpin\(\);\}\);\n/);
 // The wait is drawn on the wall as the sticker in hand is: at the pin, and under the pointer unless a finger is down on the pin itself.
 assert.match(xp,/\n if\(armed&&pin\)inked\(\{x:pin\.x,y:pin\.y\}\);\n if\(armed&&pointer&&!\(gesture&&!gesture\.mouse&&onPin\(world\(pointer\.x,pointer\.y\)\)\)\)inked\(world\(pointer\.x,pointer\.y\)\);\n/);
 // What the bar says of it is said again from the wall as each read brings it. (A turn of the sticker in hand used to
 // say it again too: stickers are not turned any more, and the box of the sticker in hand has one button, the one
 // that puts it down.)
 assert.match(xp,/\n  if\(pin&&!gesture\)pinStatus\(\);\n/);
 assert.match(html,/<span id="armedBox" class="armed" hidden><img id="armedImage" alt=""><b id="armedName"><\/b><small id="armedStats"><\/small><button class="btn" id="cancelDraft" title="Отмена \(Esc\)">✕<\/button><\/span>/);
 assert.match(xp,/\nfunction pinStatus\(\)\{status\(`\$\{forecast\(\{x:pin\.x,y:pin\.y\}\)\} \$\{PIN_CALL\}`\);\}\n/);
});

test('xp: a press that never gets its release leaves nothing stuck on the wall',()=>{
 const lost={
  'a mouse moving with its button up':w=>w.send('pointermove',{buttons:0,x:150}),
  'pointercancel':w=>w.send('pointercancel'),
  'lostpointercapture':w=>w.send('lostpointercapture'),
  'a context menu':w=>w.send('contextmenu'),
  'the window losing focus':w=>{assert.ok(w.win.blur?.length,'a blur listener on the window');for(const fn of w.win.blur)fn({});},
 };
 for(const [name,lose] of Object.entries(lost)){
  const w=wall();w.context.arm('sticker-1');
  w.send('pointerdown');w.send('pointermove',{x:150});
  assert.ok(w.classes.has('panning'),name);
  lose(w);
  assert.ok(!w.classes.has('panning'),name+': the hand cursor is let go');assert.equal(w.context.busy(),false,name);
  const at=w.camera();
  for(let i=1;i<=5;i++)w.send('pointermove',{buttons:0,x:150+i*30});
  assert.deepEqual(w.camera(),at,name+': the wall does not follow a pointer with no button held');
  // The release, should it come after all, pastes nothing.
  w.send('pointerup',{x:300});assert.equal(w.placed.length,0,name);
  // And the next press works as usual.
  w.send('pointerdown',{x:300});w.send('pointerup',{x:300});assert.equal(w.placed.length,1,name);
 }
 // A long press of a finger may bring a context menu event on a phone: the finger is still down and still pastes.
 const w=wall();w.context.arm('sticker-1');
 w.send('pointerdown',{pointerType:'touch',pointerId:5});w.send('contextmenu');w.send('pointerup',{pointerType:'touch',pointerId:5});
 assert.equal(w.placed.length,1);
 // A pinch: two fingers zoom; the one left after the other lifts neither drags, nor pastes, nor opens anything.
 const p=wall(),touch=(type,id,x)=>p.send(type,{pointerType:'touch',pointerId:id,x});
 touch('pointerdown',5,60);touch('pointerdown',6,140);touch('pointermove',5,20);touch('pointermove',6,180);
 assert.equal(p.camera().zoom,2);
 touch('pointerup',5,20);touch('lostpointercapture',5,20);
 const at=p.camera();
 touch('pointermove',6,240);touch('pointerup',6,240);touch('lostpointercapture',6,240);
 assert.deepEqual(p.camera(),at);assert.equal(p.opened.length,0);assert.equal(p.placed.length,0);assert.equal(p.context.busy(),false);
 // One finger whose capture is lost in the middle of a pinch: the other ends the pinch when it lifts.
 touch('pointerdown',5,60);touch('pointerdown',6,140);touch('lostpointercapture',5,60);touch('pointerup',6,140);
 assert.equal(p.context.busy(),false);assert.equal(p.opened.length,0);
 // The windows' title bars take the same care.
 const drag=between('function makeDraggable(el,bar){','function focusWin(id){');
 assert.match(drag,/if\(e\.button!==0\|\|e\.target\.dataset\.act\|\|narrow\.matches\|\|el\.classList\.contains\('max'\)\)return;/);
 assert.match(drag,/if\(e\.pointerType==='mouse'&&!\(e\.buttons&1\)\)return drop\(\);/);
 assert.match(drag,/for\(const type of \['pointerup','pointercancel','lostpointercapture'\]\)bar\.addEventListener\(type,drop\);/);
});

test('xp: a window or a dialog is put where its title bar can be reached',()=>{
 const context={};
 runInNewContext(between('const BAR=','// Every window and dialog stays reachable')+';this.reachable=reachable;this.BAR=BAR;',context);
 const at=(box,desk,whole)=>({...context.reachable(box,desk,whole)});
 // The title bar of xp.css is 29 pixels high.
 assert.equal(context.BAR,29);assert.match(css,/\.titlebar\{[^}]*height:29px/);
 // The tester's case: parked at the bottom right corner of 1280×800, then the browser is 1000×600 (the taskbar takes 36).
 assert.deepEqual(at({left:1170,top:734,width:560,height:460},{width:1000,height:564}),{width:560,left:440,top:535});
 // A window that is inside stays where it is, to the pixel, also when it hangs below the taskbar.
 assert.deepEqual(at({left:130,top:44,width:780,height:560},{width:1280,height:764}),{width:780,left:130,top:44});
 assert.deepEqual(at({left:918,top:440,width:350,height:120},{width:1280,height:524}),{width:350,left:918,top:440});
 // Dragged off the left edge, or wider than the browser now is.
 assert.deepEqual(at({left:-500,top:10,width:560,height:300},{width:1000,height:564}),{width:560,left:0,top:10});
 assert.deepEqual(at({left:300,top:10,width:1400,height:300},{width:1000,height:564}),{width:1000,left:0,top:10});
 // A dialog is kept whole while it fits: its buttons are at its bottom. An error dragged to the corner is seen again.
 assert.deepEqual(at({left:1155,top:734,width:360,height:150},{width:1000,height:524},true),{width:360,left:640,top:374});
 assert.deepEqual(at({left:320,top:168,width:360,height:297},{width:1000,height:524},true),{width:360,left:320,top:168});
 assert.deepEqual(at({left:320,top:100,width:360,height:600},{width:1000,height:364},true),{width:360,left:320,top:0});
 // Checked when a window opens (the taskbar restores through the same function), leaves full size, and when the
 // browser changes size; a dialog's sheet also when its text changes its height.
 assert.match(xp,/ focusWin\(id\);\n onOpen\[id\]\?\.\(\);\n keepInside\(el\);placeBalloon\(\);/);
 assert.match(xp,/if\(active===id&&!wins\.get\(id\)\.classList\.contains\('min'\)\)minWin\(id\);else openWin\(id\);/);
 assert.equal(xp.split("el.classList.toggle('max');keepInside(el);").length,3,'the button and the double click');
 assert.match(xp,/\naddEventListener\('resize',\(\)=>\{for\(const el of wins\.values\(\)\)keepInside\(el\);placeBalloon\(\);\}\);/);
 assert.match(xp,/function fail\(title,text\)\{\n(?: [^\n]*\n)*? \$\('#errorTitle'\)\.textContent=title;\$\('#errorText'\)\.textContent=text;openWin\('error'\);\n/);
 assert.match(xp,/ keepInside\(wins\.get\('props'\)\);placeBalloon\(\);\n\}/);
 // Not on a phone, where windows lie one under another, and not for a window that is hidden, folded or at full size.
 assert.match(xp,/function keepInside\(el\)\{\n if\(narrow\.matches\|\|el\.hidden\|\|el\.matches\('\.min,\.max'\)\)return;/);
});

test('xp: the wizard stays on the case being opened until its result is shown',()=>{
 const opened=[];let drawn=0;
 const context={collections:[{id:'pepe-1'},{id:'cats-3'},{id:'doge-2'}],renderWizard:()=>{drawn++;},openWin:id=>opened.push(id)};
 runInNewContext("let caseIndex=0,wizard='pick';"+between('function shiftCase(',"$('#casePrev').onclick")+';this.showCase=showCase;this.shiftCase=shiftCase;this.set=v=>{wizard=v;};this.now=()=>[caseIndex,wizard];',context);
 context.set('opening');
 context.showCase('cats-3');context.shiftCase(1);context.shiftCase(-1);
 assert.deepEqual([...context.now()],[0,'opening'],'Another case chosen during the unpacking changes nothing');
 assert.equal(drawn,0);assert.deepEqual(opened,['case'],'It only brings the wizard forward');
 // With the result on screen the choice works again.
 context.set('result');context.showCase('cats-3');
 assert.deepEqual([...context.now()],[1,'pick']);assert.equal(drawn,1);
 context.shiftCase(1);assert.deepEqual([...context.now()],[2,'pick']);
 context.showCase('no-such-case');assert.deepEqual([...context.now()],[2,'pick']);
 // The result and «Ещё за» are written from the case the wizard stands on.
 assert.match(xp,/const c=currentCase\(\),free=freeWay\(c\);\n if\(wizard==='opening'\|\|\(!free&&balance<c\.cost\)\)return;\n wizard='opening';renderWizard\(\);/);
});

test('xp: a balloon steps aside from the Start menu and from dialogs',()=>{
 const R=(left,top,right,bottom)=>({left,top,right,bottom}),box=(rect,hidden=false,min=false)=>({hidden,classList:{contains:c=>c==='min'&&min},getBoundingClientRect:()=>rect});
 // A desktop of 1000×560: home is above the tray, the other corners follow in the order the page tries them.
 const places={'balloon':R(704,412,984,510),'balloon top':R(704,8,984,106),'balloon top left':R(16,8,296,106),'balloon left':R(16,412,296,510)};
 const balloon={hidden:false,className:'balloon',getBoundingClientRect(){return places[this.className];}};
 let menu=box(R(0,79,270,524),true),dialogs=[];
 const context={$:s=>s==='#balloon'?balloon:menu,document:{querySelectorAll:s=>{assert.equal(s,'.dialog');return dialogs;}}};
 runInNewContext(between('function placeBalloon(){',"$('#balloon').onclick=")+';this.place=placeBalloon;',context);
 const place=()=>{context.place();return balloon.className;};
 assert.equal(place(),'balloon','Nothing in the way: at home, with its tail');
 dialogs=[box(R(600,300,960,520))];assert.equal(place(),'balloon top','A dialog under it: the next corner');
 dialogs=[box(R(600,300,960,520)),box(R(650,0,1000,150))];assert.equal(place(),'balloon top left');
 // No corner free (the menu is open on the left as well): the one where least of the balloon is covered.
 menu=box(R(0,0,270,524));dialogs=[box(R(600,300,720,520)),box(R(650,0,1000,150))];assert.equal(place(),'balloon');
 dialogs=[box(R(600,300,960,520)),box(R(650,0,1000,150)),box(R(0,400,40,560))];assert.equal(place(),'balloon top left');
 menu=box(R(0,79,270,524),true);dialogs=[box(R(600,300,960,520),true),box(R(650,0,1000,150),false,true)];assert.equal(place(),'balloon','A closed or folded dialog is not in the way');
 menu=box(R(0,331,270,776));places['balloon']=R(79,700,359,762);places['balloon top']=R(8,8,367,106);
 assert.equal(place(),'balloon top','A phone: the menu takes the bottom left, the balloon goes to the top');
 balloon.hidden=true;balloon.className='balloon left';context.place();assert.equal(balloon.className,'balloon left','A hidden balloon is not measured');
 // Placed when it is shown, and again whenever what could be under it changes.
 assert.match(xp,/ \$\('#balloon'\)\.hidden=false;placeBalloon\(\);\n/);
 assert.match(xp,/function showStart\(on\)\{if\(\$\('#startMenu'\)\.hidden===!on\)return;\$\('#startMenu'\)\.hidden=!on;placeBalloon\(\);\}/);
 assert.ok(!/\$\('#startMenu'\)\.hidden=(true|false)/.test(xp),'The menu is shown and hidden in one place');
 for(const fn of ['closeWin','minWin'])assert.match(xp,new RegExp(`function ${fn}\\(id\\)\\{[^\\n]*placeBalloon\\(\\);\\}`));
 // A tap that reaches the balloon while it lies on the menu or a dialog all the same goes to what is under it.
 assert.match(xp,/if\(under\?\.closest\('#startMenu,\.dialog'\)\)return under\.click\(\);\n if\(!e\.target\.closest\('button'\)\)balloonAction\?\.\(\);/);
 // On a phone it is under them in any case: dialogs are at 25 and 26, the menu at 31.
 const phone=css.slice(css.indexOf('@media(max-width:900px){'));
 assert.match(phone,/\.balloon\{z-index:24\}/);assert.match(phone,/\.dialog\{[^}]*z-index:25!important/);assert.match(css,/\.start-menu\{[^}]*z-index:31/);
 assert.match(css,/\.balloon\.top::after,\.balloon\.left::after\{display:none\}/);
});

test('xp: the Start menu is never taller than the screen above the taskbar, and its list scrolls',()=>{
 const menu=css.match(/\.start-menu\{[^}]*\}/)[0],items=css.match(/\.start-items\{[^}]*\}/)[0];
 assert.match(menu,/max-height:calc\(100vh - var\(--bar\)\);max-height:calc\(100dvh - var\(--bar\)\)/);
 assert.match(menu,/bottom:var\(--bar\)/);assert.match(menu,/display:flex;flex-direction:column/);
 assert.match(css,/\.start-menu header,\.start-menu footer\{flex:none\}/);
 assert.match(items,/min-height:0/);assert.match(items,/overflow-y:auto/);
 // Hidden means hidden, whatever display the menu has when shown.
 assert.match(css,/\[hidden\]\{display:none!important\}/);
});

test('xp: the account is read again after a refusal and when the page is looked at, one request at a time and never on a timer',async()=>{
 const asked=[],accepted=[];
 const context={api:path=>new Promise((resolve,reject)=>asked.push({path,resolve,reject})),acceptAccount:d=>accepted.push(d)};
 runInNewContext(between('let stateRead=','function learn(')+';this.refresh=refreshState;',context);
 const outcome=promise=>{const o={};promise.then(()=>{o.done=true;},e=>{o.failed=e.message;});return o;};
 // One read answers everyone who only looks (a tab switch fires two events at once).
 const first=outcome(context.refresh(true)),same=outcome(context.refresh(true));
 assert.equal(asked.length,1);assert.equal(asked[0].path,'state');
 // After a refusal the read on its way may be older than the refusal: one more follows it, shared by all who asked.
 const after=outcome(context.refresh()),also=outcome(context.refresh());
 assert.equal(asked.length,1);
 asked[0].resolve({balance:5});await settle();
 assert.ok(first.done&&same.done);assert.ok(!after.done&&!also.done);
 assert.equal(asked.length,2);assert.deepEqual(accepted,[{balance:5}]);
 asked[1].resolve({balance:3});await settle();
 assert.ok(after.done&&also.done);assert.equal(asked.length,2);assert.deepEqual(accepted,[{balance:5},{balance:3}]);
 // A read that failed is the caller's to drop, and the next one starts afresh.
 const lost=outcome(context.refresh()),queued=outcome(context.refresh());
 asked[2].reject(Error('offline'));await settle();
 assert.equal(lost.failed,'offline');assert.equal(asked.length,4,'The queued read still follows');
 asked[3].resolve({balance:1});await settle();assert.ok(queued.done);
 context.refresh(true);assert.equal(asked.length,5);

 // A refused placement: the account and the wall are read again, and the answer puts down a sticker the account no longer has.
 const paste=between('async function place(w){','$(\'#caption button\').onclick');
 assert.match(paste,/\n \}catch\(e\)\{[\s\S]*?\n  refreshState\(\)\.catch\(\(\)=>\{\}\);loadWall\(\);\n \}\n finally\{busy=false;drawSoon\(\);\}/);
 assert.match(xp,/ if\(d\.inventory\)\{inventory=d\.inventory;if\(armed&&!\(inventory\[armed\]>0\)\)disarm\(\);else if\(armed\)\$\('#armedStats'\)\.textContent=armedStats\(stickers\.get\(armed\)\);\}/);
 // Every other refusal does the same: a case, the charge, an extension, a nick.
 for(const title of ['Кейс не открылся','Стикеры не получены','Защита не продлена','Ник не изменён']){const at=xp.indexOf(title);assert.ok(at>0&&/refreshState\(\)\.catch\(\(\)=>\{\}\)/.test(xp.slice(at,at+160)),title);}
 // The page is looked at again: the tab comes back, or the window is clicked into.
 assert.match(xp,/document\.addEventListener\('visibilitychange',\(\)=>\{if\(document\.hidden\)return;startup\.run\(\);if\(owner\)\{loadWall\(\);refreshState\(true\)\.catch\(\(\)=>\{\}\);\}\}\);/);
 assert.match(xp,/window\.addEventListener\('focus',\(\)=>\{if\(!owner\|\|document\.hidden\)return;refreshState\(true\)\.catch\(\(\)=>\{\}\);/);
 // No timer asks for the account, but for the one that waits for the free case of the day to come due.
 const timers=xp.split('\n').filter(line=>/setInterval\(/.test(line)&&/refreshState|api\('state'\)/.test(line));
 assert.equal(timers.length,1);assert.match(timers[0],/now\(\)>=daily\.nextAt\)refreshState\(\)\.catch\(\(\)=>\{\}\);else renderWizard\(\);\},30000\)/);
});

test('xp: Enter pastes once per press, and never with the press that took the sticker in hand',()=>{
 const onCanvas={},onDocument=[],onWindow={},placed=[];
 const context={canvas:{addEventListener:(type,fn)=>{onCanvas[type]=fn;}},document:{addEventListener:(type,fn,capture)=>onDocument.push({type,fn,capture})},addEventListener:(type,fn)=>{(onWindow[type]??=[]).push(fn);},
  camera:{x:16000,y:16000,zoom:1},clampCamera(){},queueWall(){},drawSoon(){},zoomTo(){},disarm(){},showStart(){},place:w=>placed.push(w),pastedJust:w=>guarded};
 let guarded=false;
 runInNewContext("let armed=null,active='wall';"+between("canvas.addEventListener('keydown'",'const IDLE_STATUS=')+";this.arm=()=>{armed='sticker-1';enterArmed=enterHeld;};this.front=id=>{active=id;};this.closedByEnter=()=>{enterArmed=true;};",context);
 // A key event reaches the document's capturing listeners first, then the element it was pressed on.
 const key=(type,target,e={})=>{const event={key:'Enter',repeat:false,preventDefault(){},...e};for(const l of onDocument)if(l.type===type&&l.capture)l.fn(event);if(target==='canvas'&&type==='keydown')onCanvas.keydown(event);};
 // Enter held on «Наклеить»: the press arms the sticker and the focus moves to the wall, where the key repeats.
 key('keydown','button');context.arm();
 for(let i=0;i<40;i++)key('keydown','canvas',{repeat:true});
 assert.equal(placed.length,0,'Auto-repeat pastes nothing');
 key('keydown','canvas');assert.equal(placed.length,0,'Nor does the same press, however a browser reports it');
 key('keyup','canvas');
 // A new press on the wall pastes in the middle of the view, once, however long it is held.
 key('keydown','canvas');for(let i=0;i<40;i++)key('keydown','canvas',{repeat:true});key('keyup','canvas');
 assert.equal(placed.length,1);assert.equal(placed[0].x,16000);assert.equal(placed[0].y,16000);
 // A sticker taken with the mouse: the first Enter on the wall pastes.
 context.arm();key('keydown','canvas');key('keyup','canvas');assert.equal(placed.length,2);
 // A key let go in another window is not held for ever.
 key('keydown','button');context.arm();for(const fn of onWindow.blur)fn({});key('keydown','canvas');assert.equal(placed.length,3);
 // Another window in front of the wall (an error, a sticker's sheet, the wizard): the key is not the wall's, though
 // the keyboard still stands on it. Nothing in front (the window before it was closed): not the wall's either.
 for(const front of ['error','props','case',null]){context.front(front);key('keydown','canvas');key('keyup','canvas');assert.equal(placed.length,3,String(front));}
 context.front('wall');key('keydown','canvas');key('keyup','canvas');assert.equal(placed.length,4);
 // The Enter that closed the error window is still down when the wall gets the keyboard back: nothing until it is let go.
 context.closedByEnter();key('keydown','canvas');assert.equal(placed.length,4);key('keyup','canvas');key('keydown','canvas');key('keyup','canvas');assert.equal(placed.length,5);
 // The middle of the view is on the sticker just pasted: not pasted over.
 guarded=true;key('keydown','canvas');key('keyup','canvas');assert.equal(placed.length,5);guarded=false;
 // The arrows and the zoom keys are free to repeat.
 const at=context.camera.x;key('keydown','canvas',{key:'ArrowRight',repeat:true});assert.equal(context.camera.x,at+160);
 assert.match(xp,/function armSticker\(id\)\{[\s\S]*?\n armed=id;enterArmed=enterHeld;\n/);
});

test('xp: the window that says «не вышло» takes the keyboard, Enter presses its button, and the wall pastes nothing from behind it',()=>{
 // The page's own fail(), the close of a window and the Enter that belongs to the error window, on stand-ins.
 const made=(name,more={})=>({name,isConnected:true,focus(){doc.activeElement=this;},closest:()=>null,...more});
 const wallBox={id:'w-wall',hidden:false,classList:{contains:()=>false}},ok=made('ОК'),canvas=made('canvas',{closest:sel=>sel==='.win'?wallBox:null}),body=made('body'),menuItem=made('menu item');
 const errorBox={id:'w-error',hidden:true,contains:el=>el===ok,querySelector:sel=>sel==='.btn.def'?ok:null,classList:{contains:()=>false}};
 const doc={activeElement:body,listeners:[],addEventListener(type,fn,capture){this.listeners.push({type,fn,capture});}},screen={login:{hidden:true},boot:{hidden:true}},text={},fronted=[];
 const context={document:doc,wins:new Map([['error',errorBox],['wall',wallBox]]),$:id=>id==='#login'?screen.login:id==='#boot'?screen.boot:(text[id]??={}),
  openWin:id=>{context.wins.get(id).hidden=false;context.front(id);},focusWin:id=>{fronted.push(id);context.front(id);},renderTasks(){},placeBalloon(){},unpin(){}};
 runInNewContext("let active='wall',enterHeld=false,enterArmed=false;"+between('function closeWin(id){','function minWin(id){')+between('let errorFrom=null;','/* ---------- balloon, feed, clock ---------- */')
  +';this.fail=fail;this.closeWin=closeWin;this.front=id=>{active=id;};this.look=()=>({active,enterArmed});this.hold=v=>{enterHeld=v;};',context);
 const enter=(e={})=>{const event={key:'Enter',repeat:false,prevented:false,stopped:false,preventDefault(){this.prevented=true;},stopPropagation(){this.stopped=true;},...e};for(const l of doc.listeners)if(l.type==='keydown'&&l.capture)l.fn(event);return event;};
 // The tester's case: a sticker in hand, the keyboard on the wall, a click the game refuses.
 doc.activeElement=canvas;context.fail('Квартал клуба','Стикер не потрачен — выбери другое место.');
 assert.equal(errorBox.hidden,false);assert.equal(text['#errorTitle'].textContent,'Квартал клуба');assert.equal(context.look().active,'error');
 assert.equal(doc.activeElement,ok,'The keyboard is on «ОК»: Enter and Space press it, as the browser does for a button');
 // «ОК» pressed (by Enter, Space or the mouse): the window goes, the wall's window is in front again with the keyboard.
 context.closeWin('error');
 assert.equal(errorBox.hidden,true);assert.equal(doc.activeElement,canvas);assert.deepEqual(fronted,['wall']);assert.equal(context.look().active,'wall');
 // Pressed with Enter: that key is still down when the wall has the keyboard back, and pastes nothing until it is let go.
 doc.activeElement=canvas;context.fail('a','b');context.hold(true);context.closeWin('error');assert.equal(context.look().enterArmed,true);context.hold(false);
 doc.activeElement=canvas;context.fail('a','b');context.closeWin('error');assert.equal(context.look().enterArmed,false,'Closed with the mouse: the next Enter is a press on purpose');
 // A second refusal while the window is up changes its words, and the keyboard still goes back to the wall, not to «ОК».
 doc.activeElement=canvas;context.fail('one','…');context.fail('two','…');assert.equal(text['#errorTitle'].textContent,'two');
 context.closeWin('error');assert.equal(doc.activeElement,canvas);
 // The keyboard was nowhere in a window (the page itself, a line of the Start menu): nothing is brought forward for it.
 fronted.length=0;
 for(const from of [body,menuItem]){doc.activeElement=from;context.fail('a','b');assert.equal(doc.activeElement,ok);context.closeWin('error');assert.equal(doc.activeElement,ok,'Left where it was');assert.deepEqual(fronted,[]);}
 // The wall's window was folded meanwhile: nothing to return to.
 doc.activeElement=canvas;context.fail('a','b');wallBox.classList.contains=c=>c==='min';context.closeWin('error');assert.equal(doc.activeElement,ok);assert.deepEqual(fronted,[]);wallBox.classList.contains=()=>false;
 // Enter while the window is in front but the keyboard is not in it (a click on its text took it off the button): the
 // window closes, and the press goes no further, to the wall least of all. The keyboard goes back to the wall.
 doc.activeElement=canvas;context.fail('a','b');doc.activeElement=body;
 let e=enter();assert.equal(errorBox.hidden,true);assert.equal(e.prevented,true);assert.equal(e.stopped,true);assert.equal(context.look().enterArmed,true,'The same press does not paste');
 assert.equal(doc.activeElement,canvas);assert.equal(context.look().active,'wall');
 // A held key: swallowed, closes nothing twice.
 doc.activeElement=canvas;context.fail('a','b');doc.activeElement=body;e=enter({repeat:true});assert.equal(errorBox.hidden,false);assert.equal(e.stopped,true);
 // With the keyboard on «ОК» itself the page presses it the same way, once: the browser's own press of a button is called off.
 doc.activeElement=ok;e=enter();assert.equal(errorBox.hidden,true);assert.equal(e.prevented,true);
 // Another window in front, or no error window at all: Enter is nobody's here.
 e=enter();assert.equal(e.prevented,false);
 doc.activeElement=canvas;context.fail('a','b');context.front('wall');doc.activeElement=canvas;e=enter();assert.equal(e.prevented,false);assert.equal(errorBox.hidden,false,'The player brought the wall in front of it');context.closeWin('error');
 // Behind the welcome screen nothing takes the keyboard, and Enter closes nothing nobody has seen.
 screen.login.hidden=false;doc.activeElement=body;context.fail('Аккаунт не создан','…');assert.equal(doc.activeElement,body);e=enter();assert.equal(errorBox.hidden,false);assert.equal(e.prevented,false);
 // The wall's own Enter asks whether its window is the one in front (the test of Enter, below, runs it).
 assert.match(xp,/ if\(e\.key==='Enter'&&armed&&!e\.repeat&&!enterArmed&&active==='wall'&&!pastedJust\(camera\)\)place\(\{x:camera\.x,y:camera\.y\}\);\n/);
 assert.match(html,/<div class="dialog-foot"><button class="btn def" data-close="error">ОК<\/button><\/div>/);
});

test('xp: after an extension the button stands switched off with the next price for a second and a half: three quick presses buy one',async()=>{
 const button={},asks=[],timers=[],said=[];let clock=5000;
 const context={$:()=>button,stickers:new Map([['s',{name:'Пепе'}]]),performance:{now:()=>clock},setTimeout:(fn,ms)=>timers.push([fn.name,ms]),num:String,esc:String,
  action:(path,body)=>new Promise((resolve,reject)=>asks.push({path,body,resolve,reject})),acceptAccount(){},balloon:(title,text)=>said.push(title+': '+text),say(){},
  fail:(title,text)=>said.push('ОШИБКА '+title),failTitle:(e,title)=>title,extendRefusal:e=>e.message,loadWall(){},refreshState:async()=>{}};
 runInNewContext("let props={id:'p1',stickerId:'s'},propsBusy=false,placements=[{id:'p1',extensions:0}];let draws=0;function renderProps(){draws++;}"+between('const EXTEND_PAUSE=','\n')
  +between("$('#propsExtend').onclick=async()=>{",'/* ---------- Clippy')+';this.look=()=>({propsBusy,free:propsFree,pause:EXTEND_PAUSE,extensions:placements[0].extensions,draws});',context);
 assert.equal(context.look().pause,1500);
 const press=()=>button.onclick(),answer=async(i,price)=>{asks[i].resolve({placementId:'p1',shieldUntil:9e12,extensions:i+1,price,nextPrice:price*2});await settle();};
 // Three quick presses: the first is on its way, the other two find the button busy.
 press();press();press();assert.equal(asks.length,1);assert.equal(context.look().propsBusy,true);
 await answer(0,21);
 assert.equal(context.look().extensions,1);assert.deepEqual(said,['Защита продлена: За ◎ 21. Следующее продление этого стикера — ◎ 42.']);
 // The answer is here and the button says the next price: it is switched off for 1.5 s from this moment, and is
 // drawn again when that is over.
 assert.equal(context.look().propsBusy,false);assert.equal(context.look().free,clock+1500);assert.deepEqual(timers,[['renderProps',1530]]);
 for(const later of [0,150,400,949]){clock+=later;press();assert.equal(asks.length,1,'A press during the pause buys nothing');}
 // After it a press is a press at the price shown: one more extension, and the same pause again.
 clock+=1;press();assert.equal(asks.length,2);await answer(1,42);assert.equal(context.look().free,clock+1500);
 // A refusal changes nothing in what is switched off: the next press may come at once.
 clock+=1500;press();asks[2].reject(Error('Не хватает монет'));await settle();const free=context.look().free;
 assert.ok(clock>=free);press();assert.equal(asks.length,4);
 // The button itself is switched off by the same clock, and a press on it is checked again.
 assert.match(xp,/ b\.hidden=!open;b\.disabled=propsBusy\|\|!enough\|\|performance\.now\(\)<propsFree;\n/);
 assert.match(xp,/\n if\(!props\|\|propsBusy\|\|performance\.now\(\)<propsFree\)return;\n/);
});

test('xp: the forecast in the status bar is read whole: the bar follows the width of the wall’s own window',()=>{
 // The wall's window is what the bar is measured by: the browser's size, a drag of the window's corner and full size all change it.
 assert.match(css,/\n#w-wall\{container:wall\/inline-size\}\n/);
 // Narrower than 940: the forecast has a row to itself (the other two cells share the next one).
 assert.match(css,/@container wall \(max-width:939px\)\{\n  #w-wall \.statusbar\{flex-wrap:wrap\}\n  #placementStatus\{flex:1 1 100%\}\n  #coordinates\{flex:1\}\n\}/);
 // Narrower than 690: that row holds two lines. Its height is set, so the wall is not resized under the pointer with
 // every line; on a phone, where the wall keeps its height anyway, two lines are the least and a third may come.
 assert.match(css,/@container wall \(max-width:689px\)\{\n  #placementStatus\{white-space:normal;height:calc\(2\.8em \+ 6px\)\}\n  @media\(max-width:900px\)\{#placementStatus\{height:auto;min-height:calc\(2\.8em \+ 6px\)\}\}\n\}/);
 // The cells of every status bar are one line with an ellipsis otherwise, as before.
 assert.match(css,/\.statusbar>span\{[^}]*white-space:nowrap;overflow:hidden;text-overflow:ellipsis\}/);
 assert.match(html,/<div class="statusbar"><span id="placementStatus" class="grow">Загрузка…<\/span><span id="coordinates">[^<]*<\/span><span id="connectionState">[^<]*<\/span><\/div>/);
 // Under a finger there is nothing to read before the press: the forecast and the sticker come with the finger going down.
 assert.match(xp,/ gesture=\{id:e\.pointerId,mouse:e\.pointerType==='mouse',[^\n]*pointer=p;\n(?: \/\/[^\n]*\n)* if\(armed\)\{previewStatus\(world\(p\.x,p\.y\)\);drawSoon\(\);\}\n/);
 const w=wall();w.context.arm('sticker-1');w.send('pointerdown',{x:300,y:300,pointerType:'touch',pointerId:7});assert.deepEqual(w.said,['под пальцем 16300,16300']);
 const empty=wall();empty.send('pointerdown',{x:300,y:300,pointerType:'touch',pointerId:7});assert.deepEqual(empty.said,[],'Nothing in hand: nothing to foretell');
});

test('xp: the lines of the feed, the welcome screen on a low screen, and the rule about the limit of protected stickers',()=>{
 // A message of the feed is its sticker and its words in a row; the words themselves are not a row of three columns.
 assert.match(css,/\n\.msn-feed li>span\{display:flex;align-items:center;gap:6px;padding-left:10px;margin-bottom:5px\}\n/);
 assert.ok(!/\.msn-feed span\{/.test(css));
 assert.match(xp,/item\.innerHTML=`<em>[^`]*<\/em><span style="--c:\$\{color\(sticker\)\}">\$\{sticker\?`<img src="\$\{esc\(sticker\.url\)\}" alt="">`:''\}<span>\$\{text\}<\/span><\/span>`;/);
 // A phone held sideways: the two halves of the welcome screen stand side by side and keep to the light part between
 // the bands; what does not fit scrolls inside its half. It comes after the rule for narrow screens, which stacks them.
 const low=css.indexOf('@media(max-height:520px) and (min-width:500px){\n  .login{flex-direction:row;gap:0}'),narrow=css.indexOf('.login{flex-direction:column;gap:20px}');
 assert.ok(narrow>0&&low>narrow);
 assert.match(css.slice(low),/^[^\n]*\n[^\n]*\n  \.login>div\{flex:1 1 0;max-width:420px;max-height:76%;overflow-y:auto;padding:0 18px\}\n/);
 // The rules say what happens past the limit, as the main client's do.
 const rules={};runInNewContext(between('function renderRules(){','let reportStickerId=null;')+';renderRules();',{$:()=>rules,RARITIES:{},RARITY_NAME:{},charge:null,quests:null,hours:String,num:String});
 assert.match(rules.textContent,/Под\nзащитой у одного игрока не больше 30 стикеров: следующий\nклеится без защиты\. Продлевают в свойствах стикера: щёлкни\nсвой стикер на стене\.\n/);
 assert.ok(rules.textContent.split('\n').every(line=>line.length<=61),'No line of the notepad is longer than its longest was');
 assert.match(mainHtml,/не больше 30 стикеров — следующий клеится без щита\./);
});

test('xp: a search is made for the words, not for the spaces around them',()=>{
 const context={};
 runInNewContext(between('const num=','const RARITY_NAME=')+';this.searchText=searchText;',context);
 for(const [typed,sought] of [['sadge','sadge'],['sadge ','sadge'],['  sadge','sadge'],['\tpepe \n','pepe'],['sad   peepo','sad peepo'],[' Pepe  &  Peepo ','Pepe & Peepo'],['',''],['   ',''],[null,''],[undefined,'']])assert.equal(context.searchText(typed),sought,JSON.stringify(typed));
 // The inventory, the list of cases and the catalog all ask through it.
 assert.match(xp,/const q=searchText\(\$\('#inventorySearch'\)\.value\)\.toLowerCase\(\)/);
 assert.match(xp,/const q=searchText\(\$\('#caseSearch'\)\.value\)\.toLowerCase\(\)/);
 assert.match(xp,/q:searchText\(\$\('#catalogSearch'\)\.value\)/);
 assert.ok(!/Search'\)\.value(?!\))/.test(xp.replace(/\$\('#catalogSearch'\)\.value='';/,'')),'No search field is read raw');
 // A space typed after the word changes nothing that is asked for: the catalog is not requested again.
 assert.match(xp,/catalogTimer=setTimeout\(\(\)=>\{if\(catalogQuery\(\)!==catalogAsked\)loadCatalog\(\);\},200\);/);
 assert.match(xp,/\}catch\(e\)\{if\(serial===catalogSerial\)catalogAsked=null;fail\('Каталог не загрузился',e\.message\);\}/);
});

test('xp: what the player turned off stays off for the session in a browser that keeps no storage',()=>{
 const blocked={get localStorage(){throw new Error('The operation is insecure.');}};
 runInNewContext(between('const memory=','let collections=')+';this.remembered=remembered;this.remember=remember;',blocked);
 assert.equal(blocked.remembered('xp-clippy'),null);
 blocked.remember('xp-clippy','off');
 assert.equal(blocked.remembered('xp-clippy'),'off','«Не показывать этот совет» works until the page is loaded again');
 assert.equal(blocked.remembered('xp-caption'),null);
 // Storage that throws on writing only (a full or a private one) is the same.
 const full={localStorage:{getItem:()=>null,setItem(){throw new Error('QuotaExceededError');}}};
 runInNewContext(between('const memory=','let collections=')+';this.remembered=remembered;this.remember=remember;',full);
 full.remember('xp-caption','off');assert.equal(full.remembered('xp-caption'),'off');
 // A browser that does keep it is asked first, and gets every answer.
 const store=new Map([['xp-caption','off']]),kept={localStorage:{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v))}};
 runInNewContext(between('const memory=','let collections=')+';this.remembered=remembered;this.remember=remember;',kept);
 assert.equal(kept.remembered('xp-caption'),'off');assert.equal(kept.remembered('xp-clippy'),null);
 kept.remember('xp-clippy','off');assert.equal(store.get('xp-clippy'),'off');
 // The advice and the caption are read and written through these two only.
 assert.match(xp,/if\(remembered\('xp-clippy'\)\|\|myPlaced>0\|\|!collections\.length\)\{box\.hidden=true;return;\}/);
 assert.match(xp,/if\(act==='off'\)\{remember\('xp-clippy','off'\);renderClippy\(\);\}/);
 assert.equal(xp.split('localStorage').length,3,'localStorage is touched in remembered() and remember() and nowhere else');
});

test('xp: past the edge of the wall the page says so and asks the server for nothing',()=>{
 const context={corners,WORLD_SIZE};
 runInNewContext(between('const outside=','const OUTSIDE_STATUS=')+';this.outside=outside;',context);
 const at=(x,y,rotation=0)=>context.outside({x,y,size:92,w:92,h:92,rotation});
 assert.equal(at(16000,16000),false);assert.equal(at(46,46),false);assert.equal(at(WORLD_SIZE-46,WORLD_SIZE-46),false);
 assert.equal(at(-200,-150),true);assert.equal(at(WORLD_SIZE+1,16000),true);
 // Sticking out by a corner is outside too, as the server has it. (The check goes by the corners, whatever lies there:
 // nothing is pasted turned any more, and a rectangle that lies turned is still judged as it lies.)
 assert.equal(at(45,16000),true);assert.equal(at(16000,WORLD_SIZE-45),true);
 assert.equal(at(50,50),false);assert.equal(at(50,50,45),true);
 // The same rule as the server's refusal «Наклей стикер внутри границ стены».
 assert.match(worker,/corners\(proposal\)\.some\(\(\[x,y\]\)=>x<0\|\|y<0\|\|x>WORLD_SIZE\|\|y>WORLD_SIZE\)\)fail\('Наклей стикер внутри границ стены'\)/);
 assert.match(xp,/const OUTSIDE_STATUS='[^']*за краем стены[^']*';/);
 assert.match(xp,/ return outside\(p\)\?OUTSIDE_STATUS:barred\(p\)\?CLUB_STATUS:/);
 // place(): the check stands before the request.
 const paste=between('async function place(w){','$(\'#caption button\').onclick'),check=paste.indexOf("if(outside(spot)){status(OUTSIDE_STATUS);return fail('За краем стены',"),request=paste.indexOf("await action('place',");
 assert.ok(check>0&&request>check);
});

test('xp: a new guest is not greeted with an empty account, and a wall that does not answer is not asked again and again',()=>{
 // The welcome with the coins waits for the account that is still being made; the join's own balloon follows.
 assert.match(xp,/\n joining=!!state\.guest;\n if\(state\.guest\)joinAsHuman\(/);
 assert.match(xp,/\.catch\(e=>fail\('Аккаунт не создан',e\.message\)\)\.finally\(\(\)=>\{joining=false;\}\);/);
 const enter=between('function enterDesktop(){','$(\'#loginUser\').onclick');
 assert.ok(enter.indexOf('if(joining)return;')>0&&enter.indexOf('if(joining)return;')<enter.indexOf("balloon('Добро пожаловать'"));
 assert.ok(enter.indexOf('resize();queueWall();')<enter.indexOf('if(joining)return;'),'The wall is still asked for');
 // The wall: a change of view waits while two reads are on their way, and is asked for once one of them is back.
 const timers=[];let reads=0;
 const context={setTimeout:(fn,ms)=>{const t={fn,ms,on:true};timers.push(t);return t;},clearTimeout:t=>{if(t)t.on=false;},loadWall:()=>{reads++;}};
 runInNewContext("let owner='',wallTimer,wallLoading=0;"+between('function queueWall(){','// The feed is the wall')+';this.queueWall=queueWall;this.set=(o,n)=>{owner=o;wallLoading=n;};',context);
 const fire=()=>{const t=timers.filter(t=>t.on).at(-1);t.on=false;t.fn();},waiting=()=>timers.filter(t=>t.on).length;
 context.queueWall();assert.equal(waiting(),0,'Nobody to read the wall for yet');
 context.set('me',2);
 for(let i=0;i<12;i++)context.queueWall();
 assert.equal(waiting(),1,'Twelve presses of a zoom button are one wait');
 fire();assert.equal(reads,0);assert.equal(waiting(),1);
 fire();fire();assert.equal(reads,0);assert.equal(waiting(),1,'It waits, with a timer and no request');
 context.set('me',1);fire();
 assert.equal(reads,1);assert.equal(waiting(),0);
 context.set('me',0);context.queueWall();fire();assert.equal(reads,2);
});

test('xp: the page has its own icon and a way to the privacy page',()=>{
 // No request for /favicon.ico, which the site does not have.
 assert.match(html,/<link rel="icon" href="data:image\/svg\+xml,[^"]+">/);
 assert.match(mainHtml,/<link rel="icon" href="data:image\/svg\+xml,/);
 // The link is on the first screen and next to the rules; it opens beside the game.
 const link='<a href="/privacy" target="_blank" rel="noopener">Приватность</a>';
 assert.ok(html.slice(html.indexOf('<div id="login"'),html.indexOf('<main id="desktop"')).includes(link));
 assert.ok(html.slice(html.indexOf('id="w-rules"'),html.indexOf('id="w-leaders"')).includes(link));
 // The panel of save.js carries the same link; on the login screen the footer's one is enough.
 assert.match(css,/\.login-save \.save-privacy\{display:none\}/);
});
