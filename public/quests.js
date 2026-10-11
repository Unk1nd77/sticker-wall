// Tasks of the day, the streak of days and achievements, the part both clients share: what the server's view of them
// (`quests` in the account's state and in every answer of an action, see worker/quests.js) means for a page, and the
// panel in which a player sees them and presses «Забрать». Every number comes from the server; none is written here.
import {RARITIES,DAILY_WEIGHTS} from './rules.js';
const num=n=>Number(n||0).toLocaleString('ru-RU');
// Russian plural: 1 стикер, 2 стикера, 5 стикеров (and 11–14 стикеров, 21 стикер).
const plural=(n,[one,few,many])=>{const a=Math.abs(n)%100,b=a%10;return a>10&&a<20?many:b===1?one:b>1&&b<5?few:many;};
const untilNext=ms=>{if(ms<60000)return 'меньше минуты';const m=Math.ceil(ms/60000);return m<60?`${m} мин`:`${Math.floor(m/60)} ч ${m%60} мин`;};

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
const stickers=n=>`${num(n)} ${plural(n,['стикер','стикера','стикеров'])}`,theirs=n=>`${num(n)} ${plural(n,['чужой стикер','чужих стикера','чужих стикеров'])}`,days=n=>`${num(n)} ${plural(n,['день','дня','дней'])}`;
export const QUEST_WORDS={
 today:'Сегодня',turn:left=>`новые через ${left}`,burn:'Незабранное сгорает',burnHint:'Когда задания сменятся, награду за вчерашние забрать уже нельзя.',stale:'Задания сменились. Читаю новые…',
 task:{paste:of=>`Наклей ${stickers(of)}`,destroy:of=>`Уничтожь ${theirs(of)}`,win:of=>of>1?`Победи в ${num(of)} боях`:'Победи в бою',daily:()=>'Открой кейс дня',free:()=>'Забери бесплатные стикеры'},
 hint:{paste:'Считается и стикер, сгоревший в бою. Наклейка, которую остановил щит, не считается.',destroy:'Свои стикеры не считаются.',win:'Чужой стикер должен остаться без HP. Твой при этом может сгореть.',daily:'Бесплатный кейс дня — раз в сутки.',free:'Кнопка «Забрать стикеры» над твоими стикерами.'},
 signIn:'нужен вход',signInHint:'Кейс дня — для сохранённого прогресса. Нажми, чтобы войти через Google.',
 claim:coins=>`Забрать ${num(coins)} ◎`,pay:coins=>`${num(coins)} ◎`,got:'получено',wait:'Секунду…',
 bonus:coins=>`Все три: +${num(coins)} ◎`,
 streak:n=>n>0?`Серия: ${days(n)}`:'Серия дней',streakHow:'+1 день за забранное задание',streakHint:'День идёт в серию, когда в этот день забрана награда хотя бы за одно задание. Пропущенный день обнуляет серию.',
 streakClaim:(coins,cases)=>coins&&cases?`Забрать ${num(coins)} ◎ и кейс`:cases?'Забрать кейс':`Забрать ${num(coins)} ◎`,
 mark:(day,coins)=>`День ${day}: ${num(coins)} ◎`,markCase:(day,cost)=>`День ${day}: бесплатный кейс за ${num(cost)} ◎ на выбор`,
 free:n=>n>1?`Бесплатных кейсов: ${num(n)}`:'Бесплатный кейс',freeHint:cost=>`Бесплатный кейс за серию: любой кейс за ${num(cost)} ◎. Нажми, чтобы выбрать.`,
 badges:'Достижения',taken:(got,all)=>`${num(got)} из ${num(all)}`,pick:'Нажми на значок — скажу, за что он.',
 group:{collector:'Коллекционер',paster:'Наклейщик',fighter:'Боец',luck:'Удача',veteran:'Долгожитель',profile:'Профиль',streak:'Серия'},
 // What a step asks for, and its few characters on the badge.
 about:{collector:of=>`собери ${num(of)} разных стикеров`,paster:of=>`наклей ${stickers(of)}`,fighter:of=>`уничтожь ${theirs(of)}`,
  luck:of=>({epic:'первый эпик из кейса',legendary:'первый легендарный из кейса',mythic:'первый мифический из кейса'})[of],
  veteran:of=>of>=48?`твой стикер простоял живым ${num(of/24)} суток`:'твой стикер простоял живым сутки',
  profile:of=>({saved:'сохрани прогресс через Google',avatar:'поставь свою аватарку'})[of],streak:of=>`${days(of)} подряд`},
 label:{collector:of=>num(of),paster:of=>num(of),fighter:of=>num(of),luck:of=>({epic:'Epic',legendary:'Legend',mythic:'Mythic'})[of]||of,veteran:of=>of>=48?`${num(of/24)} сут`:`${num(of)} ч`,profile:of=>({saved:'вход',avatar:'аватар'})[of],streak:of=>`${num(of)} дн`},
 progress:(n,of)=>`${num(Math.min(n,of))} из ${num(of)}`,coins:coins=>`+${num(coins)} ◎`,ready:'можно забрать',
 doubt:'Связь пропала, и неизвестно, прошло ли действие. Кнопки включатся, когда сервер ответит.',
 // What is said when a claim went through.
 paidTask:d=>`+${num(d.coins-d.bonus)} ◎ за задание`+(d.bonus?` и +${num(d.bonus)} ◎ за все три`:'')+(d.streak?`. Серия: ${days(d.streak)}`:''),
 paidStreak:(d,cost)=>(d.coins?`+${num(d.coins)} ◎ за серию`:'')+(d.coins&&d.cases?'. ':'')+(d.cases?`Бесплатный кейс за ${num(cost)} ◎ твой: выбери любой`:''),
 paidBadge:d=>`+${num(d.coins)} ◎ за достижение`,
 // What is said when playing has just finished something (the toast is the way to the panel).
 finished:(list,w)=>list.length>1?`Выполнено заданий: ${list.length}. Нажми сюда, чтобы забрать ${num(list.reduce((n,t)=>n+t.coins,0))} ◎.`:`Задание выполнено: «${w.task[list[0].key](list[0].of)}». Нажми сюда, чтобы забрать ${num(list[0].coins)} ◎.`,
 chip:(done,of)=>`Задания ${done}/${of}`,chipSays:(done,of,waiting)=>`Задания дня: выполнено ${done} из ${of}.`+(waiting?` Можно забрать: ${waiting}.`:''),chipStale:'Задания …',
 title:'Задания выполнены',failTitle:'Не получилось'};
