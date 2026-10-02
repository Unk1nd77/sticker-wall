import {WORLD_SIZE,RARITIES,placementOutcome,corners,stickerImageRect} from './rules.js';
import {caseArtwork} from './case-art.js';
import {createCarouselAutoplay,CASE_CAROUSEL_INTERVAL} from './carousel-autoplay.js';
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>Number(n||0).toLocaleString('ru-RU');
const hours=h=>h<1?`${Math.round(h*60)} мин`:`${num(h)} ч`;
const timeLeft=ms=>ms<=0?'Щит закончился':ms<3600000?`${Math.ceil(ms/60000)} мин`:`${Math.floor(ms/3600000)} ч ${Math.ceil(ms%3600000/60000)} мин`;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let collections=[],inventory={},stickers=new Map(),balance=0,owner='',placements=[],serverOffset=0,totalPlaced=0,myPlaced=0,participants=0,activeTab='wall',armed=null,rotation=0,hover=null,selected=null,busy=false;
let camera={x:16000,y:16000,zoom:1},pointer=null,viewWidth=800,viewHeight=600,inventoryPage=0,catalogPage=0,catalogSerial=0,wallSerial=0,wallTimer,toastTimer,renderFrame;
let currentCase=null,casePool=[],spinState='idle',win=null,spinAnimation=null,sound=false,audioContext;
let reportStickerId=null;
const images=new Map(),fx=[],canvas=$('#wallCanvas'),ctx=canvas.getContext('2d'),mini=$('#minimap'),mctx=mini.getContext('2d'),dialog=$('#caseDialog');
const now=()=>Date.now()+serverOffset;
function toast(message){clearTimeout(toastTimer);$('#toast').textContent=message;$('#toast').classList.add('show');toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),4500);}
async function api(path,body){const r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const data=await r.json();if(!r.ok)throw Error(data.error||'Не удалось загрузить данные');return data;}
async function action(path,body){const payload={...body,requestId:crypto.randomUUID()};try{return await api(path,payload);}catch(e){if(e instanceof TypeError){await sleep(400);return api(path,payload);}throw e;}}
function remember(list){for(const s of list||[])if(s)stickers.set(s.id,s);}
function acceptAccount(d){if(d.balance!==undefined)balance=d.balance;if(d.inventory)inventory=d.inventory;if(d.owner)owner=d.owner;if(d.mine!==undefined)myPlaced=d.mine||0;if(d.participants!==undefined)participants=d.participants;if(d.serverNow)serverOffset=d.serverNow-Date.now();remember(d.stickers);updateStats();renderFavorites();if(activeTab==='collection')renderInventory();}
async function refreshState(){acceptAccount(await api('state'));}
function updateStats(){const total=Object.values(inventory).reduce((sum,n)=>sum+n,0);$('#balanceValue').textContent=num(balance);$('#collectionTotal').textContent=num(total);}
function eventLog(message){const list=$('#eventLog');if(!list)return;if(list.dataset.empty!=='false'){list.replaceChildren();list.dataset.empty='false';}const item=document.createElement('li');item.textContent=message;list.prepend(item);while(list.children.length>4)list.lastChild.remove();}
function setTab(name){activeTab=name;document.body.dataset.view=name;document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id==='view-'+name));document.querySelectorAll('.nav-link').forEach(b=>b.classList.toggle('active',b.dataset.tab===name));if(name==='collection')renderInventory();if(name==='cases')renderCases();if(name==='catalog')loadCatalog();if(name==='wall'){resize();queueWall();}window.scrollTo({top:0,behavior:'instant'});featuredAutoplay.refresh();}
document.addEventListener('click',e=>{const tab=e.target.closest('[data-tab]');if(tab)setTab(tab.dataset.tab);const arm=e.target.closest('[data-arm]');if(arm)armSticker(arm.dataset.arm);const open=e.target.closest('[data-case]');if(open)openCase(open.dataset.case);const browse=e.target.closest('[data-browse]');if(browse)browseCollection(browse.dataset.browse);const report=e.target.closest('[data-report]');if(report){reportStickerId=report.dataset.report;$('#reportName').textContent=stickers.get(reportStickerId)?.name||'Стикер';$('#reportDialog').showModal();}});
$('#reportForm').onsubmit=async e=>{e.preventDefault();const button=$('#reportSubmit');button.disabled=true;try{await api('report',{stickerId:reportStickerId,reason:$('#reportReason').value});$('#reportDialog').close();toast('Спасибо! Жалоба добавлена в очередь проверки.');}catch(error){toast(error.message);}finally{button.disabled=false;}};
$('#reportClose').onclick=()=>$('#reportDialog').close();
$('#headerSearchForm').onsubmit=e=>{e.preventDefault();$('#catalogSearch').value=$('#headerSearch').value;catalogPage=0;setTab('catalog');};
function image(s){if(!s)return null;if(!images.has(s.id)){const im=new Image();im.decoding='async';im.src=s.url;im.onload=()=>drawSoon();im.onerror=()=>{im.failed=true;drawSoon();};images.set(s.id,im);}return images.get(s.id);}
function drawSoon(){if(!renderFrame)renderFrame=requestAnimationFrame(()=>{renderFrame=null;draw();});}
function resize(){const r=canvas.getBoundingClientRect();if(!r.width)return;viewWidth=r.width;viewHeight=r.height;const dpr=Math.min(2,window.devicePixelRatio||1);canvas.width=Math.round(viewWidth*dpr);canvas.height=Math.round(viewHeight*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';drawSoon();}
new ResizeObserver(()=>{resize();queueWall();}).observe($('#wallViewport'));
const screen=p=>({x:(p.x-camera.x)*camera.zoom+viewWidth/2,y:(p.y-camera.y)*camera.zoom+viewHeight/2});
const world=(x,y)=>({x:(x-viewWidth/2)/camera.zoom+camera.x,y:(y-viewHeight/2)/camera.zoom+camera.y});
function localPoint(e){const r=canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
function clampCamera(){camera.x=Math.max(0,Math.min(WORLD_SIZE,camera.x));camera.y=Math.max(0,Math.min(WORLD_SIZE,camera.y));}
function drawImage(p,alpha=1){const s=stickers.get(p.stickerId),im=image(s),pos=screen(p),size=p.size*camera.zoom;if(pos.x+size<0||pos.y+size<0||pos.x-size>viewWidth||pos.y-size>viewHeight)return;ctx.save();ctx.translate(pos.x,pos.y);ctx.rotate((p.rotation||0)*Math.PI/180);ctx.globalAlpha=alpha;if(im?.complete&&im.naturalWidth){ctx.drawImage(im,...stickerImageRect(s,im.naturalWidth,im.naturalHeight,size));}else{ctx.fillStyle='#f4efff';ctx.fillRect(-size/2,-size/2,size,size);ctx.fillStyle='#836a9f';ctx.font='11px system-ui';ctx.textAlign='center';ctx.fillText(im?.failed?'Изображение недоступно':'…',0,4,size-5);}ctx.restore();}
function footprint(p,color,fill=false){ctx.beginPath();corners(p).forEach(([x,y],i)=>{const q=screen({x,y});i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);});ctx.closePath();ctx.strokeStyle=color;ctx.lineWidth=1.5;if(fill){ctx.fillStyle=color+'18';ctx.fill();}ctx.stroke();}
function draw(){
 ctx.clearRect(0,0,viewWidth,viewHeight);ctx.fillStyle='#fff';ctx.fillRect(0,0,viewWidth,viewHeight);
 const step=camera.zoom>.35?128:1024,spacing=step*camera.zoom,origin=screen({x:0,y:0});ctx.strokeStyle='#e8edf2';ctx.lineWidth=.5;
 ctx.beginPath();for(let x=((origin.x%spacing)+spacing)%spacing;x<viewWidth;x+=spacing){ctx.moveTo(x,0);ctx.lineTo(x,viewHeight);}for(let y=((origin.y%spacing)+spacing)%spacing;y<viewHeight;y+=spacing){ctx.moveTo(0,y);ctx.lineTo(viewWidth,y);}ctx.stroke();
 const end=screen({x:WORLD_SIZE,y:WORLD_SIZE});ctx.fillStyle='#e8ecf1';if(origin.x>0)ctx.fillRect(0,0,origin.x,viewHeight);if(origin.y>0)ctx.fillRect(0,0,viewWidth,origin.y);if(end.x<viewWidth)ctx.fillRect(end.x,0,viewWidth-end.x,viewHeight);if(end.y<viewHeight)ctx.fillRect(0,end.y,viewWidth,viewHeight-end.y);
 for(const p of placements)drawImage(p);
 if(armed&&pointer){const s=stickers.get(armed);const p={...world(pointer.x,pointer.y),size:s.size,rotation,stickerId:armed};const result=placementOutcome(p,placements,s,now());const color=result.kind==='shield'?'#bd74f4':result.kind==='attack'?'#f28043':'#45b585';drawImage(p,.65);ctx.setLineDash([5,4]);footprint(p,color,true);ctx.setLineDash([]);}
 const ts=performance.now();for(let i=fx.length-1;i>=0;i--){const f=fx[i],age=(ts-f.start)/900;if(age>=1){fx.splice(i,1);continue;}const q=screen(f);ctx.save();ctx.globalAlpha=1-age;ctx.fillStyle=f.color;ctx.font='bold 21px system-ui';ctx.textAlign='center';ctx.fillText(f.text,q.x,q.y-20-age*55);ctx.beginPath();ctx.arc(q.x,q.y,25+age*65,0,Math.PI*2);ctx.strokeStyle=f.color;ctx.lineWidth=3*(1-age);ctx.stroke();ctx.restore();}if(fx.length)drawSoon();
 drawMap();
}
function drawMap(){mctx.clearRect(0,0,160,120);mctx.fillStyle='#f8f9fc';mctx.fillRect(0,0,160,120);mctx.strokeStyle='#e4e8f1';mctx.strokeRect(20,1,118,118);for(const p of placements){mctx.fillStyle=RARITIES[stickers.get(p.stickerId)?.rarity||'common'].color;mctx.fillRect(20+p.x/WORLD_SIZE*120,p.y/WORLD_SIZE*120,2,2);}mctx.fillStyle='#a568ea22';mctx.strokeStyle='#9b65db';const w=Math.max(3,viewWidth/camera.zoom/WORLD_SIZE*120),h=Math.max(3,viewHeight/camera.zoom/WORLD_SIZE*120),x=20+camera.x/WORLD_SIZE*120-w/2,y=camera.y/WORLD_SIZE*120-h/2;mctx.fillRect(x,y,w,h);mctx.strokeRect(x,y,w,h);}
async function loadWall(){const serial=++wallSerial;try{const d=await api(`wall?x=${Math.round(camera.x)}&y=${Math.round(camera.y)}&width=${Math.ceil(viewWidth/camera.zoom)}&height=${Math.ceil(viewHeight/camera.zoom)}`);if(serial!==wallSerial)return;placements=d.placements;remember(d.stickers);serverOffset=d.serverNow-Date.now();$('#connectionState').textContent='СТЕНА ОНЛАЙН';$('#connectionState').style.color='';drawSoon();showTarget();}catch(e){$('#connectionState').textContent='Нет соединения';$('#connectionState').style.color='#ce6161';}}
function queueWall(){if(!owner)return;clearTimeout(wallTimer);wallTimer=setTimeout(loadWall,150);}
function zoomTo(z,anchor={x:viewWidth/2,y:viewHeight/2}){const before=world(anchor.x,anchor.y);camera.zoom=Math.max(.025,Math.min(3,z));const after=world(anchor.x,anchor.y);camera.x+=before.x-after.x;camera.y+=before.y-after.y;clampCamera();$('#zoomReadout').textContent=`${Math.round(camera.zoom*100)}%`;drawSoon();queueWall();}
$('#zoomIn').onclick=()=>zoomTo(camera.zoom*1.4);$('#zoomOut').onclick=()=>zoomTo(camera.zoom/1.4);$('#zoomReadout').onclick=()=>zoomTo(1);$('#homeView').onclick=()=>{camera={x:16000,y:16000,zoom:1};zoomTo(1);};$('#fullscreen').onclick=()=>{(document.fullscreenElement?document.exitFullscreen():$('#wallViewport').requestFullscreen()).catch(()=>toast('Полный экран недоступен'));};
canvas.addEventListener('wheel',e=>{e.preventDefault();zoomTo(camera.zoom*Math.exp(-e.deltaY*.0015),localPoint(e));},{passive:false});
mini.onclick=e=>{const r=mini.getBoundingClientRect();camera.x=Math.max(0,Math.min(WORLD_SIZE,((e.clientX-r.left)/r.width*160-20)/120*WORLD_SIZE));camera.y=(e.clientY-r.top)/r.height*WORLD_SIZE;clampCamera();drawSoon();queueWall();};
let gesture=null,touches=new Map(),pinch=null;
canvas.addEventListener('pointerdown',e=>{canvas.setPointerCapture(e.pointerId);const p=localPoint(e);touches.set(e.pointerId,p);if(touches.size===2){const [a,b]=[...touches.values()];pinch={distance:Math.hypot(a.x-b.x,a.y-b.y),zoom:camera.zoom};gesture=null;return;}gesture={x:p.x,y:p.y,cx:camera.x,cy:camera.y,moved:false};pointer=p;});
canvas.addEventListener('pointermove',e=>{const p=localPoint(e);pointer=p;if(touches.has(e.pointerId))touches.set(e.pointerId,p);if(touches.size===2&&pinch){const [a,b]=[...touches.values()];zoomTo(pinch.zoom*Math.hypot(a.x-b.x,a.y-b.y)/pinch.distance,{x:(a.x+b.x)/2,y:(a.y+b.y)/2});return;}if(gesture){const dx=p.x-gesture.x,dy=p.y-gesture.y;if(Math.hypot(dx,dy)>5)gesture.moved=true;if(gesture.moved){camera.x=gesture.cx-dx/camera.zoom;camera.y=gesture.cy-dy/camera.zoom;clampCamera();canvas.classList.add('panning');queueWall();}}const w=world(p.x,p.y);$('#coordinates').textContent=`X: ${num(Math.round(w.x))} · Y: ${num(Math.round(w.y))}`;hover=hitTest(w)?.id||null;showTarget();if(armed)previewStatus(w);drawSoon();});
canvas.addEventListener('pointerup',e=>{touches.delete(e.pointerId);if(pinch){if(touches.size===0)pinch=null;gesture=null;return;}const g=gesture;gesture=null;canvas.classList.remove('panning');if(g&&!g.moved){const p=localPoint(e),w=world(p.x,p.y);if(armed)place(w);else{selected=hitTest(w)?.id||null;showTarget();drawSoon();}}});
canvas.addEventListener('pointercancel',()=>{gesture=null;pinch=null;touches.clear();canvas.classList.remove('panning');});canvas.addEventListener('pointerleave',()=>{if(!gesture){pointer=null;hover=null;showTarget();drawSoon();}});
canvas.addEventListener('keydown',e=>{const step=160/camera.zoom;if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();camera.x+=e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0;camera.y+=e.key==='ArrowUp'?-step:e.key==='ArrowDown'?step:0;clampCamera();queueWall();drawSoon();}if(e.key==='Escape')disarm();if(e.key==='+'||e.key==='=')zoomTo(camera.zoom*1.4);if(e.key==='-')zoomTo(camera.zoom/1.4);if(e.key==='Enter'&&armed)place({x:camera.x,y:camera.y});});
function hitTest(p){return [...placements].reverse().find(s=>{const a=-(s.rotation||0)*Math.PI/180,dx=p.x-s.x,dy=p.y-s.y;return Math.abs(dx*Math.cos(a)-dy*Math.sin(a))<=s.size/2&&Math.abs(dx*Math.sin(a)+dy*Math.cos(a))<=s.size/2;});}
function showTarget(){const p=placements.find(p=>p.id===hover);const box=$('#targetInfo');if(!p){box.hidden=true;return;}const s=stickers.get(p.stickerId);box.hidden=false;box.innerHTML=`<strong>${esc(s?.name)}</strong><p>${p.owner===owner?'Твой стикер':'Стикер на стене'} · ${esc(RARITIES[s?.rarity||'common'].label)}</p><p>${p.shieldUntil>now()?`Щит ещё ${timeLeft(p.shieldUntil-now())}`:p.hp>0?'Щит закончился · можно атаковать':'Открыт для переклейки'}</p><div class="hp-track" style="--rarity-color:${RARITIES[s?.rarity||'common'].color}"><i style="width:${p.hp/p.maxHp*100}%"></i></div><b>${num(p.hp)} / ${num(p.maxHp)} HP</b>`;}
function armSticker(id){if(!(inventory[id]>0))return toast('Этот стикер нужно сначала получить из кейса');armed=id;rotation=0;selected=null;setTab('wall');const s=stickers.get(id);$('#armedImage').src=s.url;$('#armedName').textContent=s.name;$('#armedStats').textContent=`${num(s.hp)} HP · ${num(s.damage)} урона · ×${inventory[id]}`;$('#placementTools').hidden=false;$('#wallInstruction').textContent='Клик — наклеить · перетаскивание — переместить холст';$('#placementStatus').textContent='Наведи на место: зелёный — наклейка, оранжевый — атака, фиолетовый — щит.';canvas.classList.add('armed');renderFavorites();canvas.focus({preventScroll:true});drawSoon();}
function disarm(){armed=null;$('#placementTools').hidden=true;canvas.classList.remove('armed');$('#wallInstruction').textContent='Перетаскивай стену · колесо — масштаб';renderFavorites();drawSoon();}
$('#cancelDraft').onclick=disarm;$('#rotateDraft').onclick=()=>{rotation=(rotation+15)%360;drawSoon();};
function previewStatus(p){const s=stickers.get(armed),out=placementOutcome({...p,size:s.size,rotation},placements,s,now());$('#placementStatus').textContent=out.kind==='shield'?`Щит ещё ${timeLeft(out.remaining)} — стикер не будет потрачен.`:out.kind==='attack'?`Атака: твой стикер сгорит, цель потеряет ${num(out.damage)} HP. Останется ${num(out.hp)} HP.`:out.kind==='conquer'?`Победа: твой стикер наклеится с ${num(out.attackerHp)} / ${num(s.hp)} HP.`:`Наклейка: щит ${hours(s.shieldHours)}, ${num(s.hp)} HP. Будет потрачен 1 экземпляр.`;}
async function place(p){
 if(busy||!armed)return;
 busy=true;
 const id=armed,s=stickers.get(id);
 $('#placementStatus').textContent='Наклеиваем…';
 try{
  const d=await action('place',{stickerId:id,x:p.x,y:p.y,rotation});
  acceptAccount(d);
  let status;
  if(d.kind==='shield'){
   selected=d.target.id;
   status=`Щит ещё ${timeLeft(d.target.shieldUntil-now())}. Стикер сохранён.`;
   toast(status);
   fx.push({...p,text:'ЩИТ',color:'#a76bf0',start:performance.now()});
  }else if(d.kind==='attack'){
   status=d.destroyed?'Оба стикера потеряли все HP. Теперь место свободно.':`Твой стикер сгорел: −${num(d.damage)} HP цели. У неё осталось ${num(d.hp)} HP.`;
   toast(status);
   eventLog(`Атака: ${s.name}, −${num(d.damage)} HP`);
   fx.push({...p,text:`−${num(d.damage)} HP`,color:'#ef8848',start:performance.now()});
  }else{
   totalPlaced++;myPlaced++;selected=d.placement.id;
   if(d.kind==='conquer'){
    status=`Стикер наклеен после победы: ${num(d.placement.hp)} / ${num(d.placement.maxHp)} HP.`;
    toast(status);
    eventLog(`Победа: «${s.name}» наклеен с ${num(d.placement.hp)} HP`);
    fx.push({...p,text:`${num(d.placement.hp)} HP`,color:'#48ac86',start:performance.now()});
   }else{
    status='Стикер наклеен. Его положение закреплено на стене.';
    eventLog(`Наклеен «${s.name}» на стену`);
    fx.push({...p,text:'НАКЛЕЕН',color:'#48ac86',start:performance.now()});
   }
  }
  if(!(inventory[id]>0))disarm();else $('#armedStats').textContent=`${num(s.hp)} HP · ${num(s.damage)} урона · ×${inventory[id]}`;
  await loadWall();
  if(armed)previewStatus(p);else $('#placementStatus').textContent=status;
  updateStats();
 }catch(e){toast(e.message);$('#placementStatus').textContent='Не удалось наклеить. Стикер не списан без подтверждения.';}
 finally{busy=false;drawSoon();}
}
function card(s,owned){const r=RARITIES[s.rarity];return `<article class="collection-card ${owned?'':'catalog-card'}" style="--card-glow:${r.color}22"><span class="rarity ${s.rarity}">${r.label}</span>${owned?`<span class="copy-count">×${inventory[s.id]}</span>`:''}<div class="collection-art"><img loading="lazy" src="${esc(s.url)}" alt="${esc(s.name)}"></div><h3 title="${esc(s.name)}">${esc(s.name)}</h3><p>${esc(s.collectionName)}</p><div class="sticker-stats"><span>◇ ${hours(s.shieldHours)}</span><span>${num(s.hp)} HP</span><span>↗ ${num(s.damage)}</span></div>${owned?`<button class="card-action" data-arm="${esc(s.id)}">Наклеить</button>`:`<button class="card-action" data-case="${esc(s.collectionId)}">В кейсе · ${num(collections.find(c=>c.id===s.collectionId)?.cost)} ◎</button>`}${s.sourceId?`<a class="source-link" href="https://7tv.app/emotes/${encodeURIComponent(s.sourceId)}" target="_blank" rel="noreferrer">7TV · ${esc(s.creator||'оригинал')} ↗</a>`:'<span class="source-link">Первая коллекция · SigStick</span>'}<button class="report-button" data-report="${esc(s.id)}" type="button">Пожаловаться на стикер</button></article>`;}
function pagination(el,page,pages,onchange){el.innerHTML=pages>1?`<button data-direction="-1" ${page===0?'disabled':''}>Назад</button><span>${page+1} / ${pages}</span><button data-direction="1" ${page>=pages-1?'disabled':''}>Дальше</button>`:'';el.querySelectorAll('button').forEach(b=>b.onclick=()=>onchange(page+Number(b.dataset.direction)));}
function renderInventory(){const q=$('#inventorySearch').value.toLowerCase(),c=$('#inventoryCollection').value,r=$('#inventoryRarity').value;const list=[...stickers.values()].filter(s=>inventory[s.id]>0&&(!q||s.name.toLowerCase().includes(q))&&(!c||s.collectionId===c)&&(!r||s.rarity===r));const pages=Math.ceil(list.length/48);inventoryPage=Math.min(inventoryPage,Math.max(0,pages-1));$('#collectionGrid').innerHTML=list.length?list.slice(inventoryPage*48,(inventoryPage+1)*48).map(s=>card(s,true)).join(''):'<div class="empty-state">Здесь пока пусто. Открой кейс, чтобы пополнить коллекцию.</div>';pagination($('#inventoryPagination'),inventoryPage,pages,p=>{inventoryPage=p;renderInventory();window.scrollTo(0,0);});}
function renderCases(){const q=$('#caseSearch').value.toLowerCase(),family=$('#caseFamily').value,list=collections.filter(c=>(!q||c.name.toLowerCase().includes(q))&&(!family||c.family===family));$('#casesGrid').innerHTML=list.map(c=>`<article class="case-card" style="--case-glow:${c.color}"><span class="eyebrow">КОЛЛЕКЦИЯ ${String(c.number).padStart(2,'0')}</span><h2>${esc(c.name)}</h2><p>${num(c.count)} стикеров · только в этом кейсе</p><div class="case-art">${caseArtwork(c)}</div><div class="drop-miniatures">${c.preview.map(s=>`<img loading="lazy" src="${esc(s.url)}" alt="${esc(s.name)}">`).join('')}</div><div class="case-card-bottom"><span class="price"><i>◎</i> ${num(c.cost)}</span><button class="primary" data-case="${esc(c.id)}">Открыть кейс</button></div><button class="text-button" data-browse="${esc(c.id)}">Посмотреть все ${num(c.count)} стикеров</button><span class="case-tier">Ценность и HP коллекции ×${c.tier.toFixed(1)}</span></article>`).join('')||'<p class="empty-state">Таких коллекций пока нет.</p>';}
function browseCollection(id){$('#catalogCollection').value=id;$('#catalogSearch').value='';$('#catalogRarity').value='';catalogPage=0;setTab('catalog');}
async function loadCatalog(){const seq=++catalogSerial,q=$('#catalogSearch').value,c=$('#catalogCollection').value,r=$('#catalogRarity').value;const selectedCase=collections.find(s=>s.id===c);$('#catalogTitle').textContent=selectedCase?selectedCase.name:'Каталог стикеров';$('#catalogOpenCase').hidden=!selectedCase;$('#catalogOpenCase').onclick=()=>openCase(c);$('#catalogGrid').classList.add('loading');try{const d=await api(`catalog?${new URLSearchParams({collection:c,q,rarity:r,page:catalogPage})}`);if(seq!==catalogSerial)return;remember(d.stickers);$('#catalogFound').textContent=`${num(d.total)} стикеров`;$('#catalogGrid').innerHTML=d.stickers.length?d.stickers.map(s=>card(s,false)).join(''):'<p class="empty-state">Стикеры не найдены.</p>';pagination($('#catalogPagination'),catalogPage,d.pages,p=>{catalogPage=p;loadCatalog();window.scrollTo(0,0);});}catch(e){toast(e.message);}finally{if(seq===catalogSerial)$('#catalogGrid').classList.remove('loading');}}
let searchTimer;for(const id of ['catalogSearch','catalogCollection','catalogRarity'])$('#'+id).addEventListener(id.includes('Search')?'input':'change',()=>{catalogPage=0;clearTimeout(searchTimer);searchTimer=setTimeout(loadCatalog,200);});for(const id of ['inventorySearch','inventoryCollection','inventoryRarity'])$('#'+id).addEventListener(id.includes('Search')?'input':'change',()=>{inventoryPage=0;renderInventory();});$('#caseSearch').oninput=renderCases;$('#caseFamily').onchange=renderCases;
function showRules(){$('#rulesDialog').showModal();}for(const id of ['rulesButton','headerRules'])$('#'+id).onclick=showRules;$('#rulesClose').onclick=()=>$('#rulesDialog').close();$('#rulesTable').innerHTML=Object.values(RARITIES).map(r=>`<tr><td style="color:${r.color}">${r.label}</td><td>${hours(r.shieldHours)}</td><td>${num(r.value)}</td><td>${num(r.damage)}</td></tr>`).join('');
let featuredCaseIndex=0;
let featuredCaseTransition=null;
function renderSidebar(){
 const slide=$('#featuredCaseSlide'),position=$('#featuredCasePosition');
 const controls=$('#featuredCase').querySelectorAll('[data-case-shift]');
 controls.forEach(button=>button.disabled=collections.length<2);
 if(!collections.length){slide.innerHTML='<p class="empty-state">Кейсы пока недоступны.</p>';position.textContent='';return;}
 featuredCaseIndex=((featuredCaseIndex%collections.length)+collections.length)%collections.length;
 const c=collections[featuredCaseIndex];
 slide.dataset.caseId=c.id;
 slide.setAttribute('aria-label',`${c.name}, ${featuredCaseIndex+1} из ${collections.length}`);
 position.textContent=`${featuredCaseIndex+1} / ${collections.length}`;
 slide.innerHTML=`<div class="case-feature"><div class="case-render" aria-hidden="true">${caseArtwork(c)}</div><div class="case-copy"><h3 title="${esc(c.name)}">${esc(c.name)}</h3><p>${num(c.count)} стикеров · ценность ×${num(c.tier)}</p><div class="case-actions"><span class="price"><i>◎</i> ${num(c.cost)}</span><button class="primary" data-case="${esc(c.id)}">Открыть кейс</button></div></div></div><h3 class="subheading">Возможные стикеры</h3><div class="odds">${c.preview.map(s=>`<article style="--rarity-color:${RARITIES[s.rarity].color}"><div class="odds-art"><img src="${esc(s.url)}" alt="${esc(s.name)}"><span>${RARITIES[s.rarity].label}</span></div><strong title="${esc(s.name)}">${esc(s.name)}</strong><small title="Шанс редкости ${RARITIES[s.rarity].label}">${num(c.odds[s.rarity]||0)}%</small></article>`).join('')}</div>`;
}
function shiftFeaturedCase(delta){
 if(featuredCaseTransition){featuredCaseTransition.animations.forEach(a=>a.cancel());featuredCaseTransition.outgoing.remove();featuredCaseTransition=null;}
 const slide=$('#featuredCaseSlide');
 const outgoing=collections.length>1&&!matchMedia('(prefers-reduced-motion: reduce)').matches?slide.cloneNode(true):null;
 featuredCaseIndex+=delta;renderSidebar();
 if(!outgoing)return;
 outgoing.removeAttribute('id');outgoing.setAttribute('aria-hidden','true');outgoing.inert=true;outgoing.classList.add('case-carousel-outgoing');slide.parentElement.append(outgoing);
 const offset=delta<0?-100:100,options={duration:600,easing:'cubic-bezier(.22,.61,.36,1)'};
 const transition={outgoing,animations:[outgoing.animate([{transform:'translateX(0)'},{transform:`translateX(${-offset}%)`}],options),slide.animate([{transform:`translateX(${offset}%)`},{transform:'translateX(0)'}],options)]};
 featuredCaseTransition=transition;
 Promise.allSettled(transition.animations.map(a=>a.finished)).then(()=>{outgoing.remove();if(featuredCaseTransition===transition)featuredCaseTransition=null;});
}
$('#featuredCase').addEventListener('click',e=>{const button=e.target.closest('[data-case-shift]');if(button&&!button.disabled){shiftFeaturedCase(Number(button.dataset.caseShift));featuredAutoplay.refresh();}});
$('#featuredCase').addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();shiftFeaturedCase(e.key==='ArrowRight'?1:-1);featuredAutoplay.refresh();}});
let featuredUserPaused=matchMedia('(prefers-reduced-motion: reduce)').matches,featuredCaseVisible=false,featuredHovered=false;
const featuredAutoplay=createCarouselAutoplay({
 blocked:()=>{const panel=$('#featuredCase'),focused=document.activeElement;return featuredUserPaused||featuredHovered||!featuredCaseVisible||collections.length<2||activeTab!=='wall'||document.hidden||document.querySelector('dialog[open]')||(panel.contains(focused)&&focused!==$('#featuredCaseAuto')&&focused.matches(':focus-visible'));},
 advance:()=>shiftFeaturedCase(1),
 onPlaying:playing=>{const progress=$('#featuredCaseProgress'),button=$('#featuredCaseAuto');progress.getAnimations().forEach(a=>a.cancel());progress.dataset.playing=String(playing);if(playing)progress.animate([{transform:'scaleX(0)'},{transform:'scaleX(1)'}],{duration:CASE_CAROUSEL_INTERVAL,easing:'linear'});$('#featuredCasePosition').setAttribute('aria-live',playing?'off':'polite');button.textContent=featuredUserPaused?'▶':'Ⅱ';button.setAttribute('aria-pressed',String(featuredUserPaused));button.setAttribute('aria-label',featuredUserPaused?'Включить автопрокрутку кейсов':'Приостановить автопрокрутку кейсов');}
});
$('#featuredCaseAuto').onclick=()=>{featuredUserPaused=!featuredUserPaused;featuredAutoplay.refresh();};
$('#featuredCase').addEventListener('pointerenter',()=>{featuredHovered=true;featuredAutoplay.refresh();});
$('#featuredCase').addEventListener('pointerleave',()=>{featuredHovered=false;featuredAutoplay.refresh();});
for(const event of ['focusin','focusout'])$('#featuredCase').addEventListener(event,()=>queueMicrotask(()=>featuredAutoplay.refresh()));
new IntersectionObserver(entries=>{featuredCaseVisible=entries[0].isIntersecting&&entries[0].intersectionRatio>=.35;featuredAutoplay.refresh();},{threshold:[0,.35]}).observe($('#featuredCase'));
const carouselDialogObserver=new MutationObserver(()=>featuredAutoplay.refresh());
document.querySelectorAll('dialog').forEach(d=>carouselDialogObserver.observe(d,{attributes:true,attributeFilter:['open']}));
document.addEventListener('visibilitychange',()=>featuredAutoplay.refresh());
function renderFavorites(){
 const strip=$('#featuredStickers'),scrollLeft=strip.scrollLeft;
 const rank=s=>Object.keys(RARITIES).indexOf(s.rarity);
 const own=[...stickers.values()].filter(s=>inventory[s.id]>0).sort((a,b)=>rank(b)-rank(a)||a.name.localeCompare(b.name));
 const list=own;
 strip.innerHTML=list.length?list.map(s=>{
  const owned=inventory[s.id]>0;
  return `<button class="favorite-card ${armed===s.id?'active':''}" ${owned?`data-arm="${esc(s.id)}"`:`data-browse="${esc(s.collectionId)}"`} style="--rarity-color:${RARITIES[s.rarity].color};--rarity-glow:${RARITIES[s.rarity].color}55" title="${owned?'Наклеить':'Посмотреть в коллекции'} ${esc(s.name)}"><div class="favorite-art"><img loading="lazy" src="${esc(s.url)}" alt="${esc(s.name)}"></div><h3>${esc(s.name)}</h3><p>${RARITIES[s.rarity].label} · ${num(s.hp)} HP</p><div class="favorite-meta"><b>Щит ${hours(s.shieldHours)}</b><span>${owned?`×${num(inventory[s.id])}`:'В кейсе'}</span></div></button>`;
 }).join(''):'<div class="empty-favorites">Пока нет стикеров для наклейки. <button class="text-button" data-tab="cases">Выбрать кейс →</button></div>';
 strip.scrollLeft=scrollLeft;
}
$('#featuredStickers').addEventListener('wheel',e=>{const strip=e.currentTarget;if(strip.scrollWidth<=strip.clientWidth||Math.abs(e.deltaX)>=Math.abs(e.deltaY))return;e.preventDefault();strip.scrollLeft+=e.deltaY;},{passive:false});
function beep(freq=600,duration=.018,volume=.025){if(!sound)return;try{audioContext??=new AudioContext();const osc=audioContext.createOscillator(),gain=audioContext.createGain();osc.connect(gain);gain.connect(audioContext.destination);osc.frequency.value=freq;gain.gain.setValueAtTime(volume,audioContext.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audioContext.currentTime+duration);osc.start();osc.stop(audioContext.currentTime+duration);}catch{}}
$('#soundToggle').onclick=()=>{sound=!sound;$('#soundToggle').textContent=sound?'Звук вкл.':'Звук выкл.';$('#soundToggle').setAttribute('aria-pressed',String(sound));$('#soundToggle').setAttribute('aria-label',sound?'Выключить звук открытия':'Включить звук открытия');if(sound)beep();};
function reelItem(s,i){const r=RARITIES[s.rarity];return `<article class="reel-item" data-index="${i}" style="--rarity-color:${r.color}"><small>${r.label}</small><img src="${esc(s.url)}" alt="${esc(s.name)}"><span>${esc(s.name)}</span></article>`;}
async function openCase(id){if(spinState==='spinning')return;currentCase=collections.find(c=>c.id===id);if(!currentCase)return;const c=currentCase;$('#caseStage .case-render').innerHTML=caseArtwork(c);spinState='loading';win=null;dialog.classList.remove('spinning','won');$('#winnerReveal').hidden=true;$('#revealButton').disabled=true;$('#revealButton').textContent='Загружаем коллекцию…';$('#caseTitle').textContent=c.name;$('#caseSubtitle').textContent=`${num(c.count)} стикеров · ценность ×${c.tier.toFixed(1)}`;$('#caseDescription').textContent='Из этого кейса выпадают только стикеры этой коллекции.';$('#caseOdds').innerHTML=Object.entries(c.odds).map(([r,p])=>`<span><b style="color:${RARITIES[r].color}">${RARITIES[r].label}</b>${num(p)}%</span>`).join('');$('#viewCaseContents').disabled=false;$('#dialogClose').disabled=false;$('#reelTrack').style.transform='translateX(0)';$('#reelTrack').innerHTML='';if(!dialog.open)dialog.showModal();try{const d=await api('catalog?collection='+encodeURIComponent(id));if(currentCase.id!==id||!dialog.open)return;casePool=d.stickers;remember(casePool);$('#reelTrack').innerHTML=casePool.slice(0,9).map(reelItem).join('');spinState='idle';$('#revealButton').disabled=balance<c.cost;$('#revealButton').textContent=balance<c.cost?'Недостаточно монет':`Открыть за ${num(c.cost)} ◎`;}catch(e){spinState='error';$('#caseDescription').textContent=e.message;$('#revealButton').textContent='Не удалось загрузить';}}
$('#viewCaseContents').onclick=()=>{if(spinState==='spinning')return;dialog.close();browseCollection(currentCase.id);};$('#dialogClose').onclick=()=>{if(spinState!=='spinning')dialog.close();};dialog.addEventListener('cancel',e=>{if(spinState==='spinning')e.preventDefault();});dialog.addEventListener('click',e=>{if(e.target===dialog&&spinState!=='spinning'){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
$('#revealButton').onclick=async()=>{
 if(spinState==='won'){dialog.close();setTab('cases');return;}if(spinState!=='idle')return;spinState='spinning';$('#revealButton').disabled=true;$('#viewCaseContents').disabled=true;$('#dialogClose').disabled=true;$('#revealButton').textContent='Открываем…';dialog.classList.add('spinning');$('#caseDescription').textContent='Кейс открывается';
 try{const d=await action('open',{collectionId:currentCase.id});win=d.sticker;remember([win]);acceptAccount(d);eventLog(`Из кейса «${currentCase.name}» получен «${win.name}»`);const visualPool=casePool.slice(0,14),reel=Array.from({length:30},()=>visualPool[Math.floor(Math.random()*visualPool.length)]);const index=24;reel[index]=win;const track=$('#reelTrack');track.innerHTML=reel.map(reelItem).join('');track.style.transform='translateX(0)';
  // Image decoding happens alongside the animation, so a slow CDN cannot freeze the opening.
  for(const s of [win,...reel.slice(index-2,index+3)])image(s)?.decode().catch(()=>{});
  const target=track.children[index],shell=track.parentElement;const end=shell.clientWidth/2-target.offsetLeft-target.offsetWidth/2;const start=shell.clientWidth/2-track.children[2].offsetLeft-target.offsetWidth/2;const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches,duration=reduced?350:4300;
  $('#caseDescription').textContent='Твой стикер уже в этой ленте';beep(180,.15,.06);
  spinAnimation=track.animate([{transform:`translateX(${start}px)`},{transform:`translateX(${end+target.offsetWidth*.14}px)`,offset:.96},{transform:`translateX(${end}px)`}],{duration,easing:'cubic-bezier(.10,.74,.12,1)',fill:'forwards'});
  if(sound){let lastTick=-1;const tick=()=>{if(spinState!=='spinning')return;const t=Number(spinAnimation.currentTime||0)/duration,k=Math.floor(36*(1-Math.pow(1-t,4)));if(k!==lastTick){beep(650-k*4);lastTick=k;}if(t<1)requestAnimationFrame(tick);};requestAnimationFrame(tick);}
  await Promise.race([spinAnimation.finished.catch(()=>{}),sleep(duration+300)]);track.style.transform=`translateX(${end}px)`;spinAnimation.cancel();spinState='won';dialog.classList.remove('spinning');dialog.classList.add('won');dialog.style.setProperty('--drop-color',RARITIES[win.rarity].color);target.classList.add('winning');$('#winnerReveal').hidden=false;$('#winnerReveal').innerHTML=`<img src="${esc(win.url)}" alt="${esc(win.name)}"><div><span class="eyebrow">${RARITIES[win.rarity].label} · ТВОЙ СТИКЕР</span><strong>${esc(win.name)}</strong><small>◇ Щит ${hours(win.shieldHours)} · ${num(win.hp)} HP · ${num(win.damage)} урона</small></div>`;$('#caseDescription').textContent='Стикер добавлен в твой инвентарь';$('#revealButton').textContent='Забрать в коллекцию';$('#revealButton').disabled=false;$('#viewCaseContents').disabled=false;$('#dialogClose').disabled=false;beep(850,.25,.04);setTimeout(()=>beep(1100,.3,.03),120);
 }catch(e){spinState='idle';dialog.classList.remove('spinning');$('#caseDescription').textContent=e.message;$('#revealButton').textContent=`Открыть за ${currentCase.cost} ◎`;$('#revealButton').disabled=false;$('#viewCaseContents').disabled=false;$('#dialogClose').disabled=false;await refreshState().catch(()=>{});}
};
document.addEventListener('visibilitychange',()=>{if(!document.hidden){loadWall();refreshState().catch(()=>{});}});
async function boot(){try{const [cat,state]=await Promise.all([api('catalog'),api('state')]);collections=cat.collections;remember(cat.stickers);remember(collections.flatMap(c=>c.preview));acceptAccount(state);totalPlaced=state.total||0;updateStats();const options=collections.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');for(const id of ['catalogCollection','inventoryCollection'])$('#'+id).insertAdjacentHTML('beforeend',options);for(const id of ['catalogRarity','inventoryRarity'])$('#'+id).insertAdjacentHTML('beforeend',Object.entries(RARITIES).map(([k,r])=>`<option value="${k}">${r.label}</option>`).join(''));const families=new Map(collections.map(c=>[c.family,c.familyName]));$('#caseFamily').insertAdjacentHTML('beforeend',[...families].map(([id,n])=>`<option value="${esc(id)}">${esc(n)}</option>`).join(''));$('#caseSummary').textContent='В каждом кейсе — своя коллекция мемов.';renderSidebar();featuredAutoplay.refresh();renderCases();resize();await loadWall();}catch(e){$('#connectionState').textContent='Нет соединения';toast(e.message);$('#placementStatus').textContent='Не удалось подключиться. Обнови страницу, чтобы повторить.';}}
boot();setInterval(()=>{if(activeTab==='wall'&&!document.hidden&&!gesture&&!busy){loadWall();showTarget();}},7000);setInterval(()=>{if(activeTab==='wall'&&!document.hidden){showTarget();drawSoon();}},1000);
