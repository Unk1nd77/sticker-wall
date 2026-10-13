// Tasks of the day, the streak of days and achievements, the part both clients share: what the server's view of them
// (`quests` in the account's state and in every answer of an action, see worker/quests.js) means for a page, and the
// panel in which a player sees them and presses «Забрать». Every number comes from the server; none is written here.
import {RARITIES,DAILY_WEIGHTS} from './rules.js';
const num=n=>Number(n||0).toLocaleString('ru-RU');
// Russian plural: 1 стикер, 2 стикера, 5 стикеров (and 11–14 стикеров, 21 стикер).
const plural=(n,[one,few,many])=>{const a=Math.abs(n)%100,b=a%10;return a>10&&a<20?many:b===1?one:b>1&&b<5?few:many;};
const untilNext=ms=>{if(ms<60000)return 'меньше минуты';const m=Math.ceil(ms/60000);return m<60?`${m} мин`:`${Math.floor(m/60)} ч ${m%60} мин`;};
// The same in one number, for the end of a heading: «17 ч», «42 мин».
const untilShort=ms=>{const m=Math.max(1,Math.ceil(ms/60000));return m<60?`${m} мин`:`${Math.floor(m/60)} ч`;};

// --- reading the view ---------------------------------------------------------------------------------------------
export const taskDone=t=>t.n>=t.of;
export const tasksDone=q=>q?q.tasks.filter(taskDone).length:0;
// The view is of a day that is over: its tasks are not today's any more, and nothing of it may be shown as today's.
export const questsStale=(q,now)=>!q||now>=q.nextAt;
// The free opening a streak of seven days gives is for any case of one price, while an opening waits.
export const streakFree=(q,c)=>!!q&&!!c&&q.streak.free>0&&c.cost===q.streak.cost;
// The odds of a free opening of a case, in percent: the two top rarities eight times rarer (the server draws by the
// same weights, over the rarities the case has).
export const freeOdds=c=>{const kinds=Object.keys(c.odds),sum=kinds.reduce((n,r)=>n+DAILY_WEIGHTS[r],0);return Object.fromEntries(kinds.map(r=>[r,+(DAILY_WEIGHTS[r]/sum*100).toFixed(4)]));};
// How many achievements the player has taken: the number of the mark by a nick.
export const badgeCount=q=>q?q.achievements.reduce((n,g)=>n+g.steps.filter(step=>step[2]===2).length,0):0;
// The mark by a nick: a sign and the number of achievements, nothing for a player who has none. The number is the
// server's; it is written as a number whatever arrived.
export const badgeTag=(n,cls='nick-badge')=>{const k=Math.floor(Number(n))||0;return k>0?`<span class="${cls}" title="Достижений: ${k}" aria-label="Достижений: ${k}">✦${k}</span>`:'';};
// The seven marks of the streak's ladder as they stand now. A mark is {coins (0: the free case), state}: 'paid',
// 'due' (counted, its prize not taken), 'next' (the day the next claimed task will count) or ''. today: the mark of
// today's day, counted already or still to be.
export function streakMarks(q){
 const s=q.streak,size=s.ladder.length,at=s.n?(s.n-1)%size+1:0,from=s.n-at;
 // The ladder shown is the one the streak stands on; a week just completed and all paid gives way to the next one.
 const turned=s.n>0&&at===size&&s.paid>=s.n&&!s.today,shown=turned?0:at,base=turned?s.n:from;
 return s.ladder.map((coins,i)=>{const day=base+i+1,state=i<shown?(day<=s.paid?'paid':'due'):i===shown&&!s.today?'next':'';return {coins,state,today:s.today?i===shown-1:i===shown};});
}
// Tasks finished in `after` that were not in `before`, the same player's same day: what an action has just earned.
export const finishedSince=(before,after)=>!before||!after||before.day!==after.day?[]:after.tasks.filter(t=>taskDone(t)&&!t.claimed&&!taskDone(before.tasks.find(b=>b.key===t.key)||t));

