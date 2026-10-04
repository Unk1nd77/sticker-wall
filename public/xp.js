import {WORLD_SIZE,RARITIES,placementOutcome,corners,stickerImageRect,footprintSize,cleanNick,NICK_RULE} from './rules.js';
import {caseArtwork} from './case-art.js?v=3';
import {joinAsHuman} from './join.js';
import {savePanel,hintDue,worthSaving} from './save.js';

const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>Number(n||0).toLocaleString('ru-RU');
const hours=h=>h<1?`${Math.round(h*60)} мин`:h>=48?`${Math.round(h/24)} дн`:`${num(h)} ч`;
const timeLeft=ms=>ms<3600000?`${Math.max(1,Math.ceil(ms/60000))} мин`:`${Math.floor(ms/3600000)} ч ${Math.ceil(ms%3600000/60000)} мин`;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const plural=(n,one,few,many)=>{const a=n%10,b=n%100;return a===1&&b!==11?one:a>=2&&a<=4&&(b<10||b>=20)?few:many;};
const RARITY_NAME={common:'Обычный',rare:'Редкий',epic:'Эпический',legendary:'Легендарный',mythic:'Мифический'};
const rank=s=>Object.keys(RARITIES).indexOf(s.rarity);
const color=s=>RARITIES[s?.rarity||'common'].color;
const narrow=matchMedia('(max-width:900px)');
const remembered=key=>{try{return localStorage.getItem(key);}catch{return null;}};
const remember=(key,value)=>{try{localStorage.setItem(key,value);}catch{}};

let collections=[],inventory={},balance=0,owner='',nick='',myPlaced=0,serverOffset=0;
const stickers=new Map();
const now=()=>Date.now()+serverOffset;
const owned=()=>Object.values(inventory).reduce((sum,n)=>sum+n,0);
// Retention: the free daily case (what /api/state says about it) and how many stickers of each case were ever obtained.
let daily=null,collected={};
const untilNext=ms=>ms<60000?'меньше минуты':ms<3600000?`${Math.ceil(ms/60000)} мин`:`${Math.floor(ms/3600000)} ч ${Math.floor(ms%3600000/60000)} мин`;
const progress=c=>`Собрано ${num(Math.min(collected[c.id]||0,c.count))} из ${num(c.count)}`;
const freeNow=c=>!!c&&!!daily?.available&&daily.collectionId===c.id;

async function api(path,body){
 const r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
 const data=await r.json();
 if(!r.ok)throw Error(data.error||'Не удалось загрузить данные');
 return data;
}
// One retry on a dropped connection; the requestId makes the repeat safe.
async function action(path,body){
 const payload={...body,requestId:crypto.randomUUID()};
 try{return await api(path,payload);}catch(e){if(e instanceof TypeError){await sleep(400);return api(path,payload);}throw e;}
}
function learn(list){for(const s of list||[])if(s)stickers.set(s.id,s);}
function acceptAccount(d){
 if(d.balance!==undefined)balance=d.balance;
 if(d.inventory)inventory=d.inventory;
 if(d.owner)owner=d.owner;
 if(d.nick!==undefined){nick=d.nick;renderNick();}
 for(const pane of savePanes)pane.update(d);
 if(d.mine!==undefined)myPlaced=d.mine||0;
 if(d.serverNow)serverOffset=d.serverNow-Date.now();
 if(d.daily)daily=d.daily;
 if(d.collected)collected=d.collected;else if(d.fresh&&d.collectionId)collected[d.collectionId]=(collected[d.collectionId]||0)+1;
 learn(d.stickers);
 $('#balanceValue').textContent=num(balance);
 renderWizard();renderClippy();
 if(!wins.get('stickers').hidden)renderInventory();
 if(!wins.get('cases').hidden)renderCases();
}
// The nickname sits on the login tile and in the start menu; in the menu a click turns it into an input.
function renderNick(){$('#loginName').textContent=$('#startName').textContent=nick||'Игрок';$('#nickButton').disabled=!nick;}
function editNick(on){$('#nickForm').hidden=!on;$('#nickButton').hidden=on;if(on){$('#nickInput').value=nick;$('#nickInput').focus();$('#nickInput').select();}}
$('#nickButton').onclick=()=>editNick(true);
$('#nickInput').addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();editNick(false);}});
$('#nickInput').addEventListener('blur',()=>editNick(false));
$('#nickForm').onsubmit=async e=>{
 e.preventDefault();
 const next=cleanNick($('#nickInput').value);
 if(!next)return fail('Ник не подходит',NICK_RULE);
 if(next===nick)return editNick(false);
 try{acceptAccount(await api('nick',{nick:next}));editNick(false);balloon('Ник изменён',`Теперь на стене тебя видят как ${next}.`);}
 catch(error){fail('Ник не изменён',error.message);}
};

