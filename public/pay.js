// «Купить монеты»: the window of the shop, in the main client (the XP desktop sends the player here). The server
// (worker/pay.js) keeps the price list and does everything with money; this file only shows it and sends the player
// to the payment page. A purchase: POST pay/create {pack} → the address of Robokassa's page → the browser goes there
// (the same tab) → Robokassa sends it back to /?pay=<number> → the window opens on that payment and asks pay/status
// every few seconds until the server says it is paid (the server credits only on Robokassa's own notice, never on the
// way back). A browser that keeps storage also remembers the number it left for, in case the way back loses it.
const POLL_MS=3000,WAIT_MS=3*60000,LEFT='sw-pay-left';
const num=n=>Number(n||0).toLocaleString('ru-RU');
const STATUS={pending:'ждём оплату',paid:'зачислено',failed:'не прошла',refunded:'возврат'};
const when=ms=>new Date(ms).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
// The number of the payment this browser left the game for, if it remembers one.
export function paymentLeft(){try{const v=sessionStorage.getItem(LEFT);return v&&/^\d{1,12}$/.test(v)?v:null;}catch{return null;}}
const leaveFor=inv=>{try{sessionStorage.setItem(LEFT,String(inv));}catch{}};
const forgetLeft=()=>{try{sessionStorage.removeItem(LEFT);}catch{}};
// Draws the window into `box`. api(path,body) is the client's own call; told(text) shows a toast; refresh() reads the
// account again (the coins show at once); openSave() opens the window that saves progress, when a purchase needs it;
// closeForCheck() steps the window aside for the «не робот» check of a guest.
export function payPanel(box,{api,told,refresh,openSave,closeForCheck}){
 let shop=null,s={linked:false,starterTaken:false,guest:false},list=null,listFor=0,waiting=null,busy=false,error='',timer=null,seq=0;
 const add=(tag,cls,text,parent=box)=>{const el=document.createElement(tag);el.className=cls;if(text!==undefined)el.textContent=text;parent.append(el);return el;};
 const button=(cls,text,press,parent)=>{const el=add('button',cls,text,parent);el.type='button';el.onclick=press;return el;};
 const visible=()=>box.isConnected&&box.offsetParent!==null;
 const locked=()=>busy||s.guest||(shop?.needsSignIn&&!s.linked);
 function draw(){
  box.textContent='';
  if(!shop){add('p','pay-text','Загружаю…');return;}
  if(waiting)return drawWaiting();
  if(!shop.on){add('p','pay-text','Покупка монет пока не включена. Монеты можно заработать: кейс дня, задания и бой за чужие стикеры.');return drawList();}
  if(shop.kind==='test')add('p','pay-note pay-test','Тестовая касса: настоящие деньги не списываются. Можно пройти всю оплату — картой, по QR через СБП или кошельком — и монеты придут на счёт.');
  else{add('p','pay-text','Монеты покупаются через Robokassa: банковская карта или СБП. Оплату принимает Robokassa, сайт не видит данных карты.');if(shop.test)add('p','pay-note pay-test','Тестовый режим: настоящие деньги не списываются.');}
  // The «не робот» check lives on the page under this window: a check that asks for a tick cannot be reached while the
  // window is open, so the window offers to step aside.
  if(s.guest){add('p','pay-text pay-busy','Сначала сайт проверяет, что ты не робот. Обычно это несколько секунд. Если слева вверху просят поставить галочку — закрой это окно и поставь её, потом снова нажми «+».');if(closeForCheck)add('div','pay-actions').append(button('pay-action','Закрыть и пройти проверку',closeForCheck));}
  else if(shop.needsSignIn&&!s.linked){add('p','pay-text','Покупка — для сохранённого прогресса: войди через Google, чтобы монеты остались за тобой на любом устройстве.');if(openSave)add('div','pay-actions').append(button('pay-action','Сохранить прогресс',openSave));}
  const grid=add('div','pay-packs');
  for(const p of shop.packs){
   if(p.starter&&s.starterTaken)continue;
   const b=button('pay-pack'+(p.starter?' starter':''),undefined,()=>buy(p.id),grid);b.disabled=locked();
   add('b','',`${num(p.coins)} ◎`,b);add('span','',p.title,b);add('em','',`${num(p.rub)} ₽`,b);if(p.note)add('small','',p.note,b);
   b.setAttribute('aria-label',`${p.title}: ${num(p.coins)} монет за ${num(p.rub)} рублей`);
  }
  add('small','pay-note',shop.kind==='test'?'После оплаты монеты приходят сразу. Монеты и стикеры обратно в деньги не меняются.':'После оплаты монеты приходят в течение минуты. Чек пришлёт Robokassa на почту, которую ты укажешь при оплате. Монеты и стикеры обратно в деньги не меняются.');
  if(error)add('p','pay-text pay-error',error);
  if(busy)add('p','pay-text pay-busy','Секунду…');
  drawList();
 }
 function drawWaiting(){
  const w=waiting;
  add('p','pay-text',w.state==='late'?`Подтверждение оплаты № ${w.invId} задерживается. Если деньги списались, монеты придут сами: сервер проверяет оплату каждую минуту. Окно можно закрыть.`:`Ждём подтверждение оплаты № ${w.invId}. Обычно это занимает меньше минуты.`);
  if(error)add('p','pay-text pay-error',error);
  const row=add('div','pay-actions');
  const check=button('pay-action','Проверить сейчас',()=>poll(true),row);check.disabled=busy;
  button('pay-quiet','К наборам',()=>{stop();waiting=null;error='';draw();},row);
 }
 async function drawList(){
  const mine=++listFor;
  if(!list){add('p','pay-note','Загружаю покупки…');try{const d=await api('pay/list');if(mine!==listFor)return;list=d.payments||[];if(d.starterTaken!==undefined)s.starterTaken=!!d.starterTaken;}catch{if(mine!==listFor)return;list=[];}if(visible())return draw();return;}
  if(!list.length)return;
  add('h3','pay-heading','Мои покупки');
  const ul=add('ul','pay-list');
  for(const p of list.slice(0,10)){const li=add('li','',undefined,ul);add('span','',`№ ${p.invId} · ${when(p.createdAt)} · ${num(p.coins)} ◎ за ${num(Number(p.amount))} ₽`,li);const st=add('span','st-'+p.status,STATUS[p.status]||p.status,li);if(p.status==='pending'){const open=p.test&&shop?.kind==='test',again=button('pay-link',open?'оплатить':'проверить',open?()=>{leaveFor(p.invId);location.assign('/testpay?inv='+p.invId);}:()=>wait(p.invId),li);again.setAttribute('aria-label',`${open?'Оплатить':'Проверить оплату'} № ${p.invId}`);st.after(again);}}
 }
 async function buy(id){
  if(locked())return;busy=true;error='';draw();
  try{const d=await api('pay/create',{pack:id});leaveFor(d.invId);location.assign(d.url);}
  catch(e){busy=false;error=e.message;draw();}
 }
 function stop(){clearTimeout(timer);timer=null;seq++;}
 // Asks the server about the payment waited for; `now` is a press on the button, which asks at once.
 async function poll(now){
  if(!waiting)return;const w=waiting,my=seq;
  if(now){busy=true;error='';draw();}
  let d=null;try{d=await api('pay/status?inv='+w.invId);}catch(e){if(now)error=e.message;}
  busy=false;if(my!==seq||waiting!==w)return;
  if(d?.payment?.status==='paid'){stop();waiting=null;list=null;forgetLeft();error='';told(`Оплата прошла: +${num(d.payment.coins)} ◎`);refresh();if(visible())draw();return;}
  if(d?.payment&&d.payment.status!=='pending'){stop();waiting=null;list=null;forgetLeft();error=d.payment.status==='refunded'?`Оплата № ${w.invId}: сделан возврат.`:`Оплата № ${w.invId} не прошла или отменена. Деньги не списаны.`;if(visible())draw();return;}
  if(Date.now()-w.since>WAIT_MS)w.state='late';
  if(visible())draw();
  timer=setTimeout(()=>poll(false),POLL_MS);
 }
 function wait(invId){stop();waiting={invId:String(invId),since:Date.now(),state:null};error='';draw();timer=setTimeout(()=>poll(false),300);}
 return {
  // What the catalog says of the shop: on or off, the packs, whether a purchase needs a saved account.
  shop(info){shop=info||{on:false,packs:[]};if(visible())draw();},
  // What the account's answers say: linked (a saved account is open here), starterTaken, guest.
  update(d){if(!d)return;if(d.linked!==undefined)s.linked=!!d.linked;if(d.starterTaken!==undefined)s.starterTaken=!!d.starterTaken;if(d.guest!==undefined)s.guest=!!d.guest;if(visible()&&!waiting)draw();},
  // The window has been opened: on the packs, or on the payment the browser has just come back from.
  show(invId){list=null;error='';if(invId)wait(invId);else if(!waiting)draw();else draw();},
  hide(){stop();waiting=null;},
  waiting:()=>waiting?.invId||null,
 };
}
