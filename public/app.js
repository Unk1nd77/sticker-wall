import {WORLD_SIZE,REGION_SIZE,REGION_SPAN,RARITIES,guaranteeBar,CLUB_ZONE,SHIELDED_LIMIT,extendPrice,pasteOutcome,ghostLook,corners,stickerImageRect,footprintSize,cleanNick,NICK_RULE} from './rules.js';
import {caseArtwork,caseAccent,caseArtUrl} from './case-art.js?v=4';
import {createCarouselAutoplay,CASE_CAROUSEL_INTERVAL} from './carousel-autoplay.js';
import {joinAsHuman} from './join.js';
import {createRetry} from './retry.js';
import {savePanel,hintDue} from './save.js';
import {payPanel,paymentLeft} from './pay.js';
import {avatarPanel,showAvatar,avatarTag} from './avatar.js';
import {QUEST_WORDS,questsPanel,questsStale,streakFree,freeOdds,taskDone,tasksDone,badgeTag} from './quests.js';
import {createWall,patched,nearView,nearZoom,cellsOver,cellIds,REACH,RING,OV_WORLD,OV_SPAN} from './wall-data.js';
// The page may be opened on the way back from the payment page (/?pay=<number>) or sent here to buy coins (/?buy=1):
// the number is taken and the address cleaned before the history below writes anything, so it is never written back.
const payOnStart=(()=>{const q=new URLSearchParams(location.search);if(!q.has('pay')&&!q.has('buy'))return null;const inv=q.get('pay');q.delete('pay');q.delete('buy');try{history.replaceState(history.state,'',location.pathname+(q.size?'?'+q:'')+location.hash);}catch{}return /^\d{1,12}$/.test(inv||'')?inv:paymentLeft()||true;})();
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>Number(n||0).toLocaleString('ru-RU');
// Russian plural: 1 стикер, 2 стикера, 5 стикеров (and 11–14 стикеров, 21 стикер).
const plural=(n,[one,few,many])=>{const a=Math.abs(n)%100,b=a%10;return a>10&&a<20?many:b===1?one:b>1&&b<5?few:many;};
const stickersCount=n=>`${num(n)} ${plural(n,['стикер','стикера','стикеров'])}`;
const hours=h=>h<1?`${Math.round(h*60)} мин`:h<48?`${num(Math.round(h*10)/10)} ч`:`${num(Math.round(h/24*10)/10)} сут`;
const timeLeft=ms=>{if(ms<=0)return 'Щит закончился';const m=Math.ceil(ms/60000);return m<60?`${m} мин`:`${Math.floor(m/60)} ч ${m%60} мин`;};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// A phone or a tablet: less of the wall is kept in memory there (squares, decoded pictures, the overview's pictures).
const SMALL=matchMedia('(pointer:coarse)').matches;
// What the card of a sticker says of its shield. One pasted past the limit of shielded stickers never had one (its
// shield ends at the moment it was pasted): «закончился» was untrue of it.
const shieldLine=p=>p.shieldUntil>now()?`Щит ещё ${timeLeft(p.shieldUntil-now())}`:p.hp>0?`${p.placedAt>=p.shieldUntil?'Без щита':'Щит закончился'} · можно атаковать`:'Открыт для переклейки';
let collections=[],inventory={},stickers=new Map(),balance=0,owner='',nick='',placements=[],serverOffset=0,activeTab='wall',armed=null,hover=null,selected=null,busy=false;
let camera={x:16000,y:16000,zoom:1},pointer=null,viewWidth=800,viewHeight=600,inventoryPage=0,catalogPage=0,catalogSerial=0,wallSerial=0,wallGood=0,wallLoading=0,accountStale=false,wallTimer,toastTimer,renderFrame;
let currentCase=null,casePool={},caseSerial=0,spinState='idle',win=null,spinAnimation=null,sound=false,audioContext;
let reportStickerId=null;
// Retention: the free daily case (what /api/state says about it) and how many stickers of each case were ever obtained.
let daily=null,collected={};
// guarantee: by case price, what the bar of the legendary guarantee needs, as the server says it ({opened, needed},
// see guaranteeBar of rules.js). club: this player is a member.
let guarantee={},club=false,cheapestCase=0,dailyOdds=null;
// The charge: free common stickers that arrive on a timer. The server says how many wait and when the next comes;
// between answers the count is carried forward by the clock. chargeBusy: the request for the charge is on its way; the
// once-a-second redraw of the button must not switch it back on meanwhile (a second tap sent a second request, and
// its refusal replaced the message of the first one's success).
let charge=null,chargeBusy=false;
const chargeReady=()=>!charge?0:Math.min(charge.max,charge.ready+(charge.nextAt&&now()>=charge.nextAt?1+Math.floor((now()-charge.nextAt)/charge.every):0));
function renderCharge(){const b=$('#chargeButton');if(!b)return;b.hidden=!charge;if(!charge)return;const n=chargeReady(),left=charge.nextAt?Math.max(0,charge.nextAt-now()):0;b.classList.toggle('ready',n>0);b.disabled=n===0||chargeBusy;b.textContent=n>0?`Забрать стикеры: ${n} шт.`:`Бесплатный стикер через ${Math.floor(left/60000)}:${String(Math.floor(left%60000/1000)).padStart(2,'0')}`;b.title='Каждые 10 минут копится один бесплатный обычный стикер, до 6 штук.';}
setInterval(renderCharge,1000);
const shieldTimes=c=>`щит ${shieldBy(c)}`,shieldBy=c=>`×${(c.cost/(cheapestCase||c.cost)).toFixed(1).replace('.',',')}`;
// A mark: an icon and a few characters in a pill. The sentence it stands for is its tooltip and what a screen reader
// says. The shield of a case is one (a shield and «×1,7»), on its card and in its dialog; a prize has two more.
const SHIELD_ICON='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.2 2.6 3.1v4.3c0 3.2 2.2 6.1 5.4 7.4 3.2-1.3 5.4-4.2 5.4-7.4V3.1z"/></svg>',HEART_ICON='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 14.1S2.1 10.6 2.1 6.5A3.2 3.2 0 0 1 8 4.7a3.2 3.2 0 0 1 5.9 1.8c0 4.1-5.9 7.6-5.9 7.6z"/></svg>';
const pill=(icon,text,says)=>`<span class="case-shield" role="img" title="${says}" aria-label="${says}">${icon}${text}</span>`;
const shieldMark=c=>pill(SHIELD_ICON,shieldBy(c),`Стикеры из этого кейса: ${shieldTimes(c)}`);
// The guarantee is shown in one place, the case dialog (renderCaseLuck): where a case is being opened.
const untilNext=ms=>{if(ms<60000)return 'меньше минуты';const m=Math.ceil(ms/60000);return m<60?`${m} мин`:`${Math.floor(m/60)} ч ${m%60} мин`;};
const progress=c=>`Собрано ${num(Math.min(collected[c.id]||0,c.count))} из ${num(c.count)}`;
const freeNow=c=>!!c&&!!daily?.available&&daily.collectionId===c.id;
// quests: the tasks of the day, the streak and the achievements as the server last said them (quests.js); nothing for
// a guest, and nothing while the server has none to give.
// A streak of seven days gives one free opening of any case of one price, and it waits until it is used. freeWay: how
// this case would be opened without coins now: as the case of the day first (that one is lost with the day), else by
// the streak's opening, else not at all. freeOddsOf: the odds of that opening, nothing for a paid one; the reel is
// drawn by them, and no player is shown them.
let quests=null;
const freeWay=c=>freeNow(c)?'daily':streakFree(quests,c)?'streak':'',freeOddsOf=c=>{const way=freeWay(c);return way==='daily'?dailyOdds:way?freeOdds(c):null;};
const dailyText=()=>!daily?'':daily.needsSignIn?'Бесплатный кейс дня — войди через Google или Telegram':daily.available?'Открыть бесплатный кейс дня':`Бесплатный кейс — через ${untilNext(daily.nextAt-now())}`;
// The same three states as the label on the card of today's case: short, one line; the sentence is its tooltip.
const dailyLabel=()=>!daily?'':daily.needsSignIn?'Кейс дня · нужен вход':daily.available?'Кейс дня · бесплатно':`Кейс дня · через ${untilNext(daily.nextAt-now())}`;
// The case cards are drawn with empty slots; this fills them and keeps them current (the countdown, a new sticker).
// The progress in the head of the case dialog is such a slot too.
// A daily slot that names a case (the carousel slide) shows only on the case that is free today, and says it in a
// sentence; the slot on a card (no name: only today's card has one) is the label.
function renderRetention(){
 for(const el of document.querySelectorAll('[data-progress]')){const c=collections.find(c=>c.id===el.dataset.progress);el.textContent=c?progress(c):'';}
 for(const el of document.querySelectorAll('[data-daily]')){el.hidden=!daily||!!el.dataset.daily&&el.dataset.daily!==daily.collectionId;el.textContent=el.dataset.daily?dailyText():dailyLabel();if(!el.dataset.daily)el.title=dailyText();el.classList.toggle('ready',!!daily?.available);el.classList.toggle('waiting',!!daily&&!daily.available&&!daily.needsSignIn);}
}
function pressDaily(){if(!daily)return;if(daily.needsSignIn)return openSave();if(daily.available)return openCase(daily.collectionId);toast(`Сегодняшний бесплатный кейс уже открыт. Следующий — через ${untilNext(daily.nextAt-now())}.`);}
// What destroying other players' stickers earned, for the toast; empty when only one's own fell, or nothing did.
// paid: how many of theirs one paste destroyed. Each pays until the day's limit, so the last coins may be fewer.
const rewardText=(d,paid=1)=>d.bounty>0?` +${num(d.bounty)} ◎ за ${paid>1?'уничтоженные чужие стикеры':'уничтоженный чужой стикер'}.${d.bountyToday>=d.bountyCap?' Дневной лимит наград исчерпан.':''}`:d.bounty===0?' Дневной лимит наград за уничтожение исчерпан.':'';
// Every sticker a paste fought, in the order it fought them, from the server's answer: id, damage, hp left, destroyed,
// own. An answer stored before a paste could fight several names its one target the old way.
const foughtIn=d=>d.fights||(d.kind==='attack'?[{id:d.targetId,damage:d.damage,hp:d.hp,maxHp:d.maxHp,destroyed:d.destroyed}]:[]);
const images=new Map(),fx=[],canvas=$('#wallCanvas'),ctx=canvas.getContext('2d'),mini=$('#minimap'),mctx=mini.getContext('2d'),dialog=$('#caseDialog');
const now=()=>Date.now()+serverOffset;
// A toast with an action can be clicked; a plain one lets clicks through to the wall, as before.
// A message must be seen wherever the player is. An open dialog and the wall on the whole screen are drawn above
// everything else on the page, in the browser's top layer, so a toast left in the page was painted under them. It is
// kept inside whichever of them is on top (the open dialog, else the element on the whole screen, else the page) and
// moves when that changes. This works in every browser that has <dialog>, and inside a dialog the toast can still be
// clicked; an element of its own in the top layer (a popover) next to a modal dialog could not. The notice about
// cookies, which is said once, travels the same way.
let toastAction=null;
const wholeScreen=()=>document.fullscreenElement||document.webkitFullscreenElement||null;
function toastHome(){const home=[...document.querySelectorAll('dialog[open]')].at(-1)||wholeScreen()||document.body;for(const t of [$('#toast'),$('#cookieNotice')])if(t.parentNode!==home)home.append(t);}
function toast(message,action){toastHome();clearTimeout(toastTimer);toastAction=action||null;$('#toast').textContent=message;$('#toast').classList.toggle('action',!!action);$('#toast').classList.add('show');toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),action?9000:4500);}
$('#toast').onclick=()=>{const act=toastAction;toastAction=null;$('#toast').classList.remove('show');act?.();};
// What the player reads when the request itself failed. No network is a TypeError, as fetch throws it: action() retries on that.
// Every request has a time limit, for the answer and its body together: a read 10 seconds, anything sent 15. One that
// ran out of time is a lost connection like any other. An action that timed out may have reached the server all the
// same: its repeat carries the same requestId, and the server answers that id once. When the repeat is lost too, nobody
// here knows whether the action happened: accountStale asks for the account again with the wall's next good read.
const OFFLINE='Нет связи с сервером. Проверь интернет и попробуй ещё раз.',UNSURE='Связь пропала, и неизвестно, выполнилось ли действие. Проверь монеты и стикеры, прежде чем повторять.',NO_ANSWER='Сервер сейчас не отвечает. Попробуй ещё раз чуть позже.',READ_LIMIT=10000,SEND_LIMIT=15000;
async function api(path,body){let r,data;const stop=new AbortController(),limit=setTimeout(()=>stop.abort(),body?SEND_LIMIT:READ_LIMIT);try{try{r=await fetch('/api/'+path,{...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),signal:stop.signal});}catch{throw new TypeError(OFFLINE);}try{data=await r.json();}catch(e){throw e instanceof TypeError||stop.signal.aborted?new TypeError(OFFLINE):Error(NO_ANSWER);}}finally{clearTimeout(limit);}if(!r.ok)throw Object.assign(Error(data?.error||'Не удалось загрузить данные'),{status:r.status});return data;}
async function action(path,body){const payload={...body,requestId:crypto.randomUUID()};try{return await api(path,payload);}catch(e){if(e instanceof TypeError){await sleep(400);try{return await api(path,payload);}catch(again){if(again instanceof TypeError){accountStale=true;throw new TypeError(UNSURE);}throw again;}}throw e;}}
function remember(list){for(const s of list||[])if(s)stickers.set(s.id,s);}
// The wall as this page knows it (wall-data.js): the squares, the owners' cards, the overview's pictures and what this
// page's own pastes changed. A sticker a square names in the short form is kept only while nothing fuller is known.
const PICTURES=SMALL?12:24;
const wall=createWall({fetch:path=>api(path),cap:SMALL?80:150,pictures:PICTURES,picture:url=>new Promise((done,failed)=>{const im=new Image();im.decoding='async';im.onload=()=>done(im);im.onerror=failed;im.src=url;}),
 learn:list=>{for(const s of list)if(!stickers.has(s.id))stickers.set(s.id,s);},changed:()=>wallChanged(),carded:()=>showTarget(),pictured:(id,pic)=>stampPicture(id,pic)});
// The account on the page is what the newest answer says. The answers do not carry the account's version, so the page
// keeps the order itself: every request whose answer describes the account takes a number when it starts, and the
// answer of a request that started before the one already shown changes nothing (a slow «наклеить» coming back after
// a quick «забрать стикеры» used to take the charged stickers off the page, and nothing put them back). The order of the
// starts is not always the order the server worked in, so whenever two such requests were on their way at the same
// time the account is read once more after the last of them has ended; if that read is lost, the wall's next good
// read asks again (accountStale). Nothing here asks on a timer.
// guest: the server has no account for this browser yet. cookieless: and never will, see needCookies().
let accountSeq=0,accountShown=0,accountOpen=0,accountMixed=false,guest=false,cookieless=false,joinFailed=false;
const asking=()=>{if(accountOpen++)accountMixed=true;return ++accountSeq;};
function settled(){if(--accountOpen||!accountMixed)return;accountMixed=false;accountStale=true;refreshState().catch(()=>{});}
async function asked(request){const seq=asking();try{const d=await request;acceptAccount(d,seq);return d;}finally{settled();}}
// A refusal may mean that the page shows an account another tab or device of the same player has changed since (a
// sticker spent there is still «×1» here): the account is read again. A lost request is not a refusal.
function refused(e){if(!(e instanceof TypeError))refreshState().catch(()=>{});}
// A browser that does not keep cookies is a new guest on every request: the account made by the «не робот» step is gone
// with the answer that brought it, and every action after «Готово!» was refused. Said once, in plain words.
function needCookies(){if(cookieless)return;cookieless=true;$('#cookieNotice').hidden=false;toastHome();}
const guestNote=()=>cookieless?'Нужны cookie: разреши их для этого сайта и обнови страницу.':joinFailed?'Проверка «не робот» не пройдена. Обнови страницу.':'Секунду: проверяем, что ты не робот…';
function acceptAccount(d,seq=++accountSeq){remember(d.stickers);remember([d.sticker]);if(seq<accountShown)return false;accountShown=seq;if(d.balance!==undefined)balance=d.balance;if(d.inventory){inventory=d.inventory;if(armed&&!(inventory[armed]>0))disarm();}if(d.owner){if(guest&&d.guest&&owner&&d.owner!==owner)needCookies();owner=d.owner;guest=!!d.guest;}if(d.nick!==undefined){nick=d.nick;renderNick();}savePane.update(d);avatarPane.update(d);if(d.serverNow)serverOffset=d.serverNow-Date.now();questsPane.update(d);payPane.update({...d,guest});if(d.daily){const known=!!daily;daily=d.daily;if(!known&&collections.length)renderCases();}if(d.guarantee){if(d.guarantee.cost)guarantee[d.guarantee.cost]={opened:d.guarantee.opened,needed:d.guarantee.needed};else guarantee=d.guarantee;}if(d.club!==undefined)club=d.club;if(d.charge){charge=d.charge;renderCharge();}if(d.collected)collected=d.collected;else if(d.fresh&&d.collectionId)collected[d.collectionId]=(collected[d.collectionId]||0)+1;renderRetention();updateStats();renderFavorites();if(activeTab==='collection')renderInventory();if(dialog.open&&spinState==='idle'&&currentCase)armReveal();return true;}
// accountStale goes only with a read that nothing else was started after: an action lost meanwhile keeps the doubt.
async function refreshState(){const seq=asking();try{acceptAccount(await api('state'),seq);if(seq===accountSeq)accountStale=false;}finally{settled();}}
// The nickname is edited in place in the header: click the name, type, Enter. Escape or a click elsewhere cancels.
function renderNick(){$('#nickName').textContent=nick||'Гость';$('#nickButton').disabled=!nick;}
function editNick(on){$('#nickForm').hidden=!on;$('#nickButton').hidden=on;if(on){$('#nickInput').value=nick;$('#nickInput').focus();$('#nickInput').select();}}
$('#nickButton').onclick=()=>editNick(true);$('#nickInput').addEventListener('keydown',e=>{if(e.key==='Escape')editNick(false);});$('#nickInput').addEventListener('blur',()=>editNick(false));
// Saving progress: a quiet entry next to the nickname, shown only when the server offers sign-in. It opens a dialog
// with Google's button; nothing appears over the wall on its own.
let save={clientId:'',linked:false,signedIn:false};
// What the entry says: «Выйти» with a saved account open, «Войти» in a browser that has held one, «Сохранить прогресс»
// to a newcomer. The words are its name for a screen reader at every width (aria-label): on a narrow header only the
// sign is drawn. brief: the word is one of the two short ones, which the header has room for almost everywhere
// (wallfirst.css).
const savePane=savePanel($('#savePanel'),{api,close:()=>$('#saveDialog').close(),state:s=>{save=s;const b=$('#saveButton'),words=s.linked?'Выйти':s.known?'Войти':'Сохранить прогресс';b.hidden=!s.clientId;b.classList.toggle('saved',s.linked);b.classList.toggle('brief',s.linked||s.known);$('#saveLabel').textContent=words;b.setAttribute('aria-label',words);b.title=s.linked?'Прогресс сохранён в аккаунте Google. Здесь можно выйти из него':s.known?'Войти в сохранённый аккаунт через Google':'Сохранить прогресс через Google';},
 changed:async(d,how)=>{if(d)acceptAccount(d);await refreshState().catch(()=>{});sync();if(how==='out')$('#saveDialog').close();toast(how==='out'?'Ты вышел. В этом браузере теперь гостевой прогресс.':d.signedIn?'С возвращением! Это твой сохранённый прогресс.':'Прогресс сохранён. Войди через Google на другом устройстве, чтобы продолжить там.');}});
