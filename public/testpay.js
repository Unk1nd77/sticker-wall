// The test cashier's page (worker/pay.js, PAY_TEST=on). The player comes here from «Купить монеты» with ?inv=<number>,
// chooses a card, СБП or a wallet, and «pays». What is typed into the fields stays on this page: the server is told
// only the way chosen and the outcome (POST /api/pay/test), and credits the coins exactly as a real notice would.
// Then the player is sent the way a real cashier sends him back: /api/pay/back?InvId=<number> → the game.
//
// The test cards: any 16 digits that pass the card check; 4000 0000 0000 0002 is the card the bank declines.
// The code from the «SMS» is 1234.
const TEST_CARD='4242 4242 4242 4242',DECLINED_CARD='4000000000000002',SMS_CODE='1234';
const $=id=>document.getElementById(id);
const num=n=>Number(n||0).toLocaleString('ru-RU');
const rub=a=>Number(a).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})+' ₽';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const inv=(()=>{const v=new URLSearchParams(location.search).get('inv')||'';return /^[1-9]\d{0,11}$/.test(v)?v:null;})();
const backUrl=()=>'/api/pay/back?InvId='+inv;
let payment=null,method='card',busy=false;

async function api(path,body){
 const r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}).catch(()=>null);
 if(!r)throw Error('Нет связи с сервером. Проверь интернет и попробуй ещё раз.');
 const d=await r.json().catch(()=>null);
 if(!r.ok)throw Object.assign(Error(d?.error||'Касса не ответила. Попробуй ещё раз.'),{status:r.status});
 return d;
}
function el(tag,attrs={},...kids){
 const e=document.createElement(tag);
 for(const [k,v] of Object.entries(attrs)){if(v==null||v===false)continue;if(k==='text')e.textContent=v;else if(k==='click')e.addEventListener('click',v);else if(k==='input')e.addEventListener('input',v);else e.setAttribute(k,v===true?'':v);}
 e.append(...kids.filter(Boolean));return e;
}
const body=(...kids)=>{$('tpBody').replaceChildren(...kids);};

// The card check every real card passes (Luhn).
function luhn(digits){let sum=0;for(let i=0;i<digits.length;i++){let d=Number(digits[digits.length-1-i]);if(i%2){d*=2;if(d>9)d-=9;}sum+=d;}return sum%10===0;}
const digitsOf=s=>String(s).replace(/\D/g,'');

// A picture that looks like a QR code, drawn from the payment's number. It is not a code and no phone can read it.
function fakeQr(seed){
 const n=25,cell=8,svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox',`0 0 ${n*cell} ${n*cell}`);svg.setAttribute('class','tp-qr');svg.setAttribute('role','img');svg.setAttribute('aria-label','QR-код для оплаты по СБП (тестовый)');
 let x=Number(seed)*2654435761%4294967296||1;const rnd=()=>{x^=x<<13;x>>>=0;x^=x>>>17;x^=x<<5;x>>>=0;return x/4294967296;};
 const finder=(cx,cy)=>(i,j)=>{const a=i-cx,b=j-cy;if(a<0||b<0||a>6||b>6)return null;return a===0||b===0||a===6||b===6||(a>=2&&a<=4&&b>=2&&b<=4);};
 const finders=[finder(0,0),finder(n-7,0),finder(0,n-7)];
 let path='';
 for(let i=0;i<n;i++)for(let j=0;j<n;j++){let on=null;for(const f of finders){const v=f(i,j);if(v!==null){on=v;break;}}if(on===null){const near=(i<8&&j<8)||(i>n-9&&j<8)||(i<8&&j>n-9);on=near?false:rnd()<.48;}if(on)path+=`M${i*cell} ${j*cell}h${cell}v${cell}h-${cell}z`;}
 const p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('d',path);p.setAttribute('fill','#111827');svg.append(p);return svg;
}

function tabs(){
 const names={card:'Карта',sbp:'СБП',wallet:'Кошелёк'};
 const box=el('div',{class:'tp-tabs',role:'tablist','aria-label':'Способ оплаты'});
 for(const [id,name] of Object.entries(names))box.append(el('button',{type:'button',role:'tab','aria-selected':String(id===method),click:()=>{if(busy)return;method=id;draw();}, text:name}));
 return box;
}
const cancelLink=()=>el('p',{class:'tp-hint tp-center'},el('button',{class:'tp-link',type:'button',click:()=>finish('cancelled'),text:'Отказаться от оплаты и вернуться в игру'}));

