// "Сохранить прогресс": sign-in with Google or the Telegram bot, shared by both clients. A guest keeps playing as before; signing in
// attaches the account this browser already has to a Google account, or opens the one saved earlier.
// The server gets the ID token Google hands to the browser and keeps only Google's account number from it.
const SCRIPT='https://accounts.google.com/gsi/client';
let loading,started='';
const waiting=new Set();
function gsi(clientId){
 loading??=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src=SCRIPT;script.async=true;
  script.onload=()=>window.google?.accounts?.id?resolve(window.google.accounts.id):reject(Error('Кнопка Google не загрузилась. Попробуй позже.'));
  script.onerror=()=>{loading=null;script.remove();reject(Error('Не удалось загрузить кнопку Google. Отключи блокировщик или попробуй позже.'));};
  document.head.append(script);
 });
 // One callback for the page: the token goes to whichever panel is on screen.
 return loading.then(id=>{if(started!==clientId){started=clientId;id.initialize({client_id:clientId,ux_mode:'popup',auto_select:false,callback:r=>{for(const take of waiting)if(take(r?.credential))break;}});}return id;});
}
// A drop worth a reminder: rare or better.
export const worthSaving=rarity=>!!rarity&&rarity!=='common';
// True once a day per kind of reminder, and never when the browser keeps no storage: a reminder must not nag.
export function hintDue(kind){
 const day=new Date().toISOString().slice(0,10);
 try{if(localStorage.getItem('sw-save-'+kind)===day)return false;localStorage.setItem('sw-save-'+kind,day);return true;}catch{return false;}
}
// A browser that has once held a saved account is marked, so that its entry button can say «Войти» after a sign-out
// instead of offering to save progress as if to a newcomer. Without storage the mark is simply not kept.
const KNOWN='sw-save-known';
const known=()=>{try{return localStorage.getItem(KNOWN)==='1';}catch{return false;}};
const mark=()=>{try{localStorage.setItem(KNOWN,'1');}catch{}};
// Draws the panel into `box` and keeps it in step with the account. api(path,body) is the client's own call;
// changed(account,how) runs after a sign-in ('in') or a sign-out ('out'); state(s) reports what the entry button should show:
// linked (a saved account is open here), known (this browser has held one before).
// close(), when the panel sits in a window of its own, shuts that window: a saved account is then offered «Готово».
export function savePanel(box,{api,changed,state,close}){
 let s={clientId:'',telegramBot:'',linked:false,signedIn:false,known:false},pending=null,busy=false,error='';
 const add=(tag,cls,text)=>{const el=document.createElement(tag);el.className=cls;el.textContent=text;box.append(el);return el;};
 const button=(cls,text,press)=>{const el=add('button',cls,text);el.type='button';el.disabled=busy;el.onclick=press;return el;};
 async function run(work){
  if(busy)return;busy=true;error='';draw();
  try{await work();}catch(e){error=e.message;}
  busy=false;draw();
 }
 // The server answers {confirm} when this Google account already has saved progress and the guest here has something
 // of its own: nothing is switched until the player agrees.
 const signIn=(credential,confirm)=>run(async()=>{
  if(!credential)throw Error('Google не передал вход. Попробуй ещё раз.');
  const d=await api('login/google',{credential,...(confirm?{confirm:true}:{})});
  if(d.confirm){pending={credential,guest:d.guest};return;}
  pending=null;await changed(d,'in');
 });
 const visible=()=>box.isConnected&&box.offsetParent!==null;
 const take=credential=>{if(!visible()||s.linked||pending||busy)return false;signIn(credential);return true;};
 function draw(){
  box.textContent='';waiting.delete(take);
  if(!s.clientId)return;
  if(pending){
   const g=pending.guest||{};
   add('p','save-text',`У этого аккаунта Google уже есть сохранённый прогресс. Если перейти к нему, то, что есть в этом браузере сейчас (ник ${g.nick||'гостя'}${g.placed?`, стикеров на стене: ${g.placed}`:''}${g.spent?`, потрачено монет: ${g.spent}`:''}), останется здесь и не перенесётся.`);
   const row=add('div','save-actions','');
   row.append(button('save-go','Перейти к сохранённому',()=>signIn(pending.credential,true)),button('save-stay','Остаться здесь',()=>{pending=null;error='';draw();}));
  }else if(s.linked){
   add('p','save-text save-done',`✓ Прогресс сохранён. Войди через Google${s.telegramBot?' или Telegram':''} на другом устройстве — стикеры, монеты и ник будут там же.`);
   // The way out that most players want comes first: without it the window offered two ways to leave the account and none to just go on playing.
   if(close)add('div','save-actions','').append(button('save-close','Готово',close));
   // Any browser of a saved account can leave it: one that signed in returns to its own guest, the one the account
   // was made in becomes a new guest. "Everywhere" also signs out every other browser, for a device left behind.
   const out=everywhere=>run(async()=>{await api('logout',everywhere?{everywhere:true}:{});await changed(null,'out');});
   const row=add('div','save-actions','');
   row.append(button('save-out','Выйти из аккаунта',()=>out(false)),button('save-out-all','Выйти на всех устройствах',()=>out(true)));
   add('small','save-note',s.signedIn?'Этот браузер вернётся к своему гостевому прогрессу. Сохранённое никуда не денется.':'В этом браузере начнётся новая гостевая игра. Сохранённое никуда не денется: войди снова через Google'+(s.telegramBot?' или Telegram':'')+', и оно вернётся.');
  }else{
   add('p','save-text',`Войди через Google${s.telegramBot?' или Telegram':''} — стикеры, монеты и ник останутся за тобой и откроются на любом устройстве. Играть можно и без входа.`);
   const slot=add('div','save-google','');
   // Telegram: the bot sends a one-time link that opens the site signed in (worker/telegram-login.js).
   if(s.telegramBot){const tg=add('a','save-telegram','Войти через Telegram');tg.href=`https://t.me/${s.telegramBot}?start=login`;tg.target='_blank';tg.rel='noopener';
    add('small','save-note','Откроется бот СтикерСтены: нажми там «Войти на сайт». Через бота же можно купить монеты за звёзды.');}
   add('small','save-note',`Мы запоминаем только номер аккаунта Google${s.telegramBot?' или Telegram':''}. Почту, имя и фото не сохраняем.`);
   waiting.add(take);
   gsi(s.clientId).then(id=>{if(slot.isConnected)id.renderButton(slot,{type:'standard',theme:'outline',size:'large',text:'signin_with',shape:'rectangular',locale:'ru'});}).catch(e=>{if(slot.isConnected)slot.textContent=e.message;});
  }
  // What the site keeps about a player is written on its own page; it opens beside the game, not in place of it.
  const privacy=add('a','save-note save-privacy','Приватность');privacy.href='/privacy';privacy.target='_blank';privacy.rel='noopener';
  if(busy)add('p','save-text save-busy','Секунду…');
  if(error)add('p','save-text save-error',error);
 }
 return {
  // Takes any account answer; only a full state (or a sign-in answer) says anything about saving.
  update(d){
   if(!d||d.linked===undefined)return;
   if(d.linked)mark();
   const next={clientId:d.googleClientId||'',telegramBot:/^[A-Za-z0-9_]{5,64}$/.test(d.telegramBot||'')?d.telegramBot:'',linked:!!d.linked,signedIn:!!d.signedIn,known:!!d.linked||known()};
   const same=next.clientId===s.clientId&&next.telegramBot===s.telegramBot&&next.linked===s.linked&&next.signedIn===s.signedIn;
   s=next;state?.(s);if(same)return;if(s.linked)pending=null;
   // Off screen nothing is drawn, so Google's script is fetched only for a player who opens the panel.
   if(visible())draw();else{box.textContent='';waiting.delete(take);}
  },
  // Call when the panel comes on screen: Google's button is drawn only into a visible box.
  show(){draw();}
 };
}
