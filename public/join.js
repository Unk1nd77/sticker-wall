// A guest can look at the wall. An account, with its starter stickers and coins, is created only after
// Cloudflare Turnstile confirms a human. The check is usually invisible; a widget shows only if needed.
const SCRIPT='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading;
function turnstile(){
 loading??=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src=SCRIPT;script.async=true;
  script.onload=()=>resolve(window.turnstile);
  script.onerror=()=>reject(Error('Не удалось загрузить проверку «не робот». Отключи блокировщик или попробуй позже.'));
  document.head.append(script);
 });
 return loading;
}
// join(token) sends the token to the server and resolves with the new account.
export async function joinAsHuman(siteKey,join){
 if(!siteKey)throw Error('Проверка «не робот» не настроена на сервере.');
 const box=document.createElement('div');
 box.style.cssText='position:fixed;left:16px;top:78px;z-index:95;display:grid;gap:8px;padding:10px 12px;border-radius:10px;background:#12161df2;color:#cfd6e2;font:12px/1.4 system-ui,sans-serif;box-shadow:0 10px 30px #0008';
 box.innerHTML='<span>Проверяем, что ты не робот…</span><div></div>';
 document.body.append(box);
 // The widget is removed through Turnstile before its box goes, or Turnstile warns that it lost it.
 let api,widget;
 try{
  api=await turnstile();
  return await new Promise((resolve,reject)=>{
   widget=api.render(box.lastElementChild,{sitekey:siteKey,appearance:'interaction-only',
    callback:token=>join(token).then(resolve,reject),
    'error-callback':()=>reject(Error('Проверка не пройдена. Обнови страницу и попробуй ещё раз.'))});
  });
 }finally{if(widget)try{api.remove(widget);}catch{}box.remove();}
}