function openSave(){if(!save.clientId)return;showDialog($('#saveDialog'));savePane.show();}
// Buying coins (pay.js): the «+» by the balance opens the window of the shop; the way back from the payment page opens
// it on the payment waited for. What the shop offers comes with the catalog; what the account allows, with its answers.
const payPane=payPanel($('#payPanel'),{api,told:text=>toast(text),refresh:()=>refreshState().catch(()=>{}),openSave:()=>{$('#payDialog').close();openSave();},closeForCheck:()=>$('#payDialog').close()});
function openPay(inv){const d=$('#payDialog');showDialog(d,typeof inv==='string'?inv:undefined);payPane.show(typeof inv==='string'?inv:null);}
$('#buyButton').onclick=()=>openPay();$('#payClose').onclick=()=>$('#payDialog').close();$('#payDialog').addEventListener('close',()=>payPane.hide());
$('#saveButton').onclick=openSave;$('#saveClose').onclick=()=>$('#saveDialog').close();
// The player's own avatar (avatar.js): the picture in the header, at every width, opens the dialog where it is chosen,
// bought once and changed. The cat until then. myAvatar: the number of the picture this account shows, 0 for the cat.
// A request of the dialog that was lost leaves its buttons off until the account is read (avatar.js): it is asked
// for at once, and comes at once when only the answer was lost; with no connection, with the wall's next good read.
let myAvatar=0;
const avatarPane=avatarPanel($('#avatarPanel'),{send:body=>asked(action('avatar',body)),told:text=>toast(text),failed:e=>{toast(e.message);refused(e);if(e instanceof TypeError)refreshState().catch(()=>{});},guestNote:()=>guestNote(),shown:s=>{myAvatar=s.rev;showAvatar($('#avatarImage'),s.owner,s.rev);}});
function openAvatar(){showDialog($('#avatarDialog'));avatarPane.show();}
$('#avatarButton').onclick=openAvatar;$('#avatarClose').onclick=()=>$('#avatarDialog').close();
// Tasks of the day, the streak of days and achievements (quests.js): a chip in the heading of the sticker strip says
// how many of today's tasks are done and carries a dot while something waits to be taken; it opens the dialog where
// each thing is taken with «Забрать». The view comes with the account's state and with every answer of an action, so
// the chip is right the moment a paste finishes a task.
// A task finished by playing is said in a toast that leads to the dialog. The action that finished it often has its
// own thing to say (how a fight went), and there is one toast: this one waits until that one has been read, and then
// speaks of every task finished meanwhile that still waits to be taken.
// At the turn of the server's day the tasks on the page are yesterday's: the chip and the dialog show none of them,
// and the account is read again: once at the turn itself, whoever notices it first, and again on the page's slow
// tick if that read was lost. Never before the day is over.
let questNews=[],questNewsTimer,questsTurn,questsAsked=0,questsAskedAt=0;
function questSaid(list){questNews=[...questNews.filter(old=>!list.some(t=>t.key===old.key)),...list];clearTimeout(questNewsTimer);questNewsTimer=setTimeout(function say(){if(!questNews.length)return;if($('#toast').classList.contains('show')){questNewsTimer=setTimeout(say,400);return;}const waiting=questNews.filter(old=>quests?.tasks.some(t=>t.key===old.key&&taskDone(t)&&!t.claimed));questNews=[];if(waiting.length)toast(QUEST_WORDS.finished(waiting,QUEST_WORDS),openQuests);},60);}
function renderChip(){const b=$('#questsChip');b.hidden=!quests;if(!quests)return;const stale=questsStale(quests,now()),done=tasksDone(quests),of=quests.tasks.length,waiting=stale?0:quests.waiting;b.classList.toggle('ready',waiting>0);$('#questsChipText').textContent=stale?QUEST_WORDS.chipStale:QUEST_WORDS.chip(done,of);b.title=stale?'':QUEST_WORDS.chipSays(done,of,waiting);b.setAttribute('aria-label',stale?QUEST_WORDS.chipStale:QUEST_WORDS.chipSays(done,of,waiting));}
// The streak's free opening is written on every case it can open, for as long as one waits: a label on the corner of
// the card's picture that the case of the day does not use, and a line on the home slide. A press on it opens that
// case, whose button then says «Открыть бесплатно». The cards and the slide are drawn without it; it is put on and
// taken off here, whenever they are drawn anew and whenever the account's answer changes what waits.
const STREAK_CASE='Бесплатный кейс за серию';
function renderFreeCases(){
 for(const old of document.querySelectorAll('.streak-entry'))old.remove();
 if(!quests?.streak.free)return;
 const label=(c,text)=>{const b=document.createElement('button');b.type='button';b.className='daily-entry streak-entry ready';b.dataset.case=c.id;b.textContent=text;b.title=`${STREAK_CASE}: любой кейс за ${num(quests.streak.cost)} ◎`;return b;};
 for(const meta of document.querySelectorAll('#casesGrid .case-meta')){const c=collections.find(c=>c.id===meta.querySelector('[data-progress]')?.dataset.progress);if(streakFree(quests,c))meta.before(label(c,'За серию · бесплатно'));}
 const slide=$('#featuredCaseSlide'),c=collections.find(c=>c.id===slide.dataset.caseId);if(streakFree(quests,c))slide.querySelector('.case-copy')?.append(label(c,'За серию · бесплатно'));
}
for(const id of ['casesGrid','featuredCaseSlide'])new MutationObserver(renderFreeCases).observe($('#'+id),{childList:true});
const questsPane=questsPanel($('#questsPanel'),{send:body=>asked(action('quests/claim',body)),told:(text,title,d)=>toast(text,d.cases?toFreeCase:undefined),failed:e=>{toast(e.message);refused(e);if(e instanceof TypeError)refreshState().catch(()=>{});},
 shown:q=>{const had=quests?.streak;quests=q;renderChip();if(had?.free!==q?.streak.free||had?.cost!==q?.streak.cost)renderFreeCases();clearTimeout(questsTurn);if(q){const left=q.nextAt-now();questsTurn=setTimeout(questsTick,left>0?Math.min(2**31-1,left+500):30000);}},
 finished:questSaid,now:()=>now(),refresh:()=>questsTurned(),toCases:()=>toFreeCase(),toSignIn:()=>{$('#questsDialog').close();openSave();},guestNote:()=>guestNote()});
