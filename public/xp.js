import {WORLD_SIZE,RARITIES,GUARANTEE,CLUB_ZONE,inClubZone,extendPrice,placementOutcome,corners,stickerImageRect,footprintSize,cleanNick,NICK_RULE} from './rules.js';
import {caseArtwork} from './case-art.js?v=4';
import {joinAsHuman} from './join.js';
import {createRetry} from './retry.js';
import {savePanel,hintDue,worthSaving} from './save.js';

const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>Number(n||0).toLocaleString('ru-RU');
// A shield's length, to one decimal at most: a dearer case stretches it by a fraction (10,027 hours reads as 10 ч).
const hours=h=>h<1?`${Math.round(h*60)} мин`:h>=48?`${num(Math.round(h/24*10)/10)} дн`:`${num(Math.round(h*10)/10)} ч`;
// Whole minutes first, then hours and minutes, so the minutes never reach 60.
const timeLeft=ms=>{const m=Math.max(1,Math.ceil(ms/60000));return m<60?`${m} мин`:`${Math.floor(m/60)} ч ${m%60} мин`;};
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
const untilNext=ms=>{if(ms<60000)return 'меньше минуты';const m=Math.ceil(ms/60000);return m<60?`${m} мин`:`${Math.floor(m/60)} ч ${m%60} мин`;};
const progress=c=>`Собрано ${num(Math.min(collected[c.id]||0,c.count))} из ${num(c.count)}`;
const freeNow=c=>!!c&&!!daily?.available&&daily.collectionId===c.id;
// guarantee: by case price, paid cases left before a legendary and a mythic are certain. club: this player is a member.
// cheapestCase and dailyOdds come with the catalog: the price shields are measured from, and the odds of the free case.
let guarantee={},club=false,cheapestCase=0,dailyOdds=null;
const guaranteeText=c=>{const g=guarantee[c.cost]||GUARANTEE;return `Гарантия · до легендарного: ${num(g.legendary)} · до мифического: ${num(g.mythic)}`;};
// The same words cut where they may wrap: the label, then a line for each rarity.
const guaranteeLines=c=>{const [label,...lines]=guaranteeText(c).split(' · ');return {label,lines};};
const GUARANTEE_HINT='Столько платных кейсов этой цены осталось открыть, чтобы редкость выпала точно. Кейс дня не считается.';
const DAILY_ODDS_NOTE='Кейс дня: легендарные и мифические выпадают в 8 раз реже, чем из платного. Гарантия не считается.';
// The mark a club member's nick carries wherever it is shown: the wall, the feed, the leaders.
const CLUB_MARK=' <mark class="club" title="Участник клуба">★ клуб</mark>';
// The charge: free common stickers that arrive on a timer. The server says how many wait and when the next comes;
// between answers the count is carried forward by the clock.
let charge=null,chargeBusy=false;
// Set when an action was lost twice: nobody here knows whether it happened, so the account is read again with the wall's next good read.
let accountStale=false;
const chargeReady=()=>!charge?0:Math.min(charge.max,charge.ready+(charge.nextAt&&now()>=charge.nextAt?1+Math.floor((now()-charge.nextAt)/charge.every):0));
// Milliseconds to the next sticker of the charge; 0 when it is full.
function chargeNext(){
 if(!charge?.nextAt||chargeReady()>=charge.max)return 0;
 const t=now();
 return t<charge.nextAt?charge.nextAt-t:charge.every-(t-charge.nextAt)%charge.every;
}
const countdown=ms=>`${Math.floor(ms/60000)}:${String(Math.floor(ms%60000/1000)).padStart(2,'0')}`;
const chargeRule=()=>`Раз в ${num(charge.every/60000)} мин копится один бесплатный обычный стикер, до ${num(charge.max)} шт.`;