function draw(){
 if(method==='card')return drawCard();
 if(method==='sbp')return drawSbp();
 return drawWallet();
}
function drawCard(){
 const number=el('input',{id:'tpNumber',inputmode:'numeric',autocomplete:'off',placeholder:'0000 0000 0000 0000',maxlength:'19','aria-describedby':'tpCardHint',input:e=>{const d=digitsOf(e.target.value).slice(0,16);e.target.value=d.replace(/(\d{4})(?=\d)/g,'$1 ');}});
 const expiry=el('input',{id:'tpExpiry',inputmode:'numeric',autocomplete:'off',placeholder:'ММ/ГГ',maxlength:'5',input:e=>{const d=digitsOf(e.target.value).slice(0,4);e.target.value=d.length>2?d.slice(0,2)+'/'+d.slice(2):d;}});
 const cvc=el('input',{id:'tpCvc',inputmode:'numeric',autocomplete:'off',placeholder:'000',maxlength:'3',type:'password',input:e=>{e.target.value=digitsOf(e.target.value).slice(0,3);}});
 const error=el('p',{class:'tp-error',role:'alert',hidden:true});
 const fill=()=>{number.value=TEST_CARD;const d=new Date();expiry.value='12/'+String((d.getFullYear()+3)%100).padStart(2,'0');cvc.value='123';};
 const pay=el('button',{class:'tp-pay',type:'button',text:'Оплатить '+rub(payment.amount),click:async()=>{
  const d=digitsOf(number.value),[mm,yy]=expiry.value.split('/').map(Number),now=new Date(),bad=[];
  for(const f of [number,expiry,cvc])f.removeAttribute('aria-invalid');
  if(d.length!==16||!luhn(d))bad.push([number,'Номер карты набран с ошибкой.']);
  if(!(mm>=1&&mm<=12&&yy>=0)||new Date(2000+yy,mm)<=now)bad.push([expiry,'Срок действия: месяц и год, карта не просрочена.']);
  if(cvc.value.length!==3)bad.push([cvc,'Код на обороте карты — три цифры.']);
  if(bad.length){for(const [f] of bad)f.setAttribute('aria-invalid','true');error.textContent=bad[0][1];error.hidden=false;bad[0][0].focus();return;}
  const declined=d===DECLINED_CARD;
  // Nothing of the card is kept: the fields are emptied before the next step.
  number.value=expiry.value=cvc.value='';
  if(declined){await wait('Связываемся с банком…',1200);return finish('declined');}
  await wait('Связываемся с банком…',900);drawSms();
 }});
 body(tabs(),
  el('div',{class:'tp-field'},el('label',{for:'tpNumber',text:'Номер карты'}),number),
  el('div',{class:'tp-row'},el('div',{},el('label',{for:'tpExpiry',text:'Срок'}),expiry),el('div',{},el('label',{for:'tpCvc',text:'CVC'}),cvc)),
  el('p',{class:'tp-hint',id:'tpCardHint'},'Тестовая карта: ',el('button',{class:'tp-link',type:'button',click:fill,text:'подставить'}),'. Карта 4000 0000 0000 0002 — банк откажет.'),
  error,pay,cancelLink());
}
function drawSms(){
 let tries=0;
 const code=el('input',{id:'tpCode',inputmode:'numeric',autocomplete:'one-time-code',maxlength:'4',placeholder:'••••',input:e=>{e.target.value=digitsOf(e.target.value).slice(0,4);}});
 const error=el('p',{class:'tp-error',role:'alert',hidden:true});
 const go=el('button',{class:'tp-pay',type:'button',text:'Подтвердить',click:async()=>{
  if(code.value===SMS_CODE){await wait('Проверяем код…',700);return finish('paid');}
  tries++;if(tries>=3)return finish('declined');
  code.setAttribute('aria-invalid','true');error.textContent=`Неверный код. Осталось попыток: ${3-tries}.`;error.hidden=false;code.value='';code.focus();
 }});
 body(el('h2',{class:'tp-center',style:'margin:0 0 6px;font-size:18px',text:'Подтверждение оплаты'}),
  el('p',{class:'tp-hint tp-center',style:'margin:0 0 14px',text:'Банк прислал код в SMS. В тестовой кассе код всегда 1234.'}),
  el('div',{class:'tp-field'},el('label',{for:'tpCode',text:'Код из SMS'}),code),error,go,cancelLink());
 code.focus();
}
function drawSbp(){
 const go=el('button',{class:'tp-pay',type:'button',text:'Я оплатил в приложении банка',click:async()=>{await wait('Ждём подтверждение от банка…',1800);finish('paid');}});
 body(tabs(),
  el('div',{class:'tp-center'},fakeQr(inv),
   el('p',{class:'tp-hint',style:'margin:0 0 4px',text:'Отсканируй QR камерой телефона или в приложении своего банка.'}),
   el('p',{class:'tp-hint',style:'margin:0',text:'Это тестовый QR: телефон его не прочитает. Нажми кнопку ниже — так касса узнает, что ты «оплатил».'})),
  go,cancelLink());
}
function drawWallet(signed=false){
 if(!signed){
  body(tabs(),
   el('p',{class:'tp-hint',style:'margin:0 0 12px',text:'Оплата из электронного кошелька. Сначала войди в него.'}),
   el('button',{class:'tp-pay',type:'button',text:'Войти в кошелёк',click:async()=>{await wait('Открываем кошелёк…',900);drawWallet(true);}}),
   cancelLink());
  return;
 }
 body(tabs(),
  el('div',{class:'tp-wallet'},el('i',{text:'₽'}),el('div',{},el('b',{text:'Тестовый кошелёк'}),el('small',{text:'На счету 10 000,00 ₽ (ненастоящие)'}))),
  el('button',{class:'tp-pay',type:'button',text:'Оплатить '+rub(payment.amount),click:async()=>{await wait('Списываем с кошелька…',1000);finish('paid');}}),
  cancelLink());
}
async function wait(text,ms){busy=true;body(el('div',{class:'tp-center',role:'status'},el('div',{class:'tp-spin'}),el('p',{class:'tp-hint',text})));await sleep(ms);busy=false;}