function toFreeCase(){$('#questsDialog').close();setTab('cases');}
function questsTurned(){if(!quests||!questsStale(quests,now())||questsAsked===quests.nextAt&&performance.now()-questsAskedAt<25000)return;questsAsked=quests.nextAt;questsAskedAt=performance.now();refreshState().catch(()=>{});}
function questsTick(){if(document.hidden)return;renderChip();questsPane.tick();questsTurned();}
setInterval(questsTick,30000);
// The dialog stands alone: opened from a toast inside another dialog, it takes that one's place. Not while the reel runs.
function openQuests(){if(spinState==='spinning')return;questNews=[];for(const d of document.querySelectorAll('dialog[open]'))if(d.id!=='questsDialog')d.close();showDialog($('#questsDialog'));questsPane.show();}
$('#questsChip').onclick=openQuests;$('#questsClose').onclick=()=>$('#questsDialog').close();
$('#nickForm').addEventListener('submit',async e=>{e.preventDefault();const next=cleanNick($('#nickInput').value);if(!next)return toast(NICK_RULE);if(next===nick)return editNick(false);try{await asked(api('nick',{nick:next}));editNick(false);toast(`Теперь тебя зовут ${next}`);}catch(error){toast(error.message);}});
function updateStats(){const total=Object.values(inventory).reduce((sum,n)=>sum+n,0);$('#balanceValue').textContent=num(balance);$('#collectionTotal').textContent=num(total);$('#collectionTotal').nextSibling.textContent=' '+plural(total,['экземпляр','экземпляра','экземпляров']);renderCaseWallet();}
function eventLog(message){const list=$('#eventLog');if(!list)return;if(list.dataset.empty!=='false'){list.replaceChildren();list.dataset.empty='false';}const item=document.createElement('li');item.textContent=message;list.prepend(item);while(list.children.length>4)list.lastChild.remove();}
// showTab() puts a tab on screen. setTab() is the player's move to it, by a press on a tab or by anything else that takes
// the player there («Наклеить», a search, «Состав коллекции»): the browser's history gets a step, see mark() below.
// The wall on the whole screen is left when another tab comes (Back can bring one): the browser would go on showing
// the hidden wall, a blank screen.
// fill: false only when the page starts on a tab its address names. The lists are drawn by start(), from the first
// answers; drawn before them they would say «Здесь пока пусто» to a player who has stickers.
function showTab(name,fill=true){activeTab=name;if(name!=='wall'&&wholeScreen())try{document.exitFullscreen().catch(()=>{});}catch{}document.body.dataset.view=name;document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id==='view-'+name));document.querySelectorAll('.nav-link').forEach(b=>b.classList.toggle('active',b.dataset.tab===name));if(fill){if(name==='collection')renderInventory();if(name==='cases')renderCases();if(name==='catalog')loadCatalog();}if(name==='wall'){resize();queueWall();}else dropGesture();window.scrollTo({top:0,behavior:'instant'});featuredAutoplay.refresh();if(name!=='wall')unpin();}
function setTab(name){showTab(name);mark();}
document.addEventListener('click',e=>{const tab=e.target.closest('[data-tab]');if(tab){if(tab.matches('.nav-link[data-tab="catalog"]')&&$('#catalogCollection').value)wholeCatalog();else setTab(tab.dataset.tab);}const arm=e.target.closest('[data-arm]');if(arm)armSticker(arm.dataset.arm,e.detail?{x:e.clientX,y:e.clientY}:null);const open=e.target.closest('[data-case]');if(open)openCase(open.dataset.case);if(e.target.closest('[data-daily]'))pressDaily();const browse=e.target.closest('[data-browse]');if(browse)browseCollection(browse.dataset.browse);const report=e.target.closest('[data-report]');if(report)openReport(report.dataset.report);});
function openReport(id){reportStickerId=id;$('#reportName').textContent=stickers.get(id)?.name||'Стикер';showDialog($('#reportDialog'),id);}
$('#reportForm').onsubmit=async e=>{e.preventDefault();const button=$('#reportSubmit');button.disabled=true;try{await api('report',{stickerId:reportStickerId,reason:$('#reportReason').value});$('#reportDialog').close();toast('Спасибо! Жалоба добавлена в очередь проверки.');}catch(error){toast(error.message);}finally{button.disabled=false;}};
$('#reportClose').onclick=()=>$('#reportDialog').close();
// What is typed into a search box, as it is searched for: no spaces around it, one space between words (a phone keyboard
// leaves one after the last word), and no longer than the server reads. The boxes take as many characters themselves.
const SEARCH_MAX=100,query=el=>el.value.trim().replace(/\s+/g,' ').slice(0,SEARCH_MAX).trim();
$('#headerSearchForm').onsubmit=e=>{e.preventDefault();$('#catalogSearch').value=query($('#headerSearch'));$('#catalogCollection').value='';$('#catalogRarity').value='';catalogPage=0;setTab('catalog');};
// A picture that did not load is asked for again, by a new Image: 4 seconds after the first failure, 15 after the
// second, then once a minute and once in two, for as long as a sticker with it is on a tile in view. Its square on
// the wall stays blank meanwhile, and the sign over the wall says why (pictureWatch).
// Pictures are fetched PICTURES_AT_ONCE at a time, the ones nearest the middle of the view first (the sticker in hand
// before any): a crowded wall seen from a middle distance shows thousands of different stickers, and asked for all
// at once they came in no order at all, and went on coming for a place the wall had been dragged away from. One
// that waits its turn is an Image without an address (waiting); it loses its turn when no tile in view shows its
// sticker any more (inView, gathered by ensureTiles). PICTURES_KEPT pictures are kept, the ones drawn longest ago
// going first and never one a tile in view shows: the browser's own cache gives a dropped one back without the network.
// 96 at a time, about as many as a browser itself runs at once on one connection, and not the 12 first planned:
// measured on a first view of 594 different stickers with every picture taking 150 ms to come, twelve at a time
// filled the view in 7.6 s, 24 in 3.9 s, 48 in 2.2 s, 96 in 1.0 s; asked for all at once, as before this queue, they
// took a third of a second.
const PICTURE_RETRY=[4000,15000,60000,120000],PICTURE_SLOW=3000,PICTURES_AT_ONCE=96,PICTURES_KEPT=SMALL?600:1500,pictureQueue=[];
let picturesOut=0,inView=new Set();
function image(s,at){
 if(!s)return null;let im=images.get(s.id);
 if(!im||im.failed&&performance.now()>=im.retryAt){const tries=im?.tries||0;im=new Image();im.decoding='async';im.tries=tries;im.sticker=s;im.waiting=true;pictureQueue.push(im);}
 // Drawn just now: the last to be dropped. away: how far from the middle of the view the nearest sticker with it is.
 images.delete(s.id);images.set(s.id,im);
 if(at&&im.waiting){const d=(at.x-camera.x)**2+(at.y-camera.y)**2;if(!(im.away<=d))im.away=d;}
 return im;
}
function pumpPictures(){
 if(images.size>PICTURES_KEPT)for(const [id,im] of images){if(images.size<=PICTURES_KEPT)break;if(!im.waiting&&(im.complete||im.failed)&&!inView.has(id)&&id!==armed)images.delete(id);}
 const rank=im=>im.sticker.id===armed?-1:im.away??Infinity;
 while(picturesOut<PICTURES_AT_ONCE&&pictureQueue.length){
  let best=-1;
  for(let i=pictureQueue.length-1;i>=0;i--){
   const im=pictureQueue[i],id=im.sticker.id;
   if(id!==armed&&!inView.has(id)){pictureQueue.splice(i,1);if(images.get(id)===im)images.delete(id);if(best>i)best--;continue;}
   if(best<0||rank(im)<=rank(pictureQueue[best]))best=i;
  }
  if(best<0)break;
  // since: when its download started. The sign over the wall counts a picture slow from then, not from its place in the queue.
  const im=pictureQueue.splice(best,1)[0],done=()=>{picturesOut--;imageArrived();pumpPictures();drawSoon();};
  im.waiting=false;im.since=performance.now();picturesOut++;
  im.onload=done;im.onerror=()=>{im.failed=true;im.tries++;im.retryAt=performance.now()+PICTURE_RETRY[Math.min(im.tries-1,PICTURE_RETRY.length-1)];done();};
  im.src=im.sticker.url;
 }
}
// Once a second, while the wall is looked at: the pictures of the stickers on the tiles in view that failed and whose
// pause is over are asked for again, and a sign over the wall says so while any is missing or slow to come, so that
// blank squares do not look like a broken game. The sign goes when the pictures are there.
function pictureWatch(){const t=performance.now();let failed=0,slow=0;for(const id of inView){const im=images.get(id);if(!im)continue;if(im.waiting){if(im.tries)failed++;}else if(im.failed){failed++;if(t>=im.retryAt)image(stickers.get(id));}else if(!im.complete){if(im.tries)failed++;else if(t-im.since>PICTURE_SLOW)slow++;}}pumpPictures();const sign=$('#picturesState');sign.hidden=!failed&&!slow;if(failed||slow)sign.textContent=failed?'Не все картинки загрузились. Пробую ещё раз…':'Картинки стикеров загружаются…';}
window.addEventListener('online',()=>{for(const im of images.values())if(im.failed)im.retryAt=0;});
function drawSoon(){if(!renderFrame)renderFrame=requestAnimationFrame(()=>{renderFrame=null;draw();});}
// Setting the size of a canvas wipes it, and the browser paints once before the next animation frame: so the wall is
// drawn again here, at once, not a frame later. A new pixel ratio means new tiles; what the old ones show is kept first.
function resize(){const r=canvas.getBoundingClientRect();if(!r.width)return;const dpr=Math.min(2,window.devicePixelRatio||1);if(dpr!==bakedDpr){keepPicture();bakedDpr=dpr;resetTiles();}viewWidth=r.width;viewHeight=r.height;canvas.width=Math.round(viewWidth*dpr);canvas.height=Math.round(viewHeight*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';setMode();draw();}
new ResizeObserver(()=>{resize();queueWall();}).observe($('#wallViewport'));
const screen=p=>({x:(p.x-camera.x)*camera.zoom+viewWidth/2,y:(p.y-camera.y)*camera.zoom+viewHeight/2});
const world=(x,y)=>({x:(x-viewWidth/2)/camera.zoom+camera.x,y:(y-viewHeight/2)/camera.zoom+camera.y});
function localPoint(e){const r=canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
function clampCamera(){camera.x=Math.max(0,Math.min(WORLD_SIZE,camera.x));camera.y=Math.max(0,Math.min(WORLD_SIZE,camera.y));}
function drawImage(p,alpha=1){const s=stickers.get(p.stickerId),im=image(s),pos=screen(p),size=p.size*camera.zoom;if(pos.x+size<0||pos.y+size<0||pos.x-size>viewWidth||pos.y-size>viewHeight)return;ctx.save();ctx.translate(pos.x,pos.y);ctx.rotate((p.rotation||0)*Math.PI/180);ctx.globalAlpha=alpha;if(im?.complete&&im.naturalWidth){ctx.drawImage(im,...stickerImageRect(s,im.naturalWidth,im.naturalHeight,size));}else{ctx.fillStyle='#f4efff';ctx.fillRect(-size/2,-size/2,size,size);ctx.fillStyle='#836a9f';ctx.font='11px system-ui';ctx.textAlign='center';ctx.fillText(im?.failed?'Изображение недоступно':'…',0,4,size-5);}ctx.restore();}
// The colours of the sticker in hand: see inked (draw).
const GHOST={fine:'#45b585',refused:'#bd74f4',lost:'#e5484d'};
// The sticker in hand over a place where it would burn: drawn like any sticker in hand, in red dashes, with a small
// flame on its top right corner (the owner's word: a cross, even a faint one, read as «cannot be pasted», and it can;
// a flame says «it will burn»). The flame is a third of the sticker as drawn, never under 16px nor over 30px, so it reads
// far out and does not cover the picture near; red with a yellow heart, in a thin white edge for any picture and the
// white wall. It is a drawn path: no text is drawn with the sticker in hand.
const FLAME=[[.5,0],[.58,.22,.88,.36,.88,.66],[.88,.87,.71,1,.5,1],[.29,1,.12,.87,.12,.66],[.12,.5,.22,.4,.3,.3],[.3,.42,.36,.5,.42,.52],[.4,.34,.44,.16,.5,0]],FLAME_HEART=[[.5,.48],[.55,.62,.68,.7,.68,.82],[.68,.93,.6,.98,.5,.98],[.4,.98,.32,.93,.32,.82],[.32,.7,.45,.62,.5,.48]];
function flamePath(shape,x,y,w,h){ctx.beginPath();const at=(u,v)=>[x+u*w,y+v*h];ctx.moveTo(...at(...shape[0]));for(const [a,b,c,d,e,f] of shape.slice(1))ctx.bezierCurveTo(...at(a,b),...at(c,d),...at(e,f));ctx.closePath();}
function drawLost(p,color){
 drawImage(p,.65);ctx.save();ctx.setLineDash([5,4]);footprint(p,color,true);ctx.setLineDash([]);
 const q=corners(p).map(([x,y])=>screen({x,y})),side=Math.min(Math.hypot(q[1].x-q[0].x,q[1].y-q[0].y),Math.hypot(q[2].x-q[1].x,q[2].y-q[1].y)),h=Math.max(16,Math.min(30,side/3)),w=h*.8,x=q[1].x-w*.7,y=q[1].y-h*.35;
 flamePath(FLAME,x,y,w,h);ctx.lineJoin='round';ctx.strokeStyle='#fff';ctx.lineWidth=2.5;ctx.stroke();ctx.fillStyle='#ea4a2a';ctx.fill();
 flamePath(FLAME_HEART,x,y,w,h);ctx.fillStyle='#ffc23d';ctx.fill();
 ctx.restore();
}
function footprint(p,color,fill=false){ctx.beginPath();corners(p).forEach(([x,y],i)=>{const q=screen({x,y});i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y);});ctx.closePath();ctx.strokeStyle=color;ctx.lineWidth=1.5;if(fill){ctx.fillStyle=color+'18';ctx.fill();}ctx.stroke();}
// The wall is baked into tiles: each tile is painted once into its own canvas and then only blitted.
// A frame costs a handful of drawImage calls however many stickers sit under the cursor; a tile is
// repainted only when the stickers on it change. Painting is spread over frames so a dense tile
// never freezes the page, and the previous picture of the tile stays up until the new one is done.
// Tiles are sharp at one zoom only, so a new zoom means new tiles, and until they are painted the wall is never bare.
// kept: what the old tiles showed, frozen into one canvas the size of the screen and stretched to where that piece of
// wall is now. memo: a small picture of the whole wall that every finished tile is stamped into, so a place seen before
// comes back soft at once (and, when the server draws an overview of the wall, its pictures: see memoTile). UNSEEN:
// the quiet colour of a place nobody has loaded yet, not the white of an empty wall.
const TILE=512,TILE_CAP=28,BAKE_MS=9,MEMO=2048,UNSEEN='#f4f6f9',tiles=new Map(),bakeQueue=[];
let bakedZoom=1,bakedDpr=1,zoomTimer,kept=null,keptCanvas=null,memo=null,loadedRect=null,placementsVersion=0,imagesEpoch=0,imagesTimer,ensureStamp='';
// The wall is read in one of three ways (wallMode), and the tiles are painted from what that way gives.
//  near: real stickers, by squares (wall-data.js): the window takes few enough squares and a sticker is large enough;
//  far:  the pictures the server draws of the wall seen from far away, while it offers them (wall.overview);
//  old:  /api/wall, the read of before: far out while the server offers no pictures, and at every zoom while it has
//        no squares at all (an older server in the middle of a deploy: wall.legacy). Brought near out of such a far
//        view, the tiles stay on it until the squares have come (setMode).
// memoStamp: raised whenever the small picture of the whole wall changes. whites: the parts of it the overview's list
// says are empty, already painted white. nearSeen: the piece of wall a near view last had whole, and its squares.
let wallMode='near',memoStamp=0,hereKey='',hereRect=null,nearSeen=null;const whites=new Set();
// Pictures come PICTURES_AT_ONCE at a time, for seconds on end on a crowded wall: the tiles that wait for them are
// painted again every quarter of a second while they come, not once after the last of them.
function imageArrived(){if(imagesTimer)return;imagesTimer=setTimeout(()=>{imagesTimer=0;imagesEpoch++;drawSoon();},250);}
function visibleTiles(){const span=TILE/bakedZoom,a=world(0,0),b=world(viewWidth,viewHeight);return {span,x0:Math.floor(a.x/span),y0:Math.floor(a.y/span),x1:Math.floor(b.x/span),y1:Math.floor(b.y/span)};}
function resetTiles(){tiles.clear();sprites.clear();bakeQueue.length=0;ensureStamp='';}
function paintTileBackground(t,wx,wy,span){
 t.fillStyle='#fff';t.fillRect(wx,wy,span,span);
 const step=bakedZoom>.35?128:1024;t.strokeStyle='#e8edf2';t.lineWidth=.5/bakedZoom;t.beginPath();
 for(let x=Math.ceil(wx/step)*step;x<wx+span;x+=step){t.moveTo(x,wy);t.lineTo(x,wy+span);}
 for(let y=Math.ceil(wy/step)*step;y<wy+span;y+=step){t.moveTo(wx,y);t.lineTo(wx+span,y);}
 t.stroke();
 t.fillStyle='#e8ecf1';
 if(wx<0)t.fillRect(wx,wy,-wx,span);if(wy<0)t.fillRect(wx,wy,span,-wy);
 if(wx+span>WORLD_SIZE)t.fillRect(WORLD_SIZE,wy,wx+span-WORLD_SIZE,span);if(wy+span>WORLD_SIZE)t.fillRect(wx,WORLD_SIZE,span,wy+span-WORLD_SIZE);
}
// Shrinking a large source with smoothing is the expensive part of a draw, so it is done once per
// sticker and zoom: the result is a sprite already at screen size, and tiles are painted from sprites 1:1.
const sprites=new Map();
function sprite(s,im,size){
 const k=bakedDpr*bakedZoom,[sx,sy,sw,sh,dx,dy,dw,dh]=stickerImageRect(s,im.naturalWidth,im.naturalHeight,size);
 const width=Math.max(1,Math.round(dw*k)),height=Math.max(1,Math.round(dh*k));
 if(width>=sw&&height>=sh)return null;
 const key=s.id+':'+size;
 let canvas=sprites.get(key);
 if(!canvas){canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const c=canvas.getContext('2d');c.imageSmoothingQuality='high';c.drawImage(im,sx,sy,sw,sh,0,0,width,height);sprites.set(key,canvas);}
 return {canvas,dx,dy,dw,dh};
}
function paintSticker(t,p){
 const s=stickers.get(p.stickerId),im=image(s,p);
 t.save();t.translate(p.x,p.y);t.rotate((p.rotation||0)*Math.PI/180);
 let loaded=true;
 if(im?.complete&&im.naturalWidth){const ready=sprite(s,im,p.size);if(ready)t.drawImage(ready.canvas,ready.dx,ready.dy,ready.dw,ready.dh);else t.drawImage(im,...stickerImageRect(s,im.naturalWidth,im.naturalHeight,p.size));}
 else{loaded=false;t.fillStyle='#f4efff';t.fillRect(-p.size/2,-p.size/2,p.size,p.size);}
 t.restore();
 return loaded;
}
const modeAt=zoom=>wall.legacy?'old':nearView(zoom,viewWidth,viewHeight)?'near':wall.overview?'far':'old',farNow=()=>!nearView(camera.zoom,viewWidth,viewHeight);
// The way follows the zoom the tiles are baked at, so a change of it is a rebuild of the tiles like any zoom: what
// the old tiles show is kept on screen until the new ones are painted. Called wherever the zoom, the window or what
// the server offers may have changed.
function setMode(){
 const mode=modeAt(bakedZoom);if(mode===wallMode)return;
 // Brought near out of a far view that was read the old way, the stickers of the place are all here already: the
 // tiles go on being painted from them, sharp at once as they always were, until the squares of the view have come.
 if(wallMode==='old'&&mode==='near'&&covered(loadedRect)&&!squaresInView())return;
 // From near to old the stickers the squares hold are shown at once where the near view had them whole (if those
 // squares are all still here), as after any zoom out; the old read replaces them when it comes. Far out, on the
 // server's pictures, nothing lies under the pointer: the list is empty.
 const seed=wallMode==='near'&&mode==='old'&&nearSeen&&cellsHere(nearSeen[1],REGION_SIZE)?nearSeen[0]:null;
 keepPicture();wallMode=mode;resetTiles();loadedRect=seed;placements=mode==='near'||seed?wall.placements:[];placementsVersion++;hover=null;showTarget();
}
// What a tile is painted from is cut into cells: the squares when near (a sticker reaches REACH beyond its own), the
// overview's pictures when far. A cell is here when it can be painted from: a square the page holds, or knows to be
// empty; a picture that has come, or a part of the wall the list says is empty. Far out with more pictures in view
// than are kept (soft) the tiles are painted from the page's own small copy of the wall, memo, and a picture is here
// once it has been stamped into that.
const grid=()=>wallMode==='far'?[OV_WORLD,0]:[REGION_SIZE,REACH],squaresInView=()=>{const a=world(0,0),b=world(viewWidth,viewHeight);return cellsHere(cellsOver(a.x,a.y,b.x,b.y),REGION_SIZE);};
function farView(){const a=world(0,0),b=world(viewWidth,viewHeight),ids=cellIds(cellsOver(a.x,a.y,b.x,b.y,OV_WORLD,0),OV_WORLD,camera.x,camera.y);return {ids,soft:ids.length>PICTURES};}
function cellsHere(c,size){
 const span=WORLD_SIZE/size,far=wallMode==='far',soft=far&&farView().soft;
 for(let r=c.r0;r<=c.r1;r++)for(let col=c.c0;col<=c.c1;col++){const id=r*span+col;if(far?wall.tile(id)&&!(soft?wall.seen(id):wall.pic(id)):!wall.has(id))return false;}
 return true;
}
// The piece of wall around the view that is all here: the cells the view touches, when every one of them is here,
// less the strip along their outer edge that a sticker of a cell beyond could still reach into. Nothing while any
// of them is missing.
function here(){
 const [size,grow]=grid(),a=world(0,0),b=world(viewWidth,viewHeight),c=cellsOver(a.x,a.y,b.x,b.y,size,grow),last=WORLD_SIZE/size-1,key=[wallMode,c.c0,c.r0,c.c1,c.r1,wall.version].join();
 if(key===hereKey)return hereRect;
 hereKey=key;
 hereRect=cellsHere(c,size)?{x0:c.c0?c.c0*size+grow:0,y0:c.r0?c.r0*size+grow:0,x1:c.c1<last?(c.c1+1)*size-grow:WORLD_SIZE,y1:c.r1<last?(c.r1+1)*size-grow:WORLD_SIZE,serial:key}:null;
 if(hereRect&&wallMode==='near')nearSeen=[hereRect,c];
 return hereRect;
}
// The piece of a tile that can be painted now, in the tile's own pixels: [x0,y0,x1,y1], or null when there is none.
// Near and far it is the whole tile when every cell the tile is painted from is here, wherever the view is; failing
// that, and for the old read always, the piece of it inside what is here around the view (the old read is a rectangle
// of wall, whatever zoom it was asked at). A hundredth of a pixel is forgiven at the edges: tile edges do not survive
// float rounding at odd zooms. Where what is here reaches the edge of the world, nothing lies beyond it to wait for.
function loadedPart(wx,wy){
 const k=bakedDpr*bakedZoom,S=Math.round(TILE*bakedDpr),span=TILE/bakedZoom;
 if(wallMode!=='old'){const [size,grow]=grid(),x0=Math.max(0,wx),y0=Math.max(0,wy),x1=Math.min(WORLD_SIZE,wx+span),y1=Math.min(WORLD_SIZE,wy+span);if(x1<=x0||y1<=y0||cellsHere(cellsOver(x0+.001,y0+.001,x1-.001,y1-.001,size,grow),size))return [0,0,S,S];}
 const r=wallMode==='old'?loadedRect:here();if(!r)return null;
 const x0=r.x0<=0?0:Math.max(0,Math.ceil((r.x0-wx)*k-.01)),y0=r.y0<=0?0:Math.max(0,Math.ceil((r.y0-wy)*k-.01));
 const x1=r.x1>=WORLD_SIZE?S:Math.min(S,Math.floor((r.x1-wx)*k+.01)),y1=r.y1>=WORLD_SIZE?S:Math.min(S,Math.floor((r.y1-wy)*k+.01));
 return x1>x0&&y1>y0?[x0,y0,x1,y1]:null;
}
// Whether everything in view is here: then a new zoom needs nothing of the server, the stickers are already here.
const covered=r=>{const a=world(0,0),b=world(viewWidth,viewHeight);return !!r&&(r.x0<=0||r.x0<=a.x)&&(r.y0<=0||r.y0<=a.y)&&(r.x1>=WORLD_SIZE||r.x1>=b.x)&&(r.y1>=WORLD_SIZE||r.y1>=b.y);};
function viewLoaded(){return wallMode==='old'?covered(loadedRect):!!here();}
// memo: the whole wall at MEMO pixels a side. A finished tile is stamped into it, and that is all that is left of a
// place once its tiles are gone. With an overview it is the server's picture of the wall as well: every picture that
// comes is stamped at half its size, on white (the picture is see-through where the wall is bare), and the parts
// the list says are empty are white at once. So the quiet colour of a place not seen is left only for a picture that
// has not come yet, and for a wall without an overview.
function memoPen(){if(!memo){const c=document.createElement('canvas');c.width=c.height=MEMO;memo=c.getContext('2d');memo.imageSmoothingQuality='medium';}return memo;}
function memoTile(tile,wx,wy,span,part){
 // On whole memo pixels: stamps side by side then leave no half-covered seam between them. A tile that shows only
 // its complete piece (near, a tile at the edge of the view often does, for good) is stamped by that piece, on the
 // memo pixels the piece fills whole.
 const q=MEMO/WORLD_SIZE,m=memoPen();
 if(part){const k=tile.width/span,x0=Math.ceil((wx+part[0]/k)*q),y0=Math.ceil((wy+part[1]/k)*q),x1=Math.floor((wx+part[2]/k)*q),y1=Math.floor((wy+part[3]/k)*q);if(x1>x0&&y1>y0)m.drawImage(tile,(x0/q-wx)*k,(y0/q-wy)*k,(x1-x0)/q*k,(y1-y0)/q*k,x0,y0,x1-x0,y1-y0);}
 else{const x=Math.floor(wx*q),y=Math.floor(wy*q);m.drawImage(tile,x,y,Math.ceil((wx+span)*q)-x,Math.ceil((wy+span)*q)-y);}
 memoStamp++;
}
function stampPicture(id,pic){const n=MEMO/OV_SPAN,x=id%OV_SPAN*n,y=Math.floor(id/OV_SPAN)*n,m=memoPen();m.fillStyle='#fff';m.fillRect(x,y,n,n);m.drawImage(pic,x,y,n,n);memoStamp++;drawSoon();}
function stampEmpties(){if(!wall.overview)return;const n=MEMO/OV_SPAN;for(let id=0;id<OV_SPAN*OV_SPAN;id++){if(wall.tile(id)){whites.delete(id);continue;}if(whites.has(id))continue;whites.add(id);const m=memoPen();m.fillStyle='#fff';m.fillRect(id%OV_SPAN*n,Math.floor(id/OV_SPAN)*n,n,n);memoStamp++;}}
// A sticker this page pasted that the server's picture of its place may not show yet: a picture under it was last
// checked at a count of the wall below the sticker's layer, or is not listed at all. Far out it is painted over the
// pictures, for the few minutes the page remembers its own pastes.
const unpictured=p=>{const c=cellsOver(p.x-p.size/2,p.y-p.size/2,p.x+p.size/2,p.y+p.size/2,OV_WORLD,0);for(let r=c.r0;r<=c.r1;r++)for(let col=c.c0;col<=c.c1;col++){const t=wall.tile(r*OV_SPAN+col);if(!t||t.w<p.layer)return true;}return false;};
// What a far tile is painted from: the pictures under it and their versions, or (soft) the small copy of the wall.
function farGround(wx,wy,span){
 const c=cellsOver(Math.max(0,wx)+.001,Math.max(0,wy)+.001,Math.min(WORLD_SIZE,wx+span)-.001,Math.min(WORLD_SIZE,wy+span)-.001,OV_WORLD,0),soft=farView().soft,pics=[];let sig=soft?'m':'p';
 for(let r=c.r0;r<=c.r1;r++)for(let col=c.c0;col<=c.c1;col++){const id=r*OV_SPAN+col;if(!wall.tile(id))continue;const have=soft?null:wall.pic(id);sig+=','+id+':'+(soft?wall.seen(id):have?.key);if(have)pics.push([have.pic,col*OV_WORLD,r*OV_WORLD]);}
 return {soft,pics,sig};
}
// The far view of a tile, laid on its white and its grid. Each picture is set on whole pixels of the tile, the same
// ones the picture beside it ends on, so no seam shows between two of them. soft: the small copy of the wall
// instead, darker over lighter, so that the grid stays under it.
function paintGround(job){
 const t=job.t,k=bakedDpr*bakedZoom,x0=Math.max(0,job.wx),y0=Math.max(0,job.wy),x1=Math.min(WORLD_SIZE,job.wx+job.span),y1=Math.min(WORLD_SIZE,job.wy+job.span),q=MEMO/WORLD_SIZE;
 t.save();t.setTransform(1,0,0,1,0,0);t.imageSmoothingQuality='high';
 if(!job.ground.soft)for(const [pic,x,y] of job.ground.pics){const px=Math.round((x-job.wx)*k),py=Math.round((y-job.wy)*k);t.drawImage(pic,px,py,Math.round((x+OV_WORLD-job.wx)*k)-px,Math.round((y+OV_WORLD-job.wy)*k)-py);}
 else if(memo&&x1>x0&&y1>y0){t.globalCompositeOperation='multiply';t.drawImage(memo.canvas,x0*q,y0*q,(x1-x0)*q,(y1-y0)*q,(x0-job.wx)*k,(y0-job.wy)*k,(x1-x0)*k,(y1-y0)*k);}
 t.restore();
}
function ensureTiles(){
 if(camera.zoom!==bakedZoom)return;
 const v=visibleTiles(),far=wallMode==='far',stamp=[placementsVersion,imagesEpoch,bakedZoom,v.x0,v.y0,v.x1,v.y1,(wallMode==='old'?loadedRect:here())?.serial,wallLoading>0,wallMode].join();
 if(stamp===ensureStamp)return;
 ensureStamp=stamp;
 const S=Math.round(TILE*bakedDpr),x0=v.x0*v.span,y0=v.y0*v.span,x1=(v.x1+1)*v.span,y1=(v.y1+1)*v.span;
 // The stickers the tiles in view are painted from: the wall's, near and by the old read; far out only this page's
 // own pastes that the server's pictures do not show yet. inView: their kinds, for the queue of pictures.
 const from=(far?wall.recent.filter(unpictured):placements).filter(p=>p.x+p.size>x0&&p.x-p.size<x1&&p.y+p.size>y0&&p.y-p.size<y1);
 inView=new Set(from.map(p=>p.stickerId));
 for(let ty=v.y0;ty<=v.y1;ty++)for(let tx=v.x0;tx<=v.x1;tx++){
  const wx=tx*v.span,wy=ty*v.span,key=tx+':'+ty;
  // Only bake where what is here is complete. A tile that hangs outside it is painted from the stickers already
  // here and shows only its complete piece (part); the rest of it waits for the server. While an answer is on its
  // way such a tile is not started: the answer would only have it painted a second time.
  const got=loadedPart(wx,wy);if(!got)continue;
  const part=got[2]-got[0]<S||got[3]-got[1]<S?got:null,tile=tiles.get(key),old=tile&&(tile.part||[0,0,S,S]);
  if(part&&!tile&&wallLoading)continue;
  // A tile is never traded for one that shows less of the wall.
  if(old&&part&&old[0]<=part[0]&&old[1]<=part[1]&&old[2]>=part[2]&&old[3]>=part[3]&&old.some((n,i)=>n!==part[i]))continue;
  const list=from.filter(p=>p.x+p.size>wx&&p.x-p.size<wx+v.span&&p.y+p.size>wy&&p.y-p.size<wy+v.span),ground=far?farGround(wx,wy,v.span):null;
  // What a tile shows is named by its stickers and, far out, by the versions of the pictures under them.
  const sig=(ground?ground.sig+'|':'')+list.length+':'+list.reduce((sum,p)=>sum+p.layer,0);
  if(tile&&tile.sig===sig&&(!tile.pending||tile.epoch===imagesEpoch)){if(tile.part&&!part&&!far)memoTile(tile.canvas,wx,wy,v.span);tile.part=part;continue;}
  const queued=bakeQueue.findIndex(job=>job.key===key);
  if(queued>=0){if(bakeQueue[queued].sig===sig&&bakeQueue[queued].epoch===imagesEpoch){bakeQueue[queued].part=part;continue;}bakeQueue.splice(queued,1);}
  bakeQueue.push({key,wx,wy,span:v.span,list,sig,part,ground,epoch:imagesEpoch,i:-1,pending:false,canvas:null,t:null});
 }
 if(tiles.size>TILE_CAP)for(const key of tiles.keys()){const [tx,ty]=key.split(':').map(Number);if(tx<v.x0||tx>v.x1||ty<v.y0||ty>v.y1)tiles.delete(key);if(tiles.size<=TILE_CAP)break;}
}
function bakeTiles(){
 const deadline=performance.now()+BAKE_MS;
 while(bakeQueue.length){
  const job=bakeQueue[0];
  if(job.i<0){
   job.canvas=document.createElement('canvas');job.canvas.width=job.canvas.height=Math.round(TILE*bakedDpr);
   job.t=job.canvas.getContext('2d');const k=bakedDpr*bakedZoom;job.t.setTransform(k,0,0,k,-job.wx*k,-job.wy*k);
   job.t.imageSmoothingEnabled=true;job.t.imageSmoothingQuality='low';
   paintTileBackground(job.t,job.wx,job.wy,job.span);if(job.ground)paintGround(job);job.i=0;
  }
  while(job.i<job.list.length){if(!paintSticker(job.t,job.list[job.i++]))job.pending=true;if(performance.now()>deadline)break;}
  if(job.i<job.list.length)break;
  tiles.set(job.key,{canvas:job.canvas,sig:job.sig,pending:job.pending,epoch:job.epoch,part:job.part});
  if(!job.ground)memoTile(job.canvas,job.wx,job.wy,job.span,job.part);
  bakeQueue.shift();
  if(performance.now()>deadline)break;
 }
 if(bakeQueue.length)drawSoon();
}
// Paints the whole wall, background included. bare: only the kept picture and the tiles, on whatever is in the
// canvas (keepPicture asks for that).
function drawTiles(bare){
 const v=visibleTiles(),side=v.span*camera.zoom,snap=camera.zoom===bakedZoom,S=Math.round(TILE*bakedDpr),k=bakedDpr*bakedZoom,a=world(0,0),b=world(viewWidth,viewHeight),shown=[];
 // sharp: every tile in view is here, at its own zoom, and shows all of its piece that is in view. Then the tiles
 // are the whole picture, as at rest: nothing is drawn under them and the kept picture has done its work.
 let sharp=snap;
 for(let ty=v.y0;ty<=v.y1;ty++)for(let tx=v.x0;tx<=v.x1;tx++){
  const tile=tiles.get(tx+':'+ty),wx=tx*v.span,wy=ty*v.span,p=tile?.part;if(!tile){sharp=false;continue;}
  if(p&&(p[0]>Math.max(0,(a.x-wx)*k)+.5||p[1]>Math.max(0,(a.y-wy)*k)+.5||p[2]<Math.min(S,(b.x-wx)*k)-.5||p[3]<Math.min(S,(b.y-wy)*k)-.5))sharp=false;
  shown.push(tile,wx,wy);
 }
 ctx.imageSmoothingQuality='low';
 if(sharp){
  if(kept){kept=null;keptCanvas.width=keptCanvas.height=0;}
  if(!bare){ctx.fillStyle='#fff';ctx.fillRect(0,0,viewWidth,viewHeight);}
 }else{
  // Under the tiles, while they are not the whole picture yet. First what needs no read: the colour beyond the edge of
  // the world, and UNSEEN inside it. Then the remembered wall, soft, and over it the kept picture.
  const x0=Math.max(0,a.x),y0=Math.max(0,a.y),x1=Math.min(WORLD_SIZE,b.x),y1=Math.min(WORLD_SIZE,b.y),q=MEMO/WORLD_SIZE,at=screen({x:x0,y:y0}),w=(x1-x0)*camera.zoom,h=(y1-y0)*camera.zoom;
  if(!bare){ctx.fillStyle='#e8ecf1';ctx.fillRect(0,0,viewWidth,viewHeight);ctx.fillStyle=UNSEEN;ctx.fillRect(at.x,at.y,w,h);if(memo&&w>0&&h>0)ctx.drawImage(memo.canvas,x0*q,y0*q,(x1-x0)*q,(y1-y0)*q,at.x,at.y,w,h);}
  if(kept){const at=screen(kept),f=camera.zoom/kept.zoom;ctx.drawImage(keptCanvas,at.x,at.y,kept.w*f,kept.h*f);}
 }
 ctx.imageSmoothingEnabled=!snap;
 for(let i=0;i<shown.length;i+=3){
  const tile=shown[i],p=tile.part,at=screen({x:shown[i+1],y:shown[i+2]}),f=(snap?TILE:side)/S,pad=snap?0:.5;
  if(snap){at.x=Math.round(at.x*bakedDpr)/bakedDpr;at.y=Math.round(at.y*bakedDpr)/bakedDpr;}
  if(p)ctx.drawImage(tile.canvas,p[0],p[1],p[2]-p[0],p[3]-p[1],at.x+p[0]*f,at.y+p[1]*f,(p[2]-p[0])*f+pad,(p[3]-p[1])*f+pad);
  else if(snap)ctx.drawImage(tile.canvas,at.x,at.y,TILE,TILE);
  else ctx.drawImage(tile.canvas,at.x,at.y,side+.5,side+.5);
 }
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
}
// Called just before the tiles are thrown away (a new zoom, a new pixel ratio): what they show now, at the camera as it
// is now, is frozen into one canvas the size of the screen. An earlier kept picture is drawn under them first, so zoom
// steps that come faster than tiles get painted add to the picture and never take from it; and with no tile painted
// since, the earlier picture simply stays. The wall canvas itself is the scratch: the caller draws it again at once.
function keepPicture(){
 if(!tiles.size||!canvas.width||!canvas.height)return;
 ctx.clearRect(0,0,viewWidth,viewHeight);drawTiles(true);
 const c=keptCanvas||(keptCanvas=document.createElement('canvas'));c.width=canvas.width;c.height=canvas.height;c.getContext('2d').drawImage(canvas,0,0);
 kept={...world(0,0),zoom:camera.zoom,w:viewWidth,h:viewHeight};
}
function draw(){
 ensureTiles();bakeTiles();drawTiles();
 {const a=screen({x:CLUB_ZONE.x0,y:CLUB_ZONE.y0}),b=screen({x:CLUB_ZONE.x1,y:CLUB_ZONE.y1});if(b.x>0&&b.y>0&&a.x<viewWidth&&a.y<viewHeight){ctx.save();ctx.setLineDash([10,6]);ctx.strokeStyle='#c9a227';ctx.lineWidth=2;ctx.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y);ctx.setLineDash([]);ctx.fillStyle='#a8861c';ctx.font='600 13px system-ui';ctx.textAlign='left';ctx.fillText(club?'Квартал клуба':'Квартал клуба · клеят только участники',a.x+10,a.y+20);ctx.restore();}}
 // The sticker in hand, and around it an outline of every sticker it would fight here, or of the one whose shield
 // turns it away. It is drawn under the pointer (inHand(), by the wall's gestures) and at the place where a paste
 // waits for its second tap (pin, there too). It has three looks (ghostLook of rules.js, GHOST):
 // fine, green dashes: the sticker will be pasted, after its fights if there are any;
 // refused, violet dashes: nothing will be pasted and the sticker stays (a shield, the club's quarter for one who is
 // not a member: the server refuses that before anything else, and so does pasteOutcome);
 // lost, red dashes with a small flame on the sticker's corner (drawLost): the paste is taken and the sticker burns in
 // its fight. Nothing else is put on the wall and no words are drawn; under a mouse the bar of the sticker in hand
 // says it in a line of its own (showBurn).
 // Far out the page does not know what lies under the sticker: it is drawn alone, and a press there pastes nothing (comeNear).
 const inked=at=>{const p=proposal(at);if(farNow()){drawImage(p,.65);return null;}const result=outcomeAt(at),look=ghostLook(result),color=GHOST[look];if(look==='lost')drawLost(p,color);else{drawImage(p,.65);ctx.setLineDash([5,4]);footprint(p,color,true);}ctx.setLineDash([2,3]);for(const f of result.fights||(result.target?[result]:[]))footprint(f.target,color);ctx.setLineDash([]);return result;};
 if(armed&&pin)inked(pin);const held=inHand()?inked(world(pointer.x,pointer.y)):null;showBurn(held&&mouseHand&&!pin&&ghostLook(held)==='lost'?'Стикер сгорит':'');
 const ts=performance.now();for(let i=fx.length-1;i>=0;i--){const f=fx[i],age=(ts-f.start)/900;if(age>=1){fx.splice(i,1);continue;}const q=screen(f);ctx.save();ctx.globalAlpha=1-age;ctx.fillStyle=f.color;ctx.font='bold 21px system-ui';ctx.textAlign='center';ctx.fillText(f.text,q.x,q.y-20-age*55);ctx.beginPath();ctx.arc(q.x,q.y,25+age*65,0,Math.PI*2);ctx.strokeStyle=f.color;ctx.lineWidth=3*(1-age);ctx.stroke();ctx.restore();}if(fx.length)drawSoon();
 drawMap();pumpPictures();
}
// The map of the whole wall. With an overview it shows the wall itself, from memo: shrunk to four times the map's
// size, and of every four by four of those points the darkest is kept, so that one sticker far smaller than a point
// of the map is still a dot there. Made again when memo has changed, a few times a second at most. Without an
// overview: a dot for each sticker the page holds, as before.
let mapWall=null,mapScratch=null,mapStamp=-1,mapAt=0;
function mapOfWall(){
 const t=performance.now();
 if(mapWall&&(mapStamp===memoStamp||t-mapAt<300))return mapWall.canvas;
 const made=()=>{const c=document.createElement('canvas');return c.getContext('2d');};
 mapWall||=made();mapScratch||=made();mapStamp=memoStamp;mapAt=t;
 mapScratch.canvas.width=mapScratch.canvas.height=480;mapScratch.imageSmoothingQuality='high';mapScratch.drawImage(memo.canvas,0,0,480,480);
 mapWall.canvas.width=mapWall.canvas.height=120;mapWall.imageSmoothingEnabled=false;mapWall.globalCompositeOperation='darken';mapWall.fillStyle='#f8f9fc';mapWall.fillRect(0,0,120,120);
 for(let dy=0;dy<4;dy++)for(let dx=0;dx<4;dx++)mapWall.drawImage(mapScratch.canvas,dx-1.5,dy-1.5,480,480,0,0,120,120);
 return mapWall.canvas;
}
function drawMap(){mctx.clearRect(0,0,160,120);mctx.fillStyle='#f8f9fc';mctx.fillRect(0,0,160,120);const far=wall.overview&&!!memo;if(far)mctx.drawImage(mapOfWall(),20,0);mctx.strokeStyle='#e4e8f1';mctx.strokeRect(20,1,118,118);if(!far)for(const p of placements){mctx.fillStyle=RARITIES[stickers.get(p.stickerId)?.rarity||'common'].color;mctx.fillRect(20+p.x/WORLD_SIZE*120,p.y/WORLD_SIZE*120,2,2);}mctx.fillStyle='#a568ea22';mctx.strokeStyle='#9b65db';const w=Math.max(3,viewWidth/camera.zoom/WORLD_SIZE*120),h=Math.max(3,viewHeight/camera.zoom/WORLD_SIZE*120),x=20+camera.x/WORLD_SIZE*120-w/2,y=camera.y/WORLD_SIZE*120-h/2;mctx.fillRect(x,y,w,h);mctx.strokeRect(x,y,w,h);}
// What the server is asked for, and when. Every seven seconds, at the start and when the page is looked at again: the
// poll (which squares are at which version, the list of the overview's pictures, the server's clock), and then what
// the view lacks. When the wall is dragged or zoomed (ask=false): only what the view lacks, with no poll.
//  near: the squares of the view that are missing or out of date, and around a small view the ring of squares beside it;
//  far:  the overview's pictures of the view that have not come;
//  old:  the whole view from /api/wall (loadWall), as before. With a poll that answers, only when a square under the
//        view has changed since the last such read: a far view of a wall nobody pastes on costs the poll alone.
// What is fetched follows the zoom the view is at now, so squares are on their way before the tiles of a view being
// zoomed into are made; the tiles themselves change their way only when they are rebuilt (setMode).
// The sign «Нет соединения» follows the last answer: a failed or timed-out poll or read shows it unless one started
// later has already come back, and any poll or old read that comes back takes it away. A good one also asks for the
// account again when an action was lost (accountStale). wallLoading: requests on their way, so the timer does not
// pile a new one on one that is still waiting (a slow answer would otherwise always be the outdated one).
function wallHeard(serial){wallGood=Math.max(wallGood,serial);$('#connectionState').hidden=true;if(accountStale)refreshState().catch(()=>{});}
function wallChanged(){setMode();if(wallMode==='near')placements=wall.placements;placementsVersion++;drawSoon();showTarget();}
const revsUnder=r=>{const c=cellsOver(r.x0,r.y0,r.x1,r.y1,REGION_SIZE,400);let sum=0;for(let y=c.r0;y<=c.r1;y++)for(let x=c.c0;x<=c.c1;x++)sum+=wall.rev(y*REGION_SPAN+x);return sum;};
const oldFresh=()=>wall.heard&&!wall.legacy&&covered(loadedRect)&&loadedRect.revs===revsUnder(loadedRect);
// The squares a view is drawn from, the nearest to its middle first, and the ring around them when they are few: a
// drag then finds its neighbours already here.
function viewSquares(){
 const a=world(0,0),b=world(viewWidth,viewHeight),c=cellsOver(a.x,a.y,b.x,b.y),ids=cellIds(c,REGION_SIZE,camera.x,camera.y);
 return {ids,ring:ids.length>RING?[]:cellIds({c0:Math.max(0,c.c0-1),r0:Math.max(0,c.r0-1),c1:Math.min(REGION_SPAN-1,c.c1+1),r1:Math.min(REGION_SPAN-1,c.r1+1)},REGION_SIZE,camera.x,camera.y).filter(id=>!ids.includes(id))};
}
// The overview's pictures beside the view, wanted once each for memo: under a near view and the eight around it (on
// a phone only the one under it), around a far view the ring beside it (on a phone none).
const spareView=()=>{const far=farNow(),a=world(0,0),b=world(viewWidth,viewHeight);if(far&&SMALL)return [];return cellIds(far?cellsOver(a.x,a.y,b.x,b.y,OV_WORLD,OV_WORLD):cellsOver(camera.x,camera.y,camera.x,camera.y,OV_WORLD,SMALL?0:OV_WORLD),OV_WORLD,camera.x,camera.y);};
async function sync(ask=true){
 const serial=++wallSerial;wallLoading++;
 try{
  if(ask){const told=await wall.poll();if(!told.legacy){wallHeard(serial);serverOffset=wall.offset;stampEmpties();if(!told.same)wallChanged();}}
  setMode();
  const way=modeAt(camera.zoom);
  if(way==='near'){const v=viewSquares();await wall.load(v.ids,v.ring);if(wall.overview)wall.see(spareView(),true);}
  else if(way==='far'){await wall.see(farView().ids);wall.see(spareView(),true);}
  else if(wallMode==='old'&&!oldFresh())await loadWall();
 }catch(e){if(serial<wallGood)return;$('#connectionState').textContent='Нет соединения';$('#connectionState').style.color='#ce6161';$('#connectionState').hidden=false;}
 finally{wallLoading--;drawSoon();}
}
// The old read: every sticker of the view, from /api/wall. revs: what the poll said of the squares under it when it
// was asked for (oldFresh). An answer that finds the tiles already painted another way is not shown.
async function loadWall(){const serial=++wallSerial;wallLoading++;try{const v=visibleTiles(),rect={x0:v.x0*v.span,y0:v.y0*v.span,x1:(v.x1+1)*v.span,y1:(v.y1+1)*v.span,tx0:v.x0,ty0:v.y0,tx1:v.x1,ty1:v.y1,zoom:bakedZoom,serial};rect.revs=revsUnder(rect);const d=await api(`wall?x=${Math.round((rect.x0+rect.x1)/2)}&y=${Math.round((rect.y0+rect.y1)/2)}&width=${Math.ceil(rect.x1-rect.x0)}&height=${Math.ceil(rect.y1-rect.y0)}`);wallGood=Math.max(wallGood,serial);$('#connectionState').hidden=true;if(accountStale)refreshState().catch(()=>{});if(serial!==wallSerial||wallMode!=='old')return;placements=d.placements;placementsVersion++;loadedRect=rect;remember(d.stickers);serverOffset=d.serverNow-Date.now();drawSoon();showTarget();}catch(e){if(serial<wallGood)return;$('#connectionState').textContent='Нет соединения';$('#connectionState').style.color='#ce6161';$('#connectionState').hidden=false;}finally{wallLoading--;}}
// A wall being dragged asks for what its view lacks as it goes, once in 150 ms at most. The old read, which fetches
// the whole view every time, waits until the wall has rested that long.
function queueWall(){if(!owner)return;if(wallMode==='old')clearTimeout(wallTimer);else if(wallTimer)return;wallTimer=setTimeout(()=>{wallTimer=0;sync(false);},150);}
// The tiles are made again 160 ms after the last zoom step, not at every step. What the old tiles show is kept first;
// then the tiles take the way of reading the new zoom calls for (setMode). The server is asked for what the new view
// lacks: near and far that is nothing when everything is here; the old read is asked only when the view reaches
// beyond the last one (zooming in, the stickers are already here). A request that was only queued a moment before
// is taken over by this one. A sticker waiting for its second tap does not wait on a wall that has gone far away.
// The step that takes the zoom over the edge between near and far asks at once for what the other side is painted
// from (zoomAsked: once a gesture), so the squares or the pictures are on their way while the wheel still turns.
let zoomAsked='';
function zoomTo(z,anchor={x:viewWidth/2,y:viewHeight/2}){const before=world(anchor.x,anchor.y);camera.zoom=Math.max(.025,Math.min(3,z));const after=world(anchor.x,anchor.y);camera.x+=before.x-after.x;camera.y+=before.y-after.y;clampCamera();clearTimeout(zoomTimer);clearTimeout(wallTimer);wallTimer=0;const way=modeAt(camera.zoom);if(way!=='old'&&way!==wallMode&&way!==zoomAsked){zoomAsked=way;sync(false);}zoomTimer=setTimeout(()=>{zoomAsked='';if(bakedZoom!==camera.zoom){keepPicture();bakedZoom=camera.zoom;resetTiles();}setMode();if(farNow())unpin();renderPlan();if(wallMode!=='old'||modeAt(bakedZoom)!=='old'||!viewLoaded())sync(false);draw();},160);drawSoon();}
// A press with a sticker in hand while the wall is far away pastes nothing (the owner's decision of 11 October 2026):
// from there nobody sees what the sticker would land on, and the page does not hold the stickers of the place. The
// press brings the wall closer at that point, to the first zoom that shows real stickers, and the bar of the sticker
// in hand says so (renderPlan); the paste is the next press, from there. That press waits out the guard of a sticker
// just taken in hand: the second click of a double click would land on a wall that has just moved under it.
// The squares of the place the wall is coming to are asked for at the press, not when the wall has arrived.
const GLIDE=220,NEAR_SAID=6000;let nearSaid=0;
function comeNear(at){
 const z=nearZoom(viewWidth,viewHeight),from=camera.zoom,t0=performance.now(),w=world(at.x,at.y),to={x:w.x-(at.x-viewWidth/2)/z,y:w.y-(at.y-viewHeight/2)/z},half={x:viewWidth/2/z,y:viewHeight/2/z};
 nearSaid=t0+NEAR_SAID;armedAt=t0;armedFrom=null;unpin();renderPlan();
 if(!wall.legacy)wall.load(cellIds(cellsOver(to.x-half.x,to.y-half.y,to.x+half.x,to.y+half.y),REGION_SIZE,to.x,to.y)).catch(()=>{});
 (function step(){const t=Math.min(1,(performance.now()-t0)/GLIDE);zoomTo(from*(z/from)**(1-(1-t)**3),at);if(t<1)requestAnimationFrame(step);})();
}
// Whether the page holds the stickers a paste at this place would meet: every square the sticker in hand could touch.
const seenAt=w=>{if(wallMode==='old')return true;if(wallMode!=='near')return false;const half=stickers.get(armed).size/2,c=cellsOver(w.x-half,w.y-half,w.x+half,w.y+half);for(let r=c.r0;r<=c.r1;r++)for(let col=c.c0;col<=c.c1;col++)if(!wall.has(r*REGION_SPAN+col))return false;return true;};
$('#zoomIn').onclick=()=>zoomTo(camera.zoom*1.4);$('#zoomOut').onclick=()=>zoomTo(camera.zoom/1.4);$('#homeView').onclick=()=>{camera={x:16000,y:16000,zoom:1};zoomTo(1);};$('#fullscreen').onclick=()=>{try{(wholeScreen()?document.exitFullscreen():$('#wallViewport').requestFullscreen()).catch(()=>toast('Полный экран недоступен'));}catch{toast('Полный экран недоступен');}};
// On the whole screen there is the wall alone, without the strip of stickers. When the hand is empty a button stands
// where the bar of the sticker in hand would be: it leaves the whole screen, back to the strip. A browser that cannot
// show an element on the whole screen (an iPhone) has no button for it.
if(!$('#wallViewport').requestFullscreen)$('#fullscreen').hidden=true;
function renderWholeScreen(){const on=!!wholeScreen();$('#fullscreen').setAttribute('aria-label',on?'Выйти из полного экрана':'На весь экран');$('#fullscreenLeave').hidden=!on||!!armed;}
document.addEventListener('fullscreenchange',()=>{renderWholeScreen();toastHome();});
$('#fullscreenLeave').onclick=()=>{try{document.exitFullscreen().catch(()=>{});}catch{}};
canvas.addEventListener('wheel',e=>{e.preventDefault();zoomTo(camera.zoom*Math.exp(-e.deltaY*.0015),localPoint(e));},{passive:false});
mini.onclick=e=>{const r=mini.getBoundingClientRect();camera.x=Math.max(0,Math.min(WORLD_SIZE,((e.clientX-r.left)/r.width*160-20)/120*WORLD_SIZE));camera.y=(e.clientY-r.top)/r.height*WORLD_SIZE;clampCamera();drawSoon();queueWall();};
let gesture=null,touches=new Map(),pinch=null;
// Two fingers: the wall point that was under their midpoint stays under it, so moving both pans while spreading zooms.
const twoFingers=()=>{const [a,b]=[...touches.values()];return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,distance:Math.hypot(a.x-b.x,a.y-b.y)||1};};
function startPinch(){const m=twoFingers();pinch={distance:m.distance,zoom:camera.zoom,at:world(m.x,m.y)};gesture=null;}
// A gesture is started only by the main mouse button, a finger or the tip of a pen: a right or a middle click pastes
// nothing and drags nothing. It ends without pasting when its release never comes: the browser took the pointer away
// (pointercancel, lostpointercapture), a context menu opened over the wall, the window lost focus, the wall's page was
// left, or the mouse moves with the main button no longer held.
// slop: how far a press may drift and still be a tap: 5px for a mouse, 10 for a finger, which is never that steady.
// ARM_GUARD: taking a sticker in hand moves the page (to the wall, to its top), so the second tap of a double tap on a
// card landed on the wall and pasted the sticker where nobody had chosen. A tap on the wall pastes nothing when it
// began before the sticker was taken, or within half a second after that on the spot where the card was pressed
// (ARM_NEAR; anywhere, when the card was pressed from the keyboard). One more tap within the time of a double tap
// (TAP_AGAIN) after a dropped one is dropped too, so a burst of taps pastes nothing either. Any other tap pastes at
// once, as before: there is no second step. Enter on the wall waits the same half second, and a held key pastes once.
// The one other press that pastes nothing is the one that lands on the sticker just pasted (pastedJust, below).
const TAP_SLOP=5,TOUCH_SLOP=10,ARM_GUARD=500,ARM_NEAR=48,TAP_AGAIN=300;let armedAt=-ARM_GUARD,armedFrom=null;
const tooSoon=(g,e)=>g.at<armedAt||g.at<armedAt+ARM_GUARD&&(!armedFrom||Math.hypot(e.clientX-armedFrom.x,e.clientY-armedFrom.y)<ARM_NEAR);
// The sticker in hand is drawn under the pointer with the outlines of what it would fight there. Under a finger that
// is the place a lift would paste at, so every press asks for a redraw the moment it goes down (the drawing used to
// wait for the once-a-second one, and a tap never showed what it was about to fight). It is not drawn while a finger
// drags the wall or two fingers are down: lifting then pastes nothing. A lifted finger takes the pointer away with it
// (pointerleave), and the drawing goes. finger: the gesture is a finger's or a pen's, not a mouse's.
const inHand=()=>!!armed&&!!pointer&&!pinch&&!(gesture?.finger&&(gesture.moved||onPin(world(pointer.x,pointer.y))));
// A sticker just pasted is not pasted over by the next press of the same hand. The second click or tap of a double
// one landed on it: a shielded sticker turned that away, but past the limit of shielded stickers the new one has no
// shield, the second copy fought the first and both burned. For FRESH_GUARD ms after the answer that put a sticker of
// this player's on the wall, a press that lands on that sticker pastes nothing (before the answer nothing is pasted
// at all: busy). A press dropped so holds the guard for TAP_AGAIN more: a burst of presses is one paste. A press
// anywhere else pastes at once, however fast, and so does one on that sticker a moment later: 700 ms is longer than
// any double click (half a second at most) and shorter than seeing a sticker land and choosing to cover it.
const FRESH_GUARD=700;let fresh=null;
// Under a finger or a pen (a pointer that cannot hover) a paste that would start a fight takes two taps (the owner's
// decision of 9 October 2026): nobody sees what a tap is about to fight before the finger is down. A paste on a free
// place stays one tap, and a mouse and the keyboard paste as before, with one press.
// The first tap on a place where the sticker in hand would fight sends nothing. It pins the sticker to that place of
// the wall: it stays drawn there, with the outlines of everything it would fight, and the bar of the sticker in hand
// says what the paste will do and that one more tap makes it (renderPlan). The second tap, on the pinned sticker,
// pastes at the pinned place, not where that finger happened to land: what was shown is what is sent, whatever has
// changed on the wall meanwhile (the server's answer says the rest). It has to come later than the second tap of a
// double tap would (TAP_AGAIN): that one confirms nothing, and neither does a burst. A tap anywhere else moves on:
// on a free place it pastes at once, on another fight it pins there. A place the page knows to be under a shield is
// no fight: the tap goes to the server, which says so, as before.
// The pin is a place on the wall, not on the screen: dragging and zooming the wall keep it, and it is confirmed only
// by a tap that lands on the sticker drawn there (onPin compares places on the wall; a sticker drawn smaller than a
// finger gets PIN_REACH points of the screen). It goes when its paste is sent, when the sticker leaves the hand or
// another is taken, when another tab is opened and when the page is hidden.
// A tap on a place whose stickers the page does not hold yet (the wall has only just come near) is a first tap too:
// it pins the sticker there, and the bar says what the paste will do as soon as the squares have come.
const PIN_REACH=56;let pin=null;
function onPin(w){if(!pin||!armed)return false;const half=Math.max(stickers.get(armed).size,PIN_REACH/camera.zoom)/2;return Math.abs(w.x-pin.x)<=half&&Math.abs(w.y-pin.y)<=half;}
// Whether the bar of the sticker in hand lies over the sticker that waits (a few points around it too): then the bar
// stands aside (renderPlan), or the words about a paste would hide the paste, and the tap that confirms it could not land.
function overPin(bar){const half=Math.max(stickers.get(armed).size*camera.zoom,PIN_REACH)/2+6,q=screen(pin),c=canvas.getBoundingClientRect(),r=bar.getBoundingClientRect();return q.x+half>r.left-c.left&&q.x-half<r.right-c.left&&q.y+half>r.top-c.top&&q.y-half<r.bottom-c.top;}
function unpin(){if(!pin)return;pin=null;renderPlan();drawSoon();}
function tapPaste(w){const t=performance.now();if(onPin(w)){if(t<pin.ready)pin.ready=t+TAP_AGAIN;else place({x:pin.x,y:pin.y});return;}if(seenAt(w)&&!outcomeAt(w).fights?.length){unpin();place(w);return;}pin={x:w.x,y:w.y,ready:t+TAP_AGAIN};renderPlan();drawSoon();}
document.addEventListener('visibilitychange',()=>{if(document.hidden)unpin();});
function pastedJust(w){const t=performance.now();if(!fresh||t>=fresh.until||hitTest(w)?.id!==fresh.id)return false;fresh.until=Math.max(fresh.until,t+TAP_AGAIN);return true;}
function dropGesture(){gesture=null;pinch=null;touches.clear();canvas.classList.remove('panning');}
canvas.addEventListener('pointerdown',e=>{if(e.button!==0)return;canvas.setPointerCapture(e.pointerId);const p=localPoint(e);touches.set(e.pointerId,p);drawSoon();if(touches.size>1){if(touches.size===2)startPinch();return;}gesture={x:p.x,y:p.y,cx:camera.x,cy:camera.y,moved:false,id:e.pointerId,at:performance.now(),finger:e.pointerType!=='mouse',slop:e.pointerType==='mouse'?TAP_SLOP:TOUCH_SLOP};pointer=p;});
canvas.addEventListener('pointermove',e=>{const p=localPoint(e);pointer=p;mouseHand=e.pointerType==='mouse';if(gesture&&gesture.id===e.pointerId&&e.pointerType==='mouse'&&!(e.buttons&1))dropGesture();if(touches.has(e.pointerId))touches.set(e.pointerId,p);if(pinch){if(touches.size>1){const m=twoFingers(),w=world(m.x,m.y);camera.x+=pinch.at.x-w.x;camera.y+=pinch.at.y-w.y;zoomTo(pinch.zoom*m.distance/pinch.distance,m);}return;}if(gesture){const dx=p.x-gesture.x,dy=p.y-gesture.y;if(Math.hypot(dx,dy)>gesture.slop)gesture.moved=true;if(gesture.moved){camera.x=gesture.cx-dx/camera.zoom;camera.y=gesture.cy-dy/camera.zoom;clampCamera();canvas.classList.add('panning');queueWall();}}hover=hitTest(world(p.x,p.y))?.id||null;showTarget();drawSoon();});
// When a pinch ends, the finger that stays down drags on from where it is; its gesture is born "moved", so lifting it never pastes.
canvas.addEventListener('pointerup',e=>{if(!touches.delete(e.pointerId))return;if(pinch){if(touches.size>1)startPinch();else{pinch=null;const [p]=touches.values();gesture=p?{x:p.x,y:p.y,cx:camera.x,cy:camera.y,moved:true,finger:true}:null;if(!p)canvas.classList.remove('panning');}return;}const g=gesture;gesture=null;canvas.classList.remove('panning');if(g&&!g.moved){const p=localPoint(e),w=world(p.x,p.y);if(armed){if(tooSoon(g,e))armedAt=Math.max(armedAt,performance.now()-ARM_GUARD+TAP_AGAIN);else if(farNow())comeNear(p);else if(!pastedJust(w)){if(g.finger)tapPaste(w);else place(w);}}else{selected=hitTest(w)?.id||null;showTarget();drawSoon();}}});
canvas.addEventListener('pointercancel',dropGesture);canvas.addEventListener('lostpointercapture',e=>{if(touches.has(e.pointerId))dropGesture();});window.addEventListener('blur',dropGesture);
// A long press of a finger asks for a context menu too: the wall has none to show, and the press stays a press.
canvas.addEventListener('contextmenu',e=>{if(e.pointerType==='touch'||e.pointerType==='pen')e.preventDefault();else dropGesture();});
canvas.addEventListener('pointerleave',()=>{if(!gesture){pointer=null;hover=null;showTarget();drawSoon();}});
canvas.addEventListener('keydown',e=>{const step=160/camera.zoom;if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();camera.x+=e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0;camera.y+=e.key==='ArrowUp'?-step:e.key==='ArrowDown'?step:0;clampCamera();queueWall();drawSoon();}if(e.key==='Escape')disarm();if(e.key==='+'||e.key==='=')zoomTo(camera.zoom*1.4);if(e.key==='-')zoomTo(camera.zoom/1.4);if(e.key==='Enter'&&armed&&!e.repeat&&performance.now()>=armedAt+ARM_GUARD){if(farNow())comeNear({x:viewWidth/2,y:viewHeight/2});else if(!pastedJust(camera))place({x:camera.x,y:camera.y});}});
function hitTest(p){return [...placements].reverse().find(s=>{const a=-(s.rotation||0)*Math.PI/180,dx=p.x-s.x,dy=p.y-s.y;return Math.abs(dx*Math.cos(a)-dy*Math.sin(a)-(s.ox||0))<=(s.w??s.size)/2&&Math.abs(dx*Math.sin(a)+dy*Math.cos(a)-(s.oy||0))<=(s.h??s.size)/2;});}
// The card is rebuilt only when its content changes (about once a minute, with the countdown) and never under a pressed
// button: a rebuild between press and release swallowed the click on «Продлить щит» and dropped keyboard focus.
// extending: the placement whose extension is on its way to the server; its button stays off until the answer.
// After an extension the button says the next price, twice the last, and it used to be live again that very moment,
// under the same finger: three quick presses bought three extensions. For EXTEND_PAUSE ms after the answer it stands
// switched off with the new price on it (extendFree: until when); the next extension takes a press made after that
// price has been shown.
// Who pasted a sticker is on the owner's card (wall-data.js), asked for the first time a sticker of theirs is shown;
// a sticker read the old way still carries its owner's nick itself. Until the card has come the line holds its
// place: an empty box where the avatar goes, and room for two lines, kept for as long as this sticker's card stays
// up (waited), so that nothing under the line moves when the nick arrives.
const EXTEND_PAUSE=1500;let targetHtml='',extending=null,extendFree=0,waited=null;
function showTarget(){const p=placements.find(p=>p.id===(hover||selected));const box=$('#targetInfo');if(!p){box.hidden=true;waited=null;return;}const s=stickers.get(p.stickerId),by=p.owner===owner?null:p.ownerNick!==undefined?{n:p.ownerNick,c:p.ownerClub,a:p.ownerAvatar}:wall.who(p.owner);if(by===undefined)waited=p.id;else if(waited!==p.id)waited=null;box.hidden=false;box.dataset.rarity=s?.rarity||'common';const html=`<strong>${esc(s?.name)}</strong><p${waited===p.id?' style="min-height:2.8em"':''}>${p.owner===owner?`${avatarTag(owner,myAvatar)}Твой стикер`:by===undefined?'Наклеил <span class="nick-avatar"></span>…':by?.n?`Наклеил ${avatarTag(p.owner,by.a)}${esc(by.n)}${by.c?' ★ клуб':''}`:'Стикер на стене'} · ${esc(RARITIES[s?.rarity||'common'].label)}</p><p>${shieldLine(p)}</p><div class="hp-track" style="--rarity-color:${RARITIES[s?.rarity||'common'].color}"><i style="width:${p.hp/p.maxHp*100}%"></i></div><b>${num(p.hp)} / ${num(p.maxHp)} HP</b>${s&&p.owner===owner&&p.hp>0&&p.shieldUntil>now()?`<button class="extend-button" data-extend="${esc(p.id)}"${extending===p.id||performance.now()<extendFree?' disabled':''} title="Добавляет ещё один срок щита. Каждое следующее продление этого стикера вдвое дороже.">Продлить щит · ${num(extendPrice(s.rarity,s.caseCost||cheapestCase,p.extensions||0))} ◎</button>`:''}`;if(html===targetHtml||box.querySelector('button:active'))return;const focused=box.contains(document.activeElement);targetHtml=box.innerHTML=html;if(focused)box.querySelector('button:not(:disabled)')?.focus();}
$('#targetInfo').addEventListener('click',async e=>{const b=e.target.closest('[data-extend]');if(!b||extending||performance.now()<extendFree)return;const focused=document.activeElement===b;extending=b.dataset.extend;b.disabled=true;try{const d=await asked(action('extend',{placementId:extending}));const p=placements.find(p=>p.id===d.placementId);if(p){p.shieldUntil=d.shieldUntil;p.extensions=d.extensions;}if(!wall.legacy)wall.extended(d.placementId,d.shieldUntil,d.extensions);extendFree=performance.now()+EXTEND_PAUSE;setTimeout(showTarget,EXTEND_PAUSE+30);toast(`Щит продлён за ${num(d.price)} ◎. Следующее продление — ${num(d.nextPrice)} ◎.`);}catch(err){toast(err.message);refused(err);}finally{extending=null;targetHtml='';showTarget();if(focused&&document.activeElement===document.body)$('#targetInfo').querySelector('[data-extend]')?.focus();}});
function armSticker(id,from=null){if(!(inventory[id]>0))return toast('Этот стикер нужно сначала получить из кейса');armed=id;armedAt=performance.now();armedFrom=from;selected=null;setTab('wall');const s=stickers.get(id);$('#armedImage').src=s.url;$('#armedName').textContent=s.name;$('#armedStats').textContent=`${num(s.hp)} HP · ${num(s.hp)} урона · ×${inventory[id]}`;$('#placementTools').hidden=false;pin=null;renderPlan();canvas.classList.add('armed');renderFavorites();renderWholeScreen();canvas.focus({preventScroll:true});drawSoon();}
function disarm(){armed=null;pin=null;renderPlan();showBurn('');$('#placementTools').hidden=true;canvas.classList.remove('armed');renderFavorites();renderWholeScreen();drawSoon();}
$('#cancelDraft').onclick=disarm;
// The sticker in hand as it would lie at a place of the wall, and what pasting it there would do (rules.js).
// It lies straight, always: stickers are not turned (the owner's decision of 10 October 2026: pasted at every angle
// they made a mess of the wall and left white gaps), nothing here turns one, and the server refuses a paste that asks
// for a turn. `rotation` stays a field of a sticker on the wall, 0 for every new one: one pasted before may lie turned,
// and the drawing, hitTest and rules.js read it.
const proposal=at=>{const s=stickers.get(armed);return {x:at.x,y:at.y,size:s.size,...footprintSize(s,s.size),rotation:0,stickerId:armed};};
const outcomeAt=at=>pasteOutcome(proposal(at),placements,stickers.get(armed),now(),club);
// What a paste will do, said before it in the words the toast says it in afterwards (place): the same sentences in
// the future tense, without the reward, which only the server can count.
function fightPlan(out,s){
 const fought=out.fights||[],fallen=fought.filter(f=>f.hp===0).length,last=fought.at(-1),after=out.untouched?.length?` Останутся нетронутые стикеры: ${num(out.untouched.length)}.`:'';
 if(out.kind==='conquer')return `Стикер встанет после победы: ${num(out.attackerHp)} / ${num(s.hp)} HP.`+(fallen>1?` Уничтожит стикеров: ${num(fallen)}.`:'');
 if(out.kind==='attack')return fought.length>1?`Твой стикер сгорит. Уничтожит стикеров: ${num(fallen)}.`+(last.hp===0?after:` Следующий потеряет ${num(last.damage)} HP, у него останется ${num(last.hp)} HP.`):last.hp===0?'Оба стикера потеряют все HP.'+after:`Твой стикер сгорит: −${num(last.damage)} HP цели. У неё останется ${num(last.hp)} HP.`;
 return out.kind==='shield'?`Здесь теперь щит ещё ${timeLeft(out.remaining)}: стикер не наклеится.`:out.kind==='club'?'Это квартал клуба: стикер не наклеится.':'Здесь теперь свободно.';
}
// The bar of the sticker in hand while a paste waits for its second tap (pin): one more row, saying what the paste
// will do and how to make it. Kept in step with the wall by the once-a-second redraw: what is under the pin may
// change, and the wall may be dragged. The row makes the bar taller, and the bar lies over the lower part of the wall:
// when it would lie over the waiting sticker itself it stands at the top of the wall instead (aloft, wallfirst.css),
// unless it would cover the sticker there too.
// The same row says the two things a far wall has to say: that a press will bring the wall closer and not paste
// (FAR_CALL, for as long as a sticker is in hand over a far wall), and, for a few seconds after such a press, that
// the wall has come and the next press pastes (NEAR_CALL).
const PIN_CALL='Коснись стикера ещё раз, чтобы наклеить.',FAR_CALL='Отсюда стикер не наклеить: стена слишком далеко. Нажми на неё — она приблизится к этому месту.',NEAR_CALL='Стена приблизилась. Теперь нажми туда, куда наклеить стикер.';
function renderPlan(){const waits=!!armed&&!!pin&&!farNow(),text=!armed?'':farNow()?FAR_CALL:pin?`${fightPlan(outcomeAt(pin),stickers.get(armed))} ${PIN_CALL}`:performance.now()<nearSaid?NEAR_CALL:'',bar=$('#placementTools'),line=$('#armedPlan');bar.classList.toggle('pinned',!!text);line.hidden=!text;if(line.textContent!==text)line.textContent=text;bar.classList.remove('aloft');if(waits&&overPin(bar)){bar.classList.add('aloft');if(overPin(bar))bar.classList.remove('aloft');}}
// While a mouse holds the sticker over a place where it would burn, the bar of the sticker in hand says so in a line of
// its own, the sentence fightPlan makes for it, in a quiet red. The line stands above the bar, over the wall (wallfirst.css):
// the bar itself never changes its height as the pointer moves. It is written only when what it says changes, and goes
// over a place that is fine or refused, when the pointer leaves the wall and when the sticker is put away. A finger
// has the plan row of its pinned paste instead (renderPlan), and the line is not shown while a paste is pinned.
let mouseHand=false;
function showBurn(text){const line=$('#armedBurn');if(line.textContent!==text)line.textContent=text;if(line.hidden!==!text)line.hidden=!text;}
const PASTE_POLL=2500;let pasteTimer;
async function place(p){
 if(busy||!armed)return;
 busy=true;nearSaid=0;unpin();
 const id=armed,s=stickers.get(id);
 try{
  const d=await asked(action('place',{stickerId:id,x:p.x,y:p.y}));
  // One paste fights every live sticker under it. fallen: how many it destroyed; paid: how many of those were another
  // player's; dealt: the HP it took off all of them together.
  const fought=foughtIn(d),fallen=fought.filter(f=>f.destroyed).length,paid=fought.filter(f=>f.destroyed&&!f.own).length,dealt=fought.reduce((n,f)=>n+f.damage,0),reward=rewardText(d,paid);
  let status;
  if(d.kind==='shield'){
   selected=d.target.id;
   status=`Щит ещё ${timeLeft(Math.max(1,d.target.shieldUntil-now()))}. Стикер сохранён.`;
   toast(status);
   fx.push({...p,text:'ЩИТ',color:'#a76bf0',start:performance.now()});
  }else if(d.kind==='attack'){
   // The sticker was spent. untouched: live stickers under it that it never reached; with any left the place is not free.
   const last=fought.at(-1),after=d.untouched>0?` Остались нетронутые стикеры: ${num(d.untouched)}.`:' Клеить поверх можно сразу.';
   status=fought.length>1?`Твой стикер сгорел. Уничтожено стикеров: ${num(fallen)}.`+(last.destroyed?after:` Следующий потерял ${num(last.damage)} HP, у него осталось ${num(last.hp)} HP.`)+reward
    :d.destroyed?'Оба стикера потеряли все HP.'+after+reward:`Твой стикер сгорел: −${num(d.damage)} HP цели. У неё осталось ${num(d.hp)} HP.`;
   toast(status);
   eventLog(`Атака: ${s.name}, −${num(dealt)} HP`);
   if(d.bounty>0)eventLog(`Награда: +${num(d.bounty)} ◎ за ${paid>1?'уничтоженные стикеры':'уничтоженный стикер'}`);
   fx.push({...p,text:`−${num(dealt)} HP`,color:'#ef8848',start:performance.now()});
  }else{
   selected=d.placement.id;
   // Past the limit of shielded stickers the server pastes without a shield, and this message is the only sign of it.
   const bare=d.placement.shieldUntil<=d.serverNow?`Под щитом уже ${stickersCount(SHIELDED_LIMIT)} — этот наклеен без щита.`:'';
   if(d.kind==='conquer'){
    status=`Стикер наклеен после победы: ${num(d.placement.hp)} / ${num(d.placement.maxHp)} HP.`+(fallen>1?` Уничтожено стикеров: ${num(fallen)}.`:'')+reward;
    toast(bare?`${status} ${bare}`:status);
    eventLog(`Победа: «${s.name}» наклеен с ${num(d.placement.hp)} HP`);
    if(d.bounty>0)eventLog(`Награда: +${num(d.bounty)} ◎ за ${paid>1?'уничтоженные стикеры':'уничтоженный стикер'}`);
    fx.push({...p,text:`${num(d.placement.hp)} HP`,color:'#48ac86',start:performance.now()});
   }else{
    if(bare)toast(bare);
    eventLog(`Наклеен «${s.name}» на стену`);
    fx.push({...p,text:'НАКЛЕЕН',color:'#48ac86',start:performance.now()});
   }
  }
  // Another sticker may have been taken in hand while this one was on its way: only this one's last copy empties the hand.
  if(armed===id){if(!(inventory[id]>0))disarm();else $('#armedStats').textContent=`${num(s.hp)} HP · ${num(s.hp)} урона · ×${inventory[id]}`;}
  // The answer already says what changed on the wall here: show it at once, and let the server's word catch up behind.
  // Every sticker fought gets the HP its fight left it, the ones the server erased go, the new one is added. Read by
  // squares, the change is also remembered for a few minutes (wall-data.js): a square that comes from the server as
  // it was a moment before this paste does not take the sticker off the wall again. The poll that follows waits
  // until the server's own picture of the versions, two seconds old at most, has the paste in it.
  if(d.placement||fought.length){
   const change={placement:d.placement?{ownerClub:club,extensions:0,...d.placement}:null,gone:new Set(d.removed||[]),left:new Map(fought.map(f=>[f.id,f.hp]))};
   if(!wall.legacy)wall.pasted({...change,gone:[...change.gone],left:[...change.left]});
   if(wallMode==='old')placements=patched(placements,change);
   if(d.placement)fresh={id:d.placement.id,until:performance.now()+FRESH_GUARD};
   placementsVersion++;
  }
  updateStats();showTarget();if(wallMode==='old')loadWall();else{clearTimeout(pasteTimer);pasteTimer=setTimeout(()=>sync(),PASTE_POLL);}
 }catch(e){toast(e.message);refused(e);}
 finally{busy=false;drawSoon();}
}
function card(s,owned){const r=RARITIES[s.rarity];return `<article class="collection-card ${owned?'':'catalog-card'}" data-rarity="${s.rarity}" style="--card-glow:${r.color}22"><span class="rarity ${s.rarity}">${r.label}</span>${owned?`<span class="copy-count">×${inventory[s.id]}</span>`:''}<div class="collection-art"><img loading="lazy" src="${esc(s.url)}" alt="${esc(s.name)}"></div><h3 title="${esc(s.name)}">${esc(s.name)}</h3><p>${esc(s.collectionName)}</p><div class="sticker-stats"><span>◇ ${hours(s.shieldHours)}</span><span>${num(s.hp)} HP</span><span>↗ ${num(s.hp)}</span></div>${owned?`<button class="card-action" data-arm="${esc(s.id)}">Наклеить</button>`:`<button class="card-action" data-case="${esc(s.collectionId)}">В кейсе · ${num(collections.find(c=>c.id===s.collectionId)?.cost)} ◎</button>`}${s.sourcePageUrl?.startsWith('https://knowyourmeme.com/')?`<a class="source-link" href="${esc(s.sourcePageUrl)}" target="_blank" rel="noreferrer">Мем · источник ↗</a>`:s.sourceId?`<a class="source-link" href="https://7tv.app/emotes/${encodeURIComponent(s.sourceId)}" target="_blank" rel="noreferrer">7TV · ${esc(s.creator||'оригинал')} ↗</a>`:'<span class="source-link">Первая коллекция · SigStick</span>'}<button class="report-button" data-report="${esc(s.id)}" type="button">Пожаловаться на стикер</button></article>`;}
function pagination(el,page,pages,onchange){el.innerHTML=pages>1?`<button data-direction="-1" ${page===0?'disabled':''}>Назад</button><span>${page+1} / ${pages}</span><button data-direction="1" ${page>=pages-1?'disabled':''}>Дальше</button>`:'';el.querySelectorAll('button').forEach(b=>b.onclick=()=>onchange(page+Number(b.dataset.direction)));}
function renderInventory(){const q=query($('#inventorySearch')).toLowerCase(),c=$('#inventoryCollection').value,r=$('#inventoryRarity').value;const own=[...stickers.values()].filter(s=>inventory[s.id]>0),list=own.filter(s=>(!q||s.name.toLowerCase().includes(q))&&(!c||s.collectionId===c)&&(!r||s.rarity===r));const sort=$('#inventorySort').value,rank=s=>Object.keys(RARITIES).indexOf(s.rarity),fresh=new Map(Object.keys(inventory).map((id,i)=>[id,i]));list.sort(sort==='name'?(a,b)=>a.name.localeCompare(b.name):sort==='rarity'?(a,b)=>rank(b)-rank(a)||a.name.localeCompare(b.name):(a,b)=>fresh.get(b.id)-fresh.get(a.id));const pages=Math.ceil(list.length/48);inventoryPage=Math.min(inventoryPage,Math.max(0,pages-1));$('#collectionGrid').innerHTML=list.length?list.slice(inventoryPage*48,(inventoryPage+1)*48).map(s=>card(s,true)).join(''):`<div class="empty-state">${own.length?'Ничего не найдено. Измени поиск или фильтр.':'Здесь пока пусто. Открой кейс, чтобы пополнить коллекцию.'}</div>`;pagination($('#inventoryPagination'),inventoryPage,pages,p=>{inventoryPage=p;renderInventory();window.scrollTo(0,0);});}
// The grid of all cases is drawn when its page is opened, and its pictures are fetched as they come near the screen:
// the home page does not ask for 27 pictures nobody is looking at.
// A card: the name, the picture, one sticker of each rarity, how much of the collection is gathered (that line is the
// way to the whole collection), the shield mark, the price and the button. A click or a tap on the picture or on the
// small stickers opens the case as the button does. For the keyboard and a screen reader the button is the one way
// in: the picture is not a second and a third stop that do the same. The case that is free today carries the free
// entry as a label on its picture; it stands outside the picture's own element, so a press on it is one action.
function renderCases(){if(activeTab!=='cases')return;const q=query($('#caseSearch')).toLowerCase(),family=$('#caseFamily').value,list=collections.filter(c=>(!q||c.name.toLowerCase().includes(q))&&(!family||c.family===family));$('#casesGrid').innerHTML=list.map(c=>`<article class="case-card" style="--case-glow:${c.color};--case-accent:${caseAccent(c)}"><h2>${esc(c.name)}</h2><div class="case-open" data-case="${esc(c.id)}" title="${c.hero?`Внутри — ${esc(c.hero.label)}. `:''}Нажми, чтобы открыть кейс"><div class="case-art">${caseArtwork(c,true)}</div><div class="drop-miniatures">${c.preview.map(s=>`<img loading="lazy" src="${esc(s.url)}" alt="${esc(s.name)}" title="${esc(s.name)} · ${RARITIES[s.rarity].label}" style="--rarity-color:${RARITIES[s.rarity].color}">`).join('')}</div></div>${daily?.collectionId===c.id?'<button class="daily-entry" data-daily type="button" hidden></button>':''}<div class="case-meta"><button class="text-button" data-browse="${esc(c.id)}" title="Посмотреть все ${stickersCount(c.count)}"><span data-progress="${esc(c.id)}"></span></button>${shieldMark(c)}</div><div class="case-card-bottom"><span class="price"><i>◎</i> ${num(c.cost)}</span><button class="primary" data-case="${esc(c.id)}">Открыть кейс</button></div></article>`).join('')||'<p class="empty-state">Таких коллекций пока нет.</p>';renderRetention();}
// The whole catalog again, from the catalog of one collection: «Каталог» in the menu and the button over the title. The
// other filters go too, as they do on the way in (browseCollection): what opens is every sticker there is.
function wholeCatalog(){for(const id of ['catalogCollection','catalogSearch','catalogRarity'])$('#'+id).value='';catalogPage=0;setTab('catalog');}
$('#catalogAll').onclick=wholeCatalog;
function browseCollection(id){$('#catalogCollection').value=id;$('#catalogSearch').value='';$('#catalogRarity').value='';catalogPage=0;setTab('catalog');}
async function loadCatalog(){const seq=++catalogSerial,q=catalogAsked=query($('#catalogSearch')),c=$('#catalogCollection').value,r=$('#catalogRarity').value;const selectedCase=collections.find(s=>s.id===c);$('#catalogTitle').textContent=selectedCase?selectedCase.name:'Каталог стикеров';$('#catalogOpenCase').hidden=!selectedCase;$('#catalogAll').hidden=!c;$('#catalogEyebrow').hidden=!!c;$('#catalogOpenCase').onclick=()=>openCase(c);$('#catalogGrid').classList.add('loading');try{const d=await api(`catalog?${new URLSearchParams({collection:c,q,rarity:r,page:catalogPage})}`);if(seq!==catalogSerial)return;remember(d.stickers);$('#catalogFound').textContent=stickersCount(d.total);$('#catalogGrid').innerHTML=d.stickers.length?d.stickers.map(s=>card(s,false)).join(''):'<p class="empty-state">Стикеры не найдены.</p>';pagination($('#catalogPagination'),catalogPage,d.pages,p=>{catalogPage=p;loadCatalog();window.scrollTo(0,0);});}catch(e){toast(e.message);}finally{if(seq===catalogSerial)$('#catalogGrid').classList.remove('loading');}}
// catalogAsked: the search the catalog on screen was asked with; typing that changes nothing in it (a space) asks nothing.
let searchTimer,catalogAsked='';for(const id of ['catalogSearch','catalogCollection','catalogRarity'])$('#'+id).addEventListener(id.includes('Search')?'input':'change',()=>{if(id==='catalogSearch'&&query($('#catalogSearch'))===catalogAsked)return;catalogPage=0;if(id==='catalogCollection')mark();clearTimeout(searchTimer);searchTimer=setTimeout(loadCatalog,200);});for(const id of ['inventorySearch','inventoryCollection','inventoryRarity','inventorySort'])$('#'+id).addEventListener(id.includes('Search')?'input':'change',()=>{inventoryPage=0;renderInventory();});$('#caseSearch').oninput=renderCases;$('#caseFamily').onchange=renderCases;
const standing=h=>h<1?'меньше часа':h<48?`${Math.floor(h)} ч`:`${Math.floor(h/24)} сут`;
// One plain line in place of the three lists while there is nothing to put under their headings: the lists are being
// read, the read failed, or the server does not know this browser yet (the «не робот» step is still going; when it is
// done the lists are read by themselves).
async function showLeaders(){const box=$('#leadersDialog'),plain=text=>{box.classList.add('plain');$('#killersList').innerHTML=$('#pastersList').innerHTML='';$('#leadersList').innerHTML=`<li class="none">${esc(text)}</li>`;};showDialog(box);if(guest)return plain(cookieless||joinFailed?guestNote():'Лидеры появятся через секунду — сразу после проверки «не робот».');plain('Загрузка…');try{const d=await api('leaders',{});remember(d.stickers);box.classList.remove('plain');const day=(list,none)=>list.map(l=>`<li><div><span>${avatarTag(l.owner,l.avatar)}${esc(l.nick||'Игрок')}${badgeTag(l.badge)}${l.club?' ★ клуб':''}</span><b>${num(l.n)}</b></div></li>`).join('')||`<li class="none">${none}</li>`;$('#killersList').innerHTML=day(d.today.killers,'Сегодня ещё никто никого не добил.');$('#pastersList').innerHTML=day(d.today.pasters,'Сегодня ещё никто не клеил.');$('#leadersList').innerHTML=d.leaders.map(l=>{const s=stickers.get(l.stickerId);return `<li><button type="button" data-jump="${l.x},${l.y}"><img src="${esc(s?.url||'')}" alt=""><span><strong>${esc(s?.name||'Стикер')}</strong><small>${avatarTag(l.owner,l.avatar)}${esc(l.nick||'Игрок')}${badgeTag(l.badge)}${l.club?' ★ клуб':''}${l.shielded?' · под щитом':''}</small></span><b>${standing(l.hours)}</b></button></li>`;}).join('')||'<li>На стене пока пусто.</li>';}catch(e){plain(e.message);}}
$('#chargeButton').onclick=async()=>{if(chargeBusy)return;chargeBusy=true;renderCharge();try{const d=await asked(action('charge',{}));toast(`Бесплатные стикеры: +${d.stickers.length} шт. в инвентаре.`);eventLog(`Бесплатные стикеры: получено ${d.stickers.length} шт.`);refreshState().catch(()=>{});}catch(e){toast(e.message);await refreshState().catch(()=>{});}finally{chargeBusy=false;renderCharge();}};
$('#headerLeaders').onclick=showLeaders;$('#leadersClose').onclick=()=>$('#leadersDialog').close();
$('#leadersList').addEventListener('click',e=>{const b=e.target.closest('[data-jump]');if(!b)return;const [x,y]=b.dataset.jump.split(',').map(Number);$('#leadersDialog').close();setTab('wall');camera={x,y,zoom:1};zoomTo(1);});
function showRules(){showDialog($('#rulesDialog'));}$('#headerRules').onclick=showRules;$('#rulesClose').onclick=()=>$('#rulesDialog').close();$('#rulesTable').innerHTML=Object.values(RARITIES).map(r=>`<tr><td style="color:${r.color}">${r.label}</td><td>${num(r.hp)}</td><td>${hours(r.shieldHours)}</td><td>${hours(Math.round(r.shieldHours*579/149*10)/10)}</td></tr>`).join('');
let featuredCaseIndex=0;
let featuredCaseTransition=null;
// The home page fetches the case pictures it is about to show and no others: the slide's own and its two neighbours'.
// A picture is asked for once and kept (decoded, so the slide does not blink in); one that failed is asked for again.
const caseArt=new Map();
function warmCaseArt(c){const url=caseArtUrl(c);let im=caseArt.get(url);if(!im||im.failed){im=new Image();im.decoding='async';im.onload=()=>{im.decode?.().catch(()=>{});};im.onerror=()=>{im.failed=true;};im.src=url;caseArt.set(url,im);}return im;}
const caseArtReady=c=>{const im=warmCaseArt(c);return !!im.complete&&im.naturalWidth>0;};
const featuredNeighbour=delta=>collections[(((featuredCaseIndex+delta)%collections.length)+collections.length)%collections.length];
// Autoplay moves on only to a picture that has arrived, so a slide never comes in blank; on a slow connection the
// current slide stays for another turn. A picture that keeps failing holds the carousel three turns at most.
let featuredHeld=0;
function autoAdvance(){const next=featuredNeighbour(1);if(next&&!caseArtReady(next)&&++featuredHeld<=3)return;featuredHeld=0;shiftFeaturedCase(1);}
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
 if(collections.length>1)for(const delta of [1,-1])warmCaseArt(featuredNeighbour(delta));
 // The five possible stickers under the slide are seen in the stacked layout alone (a phone held upright); the wide
 // layout hides them. Their pictures are lazy: a browser fetches a lazy picture only where it is laid out.
 slide.innerHTML=`<div class="case-feature"><div data-case="${esc(c.id)}" class="case-render" aria-hidden="true">${caseArtwork(c)}</div><div class="case-copy"><h3 title="${esc(c.name)}">${esc(c.name)}</h3><p>${c.hero?`Внутри — ${esc(c.hero.label)}`:`${stickersCount(c.count)} · ${shieldTimes(c)}`}</p><div class="case-actions"><span class="price"><i>◎</i> ${num(c.cost)}</span><button class="primary" data-case="${esc(c.id)}">Открыть кейс</button></div><span class="case-progress" data-progress="${esc(c.id)}"></span><button class="daily-entry" data-daily="${esc(c.id)}" type="button" hidden></button></div></div><h3 class="subheading">Возможные стикеры</h3><div class="odds">${c.preview.map(s=>`<article style="--rarity-color:${RARITIES[s.rarity].color}"><div class="odds-art"><img loading="lazy" src="${esc(s.url)}" alt="${esc(s.name)}"><span>${RARITIES[s.rarity].label}</span></div><strong title="${esc(s.name)}">${esc(s.name)}</strong></article>`).join('')}</div>`;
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
 advance:autoAdvance,
 onPlaying:playing=>{const progress=$('#featuredCaseProgress'),button=$('#featuredCaseAuto');progress.getAnimations().forEach(a=>a.cancel());progress.dataset.playing=String(playing);if(playing)progress.animate([{transform:'scaleX(0)'},{transform:'scaleX(1)'}],{duration:CASE_CAROUSEL_INTERVAL,easing:'linear'});$('#featuredCasePosition').setAttribute('aria-live',playing?'off':'polite');button.textContent=featuredUserPaused?'▶':'Ⅱ';button.setAttribute('aria-pressed',String(featuredUserPaused));button.setAttribute('aria-label',featuredUserPaused?'Включить автопрокрутку кейсов':'Приостановить автопрокрутку кейсов');}
});
$('#featuredCaseAuto').onclick=()=>{featuredUserPaused=!featuredUserPaused;featuredAutoplay.refresh();};
$('#featuredCase').addEventListener('pointerenter',()=>{featuredHovered=true;featuredAutoplay.refresh();});
$('#featuredCase').addEventListener('pointerleave',()=>{featuredHovered=false;featuredAutoplay.refresh();});
for(const event of ['focusin','focusout'])$('#featuredCase').addEventListener(event,()=>queueMicrotask(()=>featuredAutoplay.refresh()));
new IntersectionObserver(entries=>{featuredCaseVisible=entries[0].isIntersecting&&entries[0].intersectionRatio>=.35;featuredAutoplay.refresh();},{threshold:[0,.35]}).observe($('#featuredCase'));
// The carousel redraws its slide with empty slots for the collection count and the daily case: fill them each time.
new MutationObserver(renderRetention).observe($('#featuredCaseSlide'),{childList:true});
// A dialog opened or closed: the carousel waits behind an open one, the page behind it does not scroll (a dialog
// scrolled past its end used to scroll the page), and the toast moves to where it can be seen.
const carouselDialogObserver=new MutationObserver(()=>{featuredAutoplay.refresh();document.body.classList.toggle('modal-open',!!document.querySelector('dialog[open]'));toastHome();});
document.querySelectorAll('dialog').forEach(d=>carouselDialogObserver.observe(d,{attributes:true,attributeFilter:['open']}));
document.addEventListener('visibilitychange',()=>featuredAutoplay.refresh());
function renderFavorites(){
 const strip=$('#featuredStickers'),scrollLeft=strip.scrollLeft;
 const rank=s=>Object.keys(RARITIES).indexOf(s.rarity);
 const own=[...stickers.values()].filter(s=>inventory[s.id]>0).sort((a,b)=>rank(b)-rank(a)||a.name.localeCompare(b.name));
 const list=own;
 strip.innerHTML=list.length?list.map(s=>{
  const owned=inventory[s.id]>0;
  return `<button class="favorite-card ${armed===s.id?'active':''}" data-rarity="${s.rarity}" ${owned?`data-arm="${esc(s.id)}"`:`data-browse="${esc(s.collectionId)}"`} style="--rarity-color:${RARITIES[s.rarity].color};--rarity-glow:${RARITIES[s.rarity].color}55" title="${owned?'Наклеить':'Посмотреть в коллекции'} ${esc(s.name)}"><div class="favorite-art"><img loading="lazy" src="${esc(s.url)}" alt="${esc(s.name)}"></div><h3>${esc(s.name)}</h3><p>${RARITIES[s.rarity].label} · ${num(s.hp)} HP</p><div class="favorite-meta"><b>Щит ${hours(s.shieldHours)}</b><span>${owned?`×${num(inventory[s.id])}`:'В кейсе'}</span></div></button>`;
 }).join(''):'<div class="empty-favorites">Пока нет стикеров для наклейки. <button class="text-button" data-tab="cases">Выбрать кейс →</button></div>';
 strip.scrollLeft=scrollLeft;
}
$('#featuredStickers').addEventListener('wheel',stripWheelTurn,{passive:false});
// The wheel turns the strip a card at a time. Over an arrow, which lies on the strip but is not inside it, a sideways
// swipe is counted too: there the browser would scroll nothing by itself and may take the swipe for «back».
function stripWheelTurn(e){stripAim=null;const strip=$('#featuredStickers'),sideways=Math.abs(e.deltaX)>=Math.abs(e.deltaY);if(strip.scrollWidth<=strip.clientWidth||sideways&&e.currentTarget===strip)return;e.preventDefault();stripWheel+=sideways?e.deltaX:e.deltaY;if(Math.abs(stripWheel)<50)return;const card=strip.querySelector('.favorite-card');strip.scrollBy({left:Math.sign(stripWheel)*((card?.offsetWidth||82)+STRIP_GAP),behavior:'smooth'});stripWheel=0;}
// Whole tiles only: pick how many fit and let CSS stretch them to fill the row exactly.
const STRIP_GAP=8,STRIP_TILE=82;let stripWheel=0;
new ResizeObserver(([entry])=>{const width=entry.contentRect.width;if(width)entry.target.style.setProperty('--fit',Math.max(1,Math.floor((width+STRIP_GAP)/(STRIP_TILE+STRIP_GAP))));stripArrows();}).observe($('#featuredStickers'));
// The strip's arrows: the strip shows no scrollbar, and without them nothing said that it holds more than is in sight.
// One is shown while a card is out of sight that way, none when the strip is empty or all of it fits. They are set
// again whenever that may have changed: the strip was scrolled (by an arrow, a finger, the wheel), drawn again (seen
// by an observer: renderFavorites knows nothing of the arrows), or got another size (the observer above).
// A press turns the strip so that the first card not wholly in sight on that side becomes the first whole one on the
// other, standing clear of the arrow there (the strip's scroll-padding in wallfirst.css); every card is seen whole at
// some stop. Presses in a row add up (stripAim: where the turn under way is going).
// STRIP_LINGER: an arrow that is needed no more fades at once, but for that long after its last press it stays and
// takes presses: at the end of the strip the next click of a series fell on the card under the arrow and took that
// sticker in hand. When an arrow goes, the keyboard's place goes to the strip, which the arrow keys scroll.
// Under a finger on a phone held upright the arrows are not drawn (wallfirst.css says why): the strip's edge fades on
// the side this function finds stickers hidden on, and a tap there is the card's, since no arrow lies where it fell.
const STRIP_LINGER=1200,stripArrow=[...document.querySelectorAll('[data-strip-turn]')],stripPressed=new Map();let stripAim=null,stripSettle,stripFrame,stripLate;
function stripArrows(){
 const strip=$('#featuredStickers'),cards=strip.querySelectorAll('.favorite-card'),box=strip.getBoundingClientRect();
 const out={'-1':cards.length?box.left-cards[0].getBoundingClientRect().left:0,'1':cards.length?cards[cards.length-1].getBoundingClientRect().right-box.right:0};
 for(const b of stripArrow){
  if(out[b.dataset.stripTurn]>2){if(b.hidden||b.classList.contains('spent')){b.hidden=false;b.classList.remove('spent');}continue;}
  if(b.hidden)continue;
  const wait=(stripPressed.get(b)??-STRIP_LINGER)+STRIP_LINGER-performance.now();
  if(wait>0){b.classList.add('spent');clearTimeout(stripLate);stripLate=setTimeout(stripArrows,wait);continue;}
  const focused=document.activeElement===b;b.hidden=true;b.classList.remove('spent');if(focused)strip.focus({preventScroll:true});
 }
}
function stripTurn(b){
 stripPressed.set(b,performance.now());
 const strip=$('#featuredStickers'),cards=strip.querySelectorAll('.favorite-card'),way=Number(b.dataset.stripTurn);
 if(b.classList.contains('spent')||!cards.length)return stripArrows();
 const first=cards[0].getBoundingClientRect(),origin=first.left-strip.getBoundingClientRect().left+strip.scrollLeft,pitch=cards[1]?cards[1].getBoundingClientRect().left-first.left:first.width,gap=pitch-first.width;
 const from=stripAim??strip.scrollLeft,max=strip.scrollWidth-strip.clientWidth,clear=parseFloat(getComputedStyle(strip).scrollPaddingLeft)||0,room=strip.clientWidth-b.offsetWidth;
 const card=way>0?Math.floor((from+room-origin+gap+.5)/pitch):Math.ceil((from+b.offsetWidth-origin-.5)/pitch)-Math.floor((room-clear+gap+.5)/pitch);
 let to=card<=0?0:Math.min(origin+card*pitch-clear,max);
 if((to-from)*way<1)to=Math.max(0,Math.min(max,from+way*pitch));
 stripAim=to;strip.scrollTo({left:to,behavior:stripGlide()});stripSettled();
}
// The turn is over when the strip stops at the place it was sent to, or, in a browser that does not say when a scroll
// has ended, a second after it last moved; the next press then starts from where the strip stands.
function stripSettled(){clearTimeout(stripSettle);stripSettle=setTimeout(()=>{stripAim=null;},1000);}
$('#featuredStickers').addEventListener('scrollend',e=>{const strip=e.currentTarget;if(stripAim!==null&&Math.abs(strip.scrollLeft-Math.min(stripAim,strip.scrollWidth-strip.clientWidth))<=4)stripAim=null;});
const stripGlide=()=>matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
// A press on an arrow is taken here, on its way down to whatever was pressed, and goes no further: not to a card and
// not to the page's own handler of clicks. Under a finger the arrows let touches through (pointer-events in
// wallfirst.css), so that a swipe which starts on one still drags the strip; the tap then arrives as a click on the
// card under the arrow, and it is the arrow's by where it fell. A card pressed from the keyboard is the card's.
const stripArrowAt=e=>e.target.closest('[data-strip-turn]')||stripArrow.find(b=>{if(b.hidden)return false;const r=b.getBoundingClientRect();return e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom;});
$('#featuredStickers').parentElement.addEventListener('click',e=>{const b=e.detail?stripArrowAt(e):e.target.closest('[data-strip-turn]');if(!b)return;e.preventDefault();e.stopPropagation();stripTurn(b);},true);
// A press anywhere else on the strip, and the wheel, end the turn under way: the strip is the player's hand's again.
$('#featuredStickers').parentElement.addEventListener('pointerdown',e=>{if(!stripArrowAt(e))stripAim=null;});
for(const b of stripArrow)b.addEventListener('wheel',stripWheelTurn,{passive:false});
$('#featuredStickers').addEventListener('scroll',()=>{stripSettled();cancelAnimationFrame(stripFrame);stripFrame=requestAnimationFrame(stripArrows);},{passive:true});
// Every answer about the account draws the strip again, and that stops a turn half-way: the first click into the
// window fell on an arrow, the account was read again, and the strip stood where the answer had caught it. A turn
// under way is sent on to its place again, two frames later: until the new cards are laid out the browser stops any glide.
new MutationObserver(()=>{stripArrows();if(stripAim===null)return;stripSettled();requestAnimationFrame(()=>requestAnimationFrame(()=>{if(stripAim!==null)$('#featuredStickers').scrollTo({left:stripAim,behavior:stripGlide()});}));}).observe($('#featuredStickers'),{childList:true});
// A card reached by the keyboard must be seen. The browser brings a hidden one into sight by itself, but one that is
// cut by the edge of the strip or lies under an arrow it leaves there: such a card is made the first whole one.
$('#featuredStickers').addEventListener('focusin',e=>{const strip=e.currentTarget,c=e.target.closest('.favorite-card');if(!c||!c.matches(':focus-visible'))return;const box=strip.getBoundingClientRect(),r=c.getBoundingClientRect(),clear=parseFloat(getComputedStyle(strip).scrollPaddingLeft)||0;if(r.left>=box.left+(c.previousElementSibling?clear:0)-1&&r.right<=box.right-(c.nextElementSibling?clear:0)+1)return;strip.scrollTo({left:strip.scrollLeft+r.left-box.left-clear,behavior:stripGlide()});});
function beep(freq=600,duration=.018,volume=.025,wave='sine'){if(!sound)return;try{audioContext??=new AudioContext();const osc=audioContext.createOscillator(),gain=audioContext.createGain();osc.connect(gain);gain.connect(audioContext.destination);osc.type=wave;osc.frequency.value=freq;gain.gain.setValueAtTime(volume,audioContext.currentTime);gain.gain.exponentialRampToValueAtTime(.001,audioContext.currentTime+duration);osc.start();osc.stop(audioContext.currentTime+duration);}catch{}}
$('#soundToggle').onclick=()=>{sound=!sound;const b=$('#soundToggle');b.setAttribute('aria-pressed',String(sound));b.setAttribute('aria-label',sound?'Выключить звук открытия':'Включить звук открытия');b.title=sound?'Звук открытия включён':'Звук открытия выключен';if(sound)beep();};
// A sticker of the reel: a dark card with the picture, the name, the rarity in words and a bar in the rarity's colour.
function reelItem(s){const r=RARITIES[s.rarity];return `<article class="reel-item" data-rarity="${s.rarity}" style="--rarity-color:${r.color}"><img src="${esc(s.url)}" alt="${esc(s.name)}" decoding="async" draggable="false"><span>${esc(s.name)}</span><small>${r.label}</small></article>`;}
// Under the reel, over the buttons: all the dialog says about chances (the owner's decision of 12 October 2026). One
// caption and under it a bar that fills with every paid case of this price and is full when the next one gives a
// legendary for certain (guaranteeBar of rules.js). No odds and no numbers: how many cases are left is the tooltip of
// the line and what a screen reader says. A free opening leaves the bar as it is.
// It is drawn when the dialog opens and again when a win is shown — not when the server's answer comes, which is
// before the reel has stopped: a bar back at its start would give a legendary away. restart: the win is a legendary
// from a paid case. Then the bar first fills up, and a moment later it is the bar of the next run, drawn from what
// was known as the win was shown: an opening started meanwhile is not given away by it either.
const LUCK_PAUSE=900;
let luckTimer=0;
function renderCaseLuck(restart=false){const el=$('#caseLuck'),bar=guaranteeBar(guarantee[currentCase.cost]),show=()=>el.style.setProperty('--fill',bar.fill.toFixed(4));clearTimeout(luckTimer);el.title=bar.hint;el.setAttribute('aria-label',bar.hint);el.classList.toggle('still',spinState!=='won');if(restart){el.style.setProperty('--fill','1');luckTimer=setTimeout(show,LUCK_PAUSE);}else show();}
// What the dialog says in sentences. A notice (a refusal, a lost connection, the reminder to save) is a line under the
// reel, #caseDescription, there only while there is one. What happens with the reel is shown by the reel: those
// sentences, and the one about a prize, are for a screen reader alone (caseSays).
const caseSays=text=>{$('#caseStatus').textContent=text;};
// A case whose contents did not load (a lost request) leaves the button as «Повторить загрузку»: nothing stays switched off.
// Two pages of the case are read: its most popular stickers, where the rare ones are, and its common ones, which
// the first page has next to none of. The reel is made of both (poolReel). A second press while they are on their
// way asks for nothing more.
// seq: an answer or a failure that belongs to an earlier opening of the dialog changes nothing in the one on screen.
async function openCase(id){if(spinState==='spinning'){if(!dialog.open)dialog.showModal();return;}if(spinState==='loading'&&dialog.open&&currentCase?.id===id)return;currentCase=collections.find(c=>c.id===id);if(!currentCase)return;const c=currentCase,seq=++caseSerial;$('#caseStage .case-render').innerHTML=caseArtwork(c);spinState='loading';win=null;$('#openAgainButton').hidden=true;renderCaseWallet();dialog.classList.remove('spinning','won','again');$('#winnerReveal').hidden=true;$('#revealButton').disabled=true;$('#revealButton').textContent='Загружаем коллекцию…';$('#revealButton').title='';$('#caseTitle').textContent=c.name;$('#caseShield').innerHTML=shieldMark(c);$('#caseProgress').dataset.progress=c.id;$('#caseProgress').textContent=progress(c);$('#viewCaseContents').title=`Посмотреть все ${stickersCount(c.count)}`;$('#caseDescription').textContent='';caseSays('');renderCaseLuck();$('#viewCaseContents').disabled=false;$('#dialogClose').disabled=false;reelIndex=-1;$('#reelTrack').style.transform='translateX(0)';$('#reelTrack').innerHTML='';showDialog(dialog,id);try{const [top,plain]=await Promise.all([api('catalog?collection='+encodeURIComponent(id)),api(`catalog?collection=${encodeURIComponent(id)}&rarity=common`)]);if(seq!==caseSerial||!dialog.open)return;poolReel([...top.stickers,...plain.stickers,...c.preview]);layReel(freeOddsOf(c)||c.odds);spinState='idle';armReveal();}catch(e){if(seq!==caseSerial||!dialog.open)return;spinState='error';$('#caseDescription').textContent=e.message;$('#revealButton').textContent='Повторить загрузку';$('#revealButton').disabled=false;}}
$('#viewCaseContents').onclick=()=>{if(spinState==='spinning')return;dialog.close();browseCollection(currentCase.id);};$('#dialogClose').onclick=()=>{if(spinState!=='spinning')dialog.close();};dialog.addEventListener('cancel',e=>{if(spinState==='spinning')e.preventDefault();});
// Escape (or the phone's Back) pressed twice closes a dialog whatever `cancel` said: the browser lets a page refuse only
// once. While the reel runs the dialog is put back at once, so the reel is never left running unseen with its win
// never shown; and the end of the reel opens the dialog itself if it is still closed for any reason.
dialog.addEventListener('close',()=>{if(spinState==='spinning')dialog.showModal();});
// A tap on the dimmed backdrop closes a dialog: such a click lands on the dialog element itself, outside its box.
// The press has to start there too, so selecting text and letting go outside the box closes nothing.
function closeOnBackdrop(d,allowed=()=>true){let pressed=false;const outside=e=>{if(e.target!==d)return false;const r=d.getBoundingClientRect();return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom;};d.addEventListener('pointerdown',e=>{pressed=outside(e);});d.addEventListener('click',e=>{if(pressed&&outside(e)&&allowed())d.close();pressed=false;});}
closeOnBackdrop(dialog,()=>spinState!=='spinning');for(const id of ['rulesDialog','leadersDialog','reportDialog','saveDialog','questsDialog','payDialog','avatarDialog'])closeOnBackdrop($('#'+id));
// The opening button: free while today's daily case is unclaimed and this is its case, or while the streak's free
// opening waits and this is a case of its price; otherwise the price.
// A guest has no coins yet: the button waits for the «не робот» step and says so, then acceptAccount() calls this again.
// Short of coins, a button says how many are missing; the sentence is its tooltip (shortBy, shortHint).
function armReveal(){const c=currentCase,free=freeWay(c),b=$('#revealButton');if(guest){b.disabled=true;b.textContent=guestNote();b.title='';return;}const short=!free&&balance<c.cost;b.disabled=short;b.textContent=free?'Открыть бесплатно':short?shortBy(c):`Открыть за ${num(c.cost)} ◎`;b.title=free==='streak'?STREAK_CASE:free?'Бесплатный кейс дня':short?shortHint(c):'';}
const shortBy=c=>`Не хватает ${num(c.cost-balance)} ◎`,shortHint=c=>`Недостаточно монет: кейс стоит ${num(c.cost)} ◎, у тебя ${num(balance)} ◎`;
// The reel. The strip of stickers stands with its left end under the marker (cases.css: left:50%) and is moved by a
// share of its own length: sticker i, the point s of the way across it, is under the marker at -(i+s)/REEL_TILES of the
// length. A share is the same sticker at any size, so nothing is measured: when a phone is turned or a window resized
// while the reel runs, the browser lays the strip out anew and the running animation is on the same stickers. (The
// stops used to be measured in pixels, at first once, and after a turn the marker stood on another sticker than the
// prize.) At rest the sticker at reelIndex is under the marker: the fifth before a run, the prize after it.
// reel: the stickers of the strip, in order. REEL_EDGE: how near to a sticker's edge the marker may come to rest.
const REEL_TILES=53,REEL_START=4,REEL_STOP=48,REEL_EDGE=.08,REEL_TIME=5200,REEL_BEAT=260,REEL_LAST=900;
let reelIndex=-1,reel=[];
const reelAt=(i,s=.5)=>`translateX(${-(i+s)/REEL_TILES*100}%)`;
// How far along its way the reel is at each 1/64 of its time: a short push, then one long slowing down with the speed
// falling as (1-t)^1.5. The first half of the time is a blur; in the last two seconds the stickers pass the marker
// one by one, each slower than the one before, and the last edge goes by about a second before the stop or less.
const REEL_PATH=(()=>{const steps=64,fine=16,path=[0];let sum=0;for(let k=1;k<=steps*fine;k++){const t=(k-.5)/(steps*fine);sum+=Math.min(1,t/.035)*(1-t)**1.5;if(k%fine===0)path.push(sum);}return path.map(v=>v/sum);})();
const reelWay=t=>{const x=Math.min(1,Math.max(0,t))*(REEL_PATH.length-1),k=Math.min(REEL_PATH.length-2,Math.floor(x));return REEL_PATH[k]+(REEL_PATH[k+1]-REEL_PATH[k])*(x-k);};
// stop: where across the prize the marker comes to rest, drawn anew for each run from its whole width but the very
// edges. So the reel may end a hair from the next sticker, and that is the only kind of near miss there is.
const reelPlace=(stop,way)=>REEL_START+.5+(REEL_STOP+stop-REEL_START-.5)*way;
const reelFrames=stop=>REEL_PATH.map(way=>({transform:reelAt(reelPlace(stop,way),0)}));
// What the reel is made of. Every sticker of the strip but the prize is a draw of its own, made the way the case makes
// it: a rarity by the odds of this opening, then any sticker of that rarity the page has. So the strip shows the case
// as it drops: mostly common, and a legendary passing by is as rare a sight as a legendary is. (It used to be filled
// from the fourteen most popular stickers of the case: nearly all legendary and epic, and the one common was the prize.)
// casePool: by rarity, a few of the stickers the page was told of; their pictures are fetched and decoded when the
// dialog opens, and every strip of this dialog is drawn from them.
const REEL_KINDS={common:16,rare:9,epic:5,legendary:3,mythic:2};
const some=(list,n)=>{const a=[...list];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a.slice(0,n);};
function poolReel(known){remember(known);casePool=Object.fromEntries(Object.keys(RARITIES).map(r=>[r,some(new Map(known.filter(s=>s.rarity===r).map(s=>[s.id,s])).values(),REEL_KINDS[r])]).filter(([,list])=>list.length));for(const s of Object.values(casePool).flat())image(s)?.decode().catch(()=>{});}
function reelDraw(odds){const pools=Object.entries(casePool);let roll=Math.random()*pools.reduce((sum,[r])=>sum+(odds[r]||0),0);for(const [r,list] of pools){roll-=odds[r]||0;if(roll<0)return list[Math.floor(Math.random()*list.length)];}return pools[0][1][0];}
// A new strip. The nine stickers around the marker stay as they stand, so that the reel runs on from where it
// stopped instead of jumping to another strip; the rest are drawn anew.
function layReel(odds){const kept=reelIndex<0?[]:reel.slice(reelIndex-REEL_START,reelIndex+REEL_START+1),track=$('#reelTrack');reel=Array.from({length:REEL_TILES},(_,i)=>kept[i]||reelDraw(odds));reelIndex=REEL_START;track.innerHTML=reel.map(reelItem).join('');track.style.transform=reelAt(REEL_START);}
// A tick, and a twitch of the marker, each time the edge of a sticker passes under it. Where the reel is comes from
// the animation's own clock and the same path, so the ticks follow the stickers and slow down with them. One a frame
// at most: a phone that drops frames hears fewer ticks, not a burst of late ones. Nothing is measured here either.
function reelTicks(stop,duration){const marker=$('.roulette-marker');let cell=REEL_START;(function tick(){if(spinState!=='spinning'||!spinAnimation)return;const t=Number(spinAnimation.currentTime||0)/duration,at=Math.floor(reelPlace(stop,reelWay(t)));if(at!==cell){cell=at;beep(1150-(at-REEL_START)*9,.03,.03,'triangle');marker.animate?.([{transform:'scaleX(3.5)'},{transform:'scaleX(1)'}],{duration:140,easing:'ease-out'});}if(t<1)requestAnimationFrame(tick);})();}
// A tap on the running reel takes it to its last second (REEL_LAST): the wait is shorter and nothing else is
// different. The prize is the one the server named, the reel comes to its stop by itself and the prize is shown as
// after a whole run; the dialog stays shut in the same way meanwhile. A tap does nothing before the server has
// answered, before the prize's picture has come (the reel would stop on a sticker without its face), in the last
// second, after the stop, and with reduced motion, where nothing runs.
function hurryReel(){const a=spinAnimation,end=a?.effect?.getComputedTiming?.().duration,picture=image(win);if(spinState==='spinning'&&end===REEL_TIME&&picture?.complete&&picture.naturalWidth>0&&Number(a.currentTime)<end-REEL_LAST)a.currentTime=end-REEL_LAST;}
$('#reelTrack').parentElement.addEventListener('click',hurryReel);
// The prize is one line: its rarity as a coloured mark, its name, «новый» for the first copy the account has ever had
// or how many there are now («×3»), and two marks, the shield and the strength. What used to be sentences under it
// (a new sticker, added to the inventory, the free one of the day) is the tooltip of that badge and is said to a
// screen reader (says); a sticker's damage is its HP by the rules and is not written a second time.
function prizeLine(s,d){const rarity=RARITIES[s.rarity].label,copies=inventory[s.id]||1,added=d.streak?'Бесплатный стикер за серию добавлен в твой инвентарь.':d.free?'Бесплатный стикер дня добавлен в твой инвентарь. Завтра будет ещё один.':d.fresh?'Новый стикер в коллекции! Он добавлен в твой инвентарь.':`Стикер добавлен в твой инвентарь. Теперь таких у тебя: ${num(copies)}.`,shield=`Щит ${hours(s.shieldHours)}: столько после наклейки стикер нельзя перекрыть`,strength=`Сила ${num(s.hp)} HP: столько выдерживает стикер и столько же снимает его удар`;
 return {html:`<span class="prize-name"><strong>${esc(s.name)}</strong><span class="prize-badge${d.fresh?' new':''}" title="${added}">${d.fresh?'новый':`×${num(copies)}`}</span></span><span class="prize-marks">${pill(SHIELD_ICON,hours(s.shieldHours),shield)}${pill(HEART_ICON,`${num(s.hp)} HP`,strength)}</span>`,says:`${rarity}: ${s.name}. ${added} ${shield}. ${strength}.`};}
