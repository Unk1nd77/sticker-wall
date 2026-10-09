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
function wall(){
 const handlers={},win={},placed=[],opened=[],classes=new Set();
 const canvas={addEventListener:(type,fn)=>{handlers[type]=fn;},setPointerCapture(){},classList:{add:c=>classes.add(c),remove:c=>classes.delete(c)}};
 const context={canvas,addEventListener:(type,fn)=>{(win[type]??=[]).push(fn);},localPoint:e=>({x:e.x,y:e.y}),camera:{x:16000,y:16000,zoom:1},clampCamera(){},queueWall(){},
  $:()=>({}),num:String,hitTest:()=>({id:'sticker'}),showTip(){},previewStatus(){},drawSoon(){},place:w=>placed.push(w),openProps:id=>opened.push(id)};
 context.zoomTo=z=>{context.camera.zoom=z;};context.world=(x,y)=>({x:x+context.camera.x,y:y+context.camera.y});
 runInNewContext('let pointer=null,hover=null,armed=null;'+between('let gesture=null,pinch=null;',"canvas.addEventListener('pointerleave'")+';this.arm=v=>{armed=v;};this.busy=()=>!!gesture||!!pinch||touches.size>0;',context);
 const send=(type,e={})=>handlers[type]({pointerId:1,pointerType:'mouse',button:0,buttons:type==='pointerup'?0:1,x:100,y:100,...e});
 return {context,send,win,placed,opened,classes,camera:()=>({...context.camera})};
}

test('xp: only the main mouse button, a finger or a pen pastes and drags the wall',()=>{
 const {context,send,placed,opened,classes,camera}=wall();
 // A sticker in hand: a right click and a middle click paste nothing.
 context.arm('sticker-1');
 for(const [button,buttons] of [[2,2],[1,4]]){send('pointerdown',{button,buttons});send('pointerup',{button});}
 assert.equal(placed.length,0);assert.equal(context.busy(),false);
 // The main button does, at the point of the click.
 send('pointerdown');send('pointerup');
 assert.equal(placed.length,1);assert.equal(placed[0].x,16100);assert.equal(placed[0].y,16100);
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
 assert.match(xp,/function fail\(title,text\)\{[^\n]*openWin\('error'\);\}/);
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
 assert.match(xp,/const c=currentCase\(\),free=freeNow\(c\);\n if\(wizard==='opening'\|\|\(!free&&balance<c\.cost\)\)return;\n wizard='opening';renderWizard\(\);/);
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
  camera:{x:16000,y:16000,zoom:1},clampCamera(){},queueWall(){},drawSoon(){},zoomTo(){},disarm(){},showStart(){},place:w=>placed.push(w)};
 runInNewContext('let armed=null;'+between("canvas.addEventListener('keydown'",'const IDLE_STATUS=')+";this.arm=()=>{armed='sticker-1';enterArmed=enterHeld;};",context);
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
 // The arrows and the zoom keys are free to repeat.
 const at=context.camera.x;key('keydown','canvas',{key:'ArrowRight',repeat:true});assert.equal(context.camera.x,at+160);
 assert.match(xp,/function armSticker\(id\)\{[\s\S]*?\n armed=id;rotation=0;enterArmed=enterHeld;\n/);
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
 // Sticking out by a corner is outside too, as the server has it; a turn can do that.
 assert.equal(at(45,16000),true);assert.equal(at(16000,WORLD_SIZE-45),true);
 assert.equal(at(50,50),false);assert.equal(at(50,50,45),true);
 // The same rule as the server's refusal «Наклей стикер внутри границ стены».
 assert.match(worker,/corners\(proposal\)\.some\(\(\[x,y\]\)=>x<0\|\|y<0\|\|x>WORLD_SIZE\|\|y>WORLD_SIZE\)\)fail\('Наклей стикер внутри границ стены'\)/);
 assert.match(xp,/const OUTSIDE_STATUS='[^']*за краем стены[^']*';/);
 assert.match(xp,/ status\(outside\(p\)\?OUTSIDE_STATUS:barred\(p\)\?CLUB_STATUS:/);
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
