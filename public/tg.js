// The page the Telegram bot's one-time link opens: /tg?t=<secret>. It sends the secret to the server
// (POST /api/login/telegram) after the player presses «Войти», and goes to the game signed in. The secret is taken off the address at once, so it is
// not left in the history. When this browser already holds progress of its own and the Telegram account has saved
// progress elsewhere, the server asks first, and so does this page.
const box=document.getElementById('tgBody');
const token=new URLSearchParams(location.search).get('t')||'';
try{history.replaceState(null,'',location.pathname);}catch{}
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
const show=(...nodes)=>box.replaceChildren(...nodes);
const home=()=>{const a=el('a','tg-go','На стену');a.href='/';return a;};

async function send(confirm){
 show(el('p','','Входим…'));
 let r,d=null;
 try{r=await fetch('/api/login/telegram',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,...(confirm?{confirm:true}:{})})});d=await r.json().catch(()=>null);}
 catch{return failed('Нет связи с сервером. Проверь интернет и обнови страницу.',true);}
 if(!r.ok)return failed(d?.error||'Не получилось войти. Попроси у бота новую ссылку: /start.',r.status>=500||r.status===429);
 if(d?.confirm){
  const g=d.guest||{};
  const actions=el('div','tg-actions');
  const go=el('button','tg-go','Перейти к сохранённому');go.type='button';go.onclick=()=>send(true);
  const stay=el('a','tg-stay','Остаться здесь');stay.href='/';
  actions.append(go,stay);
  return show(el('p','',`У этого аккаунта Telegram уже есть сохранённый прогресс. Если перейти к нему, то, что есть в этом браузере сейчас (ник ${g.nick||'гостя'}${g.placed?`, стикеров на стене: ${g.placed}`:''}${g.spent?`, потрачено монет: ${g.spent}`:''}), останется здесь и не перенесётся.`),actions);
 }
 show(el('p','','✓ Готово! Открываем стену…'));
 setTimeout(()=>location.replace('/'),700);
}
function failed(text,again){
 const actions=el('div','tg-actions');
 if(again){const b=el('button','tg-go','Попробовать ещё раз');b.type='button';b.onclick=()=>send(false);actions.append(b);}
 actions.append(home());
 show(el('p','tg-error',text),actions);
}
// Nothing is sent before the player presses: a link someone else sent (one made for his own Telegram) would otherwise tie
// that stranger's Telegram to this browser's progress the moment it was opened.
function ask(){
 const actions=el('div','tg-actions');
 const go=el('button','tg-go','Войти');go.type='button';go.onclick=()=>send(false);
 const no=el('a','tg-stay','Не входить');no.href='/';
 actions.append(go,no);
 show(el('p','','Войти на СтикерСтену через твой Telegram? Этот браузер будет связан с аккаунтом Telegram, которому бот прислал ссылку.'),el('p','tg-warn','Нажимай, только если ссылку тебе прислал сам бот в твоём Telegram. Если её прислал кто-то другой — закрой страницу.'),actions);
}
if(!/^[a-f0-9]{64}$/.test(token))failed('Ссылка для входа неполная. Открой бота и нажми /start — он пришлёт новую.',false);
else ask();
