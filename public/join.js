// A guest can look at the wall. An account, with its starter stickers and coins, is created only after
// Cloudflare Turnstile confirms a human. The check is usually invisible; a widget shows only if needed.
// A lost connection does not end it. A check script that did not arrive and a join request that got lost are said in
// plain words and tried again by themselves after a growing pause (2, 4, 8, 15 seconds, then every 30), or at once on
// «Повторить сейчас», for as long as it takes. A check that did not go through is tried again five times. Only the
// server's own refusal, or a check failed that many times in a row, ends it with an error, as before.
import {RETRY_PAUSES} from './retry.js';
const SCRIPT='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const SCRIPT_LIMIT=15000,TOKEN_LIFE=240000,CHECK_TRIES=5;
const CHECKING='Проверяем, что ты не робот…';
let loading;
function turnstile(wait){
 if(window.turnstile?.render)return Promise.resolve(window.turnstile);
 loading??=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  // A script that did not arrive (or hangs) is forgotten: the next try asks for it again.
  const lost=()=>{clearTimeout(limit);loading=null;script.remove();reject(Error('Не удалось загрузить проверку «не робот».'));};
  const limit=setTimeout(lost,wait);
  script.src=SCRIPT;script.async=true;
  script.onload=()=>{if(!window.turnstile?.render)return lost();clearTimeout(limit);resolve(window.turnstile);};
  script.onerror=lost;
  document.head.append(script);
 });
 return loading;
}
// join(token) sends the token to the server and resolves with the new account; it rejects with a TypeError when the
// request itself was lost (as the clients' api() does) and with any other error when the server refused.
// The third argument is for tests: shorter pauses and limits.
export async function joinAsHuman(siteKey,join,{pauses=RETRY_PAUSES,tokenLife=TOKEN_LIFE,scriptLimit=SCRIPT_LIMIT}={}){
 if(!siteKey)throw Error('Проверка «не робот» не настроена на сервере.');
 const make=(tag,css)=>{const el=document.createElement(tag);el.style.cssText=css;return el;};
 const box=make('div','position:fixed;left:16px;top:78px;z-index:95;display:grid;gap:8px;justify-items:start;box-sizing:border-box;max-width:calc(100vw - 32px);padding:10px 12px;border-radius:10px;background:#12161df2;color:#cfd6e2;font:12px/1.4 system-ui,sans-serif;box-shadow:0 10px 30px #0008');
 const text=make('span','max-width:300px'),again=make('button','font:inherit;min-height:32px;padding:0 12px;border:1px solid #5b6b85;border-radius:6px;background:#263247;color:#fff;cursor:pointer'),slot=make('div','');
 text.textContent=CHECKING;again.type='button';again.textContent='Повторить сейчас';again.hidden=true;
 box.append(text,again,slot);
 document.body.append(box);
 // The pause before the next try, with what went wrong on screen; the button cuts it short.
 let failures=0;
 const pause=message=>new Promise(next=>{
  const go=()=>{clearTimeout(timer);again.hidden=true;text.textContent=CHECKING;next();};
  const timer=setTimeout(go,pauses[Math.min(failures++,pauses.length-1)]);
  text.textContent=message;again.hidden=false;again.onclick=go;
 });
 // The widget is removed through Turnstile before its box goes, or Turnstile warns that it lost it.
 let api,widget;
 try{
  for(;;){try{api=await turnstile(scriptLimit);break;}catch{await pause('Проверка «не робот» не загрузилась: нет связи или мешает блокировщик. Пробую ещё раз…');}}
  failures=0;
  return await new Promise((resolve,reject)=>{
   // busy: a join request or a pause is on its way, and whatever Turnstile reports meanwhile waits for it.
   let token='',issued=0,sent='',busy=false,refused=0,renewed=0;
   const renew=()=>{busy=false;api.reset(widget);};
   const send=()=>{
    busy=true;
    const repeat=token===sent;sent=token;
    join(token).then(resolve,async e=>{
     // Lost on the way: the same token goes again while it is valid. The first request may have reached the server
     // and created the account; then the server answers the repeat without checking the token a second time.
     if(e instanceof TypeError){await pause('Нет связи с сервером. Пробую ещё раз…');return Date.now()-issued<tokenLife?send():renew();}
     // A refusal of a token sent twice may only mean that the lost request spent it: ask once more with a new one.
     if(repeat&&++renewed<=2)return renew();
     reject(e);
    }).catch(reject);
   };
   widget=api.render(slot,{sitekey:siteKey,appearance:'interaction-only',retry:'never',
    callback:t=>{token=t;issued=Date.now();refused=0;if(!busy)send();},
    'error-callback':()=>{
     if(busy)return true;
     if(++refused>CHECK_TRIES)reject(Error('Проверка не пройдена. Обнови страницу и попробуй ещё раз.'));
     else{busy=true;pause('Проверка «не робот» не прошла. Пробую ещё раз…').then(renew).catch(reject);}
     return true;
    }});
  });
 }finally{if(widget)try{api.remove(widget);}catch{}box.remove();}
}