// What the player reads when the request itself failed. No network is a TypeError, as fetch throws it: action() retries on that.
// Every request has a time limit, for the answer and its body together: a read 10 seconds, anything sent 15. One that
// ran out of time is a lost connection like any other.
const OFFLINE='Нет связи с сервером. Проверь интернет и попробуй ещё раз.',UNSURE='Связь пропала, и неизвестно, выполнилось ли действие. Проверь монеты и стикеры, прежде чем повторять.',NO_ANSWER='Сервер сейчас не отвечает. Попробуй ещё раз чуть позже.',READ_LIMIT=10000,SEND_LIMIT=15000;
async function api(path,body){
 let r,data;
 const stop=new AbortController(),limit=setTimeout(()=>stop.abort(),body?SEND_LIMIT:READ_LIMIT);
 try{
  try{r=await fetch('/api/'+path,{...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),signal:stop.signal});}catch{throw new TypeError(OFFLINE);}
  // An answer cut off on the way (or out of time) is the network again; one that is not JSON is somebody's error page instead of the server.
  try{data=await r.json();}catch(e){throw e instanceof TypeError||stop.signal.aborted?new TypeError(OFFLINE):Error(NO_ANSWER);}
 }finally{clearTimeout(limit);}
 if(!r.ok)throw Object.assign(Error(data?.error||'Не удалось загрузить данные'),{status:r.status});
 return data;
}
// One retry on a dropped connection; the requestId makes the repeat safe. A request out of time may have reached the
// server all the same: the repeat carries the same id, and the server answers that id once.
// The title of a failure dialog: after an answer lost twice nobody knows whether the action happened.
const failTitle=(e,title)=>e?.message===UNSURE?'Нет ответа от сервера':title;
async function action(path,body){
 const payload={...body,requestId:crypto.randomUUID()};
 try{return await api(path,payload);}catch(e){
  if(!(e instanceof TypeError))throw e;
  await sleep(400);
  // Lost twice: the action may or may not have happened, and the message must not claim either.
  try{return await api(path,payload);}catch(again){if(again instanceof TypeError){accountStale=true;throw new TypeError(UNSURE);}throw again;}
 }
}
function learn(list){for(const s of list||[])if(s)stickers.set(s.id,s);}
function acceptAccount(d){
 if(d.balance!==undefined)balance=d.balance;
 // A sticker in hand that the account no longer has (spent by a request whose answer was lost) is put down.
 if(d.inventory){inventory=d.inventory;if(armed&&!(inventory[armed]>0))disarm();}
 if(d.owner)owner=d.owner;
 if(d.nick!==undefined){nick=d.nick;renderNick();}
 for(const pane of savePanes)pane.update(d);
 if(d.mine!==undefined){myPlaced=d.mine||0;accountStale=false;}
 if(d.serverNow)serverOffset=d.serverNow-Date.now();
 if(d.daily)daily=d.daily;
 // A browser left without an account (signed out, not joined yet) has no charge, no counts and no club.
 if(d.guest)d={...d,charge:null,club:false,guarantee:{}};
 // An opening answers with the count of its own price; the state answers with all of them.
 if(d.guarantee){if(d.guarantee.cost)guarantee[d.guarantee.cost]={legendary:d.guarantee.legendary,mythic:d.guarantee.mythic};else guarantee=d.guarantee;}
 if(d.club!==undefined&&d.club!==club){club=d.club;$('#startClub').hidden=!club;drawSoon();}
 if(d.charge!==undefined){const first=!charge&&!!d.charge;charge=d.charge;if(first)renderRules();}
 if(d.collected)collected=d.collected;else if(d.fresh&&d.collectionId)collected[d.collectionId]=(collected[d.collectionId]||0)+1;
 learn(d.stickers);
 $('#balanceValue').textContent=num(balance);
 renderWizard();renderClippy();renderCharge();renderProps();
 if(!wins.get('stickers').hidden)renderInventory();
 if(!wins.get('cases').hidden)renderCases();
}
// The nickname sits on the login tile and in the start menu; in the menu a click turns it into an input.
function renderNick(){$('#loginName').textContent=$('#startName').textContent=nick||'Игрок';$('#nickButton').disabled=!nick;}
function editNick(on){$('#nickForm').hidden=!on;$('#nickButton').hidden=on;$('#startClub').hidden=on||!club;if(on){$('#nickInput').value=nick;$('#nickInput').focus();$('#nickInput').select();}}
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
 if(e.target.closest('[data-charge]')){$('#startMenu').hidden=true;takeCharge();}
 // What a hover shows as a tooltip, a click shows as a balloon: a phone has no hover.
 if(e.target.closest('[data-hint="guarantee"]'))balloon('Гарантия',GUARANTEE_HINT);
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
function say(who,text,sticker,member){
 const feed=$('#feed'),item=document.createElement('li');
 item.innerHTML=`<em>${esc(who)}${member?CLUB_MARK:''} пишет:</em><span style="--c:${color(sticker)}">${sticker?`<img src="${esc(sticker.url)}" alt="">`:''}<span>${text}</span></span>`;
 feed.append(item);
 while(feed.children.length>12)feed.firstChild.remove();
 $('#feedFoot').textContent=`Последнее сообщение получено в ${new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}.`;
}
const tick=()=>{$('#clock').textContent=new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});};
tick();setInterval(tick,20000);