// --- the words ------------------------------------------------------------------------------------------------------
// The words of the main client; the XP client gives its own for the ones it says differently.
const stickers=n=>`${num(n)} ${plural(n,['стикер','стикера','стикеров'])}`,kinds=n=>`${num(n)} ${plural(n,['разный стикер','разных стикера','разных стикеров'])}`,fights=n=>`${num(n)} ${plural(n,['бой','боя','боёв'])}`,theirs=n=>`${num(n)} ${plural(n,['чужой стикер','чужих стикера','чужих стикеров'])}`,days=n=>`${num(n)} ${plural(n,['день','дня','дней'])}`;
export const QUEST_WORDS={
 // What a row, a mark or a heading has more to say is its tooltip and, on a press, a note by it (see the panel): these
 // are words a player reads, a line break where the note has two lines.
 // «Сегодня» has how long the day still is at the end of its heading; `turn` is what that word has more to say.
 today:'Сегодня',left:short=>`ещё ${short}`,turn:left=>`Новые задания через ${left}.\nНезабранные награды сгорают.`,stale:'Задания сменились. Читаю новые…',
 // Tasks that count the same thing (5 and 10 pastes, 1 and 3 fights, 2 and 5 destroyed) have the same words and the same note.
 task:{paste:of=>`Наклей ${stickers(of)}`,paste10:of=>`Наклей ${stickers(of)}`,kinds:of=>`Наклей ${kinds(of)}`,open:()=>'Наклей стикер на свободное место',
  destroy:of=>`Уничтожь ${theirs(of)}`,destroy5:of=>`Уничтожь ${theirs(of)}`,rare:()=>'Уничтожь чужой редкий стикер',win:of=>of>1?`Выиграй ${fights(of)}`:'Победи в бою',win3:of=>of>1?`Выиграй ${fights(of)}`:'Победи в бою',
  daily:()=>'Открой кейс дня',free:()=>'Забери бесплатные стикеры',hour:()=>'Продержи стикер на стене час'},
 hint:(h=>({...h,paste10:h.paste,destroy5:h.destroy,win3:h.win}))({paste:'Считается и стикер, сгоревший в бою. Наклейка, которую остановил щит, не считается.',destroy:'Свои стикеры не считаются.',win:'Чужой стикер должен остаться без HP. Твой при этом может сгореть.',daily:'Бесплатный кейс дня — раз в сутки.',free:'Кнопка «Забрать стикеры» над твоими стикерами.',
  kinds:'Считаются стикеры с разными картинками: два одинаковых — это один.',open:'Свободное место — где стикер не задевает ни одного целого стикера, ни чужого, ни своего. Уничтоженные не мешают.',
  rare:'Подойдёт редкий и любой реже: эпический, легендарный, мифический. Свои не считаются.',hour:'Считается стикер, наклеенный сегодня: он должен простоять целым час.'}),
 signIn:'войти',signInHint:'Кейс дня — для сохранённого прогресса. Нажми, чтобы войти через Google.',signInWhy:'Нужен сохранённый прогресс: войди через Google.',
 // A row has one thing at its right end: how far the task is, the button that takes its coins, or a tick.
 count:(n,of)=>`${num(Math.min(n,of))} / ${num(of)}`,claim:coins=>`Забрать ${num(coins)} ◎`,pay:coins=>`${num(coins)} ◎`,prize:pay=>`Награда: ${pay}.`,prizeGot:'Награда получена.',got:'получено',wait:'Секунду…',
 all:'Все три',allHint:pay=>`За все три задания дня — ${pay} сверху.`,allWhen:'Приходит вместе с наградой за третье.',
 streak:n=>n>0?`Серия · ${days(n)}`:'Серия',streakHint:'День идёт в серию, когда в этот день забрана награда хотя бы за одно задание.\nПропущенный день обнуляет серию.',
 streakClaim:(coins,cases)=>coins&&cases?`Забрать ${num(coins)} ◎ и кейс`:cases?'Забрать кейс':`Забрать ${num(coins)} ◎`,
 mark:(day,coins)=>`День ${day}: ${num(coins)} ◎`,markCase:(day,cost)=>`День ${day}: бесплатный кейс за ${num(cost)} ◎ на выбор`,
 free:n=>n>1?`Выбрать бесплатный кейс ×${num(n)}`:'Выбрать бесплатный кейс',freeHint:cost=>`Бесплатный кейс за серию: любой кейс за ${num(cost)} ◎. Нажми, чтобы выбрать.`,
 // The sheet has two tabs; a tab says how many things in it wait to be taken. `gotOf` heads the second: «Получено · 8 из 19».
 tabs:'Задания',badges:'Достижения',gotOf:'Получено',taken:(got,all)=>`${num(got)} из ${num(all)}`,day:coins=>`${num(coins)} ◎`,
 group:{collector:'Коллекционер',paster:'Наклейщик',fighter:'Боец',luck:'Удача',veteran:'Долгожитель',profile:'Профиль',streak:'Серия'},
 // What a step asks for, as something to do.
 about:{collector:of=>`собери ${num(of)} разных стикеров`,paster:of=>`наклей ${stickers(of)}`,fighter:of=>`уничтожь ${theirs(of)}`,
  luck:of=>({epic:'получи из кейса эпический стикер',legendary:'получи из кейса легендарный стикер',mythic:'получи из кейса мифический стикер'})[of],
  veteran:of=>of>=48?`продержи стикер на стене ${num(of/24)} суток`:'продержи стикер на стене сутки',
  profile:of=>({saved:'сохрани прогресс через Google',avatar:'поставь свою аватарку'})[of],streak:of=>`забирай награды ${days(of)} подряд`},
 // A group whose row has no count to show says what is next in a word: a rarity, how long, what to do.
 next:{luck:of=>RARITIES[of]?.label||String(of),veteran:of=>of>=48?`${num(of/24)} суток`:'сутки',profile:of=>({saved:'вход',avatar:'аватар'})[of]||String(of)},
 progress:(n,of,key)=>`${num(Math.min(n,of))} из ${num(of)}${key==='veteran'?' ч':''}`,coins:coins=>`+${num(coins)} ◎`,ready:'можно забрать',allGot:'все награды получены',
 doubt:'Связь пропала, и неизвестно, прошло ли действие. Кнопки включатся, когда сервер ответит.',
 // What is said when a claim went through.
 paidTask:d=>`+${num(d.coins-d.bonus)} ◎ за задание`+(d.bonus?` и +${num(d.bonus)} ◎ за все три`:'')+(d.streak?`. Серия: ${days(d.streak)}`:''),
 paidStreak:(d,cost)=>(d.coins?`+${num(d.coins)} ◎ за серию`:'')+(d.coins&&d.cases?'. ':'')+(d.cases?`Бесплатный кейс за ${num(cost)} ◎ твой: выбери любой`:''),
 paidBadge:d=>`+${num(d.coins)} ◎ за достижение`,
 // What is said when playing has just finished something (the toast is the way to the panel).
 finished:(list,w)=>list.length>1?`Выполнено заданий: ${list.length}. Нажми сюда, чтобы забрать ${num(list.reduce((n,t)=>n+t.coins,0))} ◎.`:`Задание выполнено: «${w.task[list[0].key](list[0].of)}». Нажми сюда, чтобы забрать ${num(list[0].coins)} ◎.`,
 chip:(done,of)=>`Задания ${done}/${of}`,chipSays:(done,of,waiting)=>`Задания дня: выполнено ${done} из ${of}.`+(waiting?` Можно забрать: ${waiting}.`:''),chipStale:'Задания …',
 title:'Задания выполнены',failTitle:'Не получилось'};