/* ---------- windows ---------- */
const wins=new Map(),onOpen={};
let zTop=10,active=null;
function initWindows(){
 for(const el of document.querySelectorAll('.win')){
  const id=el.id.slice(2),dialog=el.classList.contains('dialog');
  const bar=document.createElement('div');
  bar.className='titlebar';
  bar.innerHTML=`<span>${el.dataset.icon} ${esc(el.dataset.title)}</span>${dialog?'':'<button data-act="min" aria-label="Свернуть">_</button><button data-act="max" aria-label="Развернуть">□</button>'}<button data-act="close" aria-label="Закрыть">✕</button>`;
  el.prepend(bar);
  wins.set(id,el);
  el.addEventListener('pointerdown',()=>focusWin(id),true);
  bar.addEventListener('click',e=>{
   const act=e.target.dataset.act;
   if(act==='close')closeWin(id);
   if(act==='min')minWin(id);
   if(act==='max')el.classList.toggle('max');
  });
  if(!dialog)bar.addEventListener('dblclick',e=>{if(!e.target.dataset.act)el.classList.toggle('max');});
  makeDraggable(el,bar);
 }
}
function makeDraggable(el,bar){
 let from=null;
 bar.addEventListener('pointerdown',e=>{
  if(e.target.dataset.act||narrow.matches||el.classList.contains('max'))return;
  const desk=$('#desktop').getBoundingClientRect(),r=el.getBoundingClientRect();
  // Pin the current box in pixels so right/bottom anchors stop fighting the drag.
  Object.assign(el.style,{left:r.left-desk.left+'px',top:r.top-desk.top+'px',right:'auto',bottom:'auto',width:r.width+'px',transform:'none'});
  if(!el.matches('#w-case,.dialog'))el.style.height=r.height+'px';
  from={x:e.clientX,y:e.clientY,left:r.left-desk.left,top:r.top-desk.top,maxLeft:desk.width-60,maxTop:desk.height-30};
  try{bar.setPointerCapture(e.pointerId);}catch{}
 });
 bar.addEventListener('pointermove',e=>{
  if(!from)return;
  el.style.left=Math.max(60-el.offsetWidth,Math.min(from.maxLeft,from.left+e.clientX-from.x))+'px';
  el.style.top=Math.max(0,Math.min(from.maxTop,from.top+e.clientY-from.y))+'px';
 });
 for(const type of ['pointerup','pointercancel'])bar.addEventListener(type,()=>{from=null;});
}
function focusWin(id){
 const el=wins.get(id);
 if(active!==id)el.style.zIndex=++zTop;
 active=id;
 for(const [key,w] of wins)w.classList.toggle('idle',key!==id);
 renderTasks();
}
onOpen.save=()=>savePanes[0].show();
function openWin(id){
 const el=wins.get(id);
 el.hidden=false;el.classList.remove('min');
 focusWin(id);
 onOpen[id]?.();
 if(narrow.matches&&id!=='wall')el.scrollIntoView({block:'nearest',behavior:'smooth'});
}
function closeWin(id){wins.get(id).hidden=true;if(active===id)active=null;renderTasks();}
function minWin(id){wins.get(id).classList.add('min');if(active===id)active=null;renderTasks();}
function renderTasks(){
 $('#tasks').innerHTML=[...wins].filter(([,el])=>!el.hidden&&!el.classList.contains('dialog')).map(([id,el])=>`<button data-task="${id}" class="${active===id?'on':''}" title="${esc(el.dataset.title)}">${el.dataset.icon} ${esc(el.dataset.title)}</button>`).join('');
}
document.addEventListener('click',e=>{
 const task=e.target.closest('[data-task]');
 if(task){const id=task.dataset.task;if(active===id&&!wins.get(id).classList.contains('min'))minWin(id);else openWin(id);}
 const open=e.target.closest('[data-open]');
 if(open){openWin(open.dataset.open);$('#startMenu').hidden=true;}
 const close=e.target.closest('[data-close]');
 if(close)closeWin(close.dataset.close);
 const arm=e.target.closest('[data-arm]');
 if(arm)armSticker(arm.dataset.arm);
 const pick=e.target.closest('[data-case]');
 if(pick)showCase(pick.dataset.case);
 if(e.target.closest('[data-daily]')){if(daily?.needsSignIn)openWin('save');else if(daily?.available)showCase(daily.collectionId);}
 const browse=e.target.closest('[data-browse]');
 if(browse)browseCollection(browse.dataset.browse);
 const report=e.target.closest('[data-report]');
 if(report)openReport(report.dataset.report);
 if(!e.target.closest('#startMenu,#startButton'))$('#startMenu').hidden=true;
});
$('#startButton').onclick=()=>{$('#startMenu').hidden=!$('#startMenu').hidden;};
// Saving progress through Google lives in two places: a line in the start menu that opens a small window, and the
// login screen under the user tile. Both stay hidden unless the server offers sign-in.
let save={clientId:'',linked:false,signedIn:false},saveReminder=false;
const saveChanged=async(d,how)=>{
 if(d)acceptAccount(d);
 await api('state').then(acceptAccount).catch(()=>{});
 $('#loginAvatar').src=$('#startAvatar').src=avatar();$('#loginInfo').textContent=loginInfo();loadWall();
 balloon(how==='out'?'Выход выполнен':'Прогресс сохранён',how==='out'?'В этом браузере теперь гостевой прогресс.':d.signedIn?'С возвращением! Это твой сохранённый прогресс.':'Войди через Google на другом устройстве, чтобы продолжить там.');
};
const saveState=s=>{save=s;$('#saveItem').hidden=$('#loginSave').hidden=!s.clientId;$('#saveItemText').textContent=s.linked?'Прогресс сохранён':'Сохранить прогресс';};
const savePanes=[savePanel($('#savePanel'),{api,changed:saveChanged,state:saveState}),savePanel($('#loginSavePanel'),{api,changed:saveChanged})];
function fail(title,text){$('#errorTitle').textContent=title;$('#errorText').textContent=text;openWin('error');}

/* ---------- balloon, feed, clock ---------- */
let balloonTimer,balloonAction=null;
function balloon(title,text,onPress){
 clearTimeout(balloonTimer);
 $('#balloonTitle').textContent='ⓘ '+title;$('#balloonText').textContent=text;
 balloonAction=onPress||null;
 $('#balloon').hidden=false;
 balloonTimer=setTimeout(()=>{$('#balloon').hidden=true;},7000);
}
$('#balloon').onclick=e=>{$('#balloon').hidden=true;if(!e.target.closest('button'))balloonAction?.();};
function say(who,text,sticker){
 const feed=$('#feed'),item=document.createElement('li');
 item.innerHTML=`<em>${esc(who)} пишет:</em><span style="--c:${color(sticker)}">${sticker?`<img src="${esc(sticker.url)}" alt="">`:''}<span>${text}</span></span>`;
 feed.append(item);
 while(feed.children.length>12)feed.firstChild.remove();
 $('#feedFoot').textContent=`Последнее сообщение получено в ${new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}.`;
}
const tick=()=>{$('#clock').textContent=new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});};
tick();setInterval(tick,20000);

