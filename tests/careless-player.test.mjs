import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// What a careless player can do to the main client: a right click, a double tap, a slow answer after a quick one, a
// second tab, Escape twice, a phone turned mid-spin, a picture that did not load, cookies switched off. The client is
// read as text and its own functions are run on stand-ins, as in player-messages.test.mjs and connection.test.mjs.
const app=await readFile('public/app.js','utf8'),html=await readFile('public/index.html','utf8'),css=await readFile('public/wallfirst.css','utf8');
const piece=(from,to)=>{const a=app.indexOf(from),b=app.indexOf(to,a+1);assert.ok(a>=0&&b>a,`The page still has the code between «${from}» and «${to}»`);return app.slice(a,b);};
const settle=()=>new Promise(r=>setImmediate(r));
// The page's reel, from its numbers to the making of a strip, run on a stand-in for the strip's element. random: the
// page's Math.random, replaced by the test where a draw has to be the same every time.
function runReel({random=Math.random,pool={},stickers=new Map()}={}){
 const track={innerHTML:'',style:{transform:''}},decoded=[];
 const context={Math:Object.assign(Object.create(Math),{random}),$:()=>track,RARITIES:Object.fromEntries(['common','rare','epic','legendary','mythic'].map(r=>[r,{label:r,color:'#fff'}])),
  remember:list=>{for(const s of list)stickers.set(s.id,s);},image:s=>{decoded.push(s.id);return {decode:async()=>{}};},reelItem:s=>`<i>${s.id}</i>`};
 runInNewContext('let casePool={};'+piece('const REEL_TILES=','// A tick, and a twitch of the marker')
  +';this.numbers={REEL_TILES,REEL_START,REEL_STOP,REEL_EDGE,REEL_TIME,REEL_BEAT,REEL_LAST,REEL_KINDS,REEL_PATH};this.at=reelAt;this.frames=reelFrames;this.way=reelWay;this.place=reelPlace;this.draw=reelDraw;this.pool=poolReel;this.lay=layReel;this.strip=()=>reel;this.kinds=()=>casePool;this.index=()=>reelIndex;this.won=(i,s)=>{reelIndex=i;reel[i]=s;};',context);
 return Object.assign(context,{track,decoded});
}
const held=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};