/* ---------- the charge: a battery in the tray, next to the coins ---------- */
// One cell of the battery per sticker. With stickers waiting a click takes them all; with none it says when the next comes.
let chargeShown='';
function renderCharge(){
 const b=$('#chargeButton');
 b.hidden=$('#chargeItem').hidden=!charge;
 if(!charge)return;
 const n=chargeReady(),left=n>0?'':countdown(chargeNext()),key=[n,left,charge.max,chargeBusy].join();
 if(key===chargeShown)return;
 chargeShown=key;
 b.classList.toggle('ready',n>0);b.disabled=chargeBusy;
 $('#chargeMeter').innerHTML=Array.from({length:charge.max},(_,i)=>`<span${i<n?' class="on"':''}></span>`).join('');
 $('#chargeValue').textContent=n>0?num(n):left;
 b.title=`${n>0?`Заряд: ${num(n)} из ${num(charge.max)}. Щёлкни, чтобы забрать.`:`Заряд копится: бесплатный стикер через ${left}.`} ${chargeRule()}`;
 $('#chargeItemText').textContent=n>0?`Забрать заряд: ${num(n)} шт.`:`Заряд: стикер через ${left}`;
}
setInterval(renderCharge,1000);
async function takeCharge(){
 if(!charge||chargeBusy)return;
 if(!chargeReady())return balloon('Заряд копится',`Бесплатный стикер через ${countdown(chargeNext())}. ${chargeRule()}`);
 chargeBusy=true;renderCharge();
 try{
  const d=await action('charge',{});
  acceptAccount(d);
  const n=d.stickers.length;
  say('Ты',`забрал заряд: <b>+${num(n)} шт.</b>`,d.stickers[0]);
  balloon('Заряд получен',`+${num(n)} шт. в инвентаре. Щёлкни, чтобы выбрать стикер.`,()=>openWin('stickers'));
 }catch(e){
  // The server's clock decides: ask it how much there really is.
  fail(failTitle(e,'Заряд не получен'),e.message);
  await api('state').then(acceptAccount).catch(()=>{});
 }finally{chargeBusy=false;renderCharge();}
}