/* ---------- the wall ---------- */
const canvas=$('#wallCanvas'),ctx=canvas.getContext('2d'),images=new Map(),fx=[];
let placements=[],camera={x:16000,y:16000,zoom:1},viewWidth=800,viewHeight=600,pointer=null,hover=null;
let armed=null,rotation=0,busy=false,renderFrame,wallTimer,wallSerial=0,seenPlacements=null;
function image(s){
 if(!s)return null;
 if(!images.has(s.id)){const im=new Image();im.decoding='async';im.src=s.url;im.onload=drawSoon;im.onerror=()=>{im.failed=true;drawSoon();};images.set(s.id,im);}
 return images.get(s.id);
}
function drawSoon(){if(!renderFrame)renderFrame=requestAnimationFrame(()=>{renderFrame=null;draw();});}
function resize(){
 const r=canvas.getBoundingClientRect();
 if(!r.width||!r.height)return;
 viewWidth=r.width;viewHeight=r.height;
 const dpr=Math.min(2,devicePixelRatio||1);
 canvas.width=Math.round(viewWidth*dpr);canvas.height=Math.round(viewHeight*dpr);
 ctx.setTransform(dpr,0,0,dpr,0,0);
 ctx.imageSmoothingQuality='high';
 drawSoon();
}
new ResizeObserver(()=>{resize();queueWall();}).observe(canvas);
const screen=p=>({x:(p.x-camera.x)*camera.zoom+viewWidth/2,y:(p.y-camera.y)*camera.zoom+viewHeight/2});
const world=(x,y)=>({x:(x-viewWidth/2)/camera.zoom+camera.x,y:(y-viewHeight/2)/camera.zoom+camera.y});
const localPoint=e=>{const r=canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};};
function clampCamera(){camera.x=Math.max(0,Math.min(WORLD_SIZE,camera.x));camera.y=Math.max(0,Math.min(WORLD_SIZE,camera.y));}
function drawSticker(p,alpha=1){
 const s=stickers.get(p.stickerId),im=image(s),pos=screen(p),size=p.size*camera.zoom;
 if(pos.x+size<0||pos.y+size<0||pos.x-size>viewWidth||pos.y-size>viewHeight)return;
 ctx.save();ctx.translate(pos.x,pos.y);ctx.rotate((p.rotation||0)*Math.PI/180);ctx.globalAlpha=alpha;
 if(im?.complete&&im.naturalWidth)ctx.drawImage(im,...stickerImageRect(s,im.naturalWidth,im.naturalHeight,size));
 else{ctx.fillStyle='#ece9d8';ctx.fillRect(-size/2,-size/2,size,size);ctx.fillStyle='#666';ctx.font='11px Tahoma';ctx.textAlign='center';ctx.fillText(im?.failed?'Нет картинки':'…',0,4,size-5);}
 ctx.restore();
}
function outline(p,stroke,fill=false){
 ctx.beginPath();
 corners(p).forEach(([x,y],i)=>{const q=screen({x,y});i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);});
 ctx.closePath();ctx.strokeStyle=stroke;ctx.lineWidth=1.5;
 if(fill){ctx.fillStyle=stroke+'18';ctx.fill();}
 ctx.stroke();
}
const OUTCOME_COLOR={shield:'#9a4fe0',attack:'#e8641b',conquer:'#e8641b',place:'#2c9a55'};
function proposal(w){const s=stickers.get(armed);return {...w,size:s.size,...footprintSize(s,s.size),rotation,stickerId:armed};}
function draw(){
 ctx.fillStyle='#fff';ctx.fillRect(0,0,viewWidth,viewHeight);
 const step=camera.zoom>.35?128:1024,spacing=step*camera.zoom,origin=screen({x:0,y:0}),end=screen({x:WORLD_SIZE,y:WORLD_SIZE});
 ctx.strokeStyle='#e8edf2';ctx.lineWidth=.5;ctx.beginPath();
 for(let x=((origin.x%spacing)+spacing)%spacing;x<viewWidth;x+=spacing){ctx.moveTo(x,0);ctx.lineTo(x,viewHeight);}
 for(let y=((origin.y%spacing)+spacing)%spacing;y<viewHeight;y+=spacing){ctx.moveTo(0,y);ctx.lineTo(viewWidth,y);}
 ctx.stroke();
 ctx.fillStyle='#808080';
 if(origin.x>0)ctx.fillRect(0,0,origin.x,viewHeight);
 if(origin.y>0)ctx.fillRect(0,0,viewWidth,origin.y);
 if(end.x<viewWidth)ctx.fillRect(end.x,0,viewWidth-end.x,viewHeight);
 if(end.y<viewHeight)ctx.fillRect(0,end.y,viewWidth,viewHeight-end.y);
 for(const p of placements)drawSticker(p);
 if(armed&&pointer){
  const p=proposal(world(pointer.x,pointer.y)),result=placementOutcome(p,placements,stickers.get(armed),now()),stroke=OUTCOME_COLOR[result.kind];
  drawSticker(p,.65);
  ctx.setLineDash([5,4]);outline(p,stroke,true);
  if(result.target){ctx.setLineDash([2,3]);outline(result.target,stroke);}
  ctx.setLineDash([]);
 }
 const ts=performance.now();
 for(let i=fx.length-1;i>=0;i--){
  const f=fx[i],age=(ts-f.start)/900;
  if(age>=1){fx.splice(i,1);continue;}
  const q=screen(f);
  ctx.save();ctx.globalAlpha=1-age;ctx.fillStyle=f.color;ctx.font='bold 20px Trebuchet MS';ctx.textAlign='center';ctx.fillText(f.text,q.x,q.y-20-age*55);ctx.restore();
 }
 if(fx.length)drawSoon();
}
async function loadWall(){
 const serial=++wallSerial;
 try{
  const d=await api(`wall?x=${Math.round(camera.x)}&y=${Math.round(camera.y)}&width=${Math.ceil(viewWidth/camera.zoom)}&height=${Math.ceil(viewHeight/camera.zoom)}`);
  if(serial!==wallSerial)return;
  placements=d.placements;learn(d.stickers);serverOffset=d.serverNow-Date.now();
  $('#connectionState').textContent='Стена онлайн';
  announce();drawSoon();
 }catch{$('#connectionState').textContent='Нет соединения';}
}
function queueWall(){if(!owner)return;clearTimeout(wallTimer);wallTimer=setTimeout(loadWall,150);}
// The feed is the wall's own history: who stuck what, newest last.
function announce(){
 const fresh=placements.filter(p=>!seenPlacements?.has(p.id)).sort((a,b)=>a.placedAt-b.placedAt);
 const first=!seenPlacements;
 seenPlacements??=new Set();
 for(const p of placements)seenPlacements.add(p.id);
 for(const p of first?fresh.slice(-5):fresh.filter(p=>p.owner!==owner).slice(-5)){
  const s=stickers.get(p.stickerId);
  if(s)say(p.owner===owner?'Ты':p.ownerNick||'Игрок',`наклеил <b>${esc(s.name)}</b>`,s);
 }
}
function zoomTo(z,anchor={x:viewWidth/2,y:viewHeight/2}){
 const before=world(anchor.x,anchor.y);
 camera.zoom=Math.max(.025,Math.min(3,z));
 const after=world(anchor.x,anchor.y);
 camera.x+=before.x-after.x;camera.y+=before.y-after.y;clampCamera();
 $('#zoomReadout').textContent=`${Math.round(camera.zoom*100)}%`;
 drawSoon();queueWall();
}
$('#zoomIn').onclick=()=>zoomTo(camera.zoom*1.4);
$('#zoomOut').onclick=()=>zoomTo(camera.zoom/1.4);
$('#zoomReadout').onclick=()=>zoomTo(1);
$('#homeView').onclick=()=>{camera.x=16000;camera.y=16000;zoomTo(1);};
canvas.addEventListener('wheel',e=>{e.preventDefault();zoomTo(camera.zoom*Math.exp(-e.deltaY*.0015),localPoint(e));},{passive:false});
function hitTest(w){
 return [...placements].reverse().find(s=>{
  const a=-(s.rotation||0)*Math.PI/180,dx=w.x-s.x,dy=w.y-s.y;
  return Math.abs(dx*Math.cos(a)-dy*Math.sin(a)-(s.ox||0))<=(s.w??s.size)/2&&Math.abs(dx*Math.sin(a)+dy*Math.cos(a)-(s.oy||0))<=(s.h??s.size)/2;
 });
}
function showTip(){
 const tip=$('#targetTip'),p=placements.find(p=>p.id===hover);
 if(!p||!pointer||gesture?.moved){tip.hidden=true;return;}
 const s=stickers.get(p.stickerId),shielded=p.shieldUntil>now();
 tip.style.setProperty('--c',color(s));
 tip.innerHTML=`<b>${esc(s?.name)}</b>${p.owner===owner?'Твой стикер':p.ownerNick?`Наклеил ${esc(p.ownerNick)}`:'Чужой стикер'} · ${RARITY_NAME[s?.rarity||'common']}<br>${shielded?`Защита ещё ${timeLeft(p.shieldUntil-now())}`:p.hp>0?'Защита кончилась — можно бить':'Сила на нуле — место свободно'}<br>Сила ${num(p.hp)} из ${num(p.maxHp)}<div class="hp"><i style="width:${p.maxHp?p.hp/p.maxHp*100:0}%"></i></div>`;
 tip.hidden=false;
 tip.style.left=Math.min(pointer.x+16,viewWidth-tip.offsetWidth-6)+'px';
 tip.style.top=Math.min(pointer.y+18,viewHeight-tip.offsetHeight-6)+'px';
}
function status(text){$('#placementStatus').textContent=text;}
function previewStatus(w){
 const s=stickers.get(armed),out=placementOutcome(proposal(w),placements,s,now());
 status(out.kind==='shield'?`Тут защита ещё ${timeLeft(out.remaining)} — стикер не потратится.`:out.kind==='attack'?`Атака: твой стикер сгорит, цель потеряет ${num(out.damage)} силы, останется ${num(out.hp)}.`:out.kind==='conquer'?`Победа: твой стикер встанет сюда с силой ${num(out.attackerHp)} из ${num(s.hp)}.`:`Свободно: защита ${hours(s.shieldHours)}, сила ${num(s.hp)}. Уйдёт 1 штука.`);
}
let gesture=null,pinch=null;
const touches=new Map();
canvas.addEventListener('pointerdown',e=>{
 try{canvas.setPointerCapture(e.pointerId);}catch{}
 const p=localPoint(e);touches.set(e.pointerId,p);
 if(touches.size===2){const [a,b]=[...touches.values()];pinch={distance:Math.hypot(a.x-b.x,a.y-b.y),zoom:camera.zoom};gesture=null;return;}
 gesture={x:p.x,y:p.y,cx:camera.x,cy:camera.y,moved:false};pointer=p;
});
canvas.addEventListener('pointermove',e=>{
 const p=localPoint(e);pointer=p;
 if(touches.has(e.pointerId))touches.set(e.pointerId,p);
 if(touches.size===2&&pinch){const [a,b]=[...touches.values()];zoomTo(pinch.zoom*Math.hypot(a.x-b.x,a.y-b.y)/pinch.distance,{x:(a.x+b.x)/2,y:(a.y+b.y)/2});return;}
 if(gesture){
  const dx=p.x-gesture.x,dy=p.y-gesture.y;
  if(Math.hypot(dx,dy)>5)gesture.moved=true;
  if(gesture.moved){camera.x=gesture.cx-dx/camera.zoom;camera.y=gesture.cy-dy/camera.zoom;clampCamera();canvas.classList.add('panning');queueWall();}
 }
 const w=world(p.x,p.y);
 $('#coordinates').textContent=`X: ${num(Math.round(w.x))} · Y: ${num(Math.round(w.y))}`;
 hover=armed?null:hitTest(w)?.id||null;
 showTip();
 if(armed)previewStatus(w);
 drawSoon();
});
canvas.addEventListener('pointerup',e=>{
 touches.delete(e.pointerId);
 if(pinch){if(touches.size===0)pinch=null;gesture=null;return;}
 const g=gesture;gesture=null;canvas.classList.remove('panning');
 if(g&&!g.moved&&armed){const p=localPoint(e);place(world(p.x,p.y));}
});
canvas.addEventListener('pointercancel',()=>{gesture=null;pinch=null;touches.clear();canvas.classList.remove('panning');});
canvas.addEventListener('pointerleave',()=>{if(!gesture){pointer=null;hover=null;showTip();drawSoon();}});
canvas.addEventListener('keydown',e=>{
 const step=160/camera.zoom;
 if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
  e.preventDefault();
  camera.x+=e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0;
  camera.y+=e.key==='ArrowUp'?-step:e.key==='ArrowDown'?step:0;
  clampCamera();queueWall();drawSoon();
 }
 if(e.key==='+'||e.key==='=')zoomTo(camera.zoom*1.4);
 if(e.key==='-')zoomTo(camera.zoom/1.4);
 if(e.key==='Enter'&&armed)place({x:camera.x,y:camera.y});
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(armed)disarm();$('#startMenu').hidden=true;}});
const IDLE_STATUS='Перетаскивай стену мышью, колесо — масштаб.';
function armedStats(s){return `сила ${num(s.hp)} · ${num(inventory[s.id])} шт`;}
function armSticker(id){
 const s=stickers.get(id);
 if(!s||!(inventory[id]>0))return fail('Стикера нет в инвентаре','Сначала получи его из кейса.');
 armed=id;rotation=0;
 $('#armedImage').src=s.url;$('#armedName').textContent=s.name;$('#armedStats').textContent=armedStats(s);
 $('#armedBox').hidden=false;canvas.classList.add('armed');
 status('Щёлкни по стене, куда клеить. Зелёный — свободно, оранжевый — атака, фиолетовый — защита.');
 // The wall must be in view to place; fold the picker out of the way.
 for(const picker of ['stickers','catalog'])if(!wins.get(picker).hidden)minWin(picker);
 openWin('wall');canvas.focus({preventScroll:true});
 renderClippy();drawSoon();
}
function disarm(){armed=null;$('#armedBox').hidden=true;canvas.classList.remove('armed');status(IDLE_STATUS);renderClippy();drawSoon();}
$('#cancelDraft').onclick=disarm;
$('#rotateDraft').onclick=()=>{rotation=(rotation+15)%360;drawSoon();};
// What destroying another player's sticker earned; empty when it was one's own or nothing fell.
const rewardText=d=>d.bounty>0?` +${num(d.bounty)} ◎ за уничтоженный чужой стикер.`:d.bounty===0?' Дневной лимит наград за уничтожение исчерпан.':'';
async function place(w){
 if(busy||!armed)return;
 busy=true;
 const id=armed,s=stickers.get(id);
 status('Наклеиваем…');
 try{
  const d=await action('place',{stickerId:id,x:w.x,y:w.y,rotation});
  acceptAccount(d);
  if(d.kind==='shield'){
   fx.push({...w,text:'ЗАЩИТА',color:OUTCOME_COLOR.shield,start:performance.now()});
   fail(`${s.name} наткнулся на защиту и вернулся в инвентарь.`,`Защита продержится ещё ${timeLeft(d.target.shieldUntil-now())}. Стикер не потрачен — попробуй другое место.`);
  }else if(d.kind==='attack'){
   fx.push({...w,text:`−${num(d.damage)}`,color:OUTCOME_COLOR.attack,start:performance.now()});
   balloon(d.destroyed?'Оба стикера сгорели':'Удар прошёл',d.destroyed?'Место теперь свободно.'+rewardText(d):`Твой стикер сгорел, у цели осталось ${num(d.hp)} силы.`);
   say('Ты',`ударил стикером <b>${esc(s.name)}</b>: −${num(d.damage)}`,s);
   if(d.bounty>0)say('Ты',`получил <b>+${num(d.bounty)} ◎</b> за уничтоженный стикер`);
  }else{
   myPlaced++;
   say('Ты',`наклеил <b>${esc(s.name)}</b>`,s);
   fx.push({...w,text:d.kind==='conquer'?`ПОБЕДА · ${num(d.placement.hp)}`:'НАКЛЕЕН',color:OUTCOME_COLOR.place,start:performance.now()});
   if(d.bounty>0)say('Ты',`получил <b>+${num(d.bounty)} ◎</b> за уничтоженный стикер`);
   if(d.bounty!==undefined)balloon(d.bounty>0?'Награда за победу':'Победа без награды',rewardText(d).trim());
   else if(myPlaced===1)balloon('Первый стикер на стене','Теперь его видит весь интернет. Пока действует защита, его не перекрыть.');
  }
  if(!(inventory[id]>0))disarm();else $('#armedStats').textContent=armedStats(s);
  await loadWall();
  if(armed)previewStatus(w);
  renderClippy();
 }catch(e){fail('Не удалось наклеить',e.message+' Стикер не списан.');if(armed)status('Не получилось. Попробуй ещё раз.');}
 finally{busy=false;drawSoon();}
}
$('#caption button').onclick=()=>{$('#caption').hidden=true;remember('xp-caption','off');};
if(remembered('xp-caption'))$('#caption').hidden=true;