// ---- the wall under a mouse and under fingers ----------------------------------------------------------------
// The wall's own listeners, run on a canvas that only keeps them. now: the clock of performance.now(), moved by hand.
// under: what lies under a point of the wall, for the page's hitTest (nothing, unless a test puts stickers there).
// fight: the places where the sticker in hand would fight (none, unless a test names them): what the rules would say
// of a paste there, cut down to what the gestures ask of it. draws: how many times a redraw was asked for.
// The sticker in hand is 92 points across, as a common one is.
// far: the wall is too far away to paste on (a press there brings it closer: came). unseen: the page does not hold
// the stickers of the place yet.
function wall(){
 const on={},pasted=[],picked=[],came=[];let now=10000,draws=0,plans=0;const scene={under:null,fight:null,hidden:false,far:false,unseen:false};
 const canvas={addEventListener:(type,fn)=>{on[type]=fn;},setPointerCapture(){},classList:{add(){},remove(){}}};
 const context={canvas,window:{addEventListener:(type,fn)=>{on['window '+type]=fn;}},performance:{now:()=>now},Math,Map,
  localPoint:e=>({x:e.clientX,y:e.clientY}),world:(x,y)=>({x,y}),clampCamera(){},queueWall(){},showTarget(){},drawSoon(){draws++;},zoomTo(){},disarm(){},
  farNow:()=>scene.far,seenAt:()=>!scene.unseen,comeNear:p=>{came.push({x:p.x,y:p.y});context.came();},
  hitTest:w=>{picked.push(w);return scene.under?.(w)||null;},place:w=>{pasted.push({x:w.x,y:w.y});context.sent();},
  outcomeAt:w=>{const f=scene.fight?.(w);return f==='shield'?{kind:'shield',target:{}}:f?{kind:'conquer',fights:[{}]}:{kind:'place',fights:[]};},renderPlan(){plans++;},stickers:new Map([['pepe',{size:92}]]),
  document:{addEventListener:(type,fn)=>{on['document '+type]=fn;},get hidden(){return scene.hidden;}}};
 runInNewContext("let camera={x:0,y:0,zoom:1},pointer=null,hover=null,selected=null,armed=null,viewWidth=800,viewHeight=600;"+piece('let gesture=null,touches=new Map(),pinch=null;',"function hitTest(p)")
  +';this.arm=(id,from=null)=>{armed=id;armedAt=performance.now();armedFrom=from;};this.look=()=>JSON.stringify({gesture:gesture&&{moved:gesture.moved},pinch:!!pinch,touches:touches.size,camera});'
  // What place() does with an answer that put a sticker on the wall (fight-messages.test.mjs holds it to that), and what draw() asks.
  +'this.justPasted=id=>{fresh={id,until:performance.now()+FRESH_GUARD};};this.inHand=()=>inHand();this.guard=FRESH_GUARD;'
  // The pin: where a paste waits for its second tap. sent: what place() does with it the moment a paste goes out.
  +'this.pin=()=>pin&&pin.x+","+pin.y;this.sent=()=>unpin();this.unpin=unpin;this.onPin=onPin;this.overPin=overPin;this.pan=(x,y,zoom=1)=>{camera={x,y,zoom};};this.reach=PIN_REACH;'
  // What comeNear does besides moving the wall: the press that follows waits out the guard of a sticker just taken in hand.
  +'this.came=()=>{armedAt=performance.now();armedFrom=null;unpin();};',context);
 context.state=()=>JSON.parse(context.look());
 const event=(o={})=>({pointerId:1,button:0,buttons:1,pointerType:'mouse',clientX:300,clientY:300,prevented:false,preventDefault(){this.prevented=true;},...o});
 const fire=(type,o)=>{const e=event(o);on[type](e);return e;};
 return {on,pasted,picked,came,fire,context,scene,draws:()=>draws,plans:()=>plans,pass:ms=>{now+=ms;},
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

test('a press on the sticker just pasted pastes nothing for 0.7 s after its answer; anywhere else, and after that, it pastes at once',()=>{
 // The sticker «new» was pasted a moment ago around 300,300; an older one of the same player stands around 500,300.
 const scene=(o={})=>{const w=wall();w.context.arm('pepe');w.pass(5000);w.scene.under=p=>Math.abs(p.x-300)<=40&&Math.abs(p.y-300)<=40?{id:'new'}:Math.abs(p.x-500)<=40&&Math.abs(p.y-300)<=40?{id:'old'}:null;w.context.justPasted('new');return w;};
 assert.equal(wall().context.guard,700);
 // The second click of a double click, and the second tap of a double tap, a few points off: 90, 200 and 450 ms after
 // the answer (the testers' timings), at once, and at the last millisecond of the guard.
 for(const pointerType of ['mouse','touch'])for(const gap of [0,90,200,450,699]){
  const w=scene();w.pass(gap);w.tap({pointerType,clientX:306,clientY:296});
  assert.equal(w.pasted.length,0,`${pointerType}, ${gap} ms after the answer`);
 }
 // A paste on purpose somewhere else, 200 ms after: at once. So is one over the player's own older sticker.
 let w=scene();w.pass(200);w.tap({clientX:400,clientY:300});assert.deepEqual(w.pasted,[{x:400,y:300}]);
 w=scene();w.pass(200);w.tap({clientX:500,clientY:300});assert.deepEqual(w.pasted,[{x:500,y:300}],'An older sticker of one’s own is not guarded');
 // A row of quick pastes at different spots: every one goes, whatever was pasted just before.
 w=scene();for(let i=0;i<6;i++){w.pass(120);w.tap({clientX:420+i*90,clientY:560});}assert.equal(w.pasted.length,6);
 // On the same sticker after the guard: a paste on purpose, at once.
 for(const gap of [700,900,3000]){w=scene();w.pass(gap);w.tap({clientX:300,clientY:300});assert.equal(w.pasted.length,1,gap+' ms after the answer');}
 // A burst of clicks on it: each within the time of a double tap after the one before. One paste was made, no more
 // follow, however long the burst; a pause, and the next press is a press on purpose.
 w=scene();for(let i=0;i<12;i++){w.pass(250);w.tap({clientX:300+i,clientY:300});}
 assert.equal(w.pasted.length,0,'3 seconds of clicking');
 w.pass(299);w.tap({clientX:300,clientY:300});assert.equal(w.pasted.length,0);
 w.pass(300);w.tap({clientX:300,clientY:300});assert.equal(w.pasted.length,1);
 // Enter pastes in the middle of the view: the same guard when the fresh sticker is there.
 w=scene();w.scene.under=p=>p.x===0&&p.y===0?{id:'new'}:null;w.pass(200);w.fire('keydown',{key:'Enter'});assert.equal(w.pasted.length,0);
 w.pass(700);w.fire('keydown',{key:'Enter'});assert.equal(w.pasted.length,1);
 // Another sticker on top of the fresh one (somebody else was quicker): the press is on theirs, and pastes.
 w=scene();w.scene.under=()=>({id:'theirs'});w.pass(100);w.tap();assert.equal(w.pasted.length,1);
 // The guard is the last of the three: a tap dropped because the sticker was only just taken in hand stays dropped.
 assert.match(app,/if\(tooSoon\(g,e\)\)armedAt=Math\.max\(armedAt,performance\.now\(\)-ARM_GUARD\+TAP_AGAIN\);else if\(farNow\(\)\)comeNear\(p\);else if\(!pastedJust\(w\)\)\{if\(g\.finger\)tapPaste\(w\);else place\(w\);\}/);
 // While a paste is on its way nothing is pasted at all, and its answer starts the guard in the same step.
 assert.match(app,/async function place\(p\)\{\n if\(busy\|\|!armed\)return;\n busy=true;nearSaid=0;unpin\(\);\n/);
 assert.match(app,/if\(d\.placement\)fresh=\{id:d\.placement\.id,until:performance\.now\(\)\+FRESH_GUARD\};/);
});

test('the sticker in hand is drawn the moment a finger goes down; not while a finger drags the wall or two fingers are down',()=>{
 let w=wall();w.context.arm('pepe');w.pass(5000);
 assert.equal(w.context.inHand(),false,'No finger down: nothing is drawn');
 // A finger goes down and stays: drawn at once, by a redraw asked for with the press itself.
 let before=w.draws();w.fire('pointerdown',{pointerType:'touch'});
 assert.equal(w.context.inHand(),true);assert.ok(w.draws()>before,'The press asks for a redraw');
 // A finger is never still: a wobble inside the slop changes nothing.
 w.fire('pointermove',{pointerType:'touch',clientX:304,clientY:303});assert.equal(w.context.inHand(),true);
 // It drags the wall: lifting will paste nothing, and nothing is drawn as if it would.
 before=w.draws();w.fire('pointermove',{pointerType:'touch',clientX:340,clientY:300});
 assert.equal(w.context.inHand(),false);assert.ok(w.draws()>before);
 w.fire('pointerup',{pointerType:'touch',buttons:0,clientX:340,clientY:300});w.fire('pointerleave',{pointerType:'touch'});
 assert.equal(w.context.inHand(),false);assert.equal(w.pasted.length,0);
 // A tap is what it was: the finger goes down (drawn), lifts (pasted at once), and the pointer leaves with it.
 w.fire('pointerdown',{pointerType:'touch'});assert.equal(w.context.inHand(),true);
 w.fire('pointerup',{pointerType:'touch',buttons:0});assert.equal(w.pasted.length,1);
 w.fire('pointerleave',{pointerType:'touch'});assert.equal(w.context.inHand(),false);
 // A second finger joins: two fingers move and zoom the wall, and nothing is drawn under either.
 w=wall();w.context.arm('pepe');w.pass(5000);
 w.fire('pointerdown',{pointerType:'touch',pointerId:1});assert.equal(w.context.inHand(),true);
 before=w.draws();w.fire('pointerdown',{pointerType:'touch',pointerId:2,clientX:400,clientY:400});
 assert.equal(w.context.inHand(),false);assert.ok(w.draws()>before);
 // One lifts, the other drags on: still nothing, and its lift pastes nothing.
 w.fire('pointerup',{pointerType:'touch',pointerId:2,buttons:0,clientX:400,clientY:400});
 w.fire('pointermove',{pointerType:'touch',pointerId:1,clientX:302,clientY:301});assert.equal(w.context.inHand(),false);
 w.fire('pointerup',{pointerType:'touch',pointerId:1,buttons:0});assert.equal(w.pasted.length,0);
 // A mouse is as before: the sticker follows the pointer, also while the wall is dragged with it.
 w=wall();w.context.arm('pepe');w.pass(5000);
 w.fire('pointermove',{buttons:0});assert.equal(w.context.inHand(),true);
 w.fire('pointerdown');w.fire('pointermove',{clientX:400,clientY:300});assert.equal(w.context.inHand(),true);
 w.fire('pointerup',{buttons:0,clientX:400,clientY:300});assert.equal(w.pasted.length,0);
 // With an empty hand there is nothing to draw.
 w=wall();w.fire('pointerdown',{pointerType:'touch'});assert.equal(w.context.inHand(),false);
 // draw() asks the wall's gestures, and draws what it drew before.
 assert.match(app,/\n if\(armed&&pin\)inked\(pin\);const held=inHand\(\)\?inked\(world\(pointer\.x,pointer\.y\)\):null;/);
});

test('under a finger a paste into a fight takes two taps, and the second pastes where the first was shown; a free place, a mouse and the keyboard paste at once',()=>{
 // Stickers stand around 300,300 and around 600,300: a paste that touches them fights. Everywhere else is free.
 const fights=p=>Math.abs(p.x-300)<=60&&Math.abs(p.y-300)<=60||Math.abs(p.x-600)<=60&&Math.abs(p.y-300)<=60;
 const scene=()=>{const w=wall();w.context.arm('pepe');w.pass(5000);w.scene.fight=fights;return w;},finger=(w,x,y)=>w.tap({pointerType:'touch',clientX:x,clientY:y});
 // A free place: one tap, one paste, nothing waits.
 let w=scene();finger(w,100,500);assert.deepEqual(w.pasted,[{x:100,y:500}]);assert.equal(w.context.pin(),null);
 // A fight: the first tap sends nothing and pins the sticker to that place of the wall; the bar is told to say so.
 w=scene();const told=w.plans();finger(w,310,290);
 assert.equal(w.pasted.length,0);assert.equal(w.context.pin(),'310,290');assert.ok(w.plans()>told,'The bar of the sticker in hand is drawn again');
 // The second tap, a few points off: the paste goes out for the pinned place, not for where that finger landed.
 w.pass(600);finger(w,322,301);assert.deepEqual(w.pasted,[{x:310,y:290}]);assert.equal(w.context.pin(),null,'Sent: nothing waits any more');
 // The second tap of a double tap confirms nothing, nor does a burst: each tap within the time of a double tap after
 // the one before. After a pause the tap is a tap on purpose.
 w=scene();finger(w,310,290);for(const gap of [60,150,299,299,299]){w.pass(gap);finger(w,310,290);assert.equal(w.pasted.length,0,gap+' ms');}
 w.pass(300);finger(w,310,290);assert.deepEqual(w.pasted,[{x:310,y:290}]);
 // A pen cannot hover either: two taps. A mouse can: its click pastes into a fight at once, and so does Enter.
 w=scene();w.tap({pointerType:'pen',clientX:310,clientY:290});assert.equal(w.pasted.length,0);assert.equal(w.context.pin(),'310,290');
 w=scene();w.tap({clientX:310,clientY:290});assert.deepEqual(w.pasted,[{x:310,y:290}]);assert.equal(w.context.pin(),null);
 w=scene();w.scene.fight=()=>true;w.fire('keydown',{key:'Enter'});assert.deepEqual(w.pasted,[{x:0,y:0}]);
 // A sticker waits, and a mouse click or Enter pastes somewhere: the paste is sent, nothing waits.
 w=scene();finger(w,310,290);w.tap({clientX:100,clientY:500});assert.equal(w.pasted.length,1);assert.equal(w.context.pin(),null);
 // A place the page knows to be under a shield is no fight: the tap goes to the server, which says so.
 w=scene();w.scene.fight=()=>'shield';finger(w,310,290);assert.equal(w.pasted.length,1);assert.equal(w.context.pin(),null);
 // A tap anywhere else moves on. On a free place it pastes at once, and the wait is over.
 w=scene();finger(w,310,290);w.pass(600);finger(w,100,500);assert.deepEqual(w.pasted,[{x:100,y:500}]);assert.equal(w.context.pin(),null);
 // On another fight it pins there instead, and nothing is sent.
 w=scene();finger(w,310,290);w.pass(600);finger(w,600,300);assert.equal(w.pasted.length,0);assert.equal(w.context.pin(),'600,300');
 // The wall dragged with a finger: the pin is a place on the wall and stays. (The stand-in wall is moved by hand: a
 // point of the screen is now the place 60 to the left and 40 up.)
 w=scene();finger(w,310,290);w.pass(600);
 w.fire('pointerdown',{pointerType:'touch',clientX:500,clientY:500});w.fire('pointermove',{pointerType:'touch',clientX:560,clientY:540});w.fire('pointerup',{pointerType:'touch',buttons:0,clientX:560,clientY:540});
 assert.equal(w.pasted.length,0);assert.equal(w.context.pin(),'310,290');
 w.context.world=(x,y)=>({x:x-60,y:y-40});
 w.pass(600);finger(w,372,331);assert.deepEqual(w.pasted,[{x:310,y:290}],'A tap on the sticker where it is drawn now');
 // Scrolled out of sight: a tap where it used to be on the screen is a tap on another place of the wall. Here that
 // place is free: the sticker is pasted there, on purpose, and never at the pin nobody can see.
 w=scene();finger(w,310,290);w.pass(600);w.context.world=(x,y)=>({x:x+2000,y});
 finger(w,310,290);assert.deepEqual(w.pasted,[{x:2310,y:290}]);assert.equal(w.context.pin(),null);
 // Zoomed out, the sticker is smaller than a finger: the tap may miss it by as much as a finger is wide, no more.
 w=scene();finger(w,310,290);w.context.pan(0,0,.2);assert.equal(w.context.reach,56);
 assert.equal(w.context.onPin({x:310+135,y:290}),true,'27 points of the screen off');assert.equal(w.context.onPin({x:310+145,y:290}),false,'29 points off');
 w.context.pan(0,0,1);assert.equal(w.context.onPin({x:310+45,y:290-45}),true);assert.equal(w.context.onPin({x:310+47,y:290}),false,'At full size the sticker itself is the target');
 // The bar of the sticker in hand, taller while a paste waits, must not lie over the waiting sticker: the page asks
 // whether it does (and moves the bar: fight-messages.test.mjs). Here the bar of a phone held upright, 20..355 by 388..511.
 {const bar={getBoundingClientRect:()=>({left:20,top:388,right:355,bottom:511})};w.context.canvas.getBoundingClientRect=()=>({left:0,top:0});w.context.screen=p=>({x:p.x,y:p.y});
  assert.equal(w.context.overPin(bar),false,'The sticker waits at 310,290: 46 points of it and 6 around end at 342');
  w.context.pan(0,0,1);w.context.screen=p=>({x:p.x,y:p.y+50});assert.equal(w.context.overPin(bar),true,'The wall dragged 50 down: its lower edge is under the bar');
  w.context.screen=p=>({x:p.x+200,y:p.y+200});assert.equal(w.context.overPin(bar),false,'Out to the right of the bar');
  // The wall's canvas does not start at the corner of the screen: the bar and the sticker are compared in the same frame.
  w.context.canvas.getBoundingClientRect=()=>({left:0,top:99});w.context.screen=p=>({x:p.x,y:p.y});assert.equal(w.context.overPin(bar),true,'310,290 of the canvas is 389 on the screen');}
 // The sticker waits straight, as every sticker lies since 10 October 2026, and the target is its square: a corner of
 // it is on it, a place past its side is not. (Turned by 45°, as a sticker in hand could be before, it was the other way round.)
 assert.equal(w.context.onPin({x:310+45,y:290+45}),true);assert.equal(w.context.onPin({x:310+60,y:290}),false);
 // A finger down on the waiting sticker: it is drawn once, where it waits. Down anywhere else: there too, as always.
 w.fire('pointerdown',{pointerType:'touch',clientX:315,clientY:295});assert.equal(w.context.inHand(),false);w.fire('pointercancel',{pointerType:'touch'});
 w.fire('pointerdown',{pointerType:'touch',clientX:100,clientY:500});assert.equal(w.context.inHand(),true);w.fire('pointercancel',{pointerType:'touch'});
 assert.equal(w.context.pin(),'310,290','A press that ended without a lift changes nothing');
 // The sticker just pasted is guarded first: a tap on it within the guard neither pastes nor pins.
 w=scene();w.scene.under=p=>fights(p)?{id:'new'}:null;w.context.justPasted('new');w.pass(200);finger(w,310,290);
 assert.equal(w.pasted.length,0);assert.equal(w.context.pin(),null);
 // So is a tap that came too soon after the sticker was taken in hand.
 w=wall();w.scene.fight=fights;w.context.arm('pepe',{x:310,y:290});w.pass(100);finger(w,310,290);assert.equal(w.context.pin(),null);assert.equal(w.pasted.length,0);
 // The page hidden: nothing waits for a player who is not looking.
 w=scene();finger(w,310,290);w.scene.hidden=true;w.on['document visibilitychange']();assert.equal(w.context.pin(),null);
 w=scene();finger(w,310,290);w.on['document visibilitychange']();assert.equal(w.context.pin(),'310,290','Looked at again: it is still there');
 // It goes when its paste is sent, when the sticker leaves the hand or another is taken, and with another tab.
 assert.match(app,/async function place\(p\)\{\n if\(busy\|\|!armed\)return;\n busy=true;nearSaid=0;unpin\(\);\n/);
 assert.match(app,/function disarm\(\)\{armed=null;pin=null;renderPlan\(\);/);
 assert.match(app,/function armSticker\(id,from=null\)\{[^\n]*\$\('#placementTools'\)\.hidden=false;pin=null;renderPlan\(\);/);
 assert.match(app,/function showTab\(name,fill=true\)\{[^\n]*featuredAutoplay\.refresh\(\);if\(name!=='wall'\)unpin\(\);\}\n/);
 // The wait is drawn on the wall as the sticker in hand is, and said in the bar. The bar holds the sticker, its name
 // and numbers, the one button that puts it down, and that row: nothing in it turns the sticker.
 assert.match(app,/\n if\(armed&&pin\)inked\(pin\);const held=inHand\(\)\?inked\(world\(pointer\.x,pointer\.y\)\):null;/);
 assert.match(html,/<div id="placementTools" class="placement-tools" hidden><img id="armedImage" alt=""><div><strong id="armedName"><\/strong><small id="armedStats"><\/small><span id="armedBurn" class="armed-burn" role="status" hidden><\/span><\/div><button id="cancelDraft" aria-label="Отменить наклейку">×<\/button><p id="armedPlan" class="placement-plan" role="status" hidden><\/p><\/div>/);
 // The row is as wide as the bar and under its first row; the bar is given a width to hold it. On a phone held
 // sideways, where the bar is narrow and stands beside the map, it takes the map's place for as long as it says this.
 assert.match(css,/\.placement-plan\{flex:1 1 100%;margin:0;/);assert.match(css,/\.placement-tools\.pinned\{flex-wrap:wrap;width:420px\}/);
 assert.match(css,/#view-wall \.placement-tools\.pinned\.aloft\{top:10px;bottom:auto!important\}/);
 assert.match(css,/#view-wall \.wall-viewport:has\(\.placement-tools\.pinned\) \.minimap-wrap\{display:none\}\n  #view-wall \.placement-tools\.pinned\{left:62px;max-width:calc\(100% - var\(--side\) - 86px\);width:auto;flex-wrap:nowrap\}\n  #view-wall \.placement-tools\.pinned>div,#view-wall \.placement-tools\.pinned>img\{display:none\}\n  #view-wall \.placement-tools\.pinned \.placement-plan\{flex:1 1 0;min-width:0;order:-1\}/);
});

// The owner's decision of 10 October 2026: stickers are not turned. Pasted at every angle they made a mess of the wall
// and left white gaps between them. The bar of the sticker in hand had a button «↻» in both clients, 15° a press, and
// nothing else ever turned one. Now nothing does: every sticker goes up straight, and the server refuses a paste that
// asks for a turn (refusals.test.mjs). A sticker on the wall still has its `rotation`, 0 for every new one: one pasted
// before may lie turned, and the drawing, hitTest and the rules read the field (mechanics.test.mjs).
test('stickers are not turned: neither client has a button, a key, a wheel or a gesture that turns the sticker in hand, neither sends a turn or speaks of one',async()=>{
 const xp=await readFile('public/xp.js','utf8'),xpHtml=await readFile('public/xp.html','utf8'),xpCss=await readFile('public/xp.css','utf8');
 // No control, by its name or by its sign, in the markup, the scripts or the styles of either client.
 for(const [name,text] of Object.entries({'index.html':html,'app.js':app,'wallfirst.css':css,'xp.html':xpHtml,'xp.js':xp,'xp.css':xpCss}))assert.ok(!/rotateDraft|[↻↺⟳⟲⤾⤿]|🔄|🔃/u.test(text),name);
 // The bar of the sticker in hand holds one button, the one that puts the sticker down.
 const bar=/<div id="placementTools"[^>]*>(.*?)<\/p><\/div>/.exec(html)[1],box=/<span id="armedBox"[^>]*>(.*?)<\/span>/.exec(xpHtml)[1];
 assert.deepEqual(bar.match(/<button[^>]*>/g),['<button id="cancelDraft" aria-label="Отменить наклейку">']);assert.deepEqual(box.match(/<button[^>]*>/g),['<button class="btn" id="cancelDraft" title="Отмена (Esc)">']);
 // The scripts, without their comments. There is no variable for a turn: `rotation` is read off a sticker (p.rotation)
 // and written once, as the 0 of the sticker in hand; the canvas is turned only to draw a sticker as it lies.
 for(const [name,text] of [['app.js',app],['xp.js',xp]]){
  const code=text.split('\n').filter(line=>!/^\s*\/\//.test(line)).join('\n');
  for(const m of code.matchAll(/(.?)\brotation\b(.{0,2})/g))assert.ok(m[1]==='.'||m[2]===':0',`${name}: «${m[0]}»`);
  assert.deepEqual([...new Set(code.match(/\w*rotat\w*/gi))].sort(),['rotate','rotation'],name);
  for(const m of code.matchAll(/\brotate\b.{0,30}/g))assert.ok(m[0].startsWith('rotate((p.rotation||0)*Math.PI/180)'),`${name}: «${m[0]}»`);
  assert.equal(code.split('rotation:0').length,2,name+': the sticker in hand, and nothing else');assert.ok(code.includes('rotation:0,stickerId:armed};'),name);
  assert.ok(!/\bdeg\b|Math\.atan2|\bangle\b/.test(code),name+': nothing measures a twist of two fingers or of the wheel');
 }
 // What a paste sends: the sticker and the place. One request in each client, and no turn in it.
 assert.ok(app.includes("action('place',{stickerId:id,x:p.x,y:p.y})"));assert.ok(xp.includes("action('place',{stickerId:id,x:w.x,y:w.y})"));
 for(const [name,text] of [['app.js',app],['xp.js',xp]])assert.equal(text.split("action('place',").length,2,name);
 // The wall's own listeners, run: every key a player might try, the wheel, two fingers twisted about a point. The
 // page keeps nothing called rotation, and nothing but Enter pasted.
 const w=wall();w.context.arm('pepe');w.pass(5000);
 for(const key of ['r','R','к','К','q','e','[',']','<','>',',','.','Tab',' ','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End','+','-'])for(const extra of [{},{shiftKey:true},{ctrlKey:true},{altKey:true}])w.fire('keydown',{key,...extra});
 assert.deepEqual(w.pasted,[]);
 if(w.on.wheel)for(const extra of [{},{shiftKey:true},{ctrlKey:true},{altKey:true}])w.fire('wheel',{deltaY:120,deltaX:40,...extra});
 w.fire('pointerdown',{pointerType:'touch',pointerId:1,clientX:250,clientY:300});w.fire('pointerdown',{pointerType:'touch',pointerId:2,clientX:350,clientY:300});
 for(let a=0;a<=Math.PI/2;a+=Math.PI/12){w.fire('pointermove',{pointerType:'touch',pointerId:1,clientX:300-50*Math.cos(a),clientY:300-50*Math.sin(a)});w.fire('pointermove',{pointerType:'touch',pointerId:2,clientX:300+50*Math.cos(a),clientY:300+50*Math.sin(a)});}
 w.fire('pointerup',{pointerType:'touch',pointerId:1,buttons:0});w.fire('pointerup',{pointerType:'touch',pointerId:2,buttons:0});
 assert.deepEqual(w.pasted,[]);assert.ok(!('rotation' in w.context),'A turn written by a listener would have been left here');
 w.fire('keydown',{key:'Enter'});assert.equal(w.pasted.length,1);
 // The words. Nothing a player reads in either client speaks of turning a sticker; the XP rules ended on a sentence
 // about it, and say what is left of that sentence.
 for(const [name,text] of Object.entries({'index.html':html,'app.js':app,'xp.html':xpHtml,'xp.js':xp}))assert.ok(!/поверн|повёрн|поворо|поворач|\d\s*°/i.test(text),name);
 assert.ok(xp.includes('\nПосле наклейки стикер не передвинуть.\n`;'));
});

test('after an extension the button stands switched off with the next price for a second and a half: three quick presses buy one',async()=>{
 const asks=[],timers=[],toasts=[],button={dataset:{extend:'p1'},disabled:false};let clock=5000,click,shown=0;
 const box={querySelector:()=>null,addEventListener:(type,fn)=>{assert.equal(type,'click');click=fn;}};
 const context={$:()=>box,document:{activeElement:null,body:{}},performance:{now:()=>clock},setTimeout:(fn,ms)=>timers.push([fn.name,ms]),num:String,asked:p=>p,
  action:(path,body)=>new Promise((resolve,reject)=>asks.push({path,body,resolve,reject})),toast:m=>toasts.push(m),refused(){},showTarget(){shown++;},
  // The page's memory of the wall is told of the longer shield, so that a square read a moment before does not take it back.
  wall:{legacy:false,extended:(...told)=>kept.push(told)}};
 const kept=[];
 runInNewContext("let placements=[{id:'p1',extensions:0}];"+piece('const EXTEND_PAUSE=','\n')+';'+piece("$('#targetInfo').addEventListener('click',async e=>{",'function armSticker(')
  +';this.look=()=>({extending,free:extendFree,pause:EXTEND_PAUSE,extensions:placements[0].extensions});',context);
 assert.equal(context.look().pause,1500);
 const press=()=>click({target:{closest:()=>button}}),answer=async(i,price)=>{asks[i].resolve({placementId:'p1',shieldUntil:9e12,extensions:i+1,price,nextPrice:price*2});await settle();};
 // Three quick presses: the first is on its way, the other two find an extension under way.
 press();press();press();assert.equal(asks.length,1);assert.equal(context.look().extending,'p1');
 await answer(0,21);
 assert.equal(context.look().extensions,1);assert.deepEqual(toasts,['Щит продлён за 21 ◎. Следующее продление — 42 ◎.']);assert.deepEqual(kept,[['p1',9e12,1]]);
 // The answer is here and the button says the next price: it is switched off for 1.5 s from this moment, and the
 // card is drawn again when that is over.
 assert.equal(context.look().extending,null);assert.equal(context.look().free,clock+1500);assert.deepEqual(timers,[['showTarget',1530]]);assert.ok(shown>0);
 for(const later of [0,150,400,949]){clock+=later;press();assert.equal(asks.length,1,'A press during the pause buys nothing');}
 // After it a press is a press at the price shown.
 clock+=1;press();assert.equal(asks.length,2);await answer(1,42);assert.equal(context.look().free,clock+1500);
 // A refusal switches nothing off: the next press may come at once.
 clock+=1500;press();asks[2].reject(Error('Не хватает монет'));await settle();assert.equal(toasts.at(-1),'Не хватает монет');
 press();assert.equal(asks.length,4);
 // The card draws the button switched off by the same clock.
 assert.ok(app.includes("data-extend=\"${esc(p.id)}\"${extending===p.id||performance.now()<extendFree?' disabled':''}"));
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
 const context={$,Date,Promise,TypeError,Error,Map,Object,dialog:{open:false},savePane:{update(){}},avatarPane:{update(){}},questsPane:{update(){}},payPane:{update(){}},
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
 // «Наклеить» starts, its answer is slow; «Забрать стикеры» starts after it and is answered first.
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
 for(const call of ["asked(action('place',{stickerId:id,x:p.x,y:p.y}))","asked(action('extend',{placementId:extending}))","asked(action('charge',{}))","asked(action(free==='daily'?'daily':free?'quests/open':'open',{collectionId:currentCase.id}))","asked(action('quests/claim',body))","asked(api('nick',{nick:next}))"])assert.ok(app.includes(call),call);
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
 const context={document:doc,window:{addEventListener:(type,fn)=>{listeners['window '+type]=fn;}},performance:{now:()=>now},startup:{run(){}},sync:()=>walls++,refreshState:()=>{states++;return Promise.resolve();}};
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
 const button={disabled:false,textContent:'',title:''};
 const context={$:()=>button,num:String,freeWay:()=>'',guestNote:()=>'Секунду: проверяем, что ты не робот…'};
 runInNewContext("let guest=true,balance=0,currentCase={id:'pepe-1',cost:149};"+piece('function armReveal(){','// The reel. The strip of stickers')+";this.arm=(g,b)=>{guest=g;balance=b;armReveal();};",context);
 context.arm(true,0);assert.deepEqual({...button},{disabled:true,textContent:'Секунду: проверяем, что ты не робот…',title:''});
 context.arm(false,50000);assert.deepEqual({...button},{disabled:false,textContent:'Открыть за 149 ◎',title:''});
 // Short of coins it says how many are missing, in words that fit a phone; the sentence is its tooltip.
 context.arm(false,100);assert.deepEqual({...button},{disabled:true,textContent:'Не хватает 49 ◎',title:'Недостаточно монет: кейс стоит 149 ◎, у тебя 100 ◎'});
 assert.match(app,/if\(spinState==='idle'&&\(guest\|\|!freeWay\(currentCase\)&&balance<currentCase\.cost\)\)return armReveal\(\);/);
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
 const context={$,showDialog:d=>{if(!d.open)d.showModal();},esc:String,num:String,remember(){},avatarTag:()=>'',badgeTag:()=>'',standing:()=>'1 ч',stickers:new Map(),api:(path)=>{asked.push(path);return answer;},guestNote:()=>'Нужны cookie: разреши их для этого сайта и обнови страницу.'};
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
 // In those places it stands at the bottom of the screen and in its middle, whatever the page under it says about the
 // strip and the case card: on a phone held sideways the wall's toast is moved left, and inside a dialog that put the
 // start of the message off the screen.
 assert.match(css,/dialog \.toast,\.wall-viewport:fullscreen \.toast\{bottom:24px!important;left:50%!important;/);
 assert.match(css,/body\[data-view=wall\] \.toast\{left:calc\(\(100vw - var\(--side\)\)\/2\);/,'The rule that moves it on the wall is still there, and is the one overridden');
 // On the whole screen an empty hand has a plain way back to the strip, and the button says what it does now.
 assert.match(html,/<button id="fullscreenLeave" class="fullscreen-leave" type="button" hidden>Выбрать стикер — выйти из полного экрана<\/button>/);
 assert.match(app,/function renderWholeScreen\(\)\{const on=!!wholeScreen\(\);\$\('#fullscreen'\)\.setAttribute\('aria-label',on\?'Выйти из полного экрана':'На весь экран'\);\$\('#fullscreenLeave'\)\.hidden=!on\|\|!!armed;\}/);
 for(const fn of ['armSticker','disarm'])assert.match(app,new RegExp(`function ${fn}\\([^\\n]*renderWholeScreen\\(\\);`),fn);
});

// The pictures of the stickers on the wall. An Image as a browser has it: `complete` until it is given an address,
// then not until it has come or failed.
function pictures(small=false){
 let now=1000;const made=[],started=[],sign={hidden:true,textContent:''},listeners={};let arrived=0;
 class Picture{constructor(){this.complete=true;this.naturalWidth=0;made.push(this);}set src(url){this.url=url;this.complete=false;started.push(this);}arrive(){this.complete=true;this.naturalWidth=128;this.onload();}fail(){this.complete=true;this.onerror();}}
 const context={Image:Picture,images:new Map(),SMALL:small,performance:{now:()=>now},imageArrived(){arrived++;},drawSoon(){},Math,Set,$:()=>sign,window:{addEventListener:(type,fn)=>{listeners[type]=fn;}},stickers:new Map(),placements:[]};
 runInNewContext("let armed=null,camera={x:16000,y:16000,zoom:1};"+piece('const PICTURE_RETRY=','function drawSoon()')+';this.image=image;this.pictureWatch=pictureWatch;this.pump=pumpPictures;this.view=ids=>{inView=new Set(ids);};this.arm=id=>{armed=id;};this.numbers={PICTURES_AT_ONCE,PICTURES_KEPT};this.waiting=()=>pictureQueue.length;this.out=()=>picturesOut;',context);
 // A sticker of a kind, standing `away` points from the middle of the view; all of them are on tiles in view unless a test says otherwise.
 const kind=(id,away=0)=>{const st={id,url:`/${id}.webp`};context.stickers.set(id,st);context.placements.push({stickerId:id,x:16000+away,y:16000});return st;};
 return {context,made,started,sign,listeners,kind,arrived:()=>arrived,pass:ms=>{now+=ms;},see:()=>context.view(context.placements.map(p=>p.stickerId)),draw:st=>context.image(st,context.placements.find(p=>p.stickerId===st.id))};
}

test('a picture that did not load is asked for again after 4 s, 15 s, a minute, then every two; the wall says so meanwhile',()=>{
 const {context,made,started,sign,listeners,kind,pass,see,draw}=pictures();
 const a=kind('a'),b=kind('b');context.placements.push({stickerId:'a',x:16000,y:16000});see();
 const asked=()=>started.filter(p=>p.url==='/a.webp').length;
 // Asked for once however often the wall is drawn; while it is on its way the wall says nothing for three seconds.
 draw(a);draw(a);draw(b);context.pump();assert.equal(made.length,2);assert.equal(started.length,2);
 context.pictureWatch();assert.equal(sign.hidden,true);
 pass(3500);context.pictureWatch();assert.equal(sign.hidden,false);assert.equal(sign.textContent,'Картинки стикеров загружаются…');
 started[1].arrive();started[0].fail();
 context.pictureWatch();assert.equal(sign.textContent,'Не все картинки загрузились. Пробую ещё раз…');assert.equal(sign.hidden,false);
 // The pauses: nothing before each one is over, one request when it is, however many times a second the wall looks.
 for(const pause of [4000,15000,60000,120000,120000]){
  const before=asked();
  pass(pause-100);for(let i=0;i<5;i++){context.pictureWatch();draw(a);context.pump();}
  assert.equal(asked(),before,`Not before ${pause} ms are over`);
  pass(100);for(let i=0;i<5;i++){context.pictureWatch();draw(a);context.pump();}
  assert.equal(asked(),before+1,`Once after ${pause} ms`);
  assert.equal(sign.hidden,false,'The sign does not blink while the picture is asked for again');
  started.at(-1).fail();
 }
 assert.equal(started.filter(p=>p.url==='/b.webp').length,1,'A picture that arrived is never asked for again');
 // The connection is back: no waiting out the pause.
 listeners.online();context.pictureWatch();assert.equal(asked(),7);
 // It arrives: the sign goes, and the wall draws the picture (a tile with a blank square is painted again).
 started.at(-1).arrive();context.pictureWatch();
 assert.equal(sign.hidden,true);assert.equal(draw(a).naturalWidth,128);
 assert.match(app,/else\{loaded=false;t\.fillStyle='#f4efff';/);
 assert.match(app,/setInterval\(\(\)=>\{if\(activeTab==='wall'&&!document\.hidden\)\{showTarget\(\);renderPlan\(\);pictureWatch\(\);drawSoon\(\);\}\},1000\);/);
 // Only pictures of stickers on the tiles in view are asked for again, and only they keep the sign up.
 context.view([]);started.length=0;context.images.get('b').failed=true;context.images.get('b').retryAt=0;
 context.pictureWatch();assert.equal(started.length,0);assert.equal(sign.hidden,true);
 const c=kind('c');context.view(['c']);draw(c);context.pump();started.at(-1).fail();context.pictureWatch();assert.equal(sign.hidden,false);
 pass(4000);context.view([]);context.pictureWatch();assert.equal(started.length,1,'Dragged out of view: not asked for again');assert.equal(sign.hidden,true);
 assert.match(html,/<span class="live-pill" id="picturesState" hidden><\/span>/);
});

test('pictures are fetched 96 at a time, the nearest to the middle of the view first; one nobody looks at any more loses its turn; the sign counts from the start of a download',()=>{
 const {context,started,sign,kind,arrived,pass,see,draw}=pictures(),N=context.numbers.PICTURES_AT_ONCE;
 assert.deepEqual({...context.numbers},{PICTURES_AT_ONCE:96,PICTURES_KEPT:1500});assert.equal(pictures(true).context.numbers.PICTURES_KEPT,600,'A phone keeps fewer');
 // Three times as many kinds of sticker on the tiles in view, drawn in the order the tiles are painted (far ones first here).
 const kinds=Array.from({length:3*N},(_,i)=>kind('k'+i,(3*N-i)*100));see();
 for(const k of kinds)draw(k);
 assert.equal(started.length,0,'Drawing a sticker starts nothing by itself: the frame that drew it does, once, for all of them');
 context.pump();
 assert.deepEqual(started.map(p=>p.url),Array.from({length:N},(_,i)=>`/k${3*N-1-i}.webp`),'The ones nearest the middle of the view');
 assert.equal(context.waiting(),2*N);assert.equal(context.out(),N);
 // One arrives: the next nearest starts, and the tiles are told a picture has come.
 started[0].arrive();assert.equal(started.length,N+1);assert.equal(started[N].url,`/k${2*N-1}.webp`);assert.equal(arrived(),1);assert.equal(context.out(),N);
 // One fails: its place is free too.
 started[1].fail();assert.equal(started.length,N+2);
 // The sticker in hand comes before any other, however far its picture's sticker is.
 const hand=kind('hand',99999);context.arm('hand');context.image(hand);started[2].arrive();assert.equal(started.at(-1).url,'/hand.webp');
 // The wall is dragged away: of the pictures still waiting only those the new view shows keep their turn.
 context.view(['k0','k1','k2']);started[3].arrive();
 assert.equal(started.at(-1).url,'/k2.webp');assert.equal(context.waiting(),2);assert.equal(context.images.has('k20'),false,'Forgotten, to be asked for anew if it is ever drawn again');
 assert.equal(context.images.has(`k${3*N-1}`),true,'One already here stays');
 // A picture that waited its turn for ten seconds is not «slow»: the three seconds run from when its download starts.
 const w=pictures(),many=Array.from({length:N+1},(_,i)=>w.kind('m'+i,i*10));w.see();for(const k of many)w.draw(k);w.context.pump();
 assert.equal(w.started.length,N);w.pass(10000);w.context.pictureWatch();assert.equal(w.sign.hidden,false,'The ones on their way are slow, and the sign says so');
 for(let i=0;i<N;i++)w.started[i].arrive();
 assert.equal(w.started.length,N+1);w.context.pictureWatch();assert.equal(w.sign.hidden,true,'Ten seconds in the queue, a moment on its way');
 w.pass(2900);w.context.pictureWatch();assert.equal(w.sign.hidden,true);w.pass(200);w.context.pictureWatch();assert.equal(w.sign.hidden,false);
 assert.equal(sign.hidden,true);
});

test('decoded pictures are kept up to a bound: the ones drawn longest ago go first, never one a tile in view shows',()=>{
 const {context,started,kind,see,draw}=pictures(true),kept=context.numbers.PICTURES_KEPT;
 const all=Array.from({length:kept+50},(_,i)=>kind('s'+i,i));
 // They come in groups, as a wall is walked: each group is in view while it loads.
 for(let from=0;from<all.length;from+=50){context.view(all.slice(from,from+50).map(k=>k.id));for(const k of all.slice(from,from+50))draw(k);context.pump();while(started.some(p=>!p.complete))started.find(p=>!p.complete).arrive();}
 context.view(all.slice(-50).map(k=>k.id));context.pump();
 assert.equal(context.images.size,kept);assert.equal(context.images.has('s0'),false,'The first drawn went first');assert.equal(context.images.has('s'+(kept+49)),true);
 // Drawn again, an old one is the freshest; and nothing in view is dropped however many are kept.
 draw(all[60]);for(let i=0;i<30;i++){const k=kind('n'+i,i);context.view([...all.slice(-50).map(k=>k.id),'n'+i]);draw(k);context.pump();started.at(-1).arrive();}
 context.pump();assert.equal(context.images.has('s60'),true);assert.equal(context.images.has('s75'),false);
 context.view([...context.images.keys()]);const extra=kind('one-more');draw(extra);context.view([...context.images.keys()]);context.pump();
 assert.equal(context.images.size,kept+1,'Everything is in view: the bound gives way');
});

test('far out a press with a sticker in hand pastes nothing: it brings the wall closer at that point, with a mouse, a finger and the keyboard; the paste is the press after',()=>{
 const scene=()=>{const w=wall();w.context.arm('pepe');w.pass(5000);w.scene.far=true;return w;};
 // A mouse click: no paste, the wall comes closer at the place pressed.
 let w=scene();w.tap({clientX:420,clientY:260});
 assert.equal(w.pasted.length,0);assert.deepEqual(w.came,[{x:420,y:260}]);
 // The second click of a double click lands on a wall that has just moved under it: it pastes nothing either.
 w.scene.far=false;w.pass(120);w.tap({clientX:420,clientY:260});assert.equal(w.pasted.length,0,'Within the guard of a sticker just taken in hand');
 w.pass(300);w.tap({clientX:420,clientY:260});assert.equal(w.pasted.length,0,'A burst is dropped whole');
 // A press made on purpose after that pastes, where it was made.
 w.pass(600);w.tap({clientX:500,clientY:300});assert.deepEqual(w.pasted,[{x:500,y:300}]);
 // A finger: the same, and from there a fight still takes two taps.
 w=scene();w.scene.fight=p=>Math.abs(p.x-300)<=60&&Math.abs(p.y-300)<=60;
 w.tap({pointerType:'touch',clientX:310,clientY:290});assert.equal(w.pasted.length,0);assert.deepEqual(w.came,[{x:310,y:290}]);assert.equal(w.context.pin(),null,'Nothing waits far out');
 w.scene.far=false;w.pass(900);w.tap({pointerType:'touch',clientX:310,clientY:290});assert.equal(w.pasted.length,0);assert.equal(w.context.pin(),'310,290','The first tap near pins');
 w.pass(600);w.tap({pointerType:'touch',clientX:312,clientY:292});assert.deepEqual(w.pasted,[{x:310,y:290}]);
 // The wall has come near and its squares have not: the page cannot know what a tap would fight, so a tap on a
 // place that looks free is a first tap too.
 w=scene();w.scene.far=false;w.scene.unseen=true;
 w.tap({pointerType:'touch',clientX:100,clientY:500});assert.equal(w.pasted.length,0);assert.equal(w.context.pin(),'100,500');
 w.scene.unseen=false;w.pass(600);w.tap({pointerType:'touch',clientX:100,clientY:500});assert.deepEqual(w.pasted,[{x:100,y:500}]);
 // A mouse pastes at once there, as it always has while a read was on its way: the server decides.
 w=scene();w.scene.far=false;w.scene.unseen=true;w.tap({clientX:100,clientY:500});assert.equal(w.pasted.length,1);
 // Enter: the middle of the view comes closer; pressed again later, it pastes there.
 w=scene();w.fire('keydown',{key:'Enter'});assert.equal(w.pasted.length,0);assert.deepEqual(w.came,[{x:400,y:300}]);
 w.scene.far=false;w.fire('keydown',{key:'Enter'});assert.equal(w.pasted.length,0,'Not at once');
 w.pass(600);w.fire('keydown',{key:'Enter'});assert.deepEqual(w.pasted,[{x:0,y:0}]);
 // A drag of a far wall is a drag, and with an empty hand a press picks what is under it, as always.
 w=scene();w.fire('pointerdown',{clientX:300,clientY:300});w.fire('pointermove',{clientX:340,clientY:300});w.fire('pointerup',{clientX:340,clientY:300,buttons:0});assert.equal(w.came.length,0);
 const empty=wall();empty.scene.far=true;empty.tap();assert.equal(empty.came.length,0);assert.equal(empty.picked.length,1);
 // A sticker taken in hand a moment ago: the tap that follows the card's is dropped before it can move the wall.
 w=wall();w.scene.far=true;w.context.arm('pepe',{x:300,y:300});w.pass(100);w.tap({clientX:300,clientY:300});assert.equal(w.came.length,0);
 // What comeNear itself does: the first zoom that shows real stickers, around the point pressed, said in the bar of the sticker in hand.
 const come=piece('function comeNear(at){','\n}');
 assert.match(come,/const z=nearZoom\(viewWidth,viewHeight\)/);assert.match(come,/nearSaid=t0\+NEAR_SAID;armedAt=t0;armedFrom=null;unpin\(\);renderPlan\(\);/);assert.match(come,/zoomTo\(from\*\(z\/from\)\*\*\(1-\(1-t\)\*\*3\),at\)/);
 assert.ok(!/place\(|toast\(/.test(come),'It pastes nothing, and says nothing over the wall');
});


test('the charge is asked for once: its button stays off until the answer, whatever the clock redraws',async()=>{
 const button={hidden:false,disabled:false,textContent:'',title:'',classList:{toggle(){}}},toasts=[],sent=[];let renders=0,states=0;
 const context={$:()=>button,Math,String,toast:m=>toasts.push(m),eventLog(){},setInterval(){},now:()=>1000,
  action:(path)=>{const h=held();sent.push({path,...h});return h.promise;},asked:p=>p.then(d=>{context.take(d);return d;}),
  refreshState:()=>{states++;return Promise.resolve();}};
 runInNewContext(piece('let charge=null,chargeBusy=false;','const shieldTimes=')+piece("$('#chargeButton').onclick=async()=>{","$('#headerLeaders').onclick")
  +";this.take=d=>{if(d.charge)charge=d.charge;};this.set=c=>{charge=c;renderCharge();};this.tick=renderCharge;this.press=()=>$('#chargeButton').onclick();",context);
 context.set({ready:6,max:6,every:600000,nextAt:0});
 assert.equal(button.disabled,false);assert.equal(button.textContent,'Забрать стикеры: 6 шт.');
 // Pressed: off at once, and the once-a-second redraw does not switch it back on while the request is on its way.
 const first=context.press();
 assert.equal(button.disabled,true);
 for(let i=0;i<3;i++)context.tick();
 assert.equal(button.disabled,true,'The clock redraws the text, not the state');
 // A second tap gets through no button and sends nothing.
 await context.press();assert.equal(sent.length,1);
 sent[0].resolve({stickers:[1,2,3,4,5,6],charge:{ready:0,max:6,every:600000,nextAt:601000}});await first;
 assert.deepEqual(toasts,['Бесплатные стикеры: +6 шт. в инвентаре.'],'The success message is not replaced by a refusal of a second request');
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
 // The end of a run: the dialog is open whatever happened to it, the strip is left where the run brought it, and only
 // after the beat is the prize shown. Until then the state is still «spinning», so the dialog stays shut meanwhile.
 assert.match(app,/sleep\(duration\+300\)\]\);if\(!dialog\.open\)dialog\.showModal\(\);track\.style\.transform=reelAt\(REEL_STOP,stop\);spinAnimation\.cancel\(\);spinAnimation=null;\n[^\n]*\n  if\(!reduced\)await sleep\(REEL_BEAT\);\n  reelIndex=REEL_STOP;spinState='won';/);

 // The reel: a strip of stickers whose left end stands under the marker, moved by shares of its own length. The page's
 // own numbers and functions are run on a strip drawn here to scale: `size` is the box, a sticker and its margin.
 const reel=runReel();
 const {REEL_TILES:tiles,REEL_START:first,REEL_STOP:prize,REEL_EDGE:edge}=reel.numbers;
 const share=transform=>Number(/^translateX\((-?[\d.e-]+)%\)$/.exec(transform)[1])/100;
 // The sticker under the marker and how far across it the marker is, for a strip moved by `transform` in a box.
 const under=(transform,size)=>{const pitch=size.item+2*size.margin,left=size.shell/2+share(transform)*tiles*pitch,at=(size.shell/2-left)/pitch,i=Math.floor(at),across=(at-i)*pitch;return across>=size.margin&&across<=size.margin+size.item?{i,across:(across-size.margin)/size.item}:{i:-1};};
 const desk={shell:988,item:150,margin:5},phone={shell:335,item:108,margin:4},narrow={shell:278,item:108,margin:4},wide={shell:1900,item:150,margin:5};
 assert.equal(tiles,53);assert.equal(first,4);assert.equal(prize,48);
 for(const size of [desk,phone,narrow,wide]){
  // At rest: the fifth sticker before a run, the prize after it, each by its middle.
  for(const [i,name] of [[first,'before a run'],[prize,'after it']]){const u=under(reel.at(i),size);assert.equal(u.i,i,name);assert.ok(Math.abs(u.across-.5)<1e-9,name);}
  // A run ends on the prize wherever across it the stop was drawn, edge to edge, and never nearer to an edge than that.
  for(const stop of [edge,.2,.5,.8,1-edge]){
   const frames=reel.frames(stop),start=under(frames[0].transform,size),end=under(frames.at(-1).transform,size);
   assert.equal(start.i,first);assert.ok(Math.abs(start.across-.5)<1e-9,'A run starts from where the strip stood');
   assert.equal(end.i,prize,`stop ${stop} in a box of ${size.shell}`);
   assert.ok(end.across>.03&&end.across<.97,'The marker is inside the sticker, clear of its edge');
   // The way there only goes forward, sticker after sticker, and never past the prize.
   let last=first-.5;for(const f of frames){const at=-share(f.transform)*tiles;assert.ok(at>=last-1e-9&&at<=prize+1);last=at;}
  }
 }
 // A phone turned or a window resized while the reel runs: the frames are shares of the strip, not pixels, so the very
 // same frames, counted once at the start, end on the prize in the new box too. Nothing is measured and nothing
 // has to be counted again; the pixels the old reel counted at the start led to another sticker after a turn.
 const frames=reel.frames(.31);
 for(const f of frames){assert.deepEqual(Object.keys(f),['transform']);assert.match(f.transform,/^translateX\(-?[\d.e-]+%\)$/);}
 assert.equal(under(frames.at(-1).transform,desk).i,prize);assert.equal(under(frames.at(-1).transform,phone).i,prize);assert.equal(under(frames.at(-1).transform,narrow).i,prize);
 assert.ok(Math.abs(under(frames.at(-1).transform,desk).across-under(frames.at(-1).transform,phone).across)<.03,'And at the same place across it');
 const stalePixels=share(frames.at(-1).transform)*tiles*(desk.item+2*desk.margin),phonePitch=phone.item+2*phone.margin;
 assert.notEqual(Math.floor(-stalePixels/phonePitch),prize,'In pixels the same stop would be another sticker on the phone');
 assert.ok(!/ResizeObserver\(\(\)=>\{const track=\$\('#reelTrack'\)/.test(app)&&!app.includes('reelStops'),'No stop is measured from the page any more');
 assert.match(app,/spinAnimation=track\.animate\(reduced\?\[\{transform:reelAt\(REEL_STOP\),opacity:0\},\{transform:reelAt\(REEL_STOP\),opacity:1\}\]:reelFrames\(stop\),\{duration,easing:'linear',fill:'forwards'\}\);/);
 assert.match(app,/duration=reduced\?350:REEL_TIME,stop=reduced\?\.5:REEL_EDGE\+Math\.random\(\)\*\(1-2\*REEL_EDGE\);/);
 assert.match(app,/reelIndex=-1;\$\('#reelTrack'\)\.style\.transform='translateX\(0\)';\$\('#reelTrack'\)\.innerHTML='';/);
 // What makes a share a sticker: the strip starts under the marker and is nothing but its stickers, all one width with
 // one margin on both sides — in the style sheet, at every size it has rules for.
 const sheet=readFileSync('public/cases.css','utf8'),rule=sel=>{const all=[...sheet.matchAll(new RegExp('(?:^|[}\\n{])\\s*'+sel.replace(/[.\\[\\]]/g,'\\$&')+'\\{([^}]*)\\}','g'))].map(m=>m[1]);assert.ok(all.length,sel);return all;};
 for(const part of ['position:absolute','left:50%','display:flex','gap:0','width:max-content','padding:0','margin:0'])assert.ok(rule('.reel-track')[0].split(';').includes(part),'.reel-track '+part);
 const items=rule('.reel-item');assert.equal(items.length,2,'One rule for a desk, one for a phone');
 for(const text of items){assert.match(text,/(?:^|;)width:\d+px(?:;|$)/);assert.match(text,/(?:^|;)margin:0 \d+px(?:;|$)/,'The same margin left and right');}
 assert.ok(items[0].split(';').includes('flex:none')&&items[0].split(';').includes('box-sizing:border-box'));
 assert.ok(rule('.roulette-marker')[0].split(';').includes('left:50%')&&rule('.roulette-marker')[0].split(';').includes('margin-left:-1px'),'The middle of the marker is the middle of the box');
 // The numbers above are the sheet's own.
 const px=(text,name)=>Number(new RegExp('(?:^|;)'+name+':(?:0 )?(\\d+)px').exec(text)[1]);
 assert.deepEqual([px(items[0],'width'),px(items[0],'margin')],[desk.item,desk.margin]);assert.deepEqual([px(items[1],'width'),px(items[1],'margin')],[phone.item,phone.margin]);
 // A low window has the phone's reel whatever its width; its rule is under the same law: one width, one margin on both sides.
 const low=/@media\(max-height:520px\)\{[^@]*?\n  \.case-dialog \.reel-item\{([^}]*)\}/.exec(sheet)[1];
 assert.match(low,/(?:^|;)margin:0 \d+px(?:;|$)/);assert.deepEqual([px(low,'width'),px(low,'margin')],[phone.item,phone.margin]);
 assert.equal([...sheet.matchAll(/\.reel-item\{[^}]*(?:width|margin)[^}]*\}/g)].length,3,'No other rule gives a sticker of the reel a width or a margin');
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

// ---- the strip of stickers and its arrows ----------------------------------------------------------------------
// The arrows' own code, run on a strip that only knows its numbers: n cards of the given width in a row, the first one
// `pad` from the start, a window `width` wide. scrollTo arrives at once. now, the timers and the frames are moved by hand.
function strip({n=37,card=87.5,gap=8,width=1138,pad=0,clear=34,arrow=26,calm=false}={}){
 let now=5000,focused=null;const timers=new Map(),on={},scrolls=[];let ids=0,frames=[];
 // A frame: what was asked for before it runs now; what those ask for waits for the next one.
 const frame=()=>{const run=frames;frames=[];for(const fn of run)fn();};
 const classes=()=>{const set=new Set();return {add:c=>set.add(c),remove:c=>set.delete(c),contains:c=>set.has(c)};};
 const button=way=>({dataset:{stripTurn:String(way)},hidden:true,offsetWidth:arrow,classList:classes(),listeners:{},addEventListener(type,fn){this.listeners[type]=fn;},
  closest(){return this;},getBoundingClientRect(){const left=way<0?25:25+width-arrow;return {left,right:left+arrow,top:700,bottom:782};}});
 const previous=button(-1),next=button(1),cards=[];
 const grid={scrollLeft:0,clientWidth:width,get scrollWidth(){return Math.max(width,2*pad+cards.length*card+(cards.length-1)*gap);},
  getBoundingClientRect:()=>({left:25,right:25+width}),querySelectorAll:()=>cards,addEventListener:(type,fn)=>{on[type]=fn;},focus(){focused=grid;},closest:()=>null,
  parentElement:{addEventListener:(type,fn,down)=>{on['strip '+type]=fn;on[type+' on the way down']=down;}},
  scrollTo({left,behavior}){scrolls.push({left,behavior});grid.scrollLeft=left;}};
 const fill=count=>{cards.length=0;for(let i=0;i<count;i++)cards.push({closest:()=>null,getBoundingClientRect:()=>{const left=25+pad+i*(card+gap)-grid.scrollLeft;return {left,right:left+card,width:card};}});grid.scrollLeft=Math.max(0,Math.min(grid.scrollLeft,grid.scrollWidth-width));};
 // A click as the strip's own box gets it on the way down: on what, where, and by a pointer (detail 1) or the keyboard (0).
 const click=(target,x,detail=1)=>{const e={target,detail,clientX:x,clientY:740,taken:false,preventDefault(){},stopPropagation(){this.taken=true;}};on['strip click'](e);return e.taken;};
 fill(n);
 const document={querySelectorAll:()=>[previous,next],get activeElement(){return focused;}};
 const context={$:()=>grid,document,performance:{now:()=>now},Map,Math,Number,parseFloat,
  setTimeout:(fn,ms)=>{timers.set(++ids,{fn,at:now+ms});return ids;},clearTimeout:id=>timers.delete(id),requestAnimationFrame:fn=>{frames.push(fn);return 0;},cancelAnimationFrame(){},
  getComputedStyle:()=>({scrollPaddingLeft:clear+'px'}),matchMedia:()=>({matches:calm}),MutationObserver:class{constructor(fn){on.drawn=fn;}observe(){}}};
 runInNewContext('let stripWheel=0;const STRIP_GAP=8;'+piece('function stripWheelTurn(e){','// Whole tiles only')+piece('const STRIP_LINGER=','function beep(')+';this.arrows=stripArrows;this.linger=STRIP_LINGER;this.wheelTurn=stripWheelTurn;',context);
 // What the player sees of the arrows (one that has faded is not seen), and the cards that stand whole between them.
 const shows=()=>({previous:!previous.hidden&&!previous.classList.contains('spent'),next:!next.hidden&&!next.classList.contains('spent')});
 const whole=()=>{const lo=25+(shows().previous?arrow:0),hi=25+width-(shows().next?arrow:0);return cards.map((c,i)=>{const r=c.getBoundingClientRect();return r.left>=lo-.01&&r.right<=hi+.01?i:-1;}).filter(i=>i>=0);};
 return {grid,previous,next,cards,scrolls,context,fill,whole,shows,max:()=>grid.scrollWidth-width,
  on,click,press:b=>click(b,b.getBoundingClientRect().left+arrow/2),
  // A press that only begins (a card is pressed, a finger is put down to drag), and a turn of the wheel over the strip.
  down:(target,x)=>on['strip pointerdown']({target,clientX:x,clientY:740}),wheel:()=>context.wheelTurn({currentTarget:grid,deltaX:0,deltaY:10,preventDefault(){}}),focus:b=>{focused=b;},focused:()=>focused,
  // A finger: the arrows let touches through, so the click is on the card that lies at that place.
  tap:x=>click(cards.find(c=>{const r=c.getBoundingClientRect();return x>=r.left&&x<=r.right;})||grid,x),
  // Time passes: the timers that are due run in their order.
  pass(ms){const end=now+ms;for(;;){const due=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;timers.delete(due[0]);now=due[1].at;due[1].fn();}now=end;},
  frame,scrolled(left){grid.scrollLeft=left;on.scroll();frame();},ended(){on.scrollend({currentTarget:grid});},drawn(count){fill(count);on.drawn();}};
}

test('the strip shows an arrow only while a card is out of sight that way, and none when it is empty or fits',()=>{
 const s=strip();s.context.arrows();
 assert.deepEqual(s.shows(),{previous:false,next:true},'at the start');
 s.scrolled(400);assert.deepEqual(s.shows(),{previous:true,next:true},'scrolled by a finger or the wheel');
 s.scrolled(s.max());s.pass(0);assert.deepEqual(s.shows(),{previous:true,next:false},'at the end');
 s.scrolled(0);assert.deepEqual(s.shows(),{previous:false,next:true},'back at the start');
 // Drawn again with what fits, and with nothing: no arrows. Drawn again with more than fits: the right one is back.
 s.drawn(12);assert.deepEqual(s.shows(),{previous:false,next:false},'twelve cards in a row for twelve');
 s.drawn(13);assert.deepEqual(s.shows(),{previous:false,next:true},'one more than fits');
 s.drawn(0);assert.deepEqual(s.shows(),{previous:false,next:false},'an empty strip');
 // The stacked layout: the strip has 3px at each end and the browser's own snapping stops it 3px in. That is still the start.
 const phone=strip({card:104,width:237,pad:3,clear:40,arrow:32});phone.scrolled(3);
 assert.deepEqual(phone.shows(),{previous:false,next:true});
 phone.scrolled(phone.max());phone.pass(0);assert.deepEqual(phone.shows(),{previous:true,next:false});
});

test('a press on an arrow turns the strip by what is in sight, onto a card standing clear of the left arrow',()=>{
 const s=strip(),pitch=95.5;s.context.arrows();
 // Twelve tiles in sight, the twelfth under the right arrow: it becomes the first whole one.
 s.press(s.next);assert.deepEqual(s.scrolls.at(-1),{left:11*pitch-34,behavior:'smooth'});
 // A second press while the first turn is still under way adds to it, wherever the strip is at that moment.
 s.grid.scrollLeft=300;s.press(s.next);assert.equal(s.scrolls.at(-1).left,22*pitch-34);
 // The turn is over once the strip has stood still: the next press starts from where it stands. The end is the end.
 s.scrolled(22*pitch-34);s.pass(200);s.press(s.next);assert.equal(s.scrolls.at(-1).left,s.max());
 s.scrolled(s.max());s.pass(2000);assert.deepEqual(s.shows(),{previous:true,next:false});
 // Back: the card that lay under the left arrow becomes the last whole one before the right arrow.
 s.press(s.previous);assert.equal(s.scrolls.at(-1).left,15*pitch-34);
 s.scrolled(15*pitch-34);s.pass(200);assert.deepEqual(s.whole(),[15,16,17,18,19,20,21,22,23,24,25]);
 s.press(s.previous);s.scrolled(s.scrolls.at(-1).left);s.pass(200);s.press(s.previous);assert.equal(s.scrolls.at(-1).left,0);
 // The strip is drawn again while it turns (an answer about the account came): that stops it where it is. Two frames
 // later (sooner the browser would stop it again) it is sent on to the same place.
 const drawn=strip();drawn.context.arrows();drawn.press(drawn.next);drawn.grid.scrollLeft=250;drawn.drawn(37);
 assert.equal(drawn.scrolls.length,1);drawn.frame();assert.equal(drawn.scrolls.length,1);drawn.frame();
 assert.equal(drawn.scrolls.length,2);assert.deepEqual(drawn.scrolls[1],drawn.scrolls[0]);
 // It has arrived and the browser says so: the turn is over. Drawn again while it stands, the strip is left alone.
 drawn.scrolled(drawn.scrolls[1].left);drawn.ended();drawn.drawn(38);drawn.frame();drawn.frame();assert.equal(drawn.scrolls.length,2);
 // A scroll that ended short of the place (the redraw cut it) does not end the turn; a browser that never says that
 // a scroll has ended forgets the turn a second after the strip last moved.
 const cut=strip();cut.context.arrows();cut.press(cut.next);cut.grid.scrollLeft=250;cut.ended();cut.drawn(37);cut.frame();cut.frame();assert.equal(cut.scrolls.length,2);
 cut.scrolled(cut.scrolls[1].left);cut.pass(999);cut.drawn(37);cut.frame();cut.frame();assert.equal(cut.scrolls.length,3);
 cut.pass(1001);cut.drawn(37);cut.frame();cut.frame();assert.equal(cut.scrolls.length,3);
 // A card pressed, a finger put down or the wheel turned during the turn: the strip is the hand's again, and a
 // strip drawn again after that stays where it is. A press that begins on an arrow is the next press of the series.
 for(const act of [t=>t.down(t.cards[3],25+300),t=>t.wheel()]){const t=strip();t.context.arrows();t.press(t.next);t.grid.scrollLeft=250;act(t);const n=t.scrolls.length;t.drawn(37);t.frame();t.frame();t.pass(2000);assert.equal(t.scrolls.length,n);}
 const again=strip();again.context.arrows();again.press(again.next);again.grid.scrollLeft=250;again.down(again.next,25+1138-13);again.press(again.next);assert.equal(again.scrolls.at(-1).left,22*pitch-34);
 // «Reduce motion»: the strip is put there in one step.
 const calm=strip({calm:true});calm.context.arrows();calm.press(calm.next);assert.equal(calm.scrolls.at(-1).behavior,'auto');
 // Whatever the window, going right and then left shows every card whole and clear of the arrows at some stop.
 for(const shape of [{},{width:882,card:90.9},{width:572,card:88.7,clear:40,arrow:32},{width:328,card:104,clear:40,arrow:32},{width:750,card:120,gap:10,pad:3},{width:237,card:104,pad:3,clear:40,arrow:32},{width:402,card:104,pad:3,clear:40,arrow:32},{n:13},{n:14,width:1618}]){
  for(const way of ['next','previous']){
   const t=strip(shape),seen=new Set();if(way==='previous')t.grid.scrollLeft=t.max();t.context.arrows();t.pass(0);
   for(let i=0;i<200;i++){for(const c of t.whole())seen.add(c);if(!t.shows()[way])break;const from=t.grid.scrollLeft;t.press(t[way]);t.scrolled(t.scrolls.at(-1).left);t.pass(200);assert.notEqual(t.grid.scrollLeft,from,'every press moves the strip');}
   assert.equal(t.grid.scrollLeft,way==='next'?t.max():0,JSON.stringify(shape)+' '+way+' reaches the end');
   assert.equal(seen.size,t.cards.length,JSON.stringify(shape)+' '+way+': every card was whole at some stop');
  }
 }
});

test('an arrow that is needed no more after its own press takes the presses that follow instead of the card under it',()=>{
 const s=strip();s.grid.scrollLeft=s.max()-200;s.context.arrows();
 s.focus(s.next);s.press(s.next);s.scrolled(s.max());
 // At the end, just pressed: it fades but is still there, and a press on it scrolls nothing.
 assert.equal(s.next.hidden,false);assert.equal(s.next.classList.contains('spent'),true);
 const turns=s.scrolls.length;
 for(let i=0;i<5;i++){s.pass(400);s.press(s.next);assert.equal(s.next.hidden,false,'press '+i+' of a series still lands on the arrow');}
 assert.equal(s.scrolls.length,turns);
 // Left alone for the time of STRIP_LINGER it goes, and the keyboard's place goes to the strip.
 s.pass(s.context.linger-1);assert.equal(s.next.hidden,false);
 s.pass(2);assert.equal(s.next.hidden,true);assert.equal(s.next.classList.contains('spent'),false);assert.equal(s.focused(),s.grid);
 // Needed again within that time (the player went back): it is an arrow again at once.
 s.scrolled(s.max()-200);s.press(s.next);s.scrolled(s.max());assert.equal(s.next.classList.contains('spent'),true);
 s.scrolled(s.max()-300);assert.deepEqual(s.shows(),{previous:true,next:true});
 // An arrow that nobody pressed goes at once: the strip was drawn again with fewer cards.
 const t=strip({n:13});t.context.arrows();assert.equal(t.next.hidden,false);t.drawn(12);assert.equal(t.next.hidden,true);
});

test('a tap on an arrow is the arrow\'s by where it fell, though a finger\'s touches go through it to the strip',()=>{
 // The arrows let touches through (pointer-events:none under a finger), so that a swipe begun on one drags the strip.
 // The tap that follows is a click on the card under the arrow: it is taken on its way down and never reaches the card.
 const s=strip({card:104,width:237,pad:3,clear:40,arrow:32});s.context.arrows();
 assert.equal(s.on['click on the way down'],true,'the click is met on its way down, before the card and the page hear of it');
 assert.equal(s.tap(25+237-16),true,'a tap on the right arrow is taken');assert.equal(s.scrolls.length,1);
 s.scrolled(s.scrolls.at(-1).left);s.pass(200);
 // A tap on the open part of a card is the card's: it is let through untouched.
 assert.equal(s.tap(25+100),false);assert.equal(s.scrolls.length,1);
 // The left arrow shows now: a tap there is taken too. Where no arrow shows, the tap is the card's.
 assert.equal(s.tap(25+16),true);assert.equal(s.scrolls.length,2);
 s.scrolled(0);s.pass(3000);assert.equal(s.previous.hidden,true);assert.equal(s.tap(25+16),false,'no arrow at the start: the first card takes its own tap');
 // At the end the faded arrow still takes taps for a moment, and scrolls nothing; then the last card takes them.
 s.scrolled(s.max()-50);s.pass(3000);assert.equal(s.tap(25+237-16),true);s.scrolled(s.max());
 const turns=s.scrolls.length;assert.equal(s.tap(25+237-16),true,'the tap after the last turn lands on the faded arrow');assert.equal(s.scrolls.length,turns);
 s.pass(s.context.linger+1);assert.equal(s.tap(25+237-16),false,'a moment later the place is the last card\'s again');
 // Enter on a card that has the keyboard is that card's, wherever the browser says the click was.
 s.scrolled(200);s.pass(3000);assert.equal(s.click(s.cards[2],25+237-16,0),false);
});

test('a card reached by the keyboard is made whole in sight; one pressed with a mouse or a finger is left where it is',()=>{
 const s=strip(),pitch=95.5;s.context.arrows();
 // The card takes the keyboard (by Tab: the browser marks it :focus-visible) or is merely pressed.
 const focus=(i,keyboard=true)=>s.on.focusin({currentTarget:s.grid,target:{closest:()=>({matches:()=>keyboard,previousElementSibling:s.cards[i-1]||null,nextElementSibling:s.cards[i+1]||null,getBoundingClientRect:s.cards[i].getBoundingClientRect})}});
 focus(3);assert.equal(s.scrolls.length,0,'whole in sight: nothing moves');
 // The twelfth lies under the right arrow, and the browser leaves a card that is partly in sight where it is.
 focus(11);assert.deepEqual(s.scrolls.at(-1),{left:11*pitch-34,behavior:'smooth'});
 // Shift+Tab from there: the one before it is under the left arrow.
 s.scrolled(11*pitch-34);focus(10);assert.equal(s.scrolls.at(-1).left,10*pitch-34);
 const turns=s.scrolls.length;focus(25,false);assert.equal(s.scrolls.length,turns,'a pressed card is not moved from under the press');
 // At either end of the strip there is no arrow on that side: the first and the last card stand as they are.
 s.scrolled(0);focus(0);s.scrolled(s.max());focus(36);assert.equal(s.scrolls.length,turns);
});

test('the arrows lie over the strip, outside everything a click can take a sticker with, and are named',()=>{
 const row=/<div class="favorite-row">([\s\S]*?)<\/section>/.exec(html)[1];
 assert.match(row,/^<div class="favorite-strip"><button class="strip-arrow previous" type="button" data-strip-turn="-1" aria-controls="featuredStickers" aria-label="Предыдущие стикеры" title="Предыдущие стикеры" hidden>‹<\/button><button class="strip-arrow next" type="button" data-strip-turn="1" aria-controls="featuredStickers" aria-label="Следующие стикеры" title="Следующие стикеры" hidden>›<\/button><div class="favorite-grid" id="featuredStickers" tabindex="0"[^>]*><\/div><\/div><button class="favorite-all" data-tab="collection"/);
 // The page acts on a click by the data- attribute of what was clicked or of what it stands in. The arrows carry none
 // of those and stand in nothing that does, so a press on one takes no sticker in hand, opens no page and no case.
 const acted=[...app.matchAll(/closest\('\[(data-[a-z-]+)\]'\)/g)].map(m=>m[1]).filter(name=>name!=='data-strip-turn');
 for(const name of ['data-arm','data-tab','data-case','data-browse'])assert.ok(acted.includes(name),name);
 const arrows=/<div class="favorite-strip">(<button[\s\S]*?)<div class="favorite-grid"/.exec(html)[1],around=html.slice(html.indexOf('<section class="panel favorites-panel"'),html.indexOf('<div class="favorite-strip">'));
 for(const name of acted){assert.ok(!arrows.includes(name+'='),name+' on an arrow');assert.ok(!/<(section|div)[^>]*data-(arm|tab|case|browse|daily|report)/.test(around),'the panel itself is no button');}
 // Their own code only scrolls: it was run above with nothing but the strip in reach (no armSticker, no place, no setTab).
 // A press is taken on its way down and goes no further, so the page's own handler of clicks never hears of it.
 const own=piece('const STRIP_LINGER=','function beep(');
 assert.match(own,/\$\('#featuredStickers'\)\.parentElement\.addEventListener\('click',e=>\{[^\n]*if\(!b\)return;e\.preventDefault\(\);e\.stopPropagation\(\);stripTurn\(b\);\},true\);/);
 for(const name of ['armSticker','place(','setTab','action(','api('])assert.ok(!own.includes(name),name);
 // They are drawn again by themselves whenever the strip is: renderFavorites does not have to know them.
 assert.match(own,/new MutationObserver\(\(\)=>\{stripArrows\(\);if\(stripAim===null\)return;[^\n]*\}\)\.observe\(\$\('#featuredStickers'\),\{childList:true\}\);/);
 assert.match(app,/setProperty\('--fit',[^;]*;stripArrows\(\);\}\)\.observe\(\$\('#featuredStickers'\)\);/);
 // They lie over the ends of the strip and take no room in the row: nothing moves when one shows or goes.
 assert.match(css,/#view-wall \.favorite-strip\{--arrow:26px;position:relative;display:flex;flex:1;min-width:0;min-height:0\}/);
 assert.match(css,/#view-wall \.strip-arrow\{position:absolute;z-index:2;top:3px;bottom:8px;width:var\(--arrow\);/);
 assert.match(css,/#view-wall \.strip-arrow\.previous\{left:0\}\n#view-wall \.strip-arrow\.next\{right:0\}/);
 // The look of «Все»: the same border, corners, ground and colour; as tall as a card in each layout.
 const all=/#view-wall \.favorite-all\{[^}]*\}/.exec(css)[0],one=/#view-wall \.strip-arrow\{[^}]*\}/.exec(css)[0]+/#view-wall \.strip-arrow::before\{[^}]*\}/.exec(css)[0];
 for(const same of ['border:1px solid #364157','border-radius:10px','background:#161b24','color:var(--accent-text,#b8c4ff)'])assert.ok(all.includes(same)&&one.includes(same),same);
 // That face is drawn inside the button; the button's own box is a patch of the panel's colour, 3px wider all round,
 // so the card under it ends in a clean gap and shows at no rounded corner.
 assert.match(one,/border:0;background:var\(--surface,#18191b\);box-shadow:0 0 0 3px var\(--surface,#18191b\);/);assert.match(one,/::before\{content:"";position:absolute;z-index:-1;inset:0;/);
 assert.match(css,/#view-wall \.favorite-all:hover\{color:#fff;border-color:#5b6b8c\}/);assert.match(css,/#view-wall \.strip-arrow:hover\{color:#fff\}\n#view-wall \.strip-arrow:hover::before\{border-color:#5b6b8c\}/);
 assert.match(css,/#view-wall \.favorite-all\{height:82px;margin-top:1px\}\n  #view-wall \.strip-arrow\{top:1px;bottom:auto;height:82px\}/);
 assert.match(css,/#view-wall \.favorite-card,#view-wall \.favorite-all,#view-wall \.strip-arrow\{height:60px\}/);
 // Every tile is whole: the strip's inner height (its own, less the padding and the two 1px borders) holds the heading,
 // the gap under it, the tile and the 1px the row keeps above and below it. The buttons of the heading are no taller than it.
 assert.match(css,/#view-wall \.favorites-panel\{position:absolute;left:12px;right:12px;bottom:12px;z-index:8;height:var\(--strip\);min-height:0;margin:0;padding:9px 12px 10px;/);
 assert.match(css,/#view-wall \.favorites-panel \.panel-heading\{height:20px;margin:0 0 7px;font-size:11px\}\n  #view-wall \.charge-button,#view-wall \.quests-chip\{box-sizing:border-box;height:20px;padding-top:0;padding-bottom:0\}/);
 assert.ok(132-9-10-2>=20+7+82+2);
 assert.match(css,/#view-wall \.favorites-panel\{display:flex;flex-direction:row;align-items:stretch;gap:10px;padding:7px 10px\}/);assert.ok(78-7-7-2>=60+2);
 // The strip stops one gap clear of the left arrow; a finger gets a wider arrow.
 assert.match(css,/#view-wall \.favorite-strip \.favorite-grid\{scroll-padding-inline:calc\(var\(--arrow\) \+ 8px\)\}/);
 assert.match(css,/@media\(pointer:coarse\)\{#view-wall \.favorite-strip\{--arrow:32px\}#view-wall \.strip-arrow\{pointer-events:none\}\}/);
 // A phone held upright: the strip is two cards wide, the arrows took a third of it and a press brought one card.
 // Under a finger there the arrows are not drawn, the strip stops flush with its edge, and the edge fades on the side
 // where stickers are out of sight: the side the script marks by leaving that arrow's `hidden` off.
 const upright=css.slice(css.indexOf('@media(max-width:559px) and (pointer:coarse){'));
 assert.match(upright,/^@media\(max-width:559px\) and \(pointer:coarse\)\{\n  #view-wall \.strip-arrow\{display:none\}\n  #view-wall \.favorite-strip \.favorite-grid\{scroll-padding-inline:0\}\n/);
 assert.match(upright,/#view-wall \.favorite-strip:has\(\.strip-arrow\.next:not\(\[hidden\]\)\) \.favorite-grid\{[^}]*mask-image:linear-gradient\(90deg,#000 calc\(100% - 36px\),#0000\)\}/);
 assert.match(upright,/#view-wall \.favorite-strip:has\(\.strip-arrow\.previous:not\(\[hidden\]\)\) \.favorite-grid\{[^}]*mask-image:linear-gradient\(90deg,#0000,#000 36px\)\}/);
 assert.match(upright,/#view-wall \.favorite-strip:has\(\.strip-arrow\.previous:not\(\[hidden\]\)\):has\(\.strip-arrow\.next:not\(\[hidden\]\)\) \.favorite-grid\{[^}]*mask-image:linear-gradient\(90deg,#0000,#000 36px,#000 calc\(100% - 36px\),#0000\)\}\n\}/);
 // An arrow that is not drawn has no place on the screen: a tap at the strip's edge is the card's (stripArrowAt asks where the arrow lies).
 assert.match(app,/const stripArrowAt=e=>e\.target\.closest\('\[data-strip-turn\]'\)\|\|stripArrow\.find\(b=>\{if\(b\.hidden\)return false;const r=b\.getBoundingClientRect\(\);return e\.clientX>=r\.left&&e\.clientX<=r\.right&&e\.clientY>=r\.top&&e\.clientY<=r\.bottom;\}\);/);
 // The whole-screen wall is the wall's own box: the strip and its arrows are not in it.
 const wallBox=html.slice(html.indexOf('<div id="wallViewport"'),html.indexOf('<aside class="sidebar">'));
 assert.ok(!wallBox.includes('strip-arrow')&&!wallBox.includes('featuredStickers'));
});

test('the shop window hears that a guest became a player: the join answer has no guest field, the window is told guest:false',()=>{
 const a=account(),c=a.context,told=[];c.payPane.update=d=>told.push(d.guest);
 c.acceptAccount({guest:true,owner:'visitor-1',balance:0,inventory:{}});
 // The «не робот» step answers with the new account, which says nothing of being a guest.
 c.acceptAccount({owner:'visitor-1',balance:50000,inventory:{}});
 assert.deepEqual(told,[true,false]);assert.equal(a.see().guest,false);
});