/* ---------- the wall ---------- */
const canvas=$('#wallCanvas'),ctx=canvas.getContext('2d'),images=new Map(),fx=[];
let placements=[],camera={x:16000,y:16000,zoom:1},viewWidth=800,viewHeight=600,pointer=null,hover=null;
let armed=null,rotation=0,busy=false,renderFrame,wallTimer,wallSerial=0,wallGood=0,wallLoading=0,seenPlacements=null,spotlight=null;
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
const OUTCOME_COLOR={shield:'#9a4fe0',attack:'#e8641b',conquer:'#e8641b',place:'#2c9a55',club:'#c9a227'};
function proposal(w){const s=stickers.get(armed);return {...w,size:s.size,...footprintSize(s,s.size),rotation,stickerId:armed};}
// The club quarter: everyone looks, only members paste. The server decides and says so in these words; a player this
// page knows as a non-member is told the same without a request that could only be refused.
const barred=p=>!club&&inClubZone(p);
const CLUB_STATUS='Квартал клуба — клеят только участники. Стикер не потратится.';
const CLUB_REFUSAL='Это квартал клуба: клеить здесь могут только его участники. Смотреть можно всем.';
function refused(w,message){
 fx.push({...w,text:'КЛУБ',color:OUTCOME_COLOR.club,start:performance.now()});
 fail('Квартал клуба',message+' Стикер не потрачен — выбери другое место.');
 if(armed)status(CLUB_STATUS);
}
// A dashed gold frame, like a selection in Paint. Its label keeps to the visible part of the quarter, so it is
// there even when the frame itself is off screen, and steps aside for the caption while that is open.
function drawQuarter(){
 const a=screen({x:CLUB_ZONE.x0,y:CLUB_ZONE.y0}),b=screen({x:CLUB_ZONE.x1,y:CLUB_ZONE.y1});
 if(b.x<=0||b.y<=0||a.x>=viewWidth||a.y>=viewHeight)return;
 ctx.save();
 ctx.setLineDash([10,6]);ctx.strokeStyle=OUTCOME_COLOR.club;ctx.lineWidth=2;ctx.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y);ctx.setLineDash([]);
 ctx.font='bold 12px Tahoma,Verdana,sans-serif';
 // A canvas too narrow for the whole sentence gets the name alone.
 let text=club?'★ Квартал клуба':'★ Квартал клуба · клеят только участники';
 if(ctx.measureText(text).width+30>viewWidth)text='★ Квартал клуба';
 const w=Math.ceil(ctx.measureText(text).width)+14,h=20,top=$('#caption').hidden?8:56;
 let x=a.x+8,y=a.y+8;
 if(b.x-a.x>w+16)x=Math.min(Math.max(x,8),b.x-8-w);
 if(b.y-a.y>h+16)y=Math.min(Math.max(y,top),b.y-8-h);
 // Whatever the frame does (narrower than the label, or only its edge in view), the label stays whole on the canvas.
 x=Math.round(Math.max(8,Math.min(x,viewWidth-8-w)));y=Math.round(Math.max(top,Math.min(y,viewHeight-8-h)));
 ctx.fillStyle='#ffffe1';ctx.fillRect(x,y,w,h);ctx.lineWidth=1;ctx.strokeStyle='#8a6d0b';ctx.strokeRect(x+.5,y+.5,w-1,h-1);
 ctx.fillStyle='#5c4300';ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillText(text,x+7,y+h/2+1);
 ctx.restore();
}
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
 drawQuarter();
 if(armed&&pointer){
  const p=proposal(world(pointer.x,pointer.y)),closed=barred(p),result=placementOutcome(p,placements,stickers.get(armed),now()),stroke=closed?OUTCOME_COLOR.club:OUTCOME_COLOR[result.kind];
  drawSticker(p,.65);
  ctx.setLineDash([5,4]);outline(p,stroke,true);
  if(result.target&&!closed){ctx.setLineDash([2,3]);outline(result.target,stroke);}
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
// The status bar follows the last answer: a failed or timed-out read says «Нет соединения» unless a read started later
// has already come back, and any read that comes back says «Стена онлайн». wallLoading: reads on their way, so the
// timer does not pile a new one on a read that is still waiting (a slow answer would otherwise always be the outdated one).
async function loadWall(){
 const serial=++wallSerial;wallLoading++;
 try{
  const view={x:Math.round(camera.x),y:Math.round(camera.y),w:Math.ceil(viewWidth/camera.zoom),h:Math.ceil(viewHeight/camera.zoom)};
  const d=await api(`wall?x=${view.x}&y=${view.y}&width=${view.w}&height=${view.h}`);
  wallGood=Math.max(wallGood,serial);
  $('#connectionState').textContent='Стена онлайн';
  if(accountStale)api('state').then(acceptAccount).catch(()=>{});
  if(serial!==wallSerial)return;
  placements=d.placements;learn(d.stickers);serverOffset=d.serverNow-Date.now();
  announce();syncProps(view);drawSoon();
  // A sticker found through the leaders is in the middle of the view now: its tip opens as if the pointer were on it.
  if(spotlight){const id=spotlight;spotlight=null;if(!armed&&placements.some(p=>p.id===id)){hover=id;pointer={x:viewWidth/2,y:viewHeight/2};showTip();}}
 }catch{if(serial>=wallGood)$('#connectionState').textContent='Нет соединения';}
 finally{wallLoading--;}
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
  if(s)say(p.owner===owner?'Ты':p.ownerNick||'Игрок',`наклеил <b>${esc(s.name)}</b>`,s,p.owner!==owner&&p.ownerClub);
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
 tip.innerHTML=`<b>${esc(s?.name)}</b>${p.owner===owner?'Твой стикер':p.ownerNick?`Наклеил ${esc(p.ownerNick)}${p.ownerClub?CLUB_MARK:''}`:'Чужой стикер'} · ${RARITY_NAME[s?.rarity||'common']}<br>${shielded?`Защита ещё ${timeLeft(p.shieldUntil-now())}`:p.hp>0?'Защита кончилась — можно бить':'Сила на нуле — место свободно'}<br>Сила ${num(p.hp)} из ${num(p.maxHp)}<div class="hp"><i style="width:${p.maxHp?p.hp/p.maxHp*100:0}%"></i></div><small>${canExtend(p)?'Щёлкни, чтобы продлить защиту':'Щёлкни, чтобы открыть свойства'}</small>`;
 tip.hidden=false;
 tip.style.left=Math.min(pointer.x+16,viewWidth-tip.offsetWidth-6)+'px';
 tip.style.top=Math.min(pointer.y+18,viewHeight-tip.offsetHeight-6)+'px';
}
function status(text){$('#placementStatus').textContent=text;}
function previewStatus(w){
 const s=stickers.get(armed),p=proposal(w),out=placementOutcome(p,placements,s,now());
 status(barred(p)?CLUB_STATUS:out.kind==='shield'?`Тут защита ещё ${timeLeft(out.remaining)} — стикер не потратится.`:out.kind==='attack'?`Атака: твой стикер сгорит, цель потеряет ${num(out.damage)} силы, останется ${num(out.hp)}.`:out.kind==='conquer'?`Победа: твой стикер встанет сюда с силой ${num(out.attackerHp)} из ${num(s.hp)}.`:`Свободно: защита ${hours(s.shieldHours)}, сила ${num(s.hp)}. Уйдёт 1 штука.`);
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
 if(g&&!g.moved){const p=localPoint(e),w=world(p.x,p.y);if(armed)place(w);else openProps(hitTest(w)?.id);}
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
const IDLE_STATUS='Перетаскивай стену мышью, колесо — масштаб, щелчок по стикеру — свойства.';
function armedStats(s){return `сила ${num(s.hp)} · ${num(inventory[s.id])} шт`;}
function armSticker(id){
 const s=stickers.get(id);
 if(!s||!(inventory[id]>0))return fail('Стикера нет в инвентаре','Сначала получи его из кейса.');
 armed=id;rotation=0;
 $('#armedImage').src=s.url;$('#armedName').textContent=s.name;$('#armedStats').textContent=armedStats(s);
 $('#armedBox').hidden=false;canvas.classList.add('armed');
 status('Щёлкни по стене, куда клеить. Зелёный — свободно, оранжевый — атака, фиолетовый — защита.');
 // The wall must be in view to place; fold the picker out of the way, and the sheet of the sticker looked at last.
 for(const picker of ['stickers','catalog'])if(!wins.get(picker).hidden)minWin(picker);
 closeWin('props');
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
 const id=armed,s=stickers.get(id),spot=proposal(w);
 status('Наклеиваем…');
 try{
  // Membership may have changed since this page last heard of it: ask before turning the player away.
  if(barred(spot)){await api('state').then(acceptAccount).catch(()=>{});if(barred(spot))return refused(w,CLUB_REFUSAL);}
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
  // The answer already says what changed on the wall here: show it at once, and let the full read catch up behind.
  if(d.placement){const gone=new Set([d.placement.id,...(d.removed||[])]);placements=[...placements.filter(q=>!gone.has(q.id)),{ownerClub:club,extensions:0,...d.placement}];}
  else if(d.kind==='attack'){const t=placements.find(q=>q.id===d.targetId);if(t)t.hp=d.hp;}
  drawSoon();loadWall().then(()=>{if(armed)previewStatus(w);});
  if(armed)previewStatus(w);
  renderClippy();
 }catch(e){
  // The server's own refusal of the quarter (403) is shown the same way: there is nothing to retry there.
  if(e.status===403&&inClubZone(spot))refused(w,e.message);
  // A refusal spends nothing. After a lost connection that is not known: the request may have reached the server.
  else{fail(failTitle(e,'Не удалось наклеить'),e instanceof TypeError?e.message:e.message+' Стикер не списан.');if(armed)status('Не получилось. Попробуй ещё раз.');}
 }
 finally{busy=false;drawSoon();}
}
$('#caption button').onclick=()=>{$('#caption').hidden=true;remember('xp-caption','off');drawSoon();};
if(remembered('xp-caption'))$('#caption').hidden=true;

/* ---------- sticker properties: a click on a sticker opens them; the shield of one's own is extended here ---------- */
// props is the sticker the window shows. It is replaced by the fresh copy on every wall load; when the wall no longer
// has it where it stood, it is gone. A sticker that merely scrolled out of view keeps what was last known.
let props=null,propsGone=false,propsBusy=false;
// One's own sticker, alive and still under its shield: the only one whose shield can be extended.
const canExtend=p=>p.owner===owner&&p.hp>0&&p.shieldUntil>now()&&stickers.has(p.stickerId);
// The server words its refusals for the main site, where the protection is a «щит»; here it is «защита».
const extendRefusal=e=>!/щит/i.test(e.message)?e.message:e.status===403?'Продлить можно только защиту своего стикера.':'Защита уже закончилась — продлить можно, только пока она действует.';
function retitle(id,title){const el=wins.get(id);el.dataset.title=title;el.querySelector('.titlebar span').textContent=`${el.dataset.icon} ${title}`;}
function openProps(id){
 const p=placements.find(p=>p.id===id);
 if(!p)return;
 props=p;propsGone=false;
 $('#targetTip').hidden=true;
 openWin('props');renderProps();
}
function syncProps(view){
 if(!props)return;
 const fresh=placements.find(p=>p.id===props.id);
 if(fresh){props=fresh;propsGone=false;}
 else if(placements.length<10000&&Math.abs(props.x-view.x)<=view.w/2&&Math.abs(props.y-view.y)<=view.h/2)propsGone=true;
 renderProps();
}
function renderProps(){
 if(!props||wins.get('props').hidden)return;
 const p=props,s=stickers.get(p.stickerId),name=s?.name||'Стикер',shielded=p.shieldUntil>now();
 const open=!propsGone&&canExtend(p),price=open?extendPrice(s.rarity,s.caseCost||cheapestCase,p.extensions||0):0,enough=balance>=price;
 retitle('props',`Свойства: ${name}`);
 if($('#propsImage').getAttribute('src')!==(s?.url||''))$('#propsImage').src=s?.url||'';
 $('#propsBody').innerHTML=`<b>${esc(name)}</b><p class="rar" style="--c:${color(s)}">${RARITY_NAME[s?.rarity||'common']}${s?.collectionName?` · ${esc(s.collectionName)}`:''}</p>
<dl><dt>Наклеил:</dt><dd>${p.owner===owner?'ты':p.ownerNick?`${esc(p.ownerNick)}${p.ownerClub?CLUB_MARK:''}`:'другой игрок'}</dd>${propsGone?'':`
<dt>Защита:</dt><dd>${shielded?`ещё ${timeLeft(p.shieldUntil-now())}`:p.hp>0?'кончилась — можно бить':'нет'}</dd>
<dt>Сила:</dt><dd>${p.hp>0?`${num(p.hp)} из ${num(p.maxHp)}`:'на нуле — место свободно'}<div class="hp" style="--c:${color(s)}"><i style="width:${p.maxHp?p.hp/p.maxHp*100:0}%"></i></div></dd>`}</dl>
${propsGone?'<p class="note gone">Этого стикера больше нет на стене.</p>':open?`<p class="note">Продление добавит ещё ${hours(s.shieldHours)} защиты. Каждое следующее продление этого стикера вдвое дороже.${enough?'':` <b>Не хватает монет: на счету ◎ ${num(balance)}.</b>`}</p>`:''}`;
 const b=$('#propsExtend');
 b.hidden=!open;b.disabled=propsBusy||!enough;
 b.textContent=propsBusy?'Продлеваем…':`Продлить защиту за ◎ ${num(price)}`;
}
$('#propsExtend').onclick=async()=>{
 if(!props||propsBusy)return;
 const id=props.id,s=stickers.get(props.stickerId);
 propsBusy=true;renderProps();
 try{
  const d=await action('extend',{placementId:id});
  for(const p of [props,placements.find(p=>p.id===d.placementId)])if(p?.id===d.placementId){p.shieldUntil=d.shieldUntil;p.extensions=d.extensions;}
  acceptAccount(d);
  balloon('Защита продлена',`За ◎ ${num(d.price)}. Следующее продление этого стикера — ◎ ${num(d.nextPrice)}.`);
  if(s)say('Ты',`продлил защиту <b>${esc(s.name)}</b> за ◎ ${num(d.price)}`,s);
 }catch(e){
  // Refused: the coins or the shield are not what this page thought. Ask the server for both.
  fail(failTitle(e,'Защита не продлена'),extendRefusal(e));loadWall();
  await api('state').then(acceptAccount).catch(()=>{});
 }finally{propsBusy=false;renderProps();}
};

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
 // While the case of the day is free, its own odds are shown: the top rarities are rarer there and the guarantee does not count.
 const dailyNow=free&&!!dailyOdds,odds=Object.entries(dailyNow?dailyOdds:c.odds);
 const g=guaranteeLines(c),pity=`<button class="pity" data-hint="guarantee" title="${GUARANTEE_HINT}"><span>${g.label} ·</span><span>${g.lines.join('<br>')}</span></button>`;
 $('#caseMain').innerHTML=wizard==='opening'?`<div class="unpack"><h3>Распаковка кейса…</h3><div class="progress"><i></i></div><p>${esc(c.name)}</p></div>`
  :wizard==='result'&&lastDrop?`<div class="drop" style="--c:${color(lastDrop)}"><p>Из кейса «${esc(c.name)}» выпал</p><img src="${esc(lastDrop.url)}" alt=""><div class="rar">${RARITY_NAME[lastDrop.rarity]}</div><h3>${esc(lastDrop.name)}</h3><p>Сила ${num(lastDrop.hp)} · защита ${hours(lastDrop.shieldHours)}</p><div class="row"><button class="btn def" data-arm="${esc(lastDrop.id)}">Наклеить на стену</button><button class="btn" data-open="stickers">В инвентарь</button></div>${pity}</div>`
  :`<h3>${esc(c.name)}</h3><p>${c.hero?`Внутри — ${esc(c.hero.label)}`:'&nbsp;'}</p><div class="case-pic">${caseArtwork(c)}</div><p>${dailyNow?'Что может выпасть из кейса дня:':'Что может выпасть:'}</p><div class="progress">${odds.map(([r,p])=>`<i style="--c:${RARITIES[r].color};flex:${Math.max(p,3)}"></i>`).join('')}</div><div class="odds-key">${odds.map(([r,p])=>`<span><b style="--c:${RARITIES[r].color}">${RARITY_NAME[r]}</b> ${String(p).replace('.',',')}%</span>`).join('')}</div>${dailyNow?`<p class="pity">${DAILY_ODDS_NOTE}</p>`:pity}<button class="linkish" data-browse="${esc(c.id)}">Посмотреть все стикеры кейса</button>${dailyLine}`;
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
  fail(failTitle(e,'Кейс не открылся'),e.message);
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
 selectInventory(inventorySelected);
 $('#inventoryStatus').textContent=`${num(list.length)} ${plural(list.length,'вид','вида','видов')} · всего ${num(owned())} шт`;
 pager($('#inventoryPages'),inventoryPage,pages,p=>{inventoryPage=p;renderInventory();grid.scrollTop=0;});
}
// A click marks the tile and fills the side pane; the tiles themselves stay as they are, so the second click of a
// double click lands on the same tile and the browser reports it as one.
function selectInventory(id){
 inventorySelected=id;
 selectIn($('#inventoryGrid'),id);
 const s=stickers.get(id);
 $('#inventoryPane').innerHTML=detailCard(s,s?`<p>В наличии: ${num(inventory[s.id])} шт</p><button class="btn def" data-arm="${esc(s.id)}">Наклеить</button>`:'');
}
$('#inventoryGrid').addEventListener('click',e=>{const item=e.target.closest('.item');if(item)selectInventory(item.dataset.id);});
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

// The pictures of the list are fetched as they come near the screen, not all 27 at once.
function renderCases(){
 const q=$('#caseSearch').value.toLowerCase(),family=$('#caseFamily').value;
 const list=collections.filter(c=>(!q||c.name.toLowerCase().includes(q))&&(!family||c.family===family));
 $('#casesGrid').innerHTML=list.map(c=>`<button class="item" data-case="${esc(c.id)}" title="${esc(c.name)}">${caseArtwork(c,true)}<span>${esc(c.name)}</span><small>◎ ${num(c.cost)} · ${num(c.count)} шт</small><small>${progress(c)}${freeNow(c)?' · сегодня бесплатно':''}</small><small class="pity" title="${guaranteeText(c)}. ${GUARANTEE_HINT}">${guaranteeLines(c).lines.map(l=>l[0].toUpperCase()+l.slice(1)).join('<br>')}</small></button>`).join('')||'<div class="empty">Таких кейсов нет.</div>';
 $('#casesStatus').textContent=`${num(list.length)} ${plural(list.length,'кейс','кейса','кейсов')} · на счету ◎ ${num(balance)}`;
}
$('#caseSearch').oninput=renderCases;$('#caseFamily').onchange=renderCases;
onOpen.cases=renderCases;
onOpen.wall=()=>{resize();queueWall();};

/* ---------- leaders: the lists of the day and the stickers that have stood the longest ---------- */
const standing=h=>h<1?'меньше часа':h<48?`${Math.floor(h)} ч`:`${Math.floor(h/24)} дн`;
let leadersSerial=0;
async function loadLeaders(){
 const serial=++leadersSerial,body=$('#leadersBody'),button=$('#leadersRefresh');
 button.disabled=true;$('#leadersStatus').textContent='Загрузка…';
 if(!body.children.length)body.innerHTML='<p class="none">Загрузка…</p>';
 try{
  const d=await api('leaders',{});
  if(serial!==leadersSerial)return;
  learn(d.stickers);
  const who=l=>`${esc(l.nick||'Игрок')}${l.club?CLUB_MARK:''}`;
  const day=(title,list,none)=>`<h4>${title}</h4>${list.length?`<ol>${list.map(l=>`<li><div><span>${who(l)}</span><b>${num(l.n)}</b></div></li>`).join('')}</ol>`:`<p class="none">${none}</p>`}`;
  body.innerHTML=day('Сегодня добили больше всех',d.today.killers,'Сегодня ещё никто никого не добил.')+day('Сегодня наклеили больше всех',d.today.pasters,'Сегодня ещё никто не клеил.')
   +`<h4>Дольше всех на стене</h4>${d.leaders.length?`<ol>${d.leaders.map(l=>{const s=stickers.get(l.stickerId);return `<li><button data-jump="${l.x},${l.y}" data-id="${esc(l.id)}"><img loading="lazy" src="${esc(s?.url||'')}" alt=""><span><strong>${esc(s?.name||'Стикер')}</strong><small>${who(l)}${l.shielded?' · под защитой':''}</small></span><b>${standing(l.hours)}</b></button></li>`;}).join('')}</ol>`:'<p class="none">На стене пока пусто.</p>'}`;
  $('#leadersStatus').textContent=`Обновлено в ${new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}`;
 }catch(e){
  if(serial!==leadersSerial)return;
  body.innerHTML=`<p class="none">${esc(e.message)}</p>`;$('#leadersStatus').textContent='Список не загрузился';
 }finally{if(serial===leadersSerial)button.disabled=false;}
}
$('#leadersRefresh').onclick=loadLeaders;
// A click on a long-standing sticker brings the wall forward with that sticker in the middle.
$('#leadersBody').addEventListener('click',e=>{
 const b=e.target.closest('[data-jump]');
 if(!b)return;
 const [x,y]=b.dataset.jump.split(',').map(Number);
 spotlight=b.dataset.id;
 camera.x=x;camera.y=y;zoomTo(1);
 openWin('wall');
 if(narrow.matches)wins.get('wall').scrollIntoView({block:'start',behavior:'smooth'});
});
onOpen.leaders=loadLeaders;

/* ---------- rules and reports ---------- */
function renderRules(){
 const rows=Object.entries(RARITIES).map(([key,r])=>`${RARITY_NAME[key].padEnd(13)}${hours(r.shieldHours).padEnd(10)}${num(r.hp)}`).join('\n');
 // The numbers of the charge are the server's; until it has named them (a guest before joining) the section waits.
 const chargeRules=charge?`ЗАРЯД
Раз в ${num(charge.every/60000)} мин копится бесплатный обычный стикер — заряд,
до ${num(charge.max)} шт., даже пока тебя нет. Батарейка заряда — внизу
справа, рядом с монетами: щёлкни по ней, чтобы забрать.

`:'';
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

За каждый добитый чужой стикер — 10 монет, не больше 50
в день.

Защиту своего стикера можно продлить за монеты, пока она
действует; каждое следующее продление вдвое дороже. Под
защитой у одного игрока не больше 30 стикеров. Продлевают
в свойствах стикера: щёлкни свой стикер на стене.

ГАРАНТИЯ
Если легендарный не выпал за 149 платных кейсов одной цены
подряд, 150-й даст его точно. Для мифического — 1000-й.
В бесплатном кейсе дня легендарные и мифические выпадают
в 8 раз реже, и в счёт гарантии он не идёт.

Шансы редкости показаны до открытия. Внутри одной редкости
у всех стикеров кейса шанс одинаковый.

${chargeRules}КВАРТАЛ КЛУБА
Золотой пунктир на стене — квартал клуба: смотреть можно
всем, клеят только участники. Ник участника помечен «★ клуб».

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
 else if(chargeReady()>0)balloon('Заряд готов',`Накопилось: ${num(chargeReady())} ${plural(chargeReady(),'бесплатный стикер','бесплатных стикера','бесплатных стикеров')}. Щёлкни здесь, чтобы забрать.`,takeCharge);
}
$('#loginUser').onclick=()=>{$('#loginInfo').textContent='Загрузка личных параметров…';setTimeout(enterDesktop,800);};
$('#logOff').onclick=()=>{$('#startMenu').hidden=true;$('#loginInfo').textContent=loginInfo();$('#login').hidden=false;savePanes[1].show();};
const loginInfo=()=>`${num(owned())} ${plural(owned(),'стикер','стикера','стикеров')} · ◎ ${num(balance)}`;
// Start-up does not give up. The first two answers (the catalog and this player's state) are asked for until both come:
// after a failure or a request out of time the boot screen says so in plain words, and the next try follows by itself
// after a growing pause (2, 4, 8, 15 seconds, then every 30), or at once on «Повторить сейчас», when the browser reports
// the connection back, or when the tab is looked at again. Then the note goes and the system starts, once and without a reload.
const bootBegan=Date.now();
async function start([cat,state]){
 $('#startupNotice').hidden=true;
 let returning=false;
 try{returning=!!sessionStorage.getItem('xp-in');}catch{}
 collections=cat.collections;cheapestCase=cat.cheapestCase||0;dailyOdds=cat.dailyOdds||null;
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
 else{await sleep(Math.max(0,1300-(Date.now()-bootBegan)));$('#login').hidden=false;$('#boot').hidden=true;savePanes[1].show();}
}
const startup=createRetry({attempt:()=>Promise.all([api('catalog'),api('state')]),done:start,
 trying:()=>{$('#startupRetry').disabled=true;},
 waiting:e=>{$('#startupText').textContent=(e instanceof TypeError?'Нет связи с сервером.':'Сервер сейчас не отвечает.')+' Пробую ещё раз…';$('#startupRetry').disabled=false;$('#startupNotice').hidden=false;$('#connectionState').textContent='Нет соединения';}});
$('#startupRetry').onclick=()=>startup.run();
window.addEventListener('online',()=>startup.run());
initWindows();
focusWin('wall');
status(IDLE_STATUS);
// The page's own fallback (xp.html) waits for this flag: the game script and every module it imports have arrived
// and run, and from here on the game itself says when there is no connection. Set once, never cleared.
window.gameStarted=true;
startup.run();
// The countdown to the next free case; when it runs out, ask the server (its clock decides, not this one).
setInterval(()=>{if(document.hidden||!daily||wizard==='opening')return;if(!daily.available&&!daily.needsSignIn&&daily.nextAt&&now()>=daily.nextAt)api('state').then(acceptAccount).catch(()=>{});else renderWizard();},30000);
setInterval(()=>{if(!document.hidden&&!wins.get('wall').hidden&&!gesture&&!busy&&!wallLoading)loadWall();},7000);
document.addEventListener('visibilitychange',()=>{if(document.hidden)return;startup.run();if(owner){loadWall();api('state').then(acceptAccount).catch(()=>{});}});