/* ---------- Clippy: the three steps to a first sticker ---------- */
function renderClippy(){
 const box=$('#clippy');
 if(remembered('xp-clippy')||myPlaced>0||!collections.length){box.hidden=true;return;}
 const step=armed?3:owned()>0?2:1;
 const line=(n,text,act)=>n<step?`<button disabled><s>${text}</s></button>`:n===step?`<button data-clippy="${act}"><b style="display:inline">${text}</b></button>`:`<button disabled>${text}</button>`;
 $('#clippyText').innerHTML=`<b>${step===1?'Похоже, у вас нет ни одного стикера.':step===2?'Похоже, вы хотите наклеить стикер.':'Осталось щёлкнуть по стене.'}</b>${line(1,'Открыть кейс','case')}${line(2,'Выбрать стикер','stickers')}${line(3,'Наклеить на стену','wall')}<button data-clippy="off">Не показывать этот совет</button>`;
 box.hidden=false;
}
$('#clippy').onclick=e=>{
 const act=e.target.closest('[data-clippy]')?.dataset.clippy;
 if(act==='off'){remember('xp-clippy','off');renderClippy();}
 else if(act)openWin(act);
};

/* ---------- case wizard ---------- */
let caseIndex=0,wizard='pick',lastDrop=null;
const currentCase=()=>collections[caseIndex];
function renderWizard(){
 const c=currentCase();
 if(!c)return;
 const free=freeNow(c),enough=free||balance>=c.cost,opening=wizard==='opening';
 $('#caseSide').innerHTML=`Кейс ${c.number} из ${collections.length}<small>${num(c.count)} ${plural(c.count,'стикер','стикера','стикеров')}<br>защита ×${(c.cost/Math.min(...collections.map(k=>k.cost))).toFixed(1).replace('.',',')}</small><small>${progress(c)}</small>`;
 // The free daily case: a link to it from any case, the time left once it is taken, or what a guest has to do first.
 const dailyLine=!daily?'':daily.needsSignIn?'<button class="linkish daily" data-daily>Бесплатный кейс дня — после входа через Google</button>':!daily.available?`<p class="daily">Следующий бесплатный кейс — через ${untilNext(daily.nextAt-now())}</p>`:free?'<p class="daily ready">Сегодня этот кейс открывается бесплатно</p>':'<button class="linkish daily ready" data-daily>Бесплатный кейс дня ждёт — перейти к нему</button>';
 const odds=Object.entries(c.odds);
 $('#caseMain').innerHTML=wizard==='opening'?`<div class="unpack"><h3>Распаковка кейса…</h3><div class="progress"><i></i></div><p>${esc(c.name)}</p></div>`
  :wizard==='result'&&lastDrop?`<div class="drop" style="--c:${color(lastDrop)}"><p>Из кейса «${esc(c.name)}» выпал</p><img src="${esc(lastDrop.url)}" alt=""><div class="rar">${RARITY_NAME[lastDrop.rarity]}</div><h3>${esc(lastDrop.name)}</h3><p>Сила ${num(lastDrop.hp)} · защита ${hours(lastDrop.shieldHours)}</p><div class="row"><button class="btn def" data-arm="${esc(lastDrop.id)}">Наклеить на стену</button><button class="btn" data-open="stickers">В инвентарь</button></div></div>`
  :`<h3>${esc(c.name)}</h3><p>${c.hero?`Внутри — ${esc(c.hero.label)}`:'&nbsp;'}</p><div class="case-pic">${caseArtwork(c)}</div><p>Что может выпасть:</p><div class="progress">${odds.map(([r,p])=>`<i style="--c:${RARITIES[r].color};flex:${Math.max(p,3)}"></i>`).join('')}</div><div class="odds-key">${odds.map(([r,p])=>`<span><b style="--c:${RARITIES[r].color}">${RARITY_NAME[r]}</b> ${String(p).replace('.',',')}%</span>`).join('')}</div><button class="linkish" data-browse="${esc(c.id)}">Посмотреть все стикеры кейса</button>${dailyLine}`;
 const open=$('#caseOpen');
 open.textContent=opening?'Открываем…':free?'Открыть бесплатно':!enough?'Не хватает монет':wizard==='result'?`Ещё за ◎ ${num(c.cost)}`:`Открыть за ◎ ${num(c.cost)}`;
 open.disabled=opening||!enough;
 $('#casePrev').disabled=$('#caseNext').disabled=opening||collections.length<2;
}
function shiftCase(delta){caseIndex=(caseIndex+delta+collections.length)%collections.length;wizard='pick';renderWizard();}
function showCase(id){const i=collections.findIndex(c=>c.id===id);if(i<0)return;caseIndex=i;if(wizard!=='opening')wizard='pick';renderWizard();openWin('case');}
$('#casePrev').onclick=()=>shiftCase(-1);
$('#caseNext').onclick=()=>shiftCase(1);
$('#caseOpen').onclick=async()=>{
 const c=currentCase(),free=freeNow(c);
 if(wizard==='opening'||(!free&&balance<c.cost))return;
 wizard='opening';renderWizard();
 try{
  const [d]=await Promise.all([action(free?'daily':'open',{collectionId:c.id}),sleep(1600)]);
  lastDrop=d.sticker;learn([lastDrop]);wizard='result';
  acceptAccount(d);
  say('Ты',`выбил <b>${esc(lastDrop.name)}</b>`,lastDrop);
  balloon(d.free?'Бесплатный кейс дня':'Найден новый стикер',`«${lastDrop.name}», ${RARITY_NAME[lastDrop.rarity].toLowerCase()}${d.fresh?', новый в коллекции':''}. Щёлкни, чтобы наклеить.`,()=>armSticker(lastDrop.id));
  cascade(lastDrop);
  // A rare or better drop is something to lose: one reminder a day, after the drop's own balloon.
  if(save.clientId&&!save.linked&&worthSaving(lastDrop.rarity)&&hintDue('drop'))setTimeout(()=>balloon('Не потеряй стикер','Сохрани прогресс через Google. Щёлкни здесь.',()=>openWin('save')),7500);
 }catch(e){
  wizard='pick';renderWizard();
  fail('Кейс не открылся',e.message);
  api('state').then(acceptAccount).catch(()=>{});
 }
};
$('#balanceButton').onclick=()=>openWin('cases');