// What a badge is and what it pays, as one line: «Коллекционер: собери 50 разных стикеров · 15 из 50 · +100 ◎».
export function badgeLine(w,group,[of,coins,state]){
 const counted=typeof of==='number'&&group.n!==undefined&&state===0?` · ${w.progress(group.n,of)}`:'';
 return `${w.group[group.key]}: ${w.about[group.key](of)}${counted} · ${state===2?w.got:w.coins(coins)}${state===1?` · ${w.ready}`:''}`;
}

// --- the panel ------------------------------------------------------------------------------------------------------
// A sign for each group of achievements: a few lines drawn in the badge's own colour.
const SIGN={collector:'M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z',paster:'M3 2.5h10v7L9.5 13.5H3zM13 9.5H9.5v4',fighter:'M9.4 1.5 4 8.8h3.4l-.8 5.7L12 7.2H8.6z',luck:'M8 1.6l1.9 4 4.4.5-3.3 3 .9 4.3L8 11.2l-3.9 2.2.9-4.3-3.3-3 4.4-.5z',veteran:'M8 2.2a5.8 5.8 0 1 0 0 11.6A5.8 5.8 0 0 0 8 2.2zM8 4.6V8l2.4 1.5',profile:'M8 8.2a2.9 2.9 0 1 0 0-5.8 2.9 2.9 0 0 0 0 5.8zM2.6 14c.5-2.7 2.7-4.2 5.4-4.2s4.9 1.5 5.4 4.2z',streak:'M8 1.8c.6 2.4 3.4 3.6 3.4 6.9a3.4 3.4 0 0 1-6.8 0c0-1.3.5-2.2 1.2-3 .2 1 .7 1.6 1.4 1.8C7 5.6 7.3 3.5 8 1.8z'};
// The free case of the streak's seventh day.
const CASE_SIGN='M2.5 6.5h11V13h-11zM3.5 6.5V5A1.5 1.5 0 0 1 5 3.5h6A1.5 1.5 0 0 1 12.5 5v1.5M7 8.5h2v2H7z';
const svg=path=>{const el=document.createElementNS('http://www.w3.org/2000/svg','svg');el.setAttribute('viewBox','0 0 16 16');el.setAttribute('aria-hidden','true');const p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('d',path);el.append(p);return el;};
// Draws the panel into `box` and keeps it in step with the account, like the avatar's panel (avatar.js).
// send(body): the client's own action call for /api/quests/claim; its answer is an account answer and comes back
// here through update(). told(text,title,d) says that a claim went through, failed(error,title) that the server
// refused or did not answer: each client says it its own way. shown(view,owner) runs whenever the view the page has
// changes (none: null). finished(tasks): playing has just finished these tasks, while the panel was not on screen
// (QUEST_WORDS.finished makes the sentence).
// now(): the server's clock as the page knows it. refresh(): read the account again (the day has turned).
// toCases(): the player goes to choose the free case; toSignIn(): to save the progress. guestNote(): what is said
// while this browser has no account yet. wallet: the element that holds the balance in the panel's head, if any.
export function questsPanel(box,{send,told,failed,shown,finished,now,refresh,toCases,toSignIn,guestNote,wallet,words}){
 const w={...QUEST_WORDS,...words};
 // doubt: a claim of this panel was lost on the way (send threw a TypeError): nobody here knows whether it was paid.
 // Until the account has been read again the buttons stay off. picked: the badge the line under the grid speaks of.
 let s={owner:'',nick:'',balance:0,guest:true},q=null,busy=false,doubt=false,picked=null,asked=0,clock=null;
 const turnText=()=>w.turn(untilNext(q.nextAt-now()));
 const add=(to,tag,cls,text='')=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text)el.textContent=text;to.append(el);return el;};
 const button=(to,cls,text,press,off=false)=>{const el=add(to,'button',cls,text);el.type='button';el.disabled=busy||doubt||off;el.onclick=press;return el;};
 const visible=()=>box.isConnected&&box.offsetParent!==null;
 async function run(body,done){
  if(busy||doubt)return;busy=true;draw();
  try{const d=await send(body);busy=false;draw();done(d);}
  catch(e){busy=false;doubt=e instanceof TypeError;draw();failed(e,w.failTitle);}
 }
 function today(to){
  const part=add(to,'section','quests-part quests-today'),head=add(part,'div','quests-title');add(head,'h3','',w.today);
  clock=add(head,'small','',turnText());
  const list=add(part,'ul','quest-tasks');
  for(const t of q.tasks){
   const done=taskDone(t),row=add(list,'li','quest-task'+(t.claimed?' claimed':done?' done':''));row.dataset.key=t.key;row.title=w.hint[t.key]||'';
   add(row,'span','quest-name',w.task[t.key]?.(t.of)||t.key);
   const meter=add(row,'span','quest-meter'),bar=add(meter,'span','quest-bar');add(bar,'i').style.width=`${Math.round(Math.min(1,t.n/t.of)*100)}%`;add(meter,'b','',`${num(t.n)}/${num(t.of)}`);
   if(t.claimed){const got=add(row,'span','quest-got','✓');got.title=w.got;got.setAttribute('aria-label',w.got);}
   else if(done)button(row,'quest-claim',busy?w.wait:w.claim(t.coins),()=>run({kind:'task',key:t.key},d=>told(w.paidTask(d),w.title,d)));
   else if(t.needsSignIn){const b=button(row,'quest-link',w.signIn,()=>toSignIn?.());b.title=w.signInHint;}
   else add(row,'span','quest-pay',w.pay(t.coins));
  }
  // Under the tasks: what is lost at the turn of the day, and what all three bring together.
  const foot=add(part,'p','quest-foot');add(foot,'span','quest-burn',w.burn).title=w.burnHint;
  const bonus=add(foot,'span','quest-bonus'+(q.bonus.claimed?' claimed':''),w.bonus(q.bonus.coins));if(q.bonus.claimed){const got=add(bonus,'span','quest-got',' ✓');got.setAttribute('aria-label',w.got);}
 }
 function streak(to){
  const part=add(to,'section','quests-part quests-streak'),head=add(part,'div','quests-title'),s=q.streak;
  add(head,'h3','',w.streak(s.n)).title=w.streakHint;
  if(s.claim)button(head,'quest-claim',busy?w.wait:w.streakClaim(s.claim.coins,s.claim.cases),()=>run({kind:'streak'},d=>told(w.paidStreak(d,s.cost),w.title,d)));
  // A free case that waits is one press from the cases it opens.
  if(s.free>0)button(head,'quest-free',w.free(s.free),()=>toCases?.()).title=w.freeHint(s.cost);
  if(!s.claim&&!s.free&&!s.today)add(head,'small','',w.streakHow);
  const marks=add(part,'ol','streak-marks');
  for(const [i,m] of streakMarks(q).entries()){
   const el=add(marks,'li',['streak-mark',m.state,m.today?'today':'',m.coins?'':'case'].filter(Boolean).join(' ')),says=m.coins?w.mark(i+1,m.coins):w.markCase(i+1,s.cost);
   el.title=says;el.setAttribute('aria-label',says+(m.state==='paid'?`, ${w.got}`:''));
   if(m.coins)add(el,'b','',num(m.coins));else el.append(svg(CASE_SIGN));
  }
 }
 function badges(to){
  const part=add(to,'section','quests-part quests-badges'),head=add(part,'div','quests-title'),all=q.achievements.flatMap(g=>g.steps.map(step=>({g,step}))),got=badgeCount(q);
  add(head,'h3','',w.badges);
  // The nick as the lists of leaders show it, with the mark and its number.
  const who=add(head,'span','quest-nick',s.nick||'');if(got)who.insertAdjacentHTML('beforeend',badgeTag(got));
  add(head,'small','',w.taken(got,all.length));
  // The ones waiting to be taken come first, then the ones still ahead, then the ones taken.
  const order=[1,0,2],grid=add(part,'div','quest-grid'),about=add(part,'p','quest-about');about.setAttribute('role','status');
  const tell=()=>{const on=all.find(b=>b.g.key===picked?.[0]&&b.step[0]===picked?.[1])||all.find(b=>b.step[2]===1);about.textContent=on?badgeLine(w,on.g,on.step):w.pick;about.classList.toggle('plain',!on);};
  for(const {g,step} of all.slice().sort((a,b)=>order.indexOf(a.step[2])-order.indexOf(b.step[2]))){
   const [of,coins,state]=step,line=badgeLine(w,g,step);
   // A badge that waits is taken by a press; any other press only says what the badge is.
   const el=button(grid,'quest-badge'+(state===1?' ready':state===2?' got':''),'',()=>{picked=[g.key,of];if(state===1)run({kind:'achievement',key:g.key,of},d=>told(w.paidBadge(d),w.title,d));else{for(const b of grid.children)b.classList.toggle('picked',b===el);tell();}},false);
   // One that does not wait still answers a press while a claim is on its way or in doubt: it only speaks.
   if(state!==1)el.disabled=false;
   el.dataset.group=g.key;el.title=line;el.setAttribute('aria-label',line);if(RARITIES[of])el.style.setProperty('--badge-color',RARITIES[of].color);
   if(picked&&picked[0]===g.key&&picked[1]===of)el.classList.add('picked');
   el.append(svg(SIGN[g.key]||SIGN.luck));add(el,'b','',w.label[g.key]?.(of)??String(of));
   if(state===1)add(el,'i','',w.coins(coins));
   else if(state===0&&typeof of==='number'&&g.n!==undefined){const bar=add(el,'span','quest-bar');add(bar,'i').style.width=`${Math.round(Math.min(1,g.n/of)*100)}%`;}
  }
  tell();
 }
 // A redraw takes the pressed button away with everything else: the keyboard's place goes to the next thing to press.
 function draw(){
  const held=box.contains(document.activeElement);
  if(wallet)wallet.textContent=num(s.balance);
  box.textContent='';clock=null;
  fill();
  if(held)(box.querySelector('.quest-claim:not(:disabled),.quest-badge.ready:not(:disabled)')||box.querySelector('button:not(:disabled)'))?.focus({preventScroll:true});
 }
 function fill(){
  if(!q){add(box,'p','quests-none',s.guest?guestNote?.()||w.wait:w.wait);return;}
  // The day of the view is over and the new one has not been read yet: nothing of it is shown as today's.
  if(questsStale(q,now())){add(box,'p','quests-none',w.stale);if(asked!==q.nextAt){asked=q.nextAt;refresh?.();}return;}
  if(doubt){const said=add(box,'p','quests-doubt',w.doubt);said.setAttribute('role','status');}
  today(box);streak(box);badges(box);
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
   const same=!other&&q===had&&Object.keys(next).every(k=>next[k]===s[k]);
   s=next;if(other)picked=null;
   if(q!==had||other)shown?.(q,s.owner);
   if(!other&&had&&q&&q!==had&&!visible()){const list=finishedSince(had,q);if(list.length)finished?.(list);}
   if(wallet&&visible()&&gain>0&&!other){wallet.textContent=num(s.balance);const box=wallet.parentElement;box.dataset.gain=`+${num(gain)}`;box.classList.remove('gain');void box.offsetWidth;box.classList.add('gain');}
   if((!same||read)&&visible())draw();
  },
  // Call when the panel comes on screen, and now and then while it is there: the countdown moves, and at the turn
  // of the day the tasks on screen give way.
  show(){picked=null;draw();},
  tick(){if(!visible()||busy)return;if(q&&!questsStale(q,now())&&clock)clock.textContent=turnText();else draw();},
  get view(){return q;}
 };
}