// What a step of an achievement is and what it pays, in two short lines: what to do, then how far it is and the coins:
// «Боец: уничтожь 10 чужих стикеров» over «9 из 10 · +50 ◎».
export function badgeLine(w,group,[of,coins,state]){
 const counted=typeof of==='number'&&group.n!==undefined&&state===0?w.progress(group.n,of,group.key):'';
 return `${w.group[group.key]}: ${w.about[group.key](of)}\n${[counted,state===2?w.got:w.coins(coins),state===1?w.ready:''].filter(Boolean).join(' · ')}`;
}
// A group of achievements as its row shows it. step: the one the row speaks of, the first that waits to be taken, or
// else the first still ahead; none when every step is taken. line: what the row has more to say: its tooltip, its
// note on a press, and what a screen reader says of it.
export function groupRow(w,group){
 const step=group.steps.find(s=>s[2]===1)||group.steps.find(s=>s[2]===0)||null;
 return {step,line:step?badgeLine(w,group,step):`${w.group[group.key]}: ${w.allGot}`};
}

// --- the panel ------------------------------------------------------------------------------------------------------
// The panel is a wide sheet with two tabs: «Задания» (today's tasks and the week of the streak) and «Достижения». A
// row is one rectangle with its words, a bar, a count and what it pays or the button that takes it. Two small drawings, in the colour of the text around them: the tick of what is taken,
// and the free case of the streak's seventh day.
const TICK='M3.5 8.5l3 3 6-6.5',CASE_SIGN='M2.5 6.5h11V13h-11zM3.5 6.5V5A1.5 1.5 0 0 1 5 3.5h6A1.5 1.5 0 0 1 12.5 5v1.5M7 8.5h2v2H7z';
const svg=path=>{const el=document.createElementNS('http://www.w3.org/2000/svg','svg');el.setAttribute('viewBox','0 0 16 16');el.setAttribute('aria-hidden','true');const p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('d',path);el.append(p);return el;};
// Draws the panel into `box` and keeps it in step with the account, like the avatar's panel (avatar.js).
// send(body): the client's own action call for /api/quests/claim; its answer is an account answer and comes back
// here through update(). told(text,title,d) says that a claim went through, failed(error,title) that the server
// refused or did not answer: each client says it its own way. shown(view,owner) runs whenever the view the page has
// changes (none: null). finished(tasks): playing has just finished these tasks, while the panel was not on screen
// (QUEST_WORDS.finished makes the sentence).
// now(): the server's clock as the page knows it. refresh(): read the account again (the day has turned).
// toCases(): the player goes to choose the free case; toSignIn(): to save the progress. guestNote(): what is said
// while this browser has no account yet. wallet: the element of the page that holds the balance, for a client that
// wants coins seen arriving there while the panel is on screen; the panel itself shows no balance.
export function questsPanel(box,{send,told,failed,shown,finished,now,refresh,toCases,toSignIn,guestNote,wallet,words}){
 const w={...QUEST_WORDS,...words};
 // busy: the claim on its way ('task:paste', 'streak', 'badge:luck'): its button says so, and no button answers.
 // doubt: a claim of this panel was lost on the way (send threw a TypeError): nobody here knows whether it was paid.
 // Until the account has been read again the buttons stay off.
 // tab: which of the two tabs is in front ('tasks', 'badges'); front: its pane.
 let s={owner:'',nick:'',balance:0,guest:true},q=null,busy='',doubt=false,asked=0,clock=null,held=false,onward=false,tab='tasks',front=null;
 const add=(to,tag,cls,text='')=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text)el.textContent=text;to.append(el);return el;};
 const button=(to,cls,text,press,off=false)=>{const el=add(to,'button',cls,text);el.type='button';el.disabled=!!busy||doubt||off;el.onclick=press;return el;};
 const taken=to=>{const el=add(to,'span','quest-got');el.setAttribute('role','img');el.setAttribute('aria-label',w.got);el.append(svg(TICK));return el;};
 const visible=()=>box.isConnected&&box.offsetParent!==null;
 // A row is one rectangle: its words, a bar, how far it is, and at its end what it pays, «Забрать …» when the row
 // itself is pressed to take it, or a tick. The bar is one piece a step (a task has one, «Все три» three, a group of achievements one a step); a piece is
 // [how full, 0 to 1, and 'got' (taken), 'ready' (waits to be taken) or '' (on its way)].
 const bar=(to,pieces)=>{const el=add(to,'span','quest-bar');el.setAttribute('aria-hidden','true');for(const [fill,cls] of pieces)add(el,'i',cls).style.setProperty('--fill',String(Math.max(0,Math.min(1,fill||0))));return el;};
 // What waits to be taken in each tab: the number its tab carries, and the tab that is in front when the sheet opens.
 const waits=()=>({tasks:q.tasks.filter(t=>taskDone(t)&&!t.claimed).length+(q.streak.claim?1:0)+(q.streak.free>0?1:0),badges:q.achievements.filter(g=>g.steps.some(step=>step[2]===1)).length});
 // What a row, a mark or a heading has more to say is said in a note by it (the owner's word of 13 October 2026: on
 // hover, not on press). A mouse: the note comes when the pointer has rested on the thing for a moment (HOVER, so a
 // sweep down the list shows nothing) and goes when it leaves; a click does nothing. A finger or a pen, which cannot
 // hover: a tap shows it, a tap on the same thing or anywhere else takes it away. The keyboard: it shows while the
 // keyboard's place is on the thing. One note at a time; it lies over the rows and moves none. It also goes on
 // Escape (the dialog under it stays open) and with every redraw. These things have no tooltip of the browser's, and
 // the two buttons that do lose theirs while a note shows, so the two are never on screen together. The note is one
 // element for the life of the panel, empty while there is nothing to say: a screen reader is told what appears.
 // texts: what each such thing says, by element (a function where the words change with time). says: the tooltips of
 // the buttons. spots: the things by name, so that the keyboard's place survives a redraw. noted: the thing the note is by.
 const HOVER=150,note=document.createElement('div');note.className='quest-note';note.setAttribute('role','status');
 let texts=new Map(),says=new Map(),spots=new Map(),noted=null,resting=0;
 const word=el=>{const text=texts.get(el);return typeof text==='function'?text():text;};
 const hint=(el,text)=>{says.set(el,text);el.title=text;return el;};
 function unnote(){
  clearTimeout(resting);
  if(!noted)return;
  noted.classList.remove('noted');noted=null;note.textContent='';
  for(const [el,text] of says)el.title=text;
 }
 function tell(el){
  unnote();
  noted=el;el.classList.add('noted');for(const other of says.keys())other.title='';
  note.textContent=word(el);
  // Under the thing, or over it where the sheet has no room under; as wide as its words and never wider than the
  // sheet; its tail points at the start of a row, at the middle of a mark.
  note.style.left=note.style.top='0';
  const a=el.getBoundingClientRect(),b=box.getBoundingClientRect(),at=a.left-b.left+Math.min(a.width/2,20),wide=note.offsetWidth,high=note.offsetHeight;
  const left=Math.max(0,Math.min(at-20,b.width-wide)),under=a.bottom-b.top+8,over=a.top-b.top-8-high,up=under+high>b.height&&over>=0;
  note.classList.toggle('up',up);note.style.left=`${left}px`;note.style.top=`${up?over:under}px`;note.style.setProperty('--at',`${at-left}px`);
  // Where the sheet scrolls inside what holds it (a low screen), the note is brought into what is seen. Nothing
  // further out is ever scrolled.
  const pane=box.parentElement,seen=pane.getBoundingClientRect(),n=note.getBoundingClientRect();
  if(n.bottom>seen.bottom)pane.scrollTop+=n.bottom-seen.bottom+6;else if(n.top<seen.top)pane.scrollTop-=seen.top-n.top+6;
 }
 // A thing that has a note. tapped: the press now on it came from a finger or a pen (a mouse's click is nothing here).
 // A press on a button inside it is the button's. The keyboard's place counts only when the keyboard put it there.
 const spot=(el,name,text)=>{
  let tapped=false;
  texts.set(el,text);spots.set(name,el);el.dataset.spot=name;el.tabIndex=0;
  // Over a button inside the thing the pointer is on the button, not on the thing: no note comes, and one that shows goes.
  const onButton=e=>!!e.target.closest?.('button,a');
  // (`pointerover` alone is listened to: it comes for the thing and for everything inside it, with what the pointer is
  // really on; `pointerenter` names the thing itself even when the pointer came in over its button.)
  el.onpointerover=e=>{if(e.pointerType!=='mouse')return;clearTimeout(resting);if(onButton(e)){if(noted===el)unnote();}else if(noted!==el)resting=setTimeout(()=>tell(el),HOVER);};
  el.onpointerleave=e=>{if(e.pointerType!=='mouse')return;clearTimeout(resting);if(noted===el)unnote();};
  el.onpointerdown=e=>{tapped=e.pointerType!=='mouse';};
  el.onclick=e=>{if(!tapped||e.target.closest('button'))return;tapped=false;if(noted===el)unnote();else tell(el);};
  el.onfocus=()=>{if(el.matches(':focus-visible'))tell(el);};
  el.onblur=()=>{if(noted===el)unnote();};
  return el;
 };
 // A thing whose reward waits is itself what is pressed to take it (the owner's word of 14 October 2026: no «Забрать»
 // button in a row): a click, a tap, Enter or Space on it sends the claim. A mouse resting on it still gets its note,
 // and so does the keyboard's place; a finger's tap takes at once and shows none. To a screen reader it is a button
 // whose name says what it takes. While any claim is on its way, or one is in doubt, it answers nothing.
 const press=(el,id,label,body,paid)=>{
  const go=()=>run(id,body,paid);
  el.classList.add('press');el.setAttribute('role','button');el.setAttribute('aria-label',label);if(busy||doubt)el.setAttribute('aria-disabled','true');
  el.onclick=go;el.onkeydown=e=>{if(e.target===el&&(e.key==='Enter'||e.key===' ')){e.preventDefault();go();}};
  return el;
 };
 // Where a row's button stood: what a press on the row takes, or that the claim is on its way. It keeps its width.
 const claim=(to,id,text)=>add(to,'span','quest-claim',busy===id?w.wait:text);
 document.addEventListener('pointerdown',e=>{if(noted&&!noted.contains(e.target))unnote();},true);
 document.addEventListener('keydown',e=>{if(noted&&e.key==='Escape'){e.preventDefault();e.stopPropagation();unnote();}},true);
 document.addEventListener('cancel',e=>{if(noted){e.preventDefault();unnote();}},true);
 const turn=()=>{clock.textContent=w.left(untilShort(q.nextAt-now()));if(noted===clock)note.textContent=word(clock);};
 async function run(id,body,done){
  if(busy||doubt)return;busy=id;draw();
  try{const d=await send(body);busy='';onward=true;draw();onward=false;done(d);}
  catch(e){busy='';doubt=e instanceof TypeError;draw();failed(e,w.failTitle);}
 }
 function today(to){
  const part=add(to,'section','quests-part quests-today'),head=add(part,'div','quests-title');add(head,'h3','',w.today);
  clock=spot(add(head,'small'),'clock',()=>w.turn(untilNext(q.nextAt-now())));turn();
  const list=add(part,'ul','quest-rows');
  for(const t of q.tasks){
   const done=taskDone(t),row=add(list,'li','quest-row quest-task'+(t.claimed?' claimed':done?' done':''));row.dataset.key=t.key;
   // What counts for the task, and what it pays.
   spot(row,`task:${t.key}`,[[w.hint[t.key],t.needsSignIn&&!done?w.signInWhy:''].filter(Boolean).join(' '),t.claimed?w.prizeGot:w.prize(w.pay(t.coins))].filter(Boolean).join('\n'));
   add(row,'span','quest-name',w.task[t.key]?.(t.of)||t.key);
   bar(row,[[t.n/t.of,t.claimed?'got':done?'ready':'']]);add(row,'span','quest-count',w.count(t.n,t.of));
   if(t.claimed)taken(row);
   else if(done){claim(row,`task:${t.key}`,w.claim(t.coins));press(row,`task:${t.key}`,`${w.task[t.key]?.(t.of)||t.key}. ${w.claim(t.coins)}`,{kind:'task',key:t.key},d=>told(w.paidTask(d),w.title,d));}
   else if(t.needsSignIn)hint(button(row,'quest-link',w.signIn,()=>toSignIn?.()),w.signInHint);
   else add(row,'span','quest-pay',w.pay(t.coins));
  }
  // One more row of the same kind: what all three bring together, its bar a piece a task taken. It has no button: the
  // third claim pays it.
  const all=spot(add(list,'li','quest-row quest-bonus'+(q.bonus.claimed?' claimed':'')),'bonus',`${w.allHint(w.pay(q.bonus.coins))}\n${q.bonus.claimed?w.prizeGot:w.allWhen}`);add(all,'span','quest-name',w.all);
  const took=q.tasks.filter(t=>t.claimed).length;bar(all,q.tasks.map((t,i)=>[i<took?1:0,'got']));add(all,'span','quest-count',w.count(took,q.tasks.length));
  if(q.bonus.claimed)taken(all);else add(all,'span','quest-pay',w.coins(q.bonus.coins));
 }
 function streak(to){
  const part=add(to,'section','quests-part quests-streak'),head=add(part,'div','quests-title'),s=q.streak;
  spot(add(head,'h3','',w.streak(s.n)),'streak',w.streakHint);
  // The week: seven cells in a row, each with what its day gives in sight (the seventh a case); its note says the
  // same in words, and whether that is taken or waits.
  const marks=add(part,'ol','streak-marks');let due=false;
  for(const [i,m] of streakMarks(q).entries()){
   const el=add(marks,'li',['streak-mark',m.state,m.today?'today':'',m.coins?'':'case'].filter(Boolean).join(' '),m.coins?w.day(m.coins):''),day=[m.coins?w.mark(i+1,m.coins):w.markCase(i+1,s.cost),m.state==='paid'?w.got:m.state==='due'?w.ready:''].filter(Boolean).join(' · ');
   spot(el,`mark:${i+1}`,day).setAttribute('aria-label',day);
   if(!m.coins)el.append(svg(CASE_SIGN));
   // The cell of a day whose prize waits is pressed to take what the streak has to give (every such day at once).
   if(m.state==='due'&&s.claim){due=true;if(busy==='streak')el.classList.add('going');press(el,'streak',`${w.streakClaim(s.claim.coins,s.claim.cases)}. ${day}`,{kind:'streak'},d=>told(w.paidStreak(d,s.cost),w.title,d));}
  }
  // Under them, only while a free case waits: the button that leads to the cases it can open. (And, should the
  // streak ever have a prize with no cell of this week to show it, a button for that prize.)
  const stray=s.claim&&!due;
  if(!stray&&!s.free)return;
  const acts=add(part,'div','quest-acts');
  if(stray)button(acts,'quest-free',busy==='streak'?w.wait:w.streakClaim(s.claim.coins,s.claim.cases),()=>run('streak',{kind:'streak'},d=>told(w.paidStreak(d,s.cost),w.title,d)));
  if(s.free>0)hint(button(acts,'quest-free',w.free(s.free),()=>toCases?.()),w.freeHint(s.cost));
 }
 function badges(to){
  const part=add(to,'section','quests-part quests-badges'),head=add(part,'div','quests-title');
  add(head,'h3','',w.gotOf);add(head,'small','',w.taken(badgeCount(q),q.achievements.reduce((n,g)=>n+g.steps.length,0)));
  // A row a group, in the server's order: its name; a bar with a piece a step (full when taken or waiting, the next
  // one as full as the count is near it); how far the next step is, in numbers or in a word; and what that step pays,
  // or the button that takes a step that waits, or a tick when the group has nothing left.
  const list=add(part,'ul','quest-rows');
  for(const g of q.achievements){
   const {step,line}=groupRow(w,g),row=add(list,'li','quest-row quest-group'+(!step?' claimed':step[2]===1?' done':''));row.dataset.group=g.key;spot(row,`group:${g.key}`,line).setAttribute('aria-label',line);
   add(row,'span','quest-name',w.group[g.key]||g.key);
   const ahead=g.steps.find(st=>st[2]===0);
   bar(row,g.steps.map(st=>st[2]===2?[1,'got']:st[2]===1?[1,'ready']:[st===ahead&&typeof st[0]==='number'&&g.n!==undefined?g.n/st[0]:0,'']));
   add(row,'span','quest-count',step?w.next[g.key]?.(step[0])??w.count(g.n,step[0]):'');
   if(!step)taken(row);
   else if(step[2]===1){claim(row,`badge:${g.key}`,w.claim(step[1]));press(row,`badge:${g.key}`,`${w.group[g.key]||g.key}. ${w.claim(step[1])}`,{kind:'achievement',key:g.key,of:step[0]},d=>told(w.paidBadge(d),w.title,d));}
   else add(row,'span','quest-pay',w.coins(step[1]));
  }
 }
 // Two tabs over the sheet, «Задания» (today and the week) and «Достижения»; each carries the number of things in it
 // that wait to be taken. Both panes are drawn, one over the other, so the sheet is the size of the larger whichever
 // is in front; the one behind is out of sight and out of the keyboard's way. A tab pressed is no step of the browser.
 function tabs(to){
  const row=add(to,'div','quest-tabs'),n=waits();row.setAttribute('role','tablist');
  for(const [name,text] of [['tasks',w.tabs],['badges',w.badges]]){
   const el=add(row,'button','quest-tab'+(tab===name?' on':''),text);el.type='button';el.dataset.spot=`tab:${name}`;spots.set(`tab:${name}`,el);
   el.setAttribute('role','tab');el.setAttribute('aria-selected',String(tab===name));el.onclick=()=>{if(tab===name)return;tab=name;draw();};
   if(n[name]>0)add(el,'b','',num(n[name]));
  }
  const panes=add(to,'div','quest-panes'),pane=name=>{const el=add(panes,'div','quest-pane'+(tab===name?'':' off'));el.setAttribute('role','tabpanel');if(tab===name)front=el;else el.setAttribute('aria-hidden','true');return el;};
  const first=pane('tasks');today(first);streak(first);badges(pane('badges'));
 }
 // A redraw takes the pressed button away with everything else: the keyboard's place goes to the next thing to press.
 // While a claim is on its way nothing can be pressed: the place is kept (held) and given when the answer has come.
 // A place on a row or a mark stays on that row or mark.
 function draw(){
  const at=document.activeElement,was=box.contains(at)&&at.dataset.spot||'';
  held=held||!was&&box.contains(at);
  unnote();
  if(wallet)wallet.textContent=num(s.balance);
  box.textContent='';clock=null;front=null;texts=new Map();says=new Map();spots=new Map();
  fill();box.append(note);
  // (After a claim that went through, a place on the thing just taken moves on to the next thing that waits.)
  if(was){const el=spots.get(was),next=onward&&el&&!el.classList.contains('press')?front?.querySelector('.press:not(:disabled)'):null;(next||el)?.focus({preventScroll:true});return;}
  if(!held)return;
  const next=front?.querySelector('.press:not(:disabled)')||front?.querySelector('button:not(:disabled)');
  if(next)next.focus({preventScroll:true});
  if(next||!busy)held=false;
 }
 function fill(){
  if(!q){add(box,'p','quests-none',s.guest?guestNote?.()||w.wait:w.wait);return;}
  // The day of the view is over and the new one has not been read yet: nothing of it is shown as today's.
  if(questsStale(q,now())){add(box,'p','quests-none',w.stale);if(asked!==q.nextAt){asked=q.nextAt;refresh?.();}return;}
  if(doubt){const said=add(box,'p','quests-doubt',w.doubt);said.setAttribute('role','status');}
  tabs(box);
 }
 return {
  // Takes any account answer: the state, a join, an action. Only what it carries is taken.
  update(d){
   if(!d)return;
   const next={...s},had=q;
   if(d.owner){next.owner=d.owner;next.guest=!!d.guest;}
   if(d.nick!==undefined)next.nick=d.nick;if(d.balance!==undefined)next.balance=d.balance;
   const other=next.owner!==s.owner,gain=next.balance-s.balance;
   // A whole reading of the account says what it has of all this, also when that is nothing (a guest, a database
   // that has not had its migration); an answer of an action speaks only when it carries the view.
   if(d.quests)q=d.quests;else if(d.owner)q=null;
   // The account has been read whole: whatever was in doubt is now known.
   const read=doubt&&!!d.owner;if(read)doubt=false;
   // A reading that says what the sheet already shows draws nothing anew: a note that is being read stays.
   const same=!other&&(q===had||!!q&&!!had&&JSON.stringify(q)===JSON.stringify(had))&&Object.keys(next).every(k=>next[k]===s[k]);
   s=next;
   if(q!==had||other)shown?.(q,s.owner);
   if(!other&&had&&q&&q!==had&&!visible()){const list=finishedSince(had,q);if(list.length)finished?.(list);}
   if(wallet&&visible()&&gain>0&&!other){wallet.textContent=num(s.balance);const box=wallet.parentElement;box.dataset.gain=`+${num(gain)}`;box.classList.remove('gain');void box.offsetWidth;box.classList.add('gain');}
   if((!same||read)&&visible())draw();
  },
  // Call when the panel comes on screen, and now and then while it is there: the countdown moves, and at the turn
  // of the day the tasks on screen give way.
  // The tab in front is the one with something to take, «Задания» first.
  show(){if(q){const n=waits();tab=n.tasks||!n.badges?'tasks':'badges';}draw();},
  tick(){if(!visible()||busy)return;if(q&&!questsStale(q,now())&&clock)turn();else draw();},
  get view(){return q;}
 };
}