/* ---------- Solitaire win on every drop; rarer stickers get a longer, denser one ---------- */
const cascadeCanvas=$('#cascade'),cascadeCtx=cascadeCanvas.getContext('2d');
let cascadeFrame;
function stopCascade(){cancelAnimationFrame(cascadeFrame);cascadeCanvas.classList.remove('on');cascadeCtx.clearRect(0,0,cascadeCanvas.width,cascadeCanvas.height);}
cascadeCanvas.onclick=stopCascade;
function cascade(s){
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 stopCascade();
 const im=image(s);
 const run=()=>{
  cascadeCanvas.width=innerWidth;cascadeCanvas.height=innerHeight;cascadeCanvas.classList.add('on');
  const size=96,cards=[],floor=cascadeCanvas.height-size,most=4+rank(s)*4,frames=200+rank(s)*110;let t=0;
  const step=()=>{
   if(t++%24===0&&cards.length<most)cards.push({x:40+Math.random()*(cascadeCanvas.width-180),y:30,vx:(Math.random()<.5?-1:1)*(2+Math.random()*4),vy:0});
   for(const k of cards){
    k.vy+=.6;k.x+=k.vx;k.y+=k.vy;
    if(k.y>floor){k.y=floor;k.vy*=-.82;}
    cascadeCtx.fillStyle='#fff';cascadeCtx.fillRect(k.x-3,k.y-3,size+6,size+6);
    cascadeCtx.strokeStyle='#000';cascadeCtx.strokeRect(k.x-3,k.y-3,size+6,size+6);
    cascadeCtx.drawImage(im,k.x,k.y,size,size);
   }
   if(t<frames)cascadeFrame=requestAnimationFrame(step);else stopCascade();
  };
  step();
 };
 if(im.complete&&im.naturalWidth)run();else im.addEventListener('load',run,{once:true});
}