// «Открыть ещё» is always a paid opening, as its words say, whatever still waits to be opened free: that is
// offered by the first button, when the dialog is opened anew.
// again: the run started by «Открыть ещё». Then the dialog keeps the shape it has with a prize on show: the same
// buttons at the same places (the pressed one says «Открываем…»), the chest stays away and the line of the last
// prize keeps its room. So in a row of openings nothing jumps, and the button stays under the finger.
async function spinCurrentCase(again=false){
 if(spinState!=='idle')return;spinState='spinning';$('#openAgainButton').hidden=!again;$('#openAgainButton').disabled=true;$('#revealButton').disabled=true;$('#viewCaseContents').disabled=true;$('#dialogClose').disabled=true;$(again?'#openAgainButton':'#revealButton').textContent='Открываем…';dialog.classList.add('spinning');dialog.classList.toggle('again',again);$('#caseDescription').textContent='';caseSays('Кейс открывается');
 try{const free=again?'':freeWay(currentCase),track=$('#reelTrack');
  const d=await asked(action(free==='daily'?'daily':free?'quests/open':'open',{collectionId:currentCase.id}));win=d.sticker;eventLog(free==='daily'?`Бесплатный кейс дня: получен «${win.name}»`:free?`Бесплатный кейс за серию: получен «${win.name}»`:`Из кейса «${currentCase.name}» получен «${win.name}»`);
  // The strip of this run is laid now, by the odds this very opening was drawn by. A paid opening's come with its
  // answer (d.weights: an account's first cases are luckier, and the page is told of one opening at a time); a free
  // one's the page knows. The nine stickers in sight stay as they stood while the server was asked.
  layReel(d.weights||free&&freeOddsOf(currentCase)||currentCase.odds);
  // The server has named the prize. It takes its place far along the strip, and its picture is fetched and decoded
  // while the reel is on its way there: a slow CDN cannot freeze the opening.
  reel[REEL_STOP]=win;track.children[REEL_STOP].outerHTML=reelItem(win);image(win)?.decode().catch(()=>{});
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches,duration=reduced?350:REEL_TIME,stop=reduced?.5:REEL_EDGE+Math.random()*(1-2*REEL_EDGE);
  caseSays('Твой стикер уже в этой ленте');beep(180,.15,.06);
  // With reduced motion nothing runs past: the prize comes up under the marker, calmly.
  spinAnimation=track.animate(reduced?[{transform:reelAt(REEL_STOP),opacity:0},{transform:reelAt(REEL_STOP),opacity:1}]:reelFrames(stop),{duration,easing:'linear',fill:'forwards'});
  if(!reduced)reelTicks(stop,duration);
  await Promise.race([spinAnimation.finished.catch(()=>{}),sleep(duration+300)]);if(!dialog.open)dialog.showModal();track.style.transform=reelAt(REEL_STOP,stop);spinAnimation.cancel();spinAnimation=null;
  // A beat with the marker where the reel stopped; then the prize is lifted out and brought to the middle, and the rest dims.
  if(!reduced)await sleep(REEL_BEAT);
  reelIndex=REEL_STOP;spinState='won';dialog.classList.remove('spinning');dialog.classList.add('won');dialog.dataset.drop=win.rarity;dialog.style.setProperty('--drop-color',RARITIES[win.rarity].color);track.style.transform=reelAt(REEL_STOP);track.children[REEL_STOP].classList.add('winning');const prize=prizeLine(win,d);$('#winnerReveal').hidden=false;$('#winnerReveal').innerHTML=prize.html;caseSays(prize.says);$('#revealButton').textContent='Забрать';$('#revealButton').title='Забрать в коллекцию: закрыть кейс и перейти к своим стикерам';$('#openAgainButton').hidden=false;renderCaseWallet();renderCaseLuck(win.rarity==='legendary'&&!d.free);$('#revealButton').disabled=false;$('#viewCaseContents').disabled=false;$('#dialogClose').disabled=false;
  // The rarer the prize, the longer the chime: one note for a common sticker, five for a mythic one.
  [659,784,988,1319,1568].slice(0,Object.keys(RARITIES).indexOf(win.rarity)+1).forEach((note,k)=>setTimeout(()=>beep(note,.28,.04),k*95));
 }catch(e){spinState='idle';dialog.classList.remove('spinning');$('#openAgainButton').hidden=true;$('#winnerReveal').hidden=true;$('#caseDescription').textContent=e.message;$('#viewCaseContents').disabled=false;$('#dialogClose').disabled=false;armReveal();await refreshState().catch(()=>{});if(spinState==='idle'&&dialog.open)armReveal();}
 // An opening that failed leaves nothing said about a reel that never ran: the notice is all there is to hear.
 finally{if(spinState!=='won')caseSays('');}
}
function renderCaseWallet(){
 $('#caseBalance').textContent=num(balance);
 if(!currentCase||spinState==='spinning')return;
 const button=$('#openAgainButton');
 button.textContent=balance<currentCase.cost?shortBy(currentCase):`Открыть ещё за ${num(currentCase.cost)} ◎`;
 button.disabled=spinState!=='won'||balance<currentCase.cost;
 button.title=balance<currentCase.cost?shortHint(currentCase):'Открыть тот же кейс';
}
$('#revealButton').onclick=()=>{
 if(spinState==='won'){dialog.close();setTab('collection');return;}
 if(spinState==='error')return openCase(currentCase.id);
 if(spinState==='idle'&&(guest||!freeWay(currentCase)&&balance<currentCase.cost))return armReveal();
 return spinCurrentCase();
};
$('#openAgainButton').onclick=()=>{
 if(spinState!=='won'||balance<currentCase.cost)return;
 spinState='idle';win=null;
 dialog.classList.remove('won');
 return spinCurrentCase(true);
};
// The browser's Back and Forward. Each place is an entry of the browser's history with an address of its own: a tab
// (/#collection, /#cases, /#catalog; the home page is the bare address) or the catalog of one collection
// (/#catalog/pepe-1). So is each open dialog, at the address of the place under it: Back closes the dialog and leaves
// the place, and on the first page of a visit Back has an entry of ours to go to instead of leaving the site. An entry
// is added only by the player's own press (setTab, showDialog, a collection chosen in the catalog), never on load, on
// a timer or in answer to Back: nobody is held on the site, and Chrome skips, as a trap, the entries of a page that
// adds one without a press.
// A dialog's entry lives as long as the dialog is open. Closed by ×, Esc, the backdrop or the phone's own Back, it is
// stepped back off (leave: that is all a page can do with an entry, and it stays ahead, where Forward opens the dialog
// again). Closed by a button that goes elsewhere («Состав коллекции», «Забрать в коллекцию»), it becomes the entry of
// that place. So Back never opens a dialog again and never needs a second press.
// entry(): the entry the page stands on, as the browser tells it: {tab, of, dialog, arg, i}. of: the collection the
// catalog shows there; dialog: the id of the dialog opened there; arg: what opens it again (the case, the sticker);
// i: the entry's place among ours, entryAt for the one the page stands on. leaving: when the step back off a closed
// dialog was asked for; what the player does before it lands (late) is written from where it lands, not from the
// entry being left. A step that never lands is forgotten.
const TABS=['wall','collection','cases','catalog'],LEAVE_LIMIT=1500;
function placeOf(hash){let [tab,of='']=hash.slice(1).split('/');try{of=decodeURIComponent(of);}catch{of='';}return TABS.includes(tab)?{tab,...(tab==='catalog'&&of&&{of})}:{tab:'wall'};}
const address=e=>location.pathname+location.search+(e.tab==='wall'?'':'#'+e.tab+(e.of?'/'+encodeURIComponent(e.of):''));
const entry=()=>{const s=history.state;return s&&TABS.includes(s.tab)?s:placeOf(location.hash);},isOpen=id=>!!id&&!!document.getElementById(id)?.open,onTheWay=()=>leaving>0&&performance.now()-leaving<LEAVE_LIMIT;
// The collection the catalog shows now. Until the collections have come the select cannot hold one: it is the entry's.
const shownOf=()=>activeTab!=='catalog'?'':collections.length?$('#catalogCollection').value:entry().of||'';
let entryAt=0,leaving=0,late=false,held=null,undone=false;const openedWith=new Map();
// A browser may refuse a write (Safari after a hundred in half a minute) or drop it without a word: then the page
// stands where it stood, and entryAt says so.
function write(how,want){try{history[how]({...want,i:how==='pushState'?entryAt+1:entryAt},'',address(want));}catch{}entryAt=entry().i??entryAt;}
// The player has moved: to a place (no argument) or into a dialog. Nothing is written when the entry already says so.
// stale: the page stands on the entry of a dialog that has just been closed. A move to another place or into another
// dialog takes that entry over; with nothing else to write, the dialog's own `close` steps back off it.
function mark(d,arg){if(onTheWay()){late=true;return;}const e=entry(),of=shownOf(),stale=!!e.dialog&&!isOpen(e.dialog),here=e.tab===activeTab&&(e.of||'')===of,same=here&&e.dialog===d?.id;if(d?same&&e.arg===arg:here)return;write(stale||same?'replaceState':'pushState',{tab:activeTab,...(of&&{of}),...(d&&{dialog:d.id,arg})});}
// Every dialog the player opens is opened here. The case dialog put back while the reel runs is not: its entry is still there.
function showDialog(d,arg){if(d.open)return;d.showModal();openedWith.set(d,arg);mark(d,arg);}
function leave(){if(onTheWay())return;leaving=performance.now();history.back();}
// After the case dialog's own `close` above, which puts the dialog back while the reel runs: then nothing is left.
for(const d of document.querySelectorAll('dialog'))d.addEventListener('close',()=>{if(!d.open&&entry().dialog===d.id&&!(d===dialog&&spinState==='spinning'))leave();});
// The catalog takes the collection its entry names. A name that is no collection (an address typed by hand, a
// collection since removed) is the whole catalog, and goes out of the address.
function followCatalog(e){const box=$('#catalogCollection'),of=e.of||'';if(!collections.length||box.value===of)return;box.value=of;catalogPage=0;if(box.value!==of){box.value='';write('replaceState',{...e,of:undefined});}}
// The page follows the entry it has come to: that entry's place, and that entry's dialog and no other.
const reopen={caseDialog:openCase,rulesDialog:showRules,leadersDialog:showLeaders,reportDialog:openReport,saveDialog:openSave,questsDialog:openQuests,payDialog:openPay,avatarDialog:openAvatar};
function arrive(e){for(const d of document.querySelectorAll('dialog[open]'))if(d.id!==e.dialog)d.close();if(e.tab!==activeTab||(e.of||'')!==shownOf()){if(e.tab==='catalog')followCatalog(e);showTab(e.tab);}if(e.dialog&&!isOpen(e.dialog)&&Object.hasOwn(reopen,e.dialog))reopen[e.dialog](e.arg);}
function catchUp(){mark();const d=[...document.querySelectorAll('dialog[open]')].at(-1);if(d)mark(d,openedWith.get(d));}
// Back, Forward, or a hash typed into the address by hand: that makes an entry without our mark, the newest one, and it
// gets the mark (an address we do not know becomes the home page's).
// Two kinds of step are taken back at once. While the reel runs the case dialog stays, and its entry with it: from
// wherever Back or Forward lands, the page returns to the entry it was on (held) and nothing on screen changes, so the
// win is shown and the next Back closes the dialog as always. And Forward onto the entry of a dialog that cannot be
// opened now (the cases have not loaded, the server offers no sign-in) is undone, once: left there, the next Back
// would change nothing on screen.
window.addEventListener('popstate',()=>{
 const from=entryAt,ours=history.state&&TABS.includes(history.state.tab),again=undone;undone=false;
 if(ours)entryAt=history.state.i;else{entryAt=from+1;write('replaceState',placeOf(location.hash));}
 const e=entry();
 if(leaving){leaving=0;if(late){late=false;return catchUp();}}
 if(spinState==='spinning'&&!isOpen(e.dialog)){held??=from;if(held!==entryAt)return history.go(held-entryAt);}else held=null;
 arrive(e);
 if(e.dialog&&!isOpen(e.dialog)&&!again&&from!==entryAt){undone=true;history.go(from-entryAt);}
});
// The page starts on the place its address names: /#cases opened directly, or reloaded there. The entry it was loaded
// on gets our mark, written over it and never added. A page loaded on the entry of a dialog (reloaded with one open)
// has no dialog: it steps back off that entry, as after ×.
{const e=entry();entryAt=e.i||0;if(e.dialog&&history.length>1)leave();else write('replaceState',{tab:e.tab,...(e.of&&{of:e.of})});if(e.tab!=='wall')showTab(e.tab,false);}
// The player is looking at this window again: its tab was hidden, or another window had the focus. Another tab or
// device of the same player may have spent coins and stickers meanwhile, and only then is the account read again:
// never on a timer. Both signs often come together (a tab switched to), so the two are one read.
let lookedAt=-1e9;
function lookAgain(){if(document.hidden||!owner||performance.now()-lookedAt<1000)return;lookedAt=performance.now();sync();refreshState().catch(()=>{});}
document.addEventListener('visibilitychange',()=>{if(!document.hidden){startup.run();lookAgain();}});window.addEventListener('focus',lookAgain);
// Start-up does not give up. The first two answers (the catalog and this player's state) are asked for until both come:
// after a failure or a request out of time a plain notice shows, and the next try follows by itself after a growing
// pause (2, 4, 8, 15 seconds, then every 30), or at once on «Повторить сейчас», when the browser reports the connection
// back, or when the tab is looked at again. Then the notice goes and the game starts, once and without a reload.
async function start([cat,state]){$('#startupNotice').hidden=true;collections=cat.collections;cheapestCase=cat.cheapestCase||0;dailyOdds=cat.dailyOdds||null;remember(cat.stickers);remember(collections.flatMap(c=>c.preview));acceptAccount(state);updateStats();payPane.shop(cat.pay);if(payOnStart)openPay(payOnStart);const options=collections.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');for(const id of ['catalogCollection','inventoryCollection'])$('#'+id).insertAdjacentHTML('beforeend',options);for(const id of ['catalogRarity','inventoryRarity'])$('#'+id).insertAdjacentHTML('beforeend',Object.entries(RARITIES).map(([k,r])=>`<option value="${k}">${r.label}</option>`).join(''));const families=new Map(collections.map(c=>[c.family,c.familyName]));$('#caseFamily').insertAdjacentHTML('beforeend',[...families].map(([id,n])=>`<option value="${esc(id)}">${esc(n)}</option>`).join(''));$('#caseSummary').textContent='В каждом кейсе — своя коллекция мемов.';renderSidebar();featuredAutoplay.refresh();renderCases();if(activeTab==='catalog'){followCatalog(entry());loadCatalog();}resize();await sync();firstVisitHint();if(state.saveHint&&hintDue('return'))toast('С возвращением! Нажми сюда, чтобы сохранить прогресс и не потерять стикеры.',openSave);if(state.guest)join(state.siteKey);}
// The «не робот» step makes the account. Its answer is for the session the request arrived with; when that is not the
// session this page started as, the state is read once more: a browser that keeps cookies gets the same account again,
// one that does not is a guest again under one more new id, and is told so instead of «Готово!». A browser that says
// itself that cookies are off is told at once, and no account is made that it could never come back to.
function join(siteKey){
 if(navigator.cookieEnabled===false)return needCookies();
 joinAsHuman(siteKey,token=>{asking();return api('join',{token}).finally(settled);}).then(async d=>{
  // The new account is the newest thing known about this browser, whatever read was on its way meanwhile.
  if(d.owner===owner)acceptAccount(d);
  else{let read=true;await refreshState().catch(()=>{read=false;});if(!read)acceptAccount(d);else if(guest)return needCookies();}
  toast(`Готово! На счету ${num(balance)} монет и стартовый набор стикеров.`);if($('#leadersDialog').open)showLeaders();
 }).catch(e=>{joinFailed=true;toast(e.message);if(dialog.open&&spinState==='idle'&&currentCase)armReveal();if($('#leadersDialog').open)showLeaders();});
}
$('#cookieClose').onclick=()=>{$('#cookieNotice').hidden=true;};
const startup=createRetry({attempt:()=>Promise.all([api('catalog'),api('state')]),done:start,
 trying:()=>{$('#startupRetry').disabled=true;},
 waiting:e=>{$('#startupText').textContent=(e instanceof TypeError?'Нет связи с сервером.':'Сервер сейчас не отвечает.')+' Пробую ещё раз…';$('#startupRetry').disabled=false;$('#startupNotice').hidden=false;}});
$('#startupRetry').onclick=()=>startup.run();window.addEventListener('online',()=>startup.run());
function firstVisitHint(){try{if(localStorage.getItem('sw-hint'))return;localStorage.setItem('sw-hint','1');}catch{return;}toast(matchMedia('(pointer:coarse)').matches?'Тяни стену пальцем, двумя — масштаб. Выбери стикер внизу и коснись стены, чтобы наклеить.':'Перетаскивай стену мышью, колесо — масштаб. Выбери стикер внизу и кликни по стене, чтобы наклеить.');}
// The countdown to the next free case; when it runs out, ask the server (its clock decides, not this one).
setInterval(()=>{if(document.hidden||!daily)return;if(!daily.available&&!daily.needsSignIn&&daily.nextAt&&now()>=daily.nextAt)refreshState().catch(()=>{});else renderRetention();},30000);
// The page's own fallback (index.html) waits for this flag: the game script and every module it imports have arrived
// and run, and from here on the game itself says when there is no connection. Set once, never cleared.
// The wall's poll is the same for everyone and needs no account: it goes out with the page's first two requests, so
// the squares of the first view can be asked for the moment the game starts.
window.gameStarted=true;
startup.run();wall.poll().catch(()=>{});setInterval(()=>{if(activeTab==='wall'&&!document.hidden&&!gesture&&!busy&&!wallLoading){sync();showTarget();}},7000);setInterval(()=>{if(activeTab==='wall'&&!document.hidden){showTarget();renderPlan();pictureWatch();drawSoon();}},1000);