function done(ok,title,text){
 body(el('div',{class:'tp-done'+(ok?'':' bad'),role:'status'},el('i',{text:ok?'✓':'✕'}),el('h2',{text:title}),el('p',{text})),
  el('a',{class:'tp-pay',href:backUrl(),style:'text-align:center;line-height:50px;text-decoration:none',text:'Вернуться в игру'}));
}
// Tells the server what happened; then shows it, and sends the player back on his own after a moment when paid.
async function finish(outcome){
 busy=true;body(el('div',{class:'tp-center',role:'status'},el('div',{class:'tp-spin'}),el('p',{class:'tp-hint',text:'Сообщаем игре…'})));
 let d;
 try{d=await api('pay/test',{inv,outcome,method});}
 catch(e){busy=false;body(el('p',{class:'tp-error',role:'alert',text:e.message}),el('button',{class:'tp-pay',type:'button',text:'Попробовать ещё раз',click:()=>finish(outcome)}),cancelLink());return;}
 busy=false;payment=d.payment;
 if(payment.status==='paid'){done(true,'Оплата прошла','Возвращаем в игру: монеты уже на счету.');setTimeout(()=>location.assign(d.back||backUrl()),1800);}
 else if(outcome==='declined')done(false,'Банк отклонил оплату','Деньги не списаны. Можно вернуться и попробовать ещё раз.');
 else done(false,'Оплата отменена','Деньги не списаны.');
}

async function start(){
 if(!inv){$('tpWhat').textContent='В адресе нет номера заказа.';body(el('a',{class:'tp-quiet',href:'/',style:'text-align:center;line-height:44px;text-decoration:none',text:'На стену'}));return;}
 try{payment=(await api('pay/status?inv='+inv)).payment;}
 catch(e){$('tpWhat').textContent=e.status===404?'Такого заказа нет.':e.message;body(el('a',{class:'tp-quiet',href:'/',style:'text-align:center;line-height:44px;text-decoration:none',text:'На стену'}));return;}
 $('tpSum').textContent=rub(payment.amount);
 $('tpWhat').textContent=`Заказ № ${payment.invId} · ${num(payment.coins)} монет на игровой счёт`;
 if(!payment.test){body(el('p',{class:'tp-error',text:'Этот заказ оплачивается не в тестовой кассе.'}),el('a',{class:'tp-quiet',href:backUrl(),style:'text-align:center;line-height:44px;text-decoration:none',text:'Вернуться в игру'}));return;}
 if(payment.status==='paid')return done(true,'Заказ уже оплачен','Монеты на счету.');
 if(payment.status!=='pending')return done(false,payment.status==='refunded'?'По заказу сделан возврат':'Заказ закрыт','Его уже нельзя оплатить. Начни новую покупку в игре.');
 draw();
}
start();