/* ---------- explorer windows ---------- */
const PAGE=60;
function itemTile(s,count){return `<button class="item" data-id="${esc(s.id)}" style="--c:${color(s)}" title="${esc(s.name)}"><img loading="lazy" src="${esc(s.url)}" alt="">${count?`<em>${num(count)} шт</em>`:''}<span>${esc(s.name)}</span></button>`;}
function pager(el,page,pages,go){
 el.innerHTML=pages>1?`<button data-step="-1" ${page===0?'disabled':''}>Назад</button><span>${page+1} из ${pages}</span><button data-step="1" ${page>=pages-1?'disabled':''}>Дальше</button>`:'';
 el.onclick=e=>{const step=Number(e.target.dataset.step);if(step&&!e.target.disabled)go(page+step);};
}
function detailCard(s,actions){
 return s?`<div class="card"><h4>${esc(s.name)}</h4><div><img src="${esc(s.url)}" alt=""><p class="rar" style="--c:${color(s)}">${RARITY_NAME[s.rarity]}</p><p>${esc(s.collectionName)}</p><p>Сила: ${num(s.hp)}</p><p>Защита после наклейки: ${hours(s.shieldHours)}</p>${actions}<button class="linkish" data-report="${esc(s.id)}">Пожаловаться на стикер</button></div></div>`
  :'<div class="card"><h4>Подсказка</h4><div><p>Щёлкни стикер, чтобы рассмотреть.</p><p>Двойной щелчок по своему — сразу клеить.</p></div></div>';
}
function selectIn(grid,id){for(const el of grid.children)el.classList?.toggle('on',el.dataset.id===id);}

