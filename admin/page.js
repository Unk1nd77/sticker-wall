// The two pages of the owner's tools. Neither holds a single piece of data: the sign-in page is a bare form that says
// nothing about what is behind it, and the tools page is an empty frame its script fills from the JSON API.
// The script builds every element by hand and puts every text in as text (textContent), never as markup: a nickname or
// a sticker name is shown exactly as it is written and cannot become a tag. Styles and scripts carry the answer's nonce.
// The texts below are plain strings (String.raw): they must not contain a backtick or a dollar sign before a brace.
const STYLE=String.raw`
:root{--bg:#f5f6f9;--card:#fff;--ink:#1b2130;--muted:#5f6b7c;--line:#dfe3ea;--accent:#2f62d8;--danger:#c0352f;--ok:#17834f;--warn:#9a6508;color-scheme:light dark}
@media(prefers-color-scheme:dark){:root{--bg:#11141a;--card:#1a1f28;--ink:#e9ecf2;--muted:#9aa4b3;--line:#2c3442;--accent:#86a9ff;--danger:#ff8880;--ok:#56c996;--warn:#e2b25a}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:900px;margin:0 auto;padding:0 16px 64px}
h1{font-size:18px;margin:0;line-height:1.25}
h2{font-size:20px;margin:0}
h3{font-size:16px;margin:0;overflow-wrap:anywhere}
p{margin:0}
[hidden]{display:none!important}
button,input{font:inherit;color:inherit}
button{min-height:42px;padding:8px 14px;border-radius:10px;border:1px solid var(--line);background:var(--card);cursor:pointer;text-align:center}
button:disabled{opacity:.5;cursor:default}
button:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
button.primary{background:var(--accent);border-color:transparent;color:#fff}
@media(prefers-color-scheme:dark){button.primary{color:#0c1220}}
button.danger{color:var(--danger);border-color:currentColor}
button.quiet{background:transparent}
button.link{min-height:0;padding:0;border:0;background:none;color:var(--accent);text-decoration:underline;text-align:left;overflow-wrap:anywhere}
input{width:100%;min-height:44px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:var(--card)}
input[type=checkbox]{width:22px;height:22px;min-height:0;padding:0;flex:none;accent-color:var(--accent)}
label{display:block;font-weight:600;margin-bottom:6px}
label.check{display:flex;align-items:center;gap:10px;font-weight:400;margin-bottom:16px;cursor:pointer}
.top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:14px 0}
.top-side{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.pill{display:inline-flex;align-items:center;gap:8px;min-height:42px;padding:6px 14px;border-radius:999px;border:1px solid var(--line);background:var(--card);font-weight:600}
.pill::before{content:"";width:10px;height:10px;border-radius:50%;background:var(--muted);flex:none}
.pill.ok::before{background:var(--ok)}.pill.bad::before{background:var(--danger)}.pill.bad{color:var(--danger);border-color:currentColor}
.tabs{display:flex;gap:2px;overflow-x:auto;border-bottom:1px solid var(--line);margin:0 -16px;padding:0 16px;scrollbar-width:none}
.tabs::-webkit-scrollbar{display:none}
.tabs button{flex:none;border:0;border-bottom:3px solid transparent;border-radius:0;background:none;color:var(--muted);padding:10px 12px}
.tabs button[aria-selected=true]{color:var(--ink);border-bottom-color:var(--accent);font-weight:600}
.count{display:inline-block;min-width:22px;margin-left:6px;padding:0 6px;border-radius:999px;background:var(--danger);color:#fff;font-size:13px;font-weight:600;line-height:22px}
@media(prefers-color-scheme:dark){.count{color:#200a08}}
section{padding-top:20px;display:grid;gap:14px}
.bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
.row{display:flex;gap:8px}.row input{flex:1;min-width:0}.row button{flex:none}
.switch{display:flex;flex-wrap:wrap;gap:8px}
.switch button[aria-pressed=true]{border-color:var(--accent);color:var(--accent);font-weight:600}
.hint,.meta{color:var(--muted);font-size:14px}
.meta{overflow-wrap:anywhere}
.error{color:var(--danger)}
.list{display:grid;gap:10px}
.card{display:flex;gap:12px;padding:12px;background:var(--card);border:1px solid var(--line);border-radius:12px}
.body{flex:1;min-width:0;display:grid;gap:6px}
.pic{width:64px;height:64px;flex:none;object-fit:contain;border-radius:8px;background:var(--bg)}
.pic.none{display:grid;place-items:center;color:var(--muted);font-size:11px;text-align:center;line-height:1.2}
.face{object-fit:cover;background:#fff}.face.own{image-rendering:pixelated}.face.small{width:32px;height:32px;border-radius:4px}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip,.badge{display:inline-block;padding:2px 10px;border-radius:999px;border:1px solid var(--line);font-size:13px}
.badge{margin-left:8px;font-weight:600;vertical-align:middle}
.badge.bad{color:var(--danger);border-color:currentColor}
.actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:4px}
.who{display:grid;gap:10px;margin-top:4px;padding-top:10px;border-top:1px solid var(--line)}
.who-row{display:grid;gap:4px}
code{font:13px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;overflow-wrap:anywhere;user-select:all}
.state{padding:16px;background:var(--card);border:1px solid var(--line);border-radius:12px;display:grid;gap:8px}
.state strong{font-size:20px}
.state.ok strong{color:var(--ok)}.state.bad strong{color:var(--danger)}
.warn{color:var(--warn);font-weight:600}
.table-wrap{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:12px}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;font-size:14px}
th,td{padding:8px 10px;text-align:right;white-space:nowrap;border-bottom:1px solid var(--line)}
thead th{white-space:normal;min-width:86px;vertical-align:bottom;font-weight:600}
th:first-child,td:first-child{text-align:left;position:sticky;left:0;background:var(--card);min-width:0}
tbody tr.sum td{font-weight:600}
tbody tr:last-child td{border-bottom:0}
td.zero{color:var(--muted)}
dialog{width:min(92vw,440px);padding:20px;border:1px solid var(--line);border-radius:14px;background:var(--card);color:var(--ink)}
dialog::backdrop{background:rgba(0,0,0,.5)}
dialog p{margin-bottom:16px;overflow-wrap:anywhere}
dialog .actions{justify-content:flex-end}
.toast{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);width:max-content;max-width:calc(100vw - 32px);padding:12px 16px;border-radius:12px;background:var(--ink);color:var(--bg);box-shadow:0 6px 24px rgba(0,0,0,.25);z-index:5;overflow-wrap:anywhere}
.toast.bad{background:var(--danger);color:#fff}
@media(prefers-color-scheme:dark){.toast.bad{color:#200a08}}
.sign{min-height:100vh;display:grid;place-items:center;padding:16px}
.sign form{width:min(100%,340px);display:grid;gap:12px}
@media(max-width:520px){.actions button{flex:1 1 100%}.card{padding:10px}.pic{width:52px;height:52px}.face.small{width:32px;height:32px}}
`;
const SIGN_SCRIPT=String.raw`(()=>{
'use strict';
const form=document.getElementById('f'),key=document.getElementById('k'),note=document.getElementById('m'),go=document.getElementById('b');
form.addEventListener('submit',async event=>{
 event.preventDefault();if(!key.value)return;
 go.disabled=true;note.textContent='';
 try{
  const r=await fetch('/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:key.value}),credentials:'same-origin',cache:'no-store'});
  if(r.ok){location.reload();return;}
  let d=null;try{d=await r.json();}catch(e){}
  note.textContent=d&&d.error||'Не получилось войти.';
 }catch(e){note.textContent='Нет связи. Попробуй ещё раз.';}
 go.disabled=false;key.select();
});
})();`;
const APP_SCRIPT=String.raw`(()=>{
'use strict';
const $=id=>document.getElementById(id);
// The only way anything gets on the page: an element made by hand, with text put in as text.
const el=(tag,props,...kids)=>{
 const n=document.createElement(tag);
 for(const k of Object.keys(props||{})){
  const v=props[k];if(v===undefined||v===null||v===false)continue;
  if(k==='class')n.className=v;else if(k==='text')n.textContent=v;else if(k==='click')n.addEventListener('click',v);else if(k==='disabled')n.disabled=true;else n.setAttribute(k,String(v));
 }
 for(const kid of kids.flat())if(kid!==null&&kid!==undefined&&kid!==false)n.append(kid);
 return n;
};
// Puts these and only these into a box. Empty places in the list are skipped (the page itself would print them as words).
const fill=(box,...kids)=>box.replaceChildren(...kids.flat().filter(kid=>kid!==null&&kid!==undefined&&kid!==false));
const api=async(path,body)=>{
 let r;
 try{r=await fetch(path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,credentials:'same-origin',cache:'no-store'});}
 catch(e){throw new Error('Нет связи с сервером. Проверь интернет и попробуй ещё раз.');}
 if(r.status===401){location.reload();throw new Error('Нужно войти заново.');}
 let d=null;try{d=await r.json();}catch(e){}
 if(!r.ok)throw new Error(d&&d.error||'Не получилось. Попробуй ещё раз.');
 return d||{};
};
const num=n=>Number(n||0).toLocaleString('ru-RU');
const when=ms=>ms?new Date(ms).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'—';
const day=text=>{const d=new Date(text+'T00:00:00Z');return isNaN(d)?text:d.toLocaleDateString('ru-RU',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});};
const plural=(n,one,few,many)=>{const a=Math.abs(n)%100,b=a%10;return a>10&&a<20?many:b===1?one:b>=2&&b<=4?few:many;};
const lasted=ms=>{const m=Math.max(1,Math.round(ms/60000));if(m<60)return m+' мин.';const h=Math.floor(m/60);return h<48?h+' ч. '+(m%60)+' мин.':Math.round(h/24)+' дн.';};
let toastTimer;
const toast=(text,bad)=>{const t=$('toast');t.textContent=text;t.className=bad?'toast bad':'toast';t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{t.hidden=true;},bad?8000:4000);};
// Nothing is removed or blocked without a second, explicit yes. option: one more thing to decide in the same question,
// a box that starts ticked; a yes then tells how the box was left.
const ask=(text,yes,option)=>new Promise(done=>{
 const d=$('confirm'),ok=$('confirmYes'),no=$('confirmNo'),box=$('confirmOption');
 $('confirmText').textContent=text;ok.textContent=yes;
 $('confirmOptionRow').hidden=!option;$('confirmOptionText').textContent=option||'';box.checked=!!option;
 const close=answer=>{ok.onclick=no.onclick=d.oncancel=null;d.close();done(answer&&{option:box.checked});};
 ok.onclick=()=>close(true);no.onclick=()=>close(false);d.oncancel=event=>{event.preventDefault();close(false);};
 d.showModal();no.focus();
});
const act=async(button,work)=>{button.disabled=true;try{await work();}catch(e){toast(e.message,true);}finally{button.disabled=false;}};
const pic=s=>s.image?el('img',{class:'pic',src:s.image,alt:'',loading:'lazy',referrerpolicy:'no-referrer',width:64,height:64}):el('div',{class:'pic none',text:'нет картинки'});
const failed=(box,e)=>fill(box,el('p',{class:'error',text:e.message}));
// A player's avatar: their own picture (32 by 32 points, shown twice that size with its points sharp), which this
// worker writes itself from the database, or the cat everyone starts with. a: {id, avatar} — the account and the
// number of its picture, nothing for the cat.
const face=(a,small)=>el('img',{class:'pic face'+(a.avatar?' own':'')+(small?' small':''),src:a.avatar?'/api/avatar?id='+encodeURIComponent(a.id)+'&v='+a.avatar:'/assets/stickers/cat-0.png',alt:a.avatar?'Своя аватарка игрока':'Обычная аватарка: кот',title:a.avatar?'Своя аватарка игрока':'Обычная аватарка: кот',width:small?32:64,height:small?32:64});
// Taking an avatar off, after a second yes like everything else here. The player keeps what was paid for it.
const resetAvatar=async(button,a,after)=>{
 const nick=a.nick||'без ника';
 if(!await ask('Сбросить аватарку игрока '+nick+'? У него снова будет обычный кот, а картинка удалится. Покупка останется: он сможет поставить другую картинку бесплатно. Чтобы не смог — заблокируй его.','Сбросить аватарку'))return;
 await act(button,async()=>{const d=await api('/api/avatar/reset',{account:a.id});toast(d.reset?'Аватарка игрока '+nick+' сброшена: теперь у него кот.':'У игрока '+nick+' уже был кот.');await after();});
};
const removeFromWall=async(button,what,question,after)=>{
 if(!await ask(question,'Убрать со стены'))return;
 await act(button,async()=>{const d=await api('/api/remove',what);toast(d.removed?'Убрано со стены: '+num(d.removed):'На стене уже ничего не было.');await after();});
};

// Complaints.
const REASONS={wrong_collection:'Не из этой коллекции',not_meme:'Не мем',duplicate:'Повтор',blank_image:'Пустая или битая картинка'};
// Who complained about a sticker: its latest complaints with the accounts behind them. An account that files them by
// the dozen is seen by its count, and can be blocked right here; its complaints then leave the queue with it.
const shortId=id=>id.length>14?id.slice(0,12)+'…':id;
let whoOpen='';
const showWho=async(box,s)=>{
 try{
  const d=await api('/api/complaints/accounts?sticker='+encodeURIComponent(s.stickerId));
  fill(box,el('p',{class:'meta',text:d.total>d.accounts.length?'Кто жаловался — последние '+num(d.accounts.length)+' из '+num(d.total)+':':'Кто жаловался:'}),d.accounts.map(c=>{
   const stop=c.known&&!c.blocked?el('button',{class:'danger',text:'Заблокировать'}):null;
   if(stop)stop.addEventListener('click',()=>block(stop,{id:c.account,nick:c.nick},true,false,loadComplaints));
   // A complainer with a picture of their own is shown with it, and it can be taken off right here.
   const off=c.known&&c.avatar?el('button',{class:'danger',text:'Сбросить аватарку'}):null;
   if(off)off.addEventListener('click',()=>resetAvatar(off,{id:c.account,nick:c.nick},()=>showWho(box,s)));
   return el('div',{class:'who-row'},
    el('p',{class:'meta'},c.known?el('button',{class:'link',text:c.nick||'игрок без ника',click:()=>openPlayer(c.account)}):'Такого игрока уже нет',' · номер ',el('code',{text:shortId(c.account)}),c.blocked?el('span',{class:'badge bad',text:'заблокирован'}):null),
    el('p',{class:'meta',text:(REASONS[c.reason]||c.reason)+' · '+when(c.at)+' · всего жалоб от этого игрока: '+num(c.filed)}),
    off?face({id:c.account,avatar:c.avatar},true):null,
    stop||off?el('div',{class:'actions'},stop,off):null);
  }));
 }catch(e){failed(box,e);}
};
const complaintCard=s=>{
 const who=el('div',{class:'who'}),asked=el('button',{text:'Кто жаловался'});
 who.hidden=s.stickerId!==whoOpen;if(!who.hidden)showWho(who,s);
 asked.addEventListener('click',()=>act(asked,async()=>{
  if(!who.hidden){who.hidden=true;whoOpen='';fill(who);return;}
  whoOpen=s.stickerId;who.hidden=false;await showWho(who,s);
 }));
 const remove=el('button',{class:'danger',disabled:!s.onWall,text:s.onWall?'Убрать со стены ('+num(s.onWall)+')':'На стене его нет'});
 remove.addEventListener('click',()=>removeFromWall(remove,{stickerId:s.stickerId},'Убрать со стены все стикеры «'+s.name+'» ('+num(s.onWall)+' шт.)? Вернуть их будет нельзя.',loadComplaints));
 const close=el('button',{text:'Закрыть жалобы'});
 close.addEventListener('click',()=>act(close,async()=>{await api('/api/complaints/dismiss',{stickerId:s.stickerId,before:s.latest});toast('Жалобы на «'+s.name+'» закрыты.');await loadComplaints();}));
 return el('article',{class:'card'},pic(s),el('div',{class:'body'},
  el('h3',{text:s.name}),
  el('p',{class:'meta',text:num(s.count)+' '+plural(s.count,'жалоба','жалобы','жалоб')+' · последняя '+when(s.latest)}),
  el('p',{class:'chips'},Object.keys(s.reasons).map(r=>el('span',{class:'chip',text:(REASONS[r]||r)+' · '+num(s.reasons[r])}))),
  el('p',{class:'meta',text:s.onWall?'Сейчас на стене: '+num(s.onWall):'Сейчас на стене его нет.'}),
  el('div',{class:'actions'},remove,s.onWall?el('button',{text:'Показать на стене',click:()=>{show('wall');showWall({kind:'sticker',id:s.stickerId});}}):null,asked,close),who));
};
// The list comes by the number of complaints, or with the most recently complained about first: many complaints on
// other stickers cannot hide a fresh one from the owner then. It comes a page at a time: «Показать ещё» puts the next
// page under what is on screen, and loading the list anew brings as many pages as were shown.
let complaintsNow=0,complaintsOrder='count',complaintsPages=1,complaintsNext='',complaintsShown=0;
const complaintsPage=after=>{const q=[complaintsOrder==='new'?'order=new':'',after?'after='+encodeURIComponent(after):''].filter(Boolean).join('&');return api('/api/complaints'+(q?'?'+q:''));};
const complaintsGot=(d,shown)=>{
 complaintsShown=shown;complaintsNext=d.next||'';
 $('navCount').textContent=d.totalStickers?num(d.totalStickers):'';$('navCount').hidden=!d.totalStickers;
 $('complaintsNote').textContent=d.totalStickers?'Стикеров с жалобами: '+num(d.totalStickers)+', жалоб всего: '+num(d.totalComplaints)+'.'+(d.totalStickers>shown?' Показаны первые '+num(shown)+(d.order==='new'?', с самыми новыми жалобами.':', с самым большим числом жалоб.'):''):'Жалоб нет.';
 $('complaintsAll').hidden=!d.totalStickers;$('complaintsMore').hidden=!complaintsNext;
};
const loadComplaints=async()=>{
 const box=$('complaintsList');
 try{
  const cards=[];let d,after='';
  for(let page=0;page<complaintsPages;page++){
   // "Close all" closes what the owner saw: nothing filed after the first page was read.
   d=await complaintsPage(after);if(!page)complaintsNow=d.now;
   cards.push(...d.stickers.map(complaintCard));after=d.next;
   if(!after){complaintsPages=page+1;break;}
  }
  complaintsGot(d,cards.length);fill(box,...cards);
 }catch(e){$('complaintsMore').hidden=true;failed(box,e);}
};
$('complaintsMore').addEventListener('click',()=>act($('complaintsMore'),async()=>{
 const d=await complaintsPage(complaintsNext);complaintsPages++;
 $('complaintsList').append(...d.stickers.map(complaintCard));complaintsGot(d,complaintsShown+d.stickers.length);
}));
$('complaintsReload').addEventListener('click',()=>act($('complaintsReload'),loadComplaints));
const orderButtons={count:$('complaintsByCount'),new:$('complaintsByNew')};
for(const order of Object.keys(orderButtons))orderButtons[order].addEventListener('click',()=>act(orderButtons[order],async()=>{
 complaintsOrder=order;complaintsPages=1;
 for(const k of Object.keys(orderButtons))orderButtons[k].setAttribute('aria-pressed',String(k===order));
 await loadComplaints();
}));
$('complaintsAll').addEventListener('click',async()=>{
 if(!await ask('Закрыть все жалобы сразу? Стикеры останутся на стене и в кейсах, исчезнет только этот список.','Закрыть все'))return;
 await act($('complaintsAll'),async()=>{const d=await api('/api/complaints/dismiss',{all:true,before:complaintsNow});toast('Закрыто жалоб: '+num(d.dismissed));await loadComplaints();});
});

// Stickers on the wall.
let wallView=null;
const placementCard=p=>{
 const remove=el('button',{class:'danger',text:'Убрать со стены'});
 remove.addEventListener('click',()=>removeFromWall(remove,{placementId:p.id},'Убрать со стены стикер «'+p.name+'» игрока '+(p.ownerNick||'без ника')+'? Вернуть его будет нельзя.',()=>showWall(wallView)));
 return el('article',{class:'card'},pic(p),el('div',{class:'body'},
  el('h3',{text:p.name}),
  el('p',{class:'meta'},'Наклеил: ',el('button',{class:'link',text:p.ownerNick||'игрок без ника',click:()=>openPlayer(p.owner)}),p.ownerBlocked?el('span',{class:'badge bad',text:'заблокирован'}):null),
  el('p',{class:'meta',text:'Место: X '+num(p.x)+' · Y '+num(p.y)+' · наклеен '+when(p.placedAt)}),
  el('p',{class:'meta',text:p.hp>0?'Прочность: '+num(p.hp)+' из '+num(p.maxHp):'Разбит, но ещё виден на стене'}),
  el('div',{class:'actions'},remove,wallView&&wallView.kind==='owner'?null:el('button',{text:'Все стикеры этого игрока',click:()=>showWall({kind:'owner',id:p.owner})}))));
};
const showWall=async view=>{
 if(!view)return;
 wallView=view;const head=$('wallHead'),box=$('wallList');
 const path=view.kind==='id'?'id='+encodeURIComponent(view.id):view.kind==='sticker'?'sticker='+encodeURIComponent(view.id):view.kind==='owner'?'owner='+encodeURIComponent(view.id):'x='+view.x+'&y='+view.y;
 try{
  const d=await api('/api/placements?'+path),n=d.placements.length,more=d.total>n?' Показаны последние '+num(n)+'.':'';
  let title='',all=null;
  if(view.kind==='sticker'){
   title='Стикер «'+d.sticker.name+'»: на стене '+num(d.total)+'.'+more;
   if(d.total){all=el('button',{class:'danger',text:'Убрать все ('+num(d.total)+')'});all.addEventListener('click',()=>removeFromWall(all,{stickerId:view.id},'Убрать со стены все стикеры «'+d.sticker.name+'» ('+num(d.total)+' шт.)? Вернуть их будет нельзя.',()=>showWall(view)));}
  }else if(view.kind==='owner'){
   const nick=d.player.nick||'без ника';
   title='Стикеры игрока '+nick+': на стене '+num(d.total)+'.'+more;
   if(d.total){all=el('button',{class:'danger',text:'Убрать все ('+num(d.total)+')'});all.addEventListener('click',()=>removeFromWall(all,{owner:view.id},'Убрать со стены все стикеры игрока '+nick+' ('+num(d.total)+' шт.)? Вернуть их будет нельзя.',()=>showWall(view)));}
  }else if(view.kind==='place')title=n?'Рядом с местом X '+num(view.x)+' · Y '+num(view.y)+': ближайшие сверху.':'Рядом с местом X '+num(view.x)+' · Y '+num(view.y)+' стикеров нет.';
  else title=n?'Стикер с этим номером:':'Стикера с таким номером на стене нет.';
  fill(head,el('p',{text:title}),all,view.kind==='owner'?el('button',{text:'К игроку',click:()=>openPlayer(view.id)}):null);
  fill(box,...d.placements.map(placementCard));
 }catch(e){fill(head);failed(box,e);}
};
const showStickers=async name=>{
 const head=$('wallHead'),box=$('wallList');wallView=null;
 try{
  const d=await api('/api/stickers?name='+encodeURIComponent(name));
  if(d.stickers.length===1&&!d.more)return showWall({kind:'sticker',id:d.stickers[0].stickerId});
  fill(head,el('p',{text:d.stickers.length?'Стикеры на стене с похожим названием. Выбери нужный.'+(d.more?' Похожих названий очень много — напиши точнее, если нужного тут нет.':''):d.known?'Стикер с таким названием есть, но на стене его сейчас нет.':'Стикера с таким названием нет.'}));
  fill(box,...d.stickers.map(s=>el('article',{class:'card'},pic(s),el('div',{class:'body'},el('h3',{text:s.name}),el('p',{class:'meta',text:'Сейчас на стене: '+num(s.onWall)}),el('div',{class:'actions'},el('button',{text:'Показать на стене',click:()=>showWall({kind:'sticker',id:s.stickerId})}))))));
 }catch(e){fill(head);failed(box,e);}
};
// A place is two numbers, typed plainly or copied the way the game shows them: "X: 16 000 · Y: 15 800".
const parsePlace=text=>{
 const parts=/[·,;yYуУ]/.test(text)?text.split(/[·,;]|[yYуУ]\s*:?/).map(p=>p.replace(/\D/g,'')).filter(Boolean):(text.trim().match(/^(\d+)\s+(\d+)$/)||[]).slice(1);
 return parts.length===2?{x:Number(parts[0]),y:Number(parts[1])}:null;
};
$('wallForm').addEventListener('submit',event=>{
 event.preventDefault();const text=$('wallQuery').value.trim();if(!text)return;
 const place=parsePlace(text);
 act($('wallGo'),()=>/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text)?showWall({kind:'id',id:text.toLowerCase()}):place?showWall({kind:'place',x:place.x,y:place.y}):showStickers(text));
});

// Players.
let playersView=null;
// Blocking asks, in the same question, whether the complaints this account filed should go too (ticked from the start):
// they are closed together with the block. after: what to show anew when it is done, the list of players unless told.
const block=async(button,a,blocked,removeStickers,after)=>{
 const nick=a.nick||'без ника';let removeComplaints=false;
 if(blocked){
  const yes=await ask(removeStickers?'Заблокировать игрока '+nick+' и убрать со стены все его стикеры ('+num(a.onWall)+' шт.)? Вернуть стикеры будет нельзя.':'Заблокировать игрока '+nick+'? Он сможет смотреть стену, но не сможет клеить, открывать кейсы и менять ник.',removeStickers?'Заблокировать и убрать':'Заблокировать','Убрать жалобы этого аккаунта');
  if(!yes)return;removeComplaints=yes.option;
 }
 await act(button,async()=>{
  const d=await api('/api/block',{account:a.id,blocked,removeStickers,removeComplaints});
  toast(blocked?'Игрок '+nick+' заблокирован.'+(removeStickers?' Убрано со стены: '+num(d.removed)+'.':'')+(d.complaints?' Закрыто его жалоб: '+num(d.complaints)+'.':''):'Игрок '+nick+' разблокирован.');
  if(after)await after();else{await showPlayers(playersView);if(d.complaints)loadComplaints();}
 });
};
const playerCard=a=>{
 const actions=[];
 const add=(text,cls,work)=>{const b=el('button',{class:cls,text});b.addEventListener('click',()=>work(b));actions.push(b);};
 if(a.blocked){
  add('Разблокировать','',b=>block(b,a,false,false));
  if(a.onWall)add('Убрать его стикеры ('+num(a.onWall)+')','danger',b=>removeFromWall(b,{owner:a.id},'Убрать со стены все стикеры игрока '+(a.nick||'без ника')+' ('+num(a.onWall)+' шт.)? Вернуть их будет нельзя.',()=>showPlayers(playersView)));
 }else{
  add('Заблокировать','danger',b=>block(b,a,true,false));
  if(a.onWall)add('Заблокировать и убрать стикеры ('+num(a.onWall)+')','danger',b=>block(b,a,true,true));
 }
 if(a.onWall)add('Его стикеры на стене','',()=>{show('wall');showWall({kind:'owner',id:a.id});});
 // The avatar stands where the player is shown, with the way to take it off next to the way to block.
 if(a.avatar)add('Сбросить аватарку','danger',b=>resetAvatar(b,a,()=>showPlayers(playersView)));
 return el('article',{class:'card'},face(a),el('div',{class:'body'},
  el('h3',null,a.nick||'Игрок без ника',a.blocked?el('span',{class:'badge bad',text:'заблокирован'}):null),
  el('p',{class:'meta'},'Номер игрока: ',el('code',{text:a.id})),
  el('p',{class:'meta',text:'Монеты: '+num(a.balance)+' · стикеров на стене: '+num(a.onWall)+(a.since?' · в игре с '+day(a.since):'')}),
  el('p',{class:'meta',text:a.avatar?'Аватарка: своя картинка.':a.avatarBought?'Аватарка: кот. Своя куплена, но сейчас не стоит.':'Аватарка: кот, как у всех.'}),
  // Tasks of the day (worker/quests.js): the days in a row the player is on now, and what the layer has paid in all.
  el('p',{class:'meta',text:'Серия дней: '+num(a.streak)+' · монет за задания, серию и достижения: '+num(a.questCoins)}),
  a.blocked?el('p',{class:'meta',text:'Заблокирован '+when(a.blocked)}):null,
  el('div',{class:'actions'},actions)));
};
const showPlayers=async view=>{
 if(!view)return;
 playersView=view;const box=$('playersList'),note=$('playersNote');
 try{
  const d=await api(view.blocked?'/api/players?blocked=1':'/api/players?q='+encodeURIComponent(view.q)),n=d.players.length;
  note.textContent=view.blocked?(n?'Заблокированные игроки: '+num(n)+'.':'Заблокированных игроков нет.'):n?(n>=d.limit?'Показаны первые '+num(n)+'. Если нужного нет — напиши ник точнее.':'Найдено: '+num(n)+'.'):'Никого не нашлось. Проверь большие и маленькие буквы в нике.';
  fill(box,...d.players.map(playerCard));
 }catch(e){note.textContent='';failed(box,e);}
};
const openPlayer=id=>{show('players');$('playersQuery').value=id;showPlayers({q:id});};
$('playersForm').addEventListener('submit',event=>{event.preventDefault();const q=$('playersQuery').value.trim();if(q)act($('playersGo'),()=>showPlayers({q}));});
$('playersBlocked').addEventListener('click',()=>act($('playersBlocked'),()=>showPlayers({blocked:true})));

// Payments of the shop.
const PAY_STATUS={pending:'ждёт оплату',paid:'зачислен',failed:'не прошёл',refunded:'возврат'},money=n=>num(Math.round(Number(n)||0))+' ₽',price=p=>p.currency==='XTR'?num(Number(p.amount)||0)+' ⭐':money(p.amount);
let paymentsStatus='';
const showPayments=async()=>{
 const box=$('paymentsList'),note=$('paymentsNote');
 try{
  const account=$('paymentsAccount').value.trim(),d=await api('/api/payments?status='+encodeURIComponent(paymentsStatus)+'&account='+encodeURIComponent(account));
  const t=s=>d.totals.find(r=>r.status===s)||{n:0,rub:0,stars:0,coins:0,n_today:0,rub_today:0,stars_today:0},paid=t('paid'),both=(rub,stars)=>money(rub)+(stars?' и '+num(stars)+' ⭐':'');
  fill($('paymentsTotals'),el('div',{class:'chips'},el('span',{class:'chip',text:'Зачислено: '+num(paid.n)+' на '+both(paid.rub,paid.stars)}),el('span',{class:'chip',text:'Сегодня: '+num(paid.n_today)+' на '+both(paid.rub_today,paid.stars_today)}),el('span',{class:'chip',text:'Ждут оплату: '+num(t('pending').n)}),el('span',{class:'chip',text:'Не прошли: '+num(t('failed').n)}),el('span',{class:'chip',text:'Возвраты: '+num(t('refunded').n)})));
  note.textContent=d.payments.length?'Показаны последние: '+num(d.payments.length)+(d.payments.length>=d.limit?' (есть и старше)':'')+'.':'Таких платежей нет.';
  fill(box,...d.payments.map(p=>el('article',{class:'card'},el('div',{class:'body'},
   el('h3',{text:'№ '+p.invId+' · '+price(p)+' · '+num(p.coins)+' ◎ · '+(PAY_STATUS[p.status]||p.status)}),
   el('p',{class:'meta',text:when(p.createdAt)+(p.paidAt?' → зачислен '+when(p.paidAt):'')+' · набор '+p.pack+(p.provider==='test'?' · ТЕСТОВАЯ КАССА':p.provider==='stars'?' · ЗВЁЗДЫ TELEGRAM':'')+(p.detail&&p.detail.method?' · '+p.detail.method:'')+(p.detail&&p.detail.by==='state'?' · по запросу состояния':'')}),
   el('p',{class:'meta'},'Игрок: ',el('button',{class:'link',text:(p.nick||'без ника')+' · '+p.account,click:()=>openPlayer(p.account)}),p.blocked?el('span',{class:'badge bad',text:'заблокирован'}):null),
   p.status==='paid'?el('div',{class:'actions'},el('button',{class:'danger',text:'Отметить возврат',click:event=>act(event.currentTarget,async()=>{if(!await ask('Отметить возврат платежа № '+p.invId+'? У игрока спишутся '+num(p.coins)+' монет (не ниже нуля), покупка перестанет считаться. '+(p.provider==='stars'?'Звёзды вернутся покупателю в Telegram сразу.':p.provider==='test'?'Это тестовый платёж, денег не было.':'Сами деньги верни в кабинете Robokassa.'),'Отметить возврат'))return;await api('/api/payments/refund',{invId:p.invId});toast('Возврат отмечен.');showPayments();})})):null))));
 }catch(e){note.textContent='';failed(box,e);}
};
const loadPayments=()=>showPayments();
for(const [id,status] of [['paymentsAll',''],['paymentsPaid','paid'],['paymentsPending','pending'],['paymentsFailed','failed'],['paymentsRefunded','refunded']])$(id).addEventListener('click',()=>{paymentsStatus=status;for(const [other,s] of [['paymentsAll',''],['paymentsPaid','paid'],['paymentsPending','pending'],['paymentsFailed','failed'],['paymentsRefunded','refunded']])$(other).setAttribute('aria-pressed',String(s===status));showPayments();});
$('paymentsForm').addEventListener('submit',event=>{event.preventDefault();act($('paymentsGo'),showPayments);});
$('paymentsReload').addEventListener('click',()=>act($('paymentsReload'),showPayments));

// Steps of the funnel.
const STEPS={visited:'Зашли на сайт',verified:'Начали играть',first_sticker:'Наклеили первый стикер',nick_changed:'Сменили ник',returned_next_day:'Вернулись в другой день',account_linked:'Сохранили прогресс',purchased:'Купили монеты',daily_claimed:'Открыли кейс дня',first_bounty:'Получили монеты за чужой стикер'};
const loadFunnel=async()=>{
 const box=$('funnelBox');
 try{
  const d=await api('/api/funnel');
  $('funnelNote').textContent='Сколько игроков впервые дошли до каждого шага, по дням, с '+day(d.since)+' по '+day(d.today)+'. Сутки считаются по всемирному времени (UTC).';
  if(!d.rows.length){fill(box,el('p',{class:'hint',text:'Счётчиков пока нет: никто ещё не заходил.'}));return;}
  const steps=d.steps.filter(s=>d.rows.some(r=>r.step===s)||!['account_linked','purchased'].includes(s)),days=[...new Set(d.rows.map(r=>r.day))].sort().reverse();
  const at=(dayKey,step)=>{const r=d.rows.find(r=>r.day===dayKey&&r.step===step);return r?r.count:0;};
  const total=step=>d.rows.filter(r=>r.step===step).reduce((n,r)=>n+r.count,0),visited=total('visited');
  const cell=n=>el('td',{class:n?'':'zero',text:num(n)});
  fill(box,el('div',{class:'table-wrap'},el('table',null,
   el('thead',null,el('tr',null,el('th',{text:'День'}),steps.map(s=>el('th',{text:STEPS[s]||s})))),
   el('tbody',null,
    el('tr',{class:'sum'},el('td',{text:'Всего'}),steps.map(s=>cell(total(s)))),
    el('tr',{class:'sum'},el('td',{text:'Из зашедших'}),steps.map(s=>el('td',{text:visited?(total(s)/visited*100).toFixed(1).replace('.',',')+'%':'—'}))),
    days.map(k=>el('tr',null,el('td',{text:day(k)}),steps.map(s=>cell(at(k,s)))))))));
 }catch(e){failed(box,e);}
};

// Is the site alive.
const renderHealth=d=>{
 const pill=$('sitePill'),box=$('siteState'),known=d.up!==null;
 pill.className='pill '+(!known?'':d.up?'ok':'bad');pill.textContent=!d.site?'Проверка не настроена':!known?'Сайт ещё не проверялся':d.up?'Сайт работает':'Сайт не отвечает';
 box.className='state '+(!known?'':d.up?'ok':'bad');
 fill(box,
  el('strong',{text:!d.site?'Проверка не настроена':!known?'Сайт ещё не проверялся':d.up?'Сайт работает':'Сайт не отвечает'}),
  known?el('p',{text:(d.up?'Работает с ':'Не отвечает с ')+when(d.since)+' — уже '+lasted(d.now-d.since)}):null,
  known&&!d.up&&d.detail?el('p',{text:'Что видно: '+d.detail+'.'}):null,
  d.site?el('p',{class:'meta',text:'Проверяется адрес '+d.site+' раз в '+d.every+' мин.'+(known?' Последняя проверка: '+when(d.checkedAt)+'.':' Первая проверка придёт по расписанию, или нажми «Проверить сейчас».')}):el('p',{class:'meta',text:'Не задан адрес сайта (MAIN_URL).'}),
  d.stale?el('p',{class:'warn',text:'Проверки по расписанию перестали приходить. Состояние выше могло устареть.'}):null,
  el('p',{class:d.alerts?'meta':'warn',text:d.alerts?'Оповещения подключены (почта): письмо придёт, когда сайт упадёт и когда поднимется.':'Оповещения не подключены: о сбое можно узнать только на этой странице.'}));
 fill($('outages'),...(d.outages.length?d.outages.map(o=>el('article',{class:'card'},el('div',{class:'body'},
  el('h3',{text:when(o.from)+(o.to?' — '+when(o.to)+' · '+lasted(o.to-o.from):' — ещё не отвечает')}),
  el('p',{class:'meta',text:o.detail||'Причина не записана'})))):[el('p',{class:'hint',text:'Сбоев не было.'})]));
};
const loadHealth=async()=>{try{renderHealth(await api('/api/health'));}catch(e){$('sitePill').className='pill';$('sitePill').textContent='Нет данных о сайте';if(tab==='site')failed($('siteState'),e);}};
$('siteCheck').addEventListener('click',()=>act($('siteCheck'),async()=>{renderHealth(await api('/api/health/check',{}));toast('Проверка сделана.');}));
$('alertTest').addEventListener('click',()=>act($('alertTest'),async()=>{const d=await api('/api/alert-test',{});toast(d.sent?'Пробное письмо отправлено. Проверь почту — и папку «Спам» тоже.':d.error,!d.sent);}));
$('sitePill').addEventListener('click',()=>show('site'));

// Tabs.
const TABS=['complaints','wall','players','payments','funnel','site'],onOpen={complaints:loadComplaints,payments:loadPayments,funnel:loadFunnel,site:loadHealth};
let tab='';
function show(name){
 if(!TABS.includes(name))name='complaints';
 tab=name;
 for(const t of TABS){$('tab-'+t).hidden=t!==name;$('nav-'+t).setAttribute('aria-selected',String(t===name));}
 if(location.hash!=='#'+name)history.replaceState(null,'','#'+name);
 if(onOpen[name])onOpen[name]();
}
for(const t of TABS)$('nav-'+t).addEventListener('click',()=>show(t));
$('signOut').addEventListener('click',()=>act($('signOut'),async()=>{await api('/logout',{});location.reload();}));
show(location.hash.slice(1));
if(tab!=='complaints')loadComplaints();
if(tab!=='site')loadHealth();
setInterval(()=>{if(!document.hidden)loadHealth();},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)loadHealth();});
})();`;
const head=(title,nonce)=>`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><meta name="referrer" content="no-referrer"><title>${title}</title><style nonce="${nonce}">${STYLE}</style></head>`;
// What anyone without a session gets: one field and one button. The form itself can go nowhere (the script sends the
// key in the body of a POST, and the page's policy forbids every form target), so the key can never end up in an address.
export const signInPage=nonce=>`${head('Вход',nonce)}<body><main class="sign"><form id="f" method="post" autocomplete="on"><input type="text" name="username" value="owner" autocomplete="username" hidden><label for="k">Ключ</label><input id="k" name="password" type="password" autocomplete="current-password" maxlength="200" required autofocus><button id="b" class="primary" type="submit">Войти</button><p id="m" class="error" role="alert"></p></form></main><script nonce="${nonce}">${SIGN_SCRIPT}</script></body></html>`;
export const appPage=nonce=>`${head('Инструменты владельца',nonce)}<body><div class="wrap">
<header class="top"><h1>СтикерСтена · инструменты владельца</h1><div class="top-side"><button id="sitePill" class="pill" type="button">Проверяю сайт…</button><button id="signOut" class="quiet" type="button">Выйти</button></div></header>
<nav class="tabs" role="tablist" aria-label="Разделы">
<button id="nav-complaints" role="tab" type="button">Жалобы<span id="navCount" class="count" hidden></span></button>
<button id="nav-wall" role="tab" type="button">Стена</button>
<button id="nav-players" role="tab" type="button">Игроки</button>
<button id="nav-payments" role="tab" type="button">Платежи</button>
<button id="nav-funnel" role="tab" type="button">Шаги</button>
<button id="nav-site" role="tab" type="button">Сайт</button>
</nav>
<main>
<section id="tab-complaints" hidden>
<div class="bar"><h2>Жалобы на стикеры</h2><button id="complaintsReload" class="quiet" type="button">Обновить</button></div>
<p class="hint">Игроки жалуются на стикеры из каталога. Стикер можно убрать со стены или закрыть жалобы, если всё в порядке. Из кейсов стикер этим не убирается.</p>
<div class="switch" role="group" aria-label="Порядок списка"><button id="complaintsByCount" type="button" aria-pressed="true">По числу жалоб</button><button id="complaintsByNew" type="button" aria-pressed="false">Сначала новые</button></div>
<p id="complaintsNote" class="meta">Загружаю…</p>
<div id="complaintsList" class="list"></div>
<div><button id="complaintsMore" type="button" hidden>Показать ещё</button></div>
<div><button id="complaintsAll" class="quiet" type="button" hidden>Закрыть все жалобы</button></div>
</section>
<section id="tab-wall" hidden>
<h2>Стикеры на стене</h2>
<form id="wallForm" method="post"><label for="wallQuery">Что найти</label><div class="row"><input id="wallQuery" type="search" maxlength="120" placeholder="Название или место: 16000 15800" autocomplete="off"><button id="wallGo" class="primary" type="submit">Найти</button></div></form>
<p class="hint">Напиши название стикера или место на стене — два числа, X и Y. Название стикера и ник того, кто его наклеил, видны в игре на карточке стикера, когда наводишь на него. X и Y показывает XP-версия игры (адрес /xp) в строке под стеной. Самый близкий к этому месту стикер будет первым в списке.</p>
<div id="wallHead" class="bar"></div>
<div id="wallList" class="list"></div>
</section>
<section id="tab-players" hidden>
<h2>Игроки</h2>
<form id="playersForm" method="post"><label for="playersQuery">Ник или номер игрока</label><div class="row"><input id="playersQuery" type="search" maxlength="80" placeholder="Например: Пепе_1234" autocomplete="off"><button id="playersGo" class="primary" type="submit">Найти</button></div></form>
<p class="hint">Ник виден в игре, когда наводишь на стикер игрока. Один ник может быть у нескольких игроков — сверяйся по стикерам на стене.</p>
<div class="bar"><p id="playersNote" class="meta"></p><button id="playersBlocked" class="quiet" type="button">Показать заблокированных</button></div>
<div id="playersList" class="list"></div>
</section>
<section id="tab-payments" hidden>
<div class="bar"><h2>Платежи</h2><button id="paymentsReload" class="quiet" type="button">Обновить</button></div>
<p class="hint">Покупки монет через Robokassa. Деньги возвращаются в кабинете Robokassa; здесь возврат только отмечается: монеты списываются с игрока, покупка перестаёт считаться.</p>
<div class="switch" role="group" aria-label="Какие платежи"><button id="paymentsAll" type="button" aria-pressed="true">Все</button><button id="paymentsPaid" type="button" aria-pressed="false">Зачисленные</button><button id="paymentsPending" type="button" aria-pressed="false">Ждут оплату</button><button id="paymentsFailed" type="button" aria-pressed="false">Не прошли</button><button id="paymentsRefunded" type="button" aria-pressed="false">Возвраты</button></div>
<form id="paymentsForm" method="post"><label for="paymentsAccount">Номер игрока</label><div class="row"><input id="paymentsAccount" type="search" maxlength="80" placeholder="Пусто — все игроки" autocomplete="off"><button id="paymentsGo" class="primary" type="submit">Показать</button></div></form>
<p id="paymentsNote" class="meta">Загружаю…</p>
<div id="paymentsTotals"></div>
<div id="paymentsList" class="list"></div>
</section>
<section id="tab-funnel" hidden>
<h2>Шаги игроков</h2>
<p id="funnelNote" class="hint">Загружаю…</p>
<div id="funnelBox"></div>
</section>
<section id="tab-site" hidden>
<h2>Жив ли сайт</h2>
<div id="siteState" class="state"><p class="meta">Загружаю…</p></div>
<div class="actions"><button id="siteCheck" class="primary" type="button">Проверить сейчас</button><button id="alertTest" type="button">Отправить пробное оповещение</button></div>
<h2>Последние сбои</h2>
<div id="outages" class="list"></div>
</section>
</main>
</div>
<dialog id="confirm"><p id="confirmText"></p><label id="confirmOptionRow" class="check" hidden><input id="confirmOption" type="checkbox"><span id="confirmOptionText"></span></label><div class="actions"><button id="confirmNo" type="button">Отмена</button><button id="confirmYes" class="danger" type="button"></button></div></dialog>
<div id="toast" class="toast" role="status" aria-live="polite" hidden></div>
<script nonce="${nonce}">${APP_SCRIPT}</script></body></html>`;
export const SCRIPTS=[SIGN_SCRIPT,APP_SCRIPT];