let inventoryPage=0,inventorySelected=null;
function renderInventory(){
 const q=$('#inventorySearch').value.toLowerCase(),c=$('#inventoryCollection').value,r=$('#inventoryRarity').value,sort=$('#inventorySort').value;
 const fresh=new Map(Object.keys(inventory).map((id,i)=>[id,i]));
 const list=[...stickers.values()].filter(s=>inventory[s.id]>0&&(!q||s.name.toLowerCase().includes(q))&&(!c||s.collectionId===c)&&(!r||s.rarity===r))
  .sort(sort==='name'?(a,b)=>a.name.localeCompare(b.name):sort==='rarity'?(a,b)=>rank(b)-rank(a)||a.name.localeCompare(b.name):(a,b)=>fresh.get(b.id)-fresh.get(a.id));
 const pages=Math.ceil(list.length/PAGE);
 inventoryPage=Math.min(inventoryPage,Math.max(0,pages-1));
 const grid=$('#inventoryGrid');
 grid.innerHTML=list.length?list.slice(inventoryPage*PAGE,(inventoryPage+1)*PAGE).map(s=>itemTile(s,inventory[s.id])).join(''):`<div class="empty">Здесь пока пусто.<br><button class="linkish" data-open="case">Открыть кейс</button></div>`;
 if(!(inventory[inventorySelected]>0))inventorySelected=null;
 selectIn(grid,inventorySelected);
 const s=stickers.get(inventorySelected);
 $('#inventoryPane').innerHTML=detailCard(s,s?`<p>В наличии: ${num(inventory[s.id])} шт</p><button class="btn def" data-arm="${esc(s.id)}">Наклеить</button>`:'');
 $('#inventoryStatus').textContent=`${num(list.length)} ${plural(list.length,'вид','вида','видов')} · всего ${num(owned())} шт`;
 pager($('#inventoryPages'),inventoryPage,pages,p=>{inventoryPage=p;renderInventory();grid.scrollTop=0;});
}
$('#inventoryGrid').addEventListener('click',e=>{const item=e.target.closest('.item');if(item){inventorySelected=item.dataset.id;renderInventory();}});
$('#inventoryGrid').addEventListener('dblclick',e=>{const item=e.target.closest('.item');if(item)armSticker(item.dataset.id);});
for(const id of ['inventorySearch','inventoryCollection','inventoryRarity','inventorySort'])$('#'+id).addEventListener(id.endsWith('Search')?'input':'change',()=>{inventoryPage=0;renderInventory();});
onOpen.stickers=renderInventory;

let catalogPage=0,catalogSerial=0,catalogSelected=null,catalogLoaded=false,catalogTimer;
function renderCatalogPane(){
 const s=stickers.get(catalogSelected),c=s&&collections.find(c=>c.id===s.collectionId);
 $('#catalogPane').innerHTML=detailCard(s,s?`${inventory[s.id]>0?`<p>У тебя: ${num(inventory[s.id])} шт</p><button class="btn def" data-arm="${esc(s.id)}">Наклеить</button>`:''}${c?`<button class="btn" data-case="${esc(c.id)}">Кейс за ◎ ${num(c.cost)}</button>`:''}`:'');
}
async function loadCatalog(){
 const serial=++catalogSerial,grid=$('#catalogGrid');
 grid.classList.add('loading');
 try{
  const d=await api(`catalog?${new URLSearchParams({collection:$('#catalogCollection').value,q:$('#catalogSearch').value,rarity:$('#catalogRarity').value,page:catalogPage})}`);
  if(serial!==catalogSerial)return;
  learn(d.stickers);catalogLoaded=true;
  grid.innerHTML=d.stickers.length?d.stickers.map(s=>itemTile(s,inventory[s.id])).join(''):'<div class="empty">Стикеры не найдены.</div>';
  selectIn(grid,catalogSelected);grid.scrollTop=0;
  $('#catalogStatus').textContent=`${num(d.total)} ${plural(d.total,'стикер','стикера','стикеров')}`;
  pager($('#catalogPages'),catalogPage,d.pages,p=>{catalogPage=p;loadCatalog();});
 }catch(e){fail('Каталог не загрузился',e.message);}
 finally{if(serial===catalogSerial)grid.classList.remove('loading');}
}
$('#catalogGrid').addEventListener('click',e=>{const item=e.target.closest('.item');if(item){catalogSelected=item.dataset.id;selectIn($('#catalogGrid'),catalogSelected);renderCatalogPane();}});
for(const id of ['catalogSearch','catalogCollection','catalogRarity'])$('#'+id).addEventListener(id.endsWith('Search')?'input':'change',()=>{catalogPage=0;clearTimeout(catalogTimer);catalogTimer=setTimeout(loadCatalog,200);});
onOpen.catalog=()=>{renderCatalogPane();if(!catalogLoaded)loadCatalog();};
function browseCollection(id){$('#catalogCollection').value=id;$('#catalogSearch').value='';$('#catalogRarity').value='';catalogPage=0;catalogLoaded=true;openWin('catalog');loadCatalog();}

function renderCases(){
 const q=$('#caseSearch').value.toLowerCase(),family=$('#caseFamily').value;
 const list=collections.filter(c=>(!q||c.name.toLowerCase().includes(q))&&(!family||c.family===family));
 $('#casesGrid').innerHTML=list.map(c=>`<button class="item" data-case="${esc(c.id)}" title="${esc(c.name)}">${caseArtwork(c)}<span>${esc(c.name)}</span><small>◎ ${num(c.cost)} · ${num(c.count)} шт</small><small>${progress(c)}${freeNow(c)?' · сегодня бесплатно':''}</small></button>`).join('')||'<div class="empty">Таких кейсов нет.</div>';
 $('#casesStatus').textContent=`${num(list.length)} ${plural(list.length,'кейс','кейса','кейсов')} · на счету ◎ ${num(balance)}`;
}
$('#caseSearch').oninput=renderCases;$('#caseFamily').onchange=renderCases;
onOpen.cases=renderCases;
onOpen.wall=()=>{resize();queueWall();};

/* ---------- rules and reports ---------- */
function renderRules(){
 const rows=Object.entries(RARITIES).map(([key,r])=>`${RARITY_NAME[key].padEnd(13)}${hours(r.shieldHours).padEnd(10)}${num(r.value)}`).join('\n');
 $('#rulesText').textContent=`КАК ТУТ ВСЁ УСТРОЕНО
====================

1. Открой кейс — выпадет стикер.
2. Выбери стикер и щёлкни по стене.
3. Стикер остаётся на стене для всех.

ЗАЩИТА
После наклейки включается защита. Пока она действует,
стикер нельзя перекрыть даже краешком. Неудачная попытка
твой стикер не тратит.

СИЛА
Когда защита кончилась, стикер можно бить другим стикером.
Из силы обоих вычитается меньшая. Слабый сгорает, сильный
остаётся на стене с остатком. При равенстве сгорают оба,
и место освобождается.

Если твой стикер задел сразу несколько чужих, сначала
проверяются все защиты, потом удар принимает верхний.

Редкость     Защита    Сила
---------------------------
${rows}

Сила зависит только от редкости. Цена кейса силу не меняет,
она удлиняет защиту: кейс дороже в четыре раза — защита
дольше в четыре раза. Множитель написан в мастере открытия
кейсов; в таблице — защита из самого дешёвого кейса.

Равных, младших и редкость на ступень старше стикер бьёт
в полную силу. Через ступень — вчетверо слабее, через две —
в 16 раз. Дорогое сносят дорогим.

Убитый стикер остаётся на стене, пока его не заклеят
целиком. Клеить поверх него можно сразу.

Защиту своего стикера можно продлить за монеты, пока она
действует; каждое следующее продление вдвое дороже. Под
защитой у одного игрока не больше 30 стикеров.

ГАРАНТИЯ
Если легендарный не выпал за 149 платных кейсов одной цены
подряд, 150-й даст его точно. Для мифического — 1000-й.
В бесплатном кейсе дня легендарные и мифические выпадают
в 8 раз реже, и в счёт гарантии он не идёт.

Шансы редкости показаны до открытия. Внутри одной редкости
у всех стикеров кейса шанс одинаковый.

Поворот выбирается до наклейки, потом положение не меняется.
`;
}
let reportStickerId=null;
function openReport(id){reportStickerId=id;$('#reportName').textContent=stickers.get(id)?.name||'Стикер';openWin('report');}
$('#reportForm').onsubmit=async e=>{
 e.preventDefault();
 const button=$('#reportSubmit');button.disabled=true;
 try{await api('report',{stickerId:reportStickerId,reason:$('#reportReason').value});closeWin('report');balloon('Отчёт отправлен','Спасибо! Жалоба добавлена в очередь проверки.');}
 catch(error){fail('Отчёт не отправлен',error.message);}
 finally{button.disabled=false;}
};

/* ---------- boot ---------- */
function avatar(){
 const mine=[...stickers.values()].filter(s=>inventory[s.id]>0).sort((a,b)=>rank(b)-rank(a))[0];
 return (mine||collections[0]?.preview[0])?.url||'';
}
function enterDesktop(){
 $('#login').hidden=true;
 try{sessionStorage.setItem('xp-in','1');}catch{}
 resize();queueWall();
 if(owned()===0)balloon('Добро пожаловать',`На счету ◎ ${num(balance)}. Открой кейс, чтобы получить первый стикер.`,()=>openWin('case'));
 else if(saveReminder&&!save.linked&&hintDue('return'))balloon('С возвращением','Сохрани прогресс через Google, чтобы не потерять стикеры. Щёлкни здесь.',()=>openWin('save'));
}
$('#loginUser').onclick=()=>{$('#loginInfo').textContent='Загрузка личных параметров…';setTimeout(enterDesktop,800);};
$('#logOff').onclick=()=>{$('#startMenu').hidden=true;$('#loginInfo').textContent=loginInfo();$('#login').hidden=false;savePanes[1].show();};
const loginInfo=()=>`${num(owned())} ${plural(owned(),'стикер','стикера','стикеров')} · ◎ ${num(balance)}`;
async function boot(){
 initWindows();
 focusWin('wall');
 status(IDLE_STATUS);
 const started=Date.now();
 let returning=false;
 try{returning=!!sessionStorage.getItem('xp-in');}catch{}
 try{
  const [cat,state]=await Promise.all([api('catalog'),api('state')]);
  collections=cat.collections;
  learn(cat.stickers);learn(collections.flatMap(c=>c.preview));
  const options=collections.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  for(const id of ['catalogCollection','inventoryCollection'])$('#'+id).insertAdjacentHTML('beforeend',options);
  for(const id of ['catalogRarity','inventoryRarity'])$('#'+id).insertAdjacentHTML('beforeend',Object.keys(RARITIES).map(k=>`<option value="${k}">${RARITY_NAME[k]}</option>`).join(''));
  $('#caseFamily').insertAdjacentHTML('beforeend',[...new Map(collections.map(c=>[c.family,c.familyName]))].map(([id,name])=>`<option value="${esc(id)}">${esc(name)}</option>`).join(''));
  acceptAccount(state);saveReminder=!!state.saveHint;
  if(state.guest)joinAsHuman(state.siteKey,token=>api('join',{token})).then(d=>{acceptAccount(d);$('#loginInfo').textContent=loginInfo();balloon('Добро пожаловать',`На счету ◎ ${num(balance)} и стартовый набор стикеров.`);}).catch(e=>fail('Аккаунт не создан',e.message));
  renderRules();
  $('#loginAvatar').src=$('#startAvatar').src=avatar();
  $('#loginInfo').textContent=loginInfo();
  if(returning){$('#boot').hidden=true;enterDesktop();}
  else{await sleep(Math.max(0,1300-(Date.now()-started)));$('#login').hidden=false;$('#boot').hidden=true;savePanes[1].show();}
 }catch(e){
  $('#boot').hidden=true;
  $('#connectionState').textContent='Нет соединения';
  fail('Не удалось подключиться',e.message+' Обнови страницу, чтобы повторить.');
 }
}
boot();
// The countdown to the next free case; when it runs out, ask the server (its clock decides, not this one).
setInterval(()=>{if(document.hidden||!daily||wizard==='opening')return;if(!daily.available&&!daily.needsSignIn&&daily.nextAt&&now()>=daily.nextAt)api('state').then(acceptAccount).catch(()=>{});else renderWizard();},30000);
setInterval(()=>{if(!document.hidden&&!wins.get('wall').hidden&&!gesture&&!busy)loadWall();},7000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&owner){loadWall();api('state').then(acceptAccount).catch(()=>{});}});
