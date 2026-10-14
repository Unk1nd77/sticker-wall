import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {RARITIES,DAILY_WEIGHTS} from '../public/rules.js';
import {TASKS,ACHIEVEMENTS,STREAK,DAY_MS,questView,tasksOf} from '../worker/quests.js';
import {funnelDay} from '../worker/funnel.js';

// The page's side of the tasks of the day, the streak and the achievements (public/quests.js), without a browser:
// what the server's view means for a page, the words, and the panel both clients show, on a stand-in page with just
// enough of the DOM for it to draw into. The views are made by the server's own code (worker/quests.js), so the two
// sides are held to one shape. What a real browser shows is checked by hand.
class El{
 constructor(tag){this.tag=tag;this.kids=[];this.className='';this.text='';this.html='';this.attrs={};this.dataset={};this.isConnected=true;this.offsetParent={};this.disabled=false;this.title='';this.offsetWidth=0;this.offsetHeight=0;
  const self=this;this.style={setProperty(k,v){this[k]=v;}};
  this.classList={add(c){if(!self.is(c))self.className=(self.className+' '+c).trim();},remove(c){self.className=self.className.split(' ').filter(x=>x&&x!==c).join(' ');},toggle(c,on){on?this.add(c):this.remove(c);},contains:c=>self.is(c)};}
 is(c){return this.className.split(' ').includes(c);}
 // What is taken out of the page is no longer in it, and the keyboard's place does not stay on it.
 set textContent(v){if(this.contains(document.activeElement))document.activeElement=null;for(const k of this.kids)k.parentElement=null;this.kids=[];this.html='';this.text=String(v);}
 get textContent(){return this.text+this.kids.map(k=>k.textContent).join('')+this.html.replace(/<[^>]*>/g,'');}
 append(...list){for(const k of list)if(typeof k!=='string'){k.parentElement=this;this.kids.push(k);}}
 get children(){return this.kids;}
 insertAdjacentHTML(where,html){assert.equal(where,'beforeend');this.html+=html;}
 setAttribute(name,value){this.attrs[name]=String(value);}
 contains(el){for(;el;el=el.parentElement)if(el===this)return true;return false;}
 focus(){document.activeElement=this;}
 // Enough of a selector for the panel: a class or a tag, not switched off.
 querySelector(sel){const [what,off]=sel.split(':not(:disabled)');assert.equal(off,'',sel);return this.all(k=>!k.disabled&&(what[0]==='.'?k.is(what.slice(1)):k.tag===what))[0]||null;}
 // A press reaches the thing pressed; what stands around it is told by the test where that matters.
 // A press here is a finger's tap: the thing hears the finger go down, then the click.
 click(){if(this.disabled)return;this.onpointerdown?.({pointerType:'touch',target:this});return this.onclick?.({target:this});}
 // The keyboard's place, put there by the keyboard.
 matches(sel){assert.equal(sel,':focus-visible');return document.activeElement===this;}
 key(){document.activeElement=this;this.onfocus?.();}
 // What the thing's note says: the keyboard comes to it, the note is read, the keyboard goes (a thing whose note shows is only read).
 get said(){let box=this;while(box&&!box.kids.some(k=>k.is('quest-note')))box=box.parentElement;const note=box.kids.find(k=>k.is('quest-note')),open=this.is('noted'),at=document.activeElement;if(!open)this.key();const text=note.textContent;if(!open){this.onblur();document.activeElement=at;}return text;}
 closest(tag){for(let el=this;el;el=el.parentElement)if(el.tag===tag)return el;return null;}
 getBoundingClientRect(){return {left:0,top:0,right:0,bottom:0,width:0,height:0};}
 all(test,found=[]){for(const k of this.kids){if(test(k))found.push(k);k.all(test,found);}return found;}
 find(cls){return this.all(k=>k.is(cls))[0]||null;}
 every(cls){return this.all(k=>k.is(cls));}
}
// The page's own listeners (the panel listens for a press anywhere, for Escape and for a dialog about to close): `happen` is the page being told.
globalThis.document={createElement:tag=>new El(tag),createElementNS:(ns,tag)=>new El(tag),activeElement:null,heard:{},addEventListener(type,fn,capture){assert.equal(capture,true);(this.heard[type]??=[]).push(fn);}};
const happen=(type,e={})=>{const event={stopped:false,refused:false,preventDefault(){this.refused=true;},stopPropagation(){this.stopped=true;},...e};for(const fn of document.heard[type]||[])fn(event);return event;};
const {QUEST_WORDS,questsPanel,taskDone,tasksDone,questsStale,streakFree,freeOdds,badgeCount,badgeTag,badgeLine,groupRow,streakMarks,finishedSince}=await import('../public/quests.js');
const settle=()=>new Promise(r=>setTimeout(r,5));
// A thing that is pressed to take its reward: what its name says it takes, and whether it answers a press now.
const asks=el=>el.attrs['aria-label'].replace(/[\u00a0\u202f]/g,' ').split('. ').at(el.is('streak-mark')?0:-1),off=el=>el.attrs['aria-disabled']==='true';
const nb=text=>text.replace(/[\u00a0\u202f]/g,' ');
// A view as the server makes it: the account's record, what it has, and the day. NOON is a day whose tasks are
// «наклей», «бесплатные», «кейс дня».
const NOON=(()=>{for(let t=Date.UTC(2027,2,1,12);;t+=DAY_MS)if(['paste','free','daily'].every(k=>tasksOf(funnelDay(t)).includes(k)))return t;})(),DAY=funnelDay(NOON),YESTERDAY=funnelDay(NOON-DAY_MS);
const view=(record={},{row={},facts={},now=NOON}={})=>questView({quests:JSON.stringify({v:1,d:DAY,p:0,k:0,w:0,f:0,c:0,...record}),quest_stood:0,daily_day:'',avatar_made:0,...row},now,{got:15,signIn:true,saved:false,cost:249,...facts});
// The panel on a stand-in page. Requests wait until the test answers them.
function page({now=NOON}={}){
 const box=new El('div'),head=new El('span'),wallet=new El('span');head.append(wallet);new El('dialog').append(box);
 const o={box,wallet,head,sent:[],told:[],failed:[],shown:[],finished:[],refreshed:0,cases:0,signIns:0,clock:now};
 o.pane=questsPanel(box,{send:body=>new Promise((resolve,reject)=>o.sent.push({body,resolve,reject})),told:(text,title,d)=>o.told.push([nb(text),title,d]),failed:(e,title)=>o.failed.push([e.message,title]),
  shown:(q,owner)=>o.shown.push([q,owner]),finished:list=>o.finished.push(nb(QUEST_WORDS.finished(list,QUEST_WORDS))),now:()=>o.clock,refresh:()=>{o.refreshed++;},toCases:()=>{o.cases++;},toSignIn:()=>{o.signIns++;},guestNote:()=>'Секунду: проверяем, что ты не робот…',wallet});
 // A row is its words and ONE thing at its right end: `right` is that thing's words («✓» for the tick).
 // A row whose reward waits is itself pressed. `button` is then the place at its end that says «Забрать»: here a press
 // on it is a press on the row, and it is off when the row is.
 const pressed=r=>{if(!r.is('press'))return null;const b=r.find('quest-claim');b.onclick=()=>r.onclick({target:r});b.disabled=r.attrs['aria-disabled']==='true';return b;};
 const row=r=>{const last=r.kids.at(-1);return {el:r,key:r.dataset.key||r.dataset.group,cls:r.className.replace(/quest-(row|task|group|bonus)|press/g,'').trim(),name:r.find('quest-name').textContent,right:last.is('quest-got')?'✓':last.is('quest-pay')?nb(r.find('quest-count').textContent):nb(last.textContent),count:nb(r.find('quest-count').textContent),pay:last.is('quest-pay')?nb(last.textContent):'',fill:r.find('quest-bar').kids.map(k=>+(+k.style['--fill']).toFixed(2)),parts:r.kids.map(k=>k.className),button:pressed(r)||r.all(k=>k.tag==='button')[0]||null,got:!!r.find('quest-got'),title:nb(r.said),pips:r.find('quest-bar').kids.map(k=>k.className||'-').join(' ')};};
 o.rows=()=>box.every('quest-task').map(row);o.bonus=()=>row(box.find('quest-bonus'));o.groups=()=>box.every('quest-group').map(row);
 o.text=cls=>nb(box.find(cls)?.textContent||'');
 // Every piece of text on the sheet, in order: what a player reads.
 o.sheet=()=>box.all(k=>k.text).map(k=>nb(k.text));
 // The note: what it says now (nothing: there is none), and the things that answer a press, by name.
 o.note=()=>nb(box.find('quest-note').textContent);o.spot=name=>box.all(k=>k.dataset.spot===name)[0]||null;o.spots=()=>box.all(k=>k.dataset.spot&&!k.is('quest-tab')).map(k=>k.dataset.spot);
 return o;
}

test('what the view means: a task done, a day over, the case the streak opens free, its odds, the mark by a nick',()=>{
 const q=view({p:5,f:1},{row:{daily_day:DAY}});
 assert.deepEqual(q.tasks.map(t=>[t.key,taskDone(t)]),[['paste',true],['free',true],['daily',true]]);assert.equal(tasksDone(q),3);assert.equal(tasksDone(view({p:4})),0);assert.equal(tasksDone(null),0);
 // The view is of its day and of no other: at the first millisecond of the next one it is stale, and so is none at all.
 assert.equal(questsStale(q,q.nextAt-1),false);assert.equal(questsStale(q,q.nextAt),true);assert.equal(questsStale(null,0),true);
 // The streak's free opening: any case of its price, only while one waits.
 const waiting=view({t:1}),cheap={id:'a',cost:149},second={id:'b',cost:249};
 assert.equal(streakFree(waiting,second),true);assert.equal(streakFree(waiting,cheap),false);assert.equal(streakFree(q,second),false);assert.equal(streakFree(null,second),false);assert.equal(streakFree(waiting,null),false);
 // Its odds are the case of the day's: the server's weights over the rarities the case has, in percent.
 const paid=Object.fromEntries(Object.entries(RARITIES).map(([r,m])=>[r,m.weight]));
 assert.deepEqual(freeOdds({odds:paid}),DAILY_WEIGHTS);assert.equal(RARITIES.legendary.weight/freeOdds({odds:paid}).legendary,8);
 const few=freeOdds({odds:{common:77.7,rare:22.2,legendary:.1}});assert.deepEqual(Object.keys(few),['common','rare','legendary']);assert.ok(Math.abs(Object.values(few).reduce((a,b)=>a+b)-100)<.001);assert.ok(few.legendary<.3);
 // The mark: a sign and the number of achievements taken; nothing for none; whatever arrives is written as a number.
 assert.equal(badgeCount(view({a:{collector:3,luck:4}})),3);assert.equal(badgeCount(q),0);assert.equal(badgeCount(null),0);
 assert.equal(badgeTag(3),'<span class="nick-badge" title="Достижений: 3" aria-label="Достижений: 3">✦3</span>');
 for(const none of [0,undefined,null,'',-2,'<img onerror=alert(1)>',{},NaN])assert.equal(badgeTag(none),'',String(none));
 assert.equal(badgeTag('7"><script>'),'');assert.equal(badgeTag(4.9),badgeTag(4));
});

test('the seven marks of the streak: paid, waiting to be taken, the one today will count; a week all taken gives way to the next',()=>{
 const marks=(record,now=NOON)=>streakMarks(view(record,{now})).map(m=>(m.state||'-')+(m.today?'*':'')).join(' ');
 assert.equal(marks({}),'next* - - - - - -');
 assert.equal(marks({s:1,sd:DAY,sp:0}),'due* - - - - - -');assert.equal(marks({s:1,sd:DAY,sp:1}),'paid* - - - - - -');
 // Yesterday counted, today not yet.
 assert.equal(marks({s:1,sd:YESTERDAY,sp:1}),'paid next* - - - - -');assert.equal(marks({s:3,sd:YESTERDAY,sp:1}),'paid due due next* - - -');
 // The seventh day, the case: waiting, taken; and the morning after, the ladder anew.
 assert.equal(marks({s:7,sd:DAY,sp:6}),'paid paid paid paid paid paid due*');assert.equal(marks({s:7,sd:DAY,sp:7}),'paid paid paid paid paid paid paid*');
 assert.equal(marks({s:7,sd:YESTERDAY,sp:6}),'paid paid paid paid paid paid due');assert.equal(marks({s:7,sd:YESTERDAY,sp:7}),'next* - - - - - -');
 assert.equal(marks({s:8,sd:DAY,sp:7}),'due* - - - - - -');
 // A streak that is over shows the first day again, whatever it was.
 assert.equal(marks({s:12,sd:funnelDay(NOON-2*DAY_MS),sp:3}),'next* - - - - - -');
 // What a mark pays is the server's ladder; the last one is the case.
 assert.deepEqual(streakMarks(view({})).map(m=>m.coins),STREAK);
});

test('every task and every step of every achievement has its words, in plain Russian, and none says «заряд»',async()=>{
 for(const [key,of] of Object.entries(TASKS)){assert.ok(QUEST_WORDS.task[key](of).length>5,key);assert.ok(QUEST_WORDS.hint[key].length>10,key);}
 assert.deepEqual(Object.entries(TASKS).map(([key,of])=>QUEST_WORDS.task[key](of)),['Победи в бою','Наклей 5 стикеров','Открой кейс дня','Забери бесплатные стикеры','Уничтожь 2 чужих стикера','Наклей 10 стикеров','Наклей 3 разных стикера','Наклей стикер на свободное место','Выиграй 3 боя','Уничтожь 5 чужих стикеров','Уничтожь чужой редкий стикер','Продержи стикер на стене час']);
 // Tasks that count one thing say it with the same words and have the same note; a note is one line (the reward is the second).
 assert.deepEqual([QUEST_WORDS.task.win3(1),QUEST_WORDS.task.win(3),QUEST_WORDS.task.win(5),QUEST_WORDS.task.kinds(5),QUEST_WORDS.task.paste10(5)],['Победи в бою','Выиграй 3 боя','Выиграй 5 боёв','Наклей 5 разных стикеров','Наклей 5 стикеров']);
 for(const [twin,of] of [['paste10','paste'],['win3','win'],['destroy5','destroy']])assert.equal(QUEST_WORDS.hint[twin],QUEST_WORDS.hint[of]);
 for(const key of Object.keys(TASKS))assert.ok(!QUEST_WORDS.hint[key].includes('\n'),key);
 // The numbers are the server's: other numbers are said in correct Russian.
 assert.deepEqual([1,2,5,21].map(n=>QUEST_WORDS.task.paste(n)),['Наклей 1 стикер','Наклей 2 стикера','Наклей 5 стикеров','Наклей 21 стикер']);
 assert.deepEqual([1,3,5].map(n=>QUEST_WORDS.task.destroy(n)),['Уничтожь 1 чужой стикер','Уничтожь 3 чужих стикера','Уничтожь 5 чужих стикеров']);
 assert.deepEqual([0,1,2,5,7,21,30].map(n=>QUEST_WORDS.streak(n)),['Серия','Серия · 1 день','Серия · 2 дня','Серия · 5 дней','Серия · 7 дней','Серия · 21 день','Серия · 30 дней']);
 const lines=[];
 for(const [key,steps] of Object.entries(ACHIEVEMENTS))for(const [of,coins] of steps){
  assert.ok(QUEST_WORDS.group[key],key);const about=QUEST_WORDS.about[key](of);
  assert.ok(typeof about==='string'&&about.length>5,`${key} ${of}`);
  // Two short lines: what to do, then how far it is and the coins (here « | » stands for the break).
  const line=nb(badgeLine(QUEST_WORDS,{key,n:3},[of,coins,0]));assert.equal(line.split('\n').length,2,line);assert.ok(line.split('\n').every(part=>part.length<=46),line);lines.push(line.replace('\n',' · '));
 }
 assert.deepEqual(lines,['Коллекционер: собери 10 разных стикеров · 3 из 10 · +50 ◎','Коллекционер: собери 50 разных стикеров · 3 из 50 · +100 ◎','Коллекционер: собери 200 разных стикеров · 3 из 200 · +200 ◎','Коллекционер: собери 1 000 разных стикеров · 3 из 1 000 · +500 ◎',
  'Наклейщик: наклей 10 стикеров · 3 из 10 · +50 ◎','Наклейщик: наклей 100 стикеров · 3 из 100 · +100 ◎','Наклейщик: наклей 1 000 стикеров · 3 из 1 000 · +300 ◎',
  'Боец: уничтожь 10 чужих стикеров · 3 из 10 · +50 ◎','Боец: уничтожь 100 чужих стикеров · 3 из 100 · +150 ◎','Боец: уничтожь 1 000 чужих стикеров · 3 из 1 000 · +500 ◎',
  'Удача: получи из кейса эпический стикер · +50 ◎','Удача: получи из кейса легендарный стикер · +200 ◎','Удача: получи из кейса мифический стикер · +500 ◎',
  'Долгожитель: продержи стикер на стене сутки · 3 из 24 ч · +100 ◎','Долгожитель: продержи стикер на стене 7 суток · 3 из 168 ч · +300 ◎',
  'Профиль: сохрани прогресс через Google · +100 ◎','Профиль: поставь свою аватарку · +100 ◎','Серия: забирай награды 7 дней подряд · 3 из 7 · +100 ◎','Серия: забирай награды 30 дней подряд · 3 из 30 · +500 ◎']);
 // A group that has no count to show in its row says what is next in a word; every other group shows «n / of».
 assert.deepEqual(Object.entries(ACHIEVEMENTS).flatMap(([key,steps])=>QUEST_WORDS.next[key]?steps.map(([of])=>QUEST_WORDS.next[key](of)):[]),['Epic','Legendary','Mythic','сутки','7 суток','вход','аватар']);
 assert.deepEqual(Object.keys(ACHIEVEMENTS).filter(key=>!QUEST_WORDS.next[key]),['collector','paster','fighter','streak']);assert.deepEqual([[3,5],[0,1],[62,200],[1200,1000]].map(([n,of])=>nb(QUEST_WORDS.count(n,of))),['3 / 5','0 / 1','62 / 200','1 000 / 1 000']);
 // The row of a group speaks of the step that waits, else of the next one ahead, else says that nothing is left.
 assert.deepEqual([[[10,50,2],[100,100,1],[1000,300,1]],[[10,50,2],[100,100,0],[1000,300,0]],[[10,50,2],[100,100,2],[1000,300,2]]].map(steps=>{const r=groupRow(QUEST_WORDS,{key:'paster',n:150,steps});return [r.step?.[0]??null,nb(r.line)];}),
  [[100,'Наклейщик: наклей 100 стикеров\n+100 ◎ · можно забрать'],[100,'Наклейщик: наклей 100 стикеров\n100 из 100 · +100 ◎'],[null,'Наклейщик: все награды получены']]);
 // Reached and waiting, and taken.
 assert.equal(nb(badgeLine(QUEST_WORDS,{key:'paster',n:12},[10,50,1])),'Наклейщик: наклей 10 стикеров\n+50 ◎ · можно забрать');assert.equal(nb(badgeLine(QUEST_WORDS,{key:'paster',n:12},[10,50,2])),'Наклейщик: наклей 10 стикеров\nполучено');
 // What a claim says, and what playing says when it finishes a task.
 assert.equal(nb(QUEST_WORDS.paidTask({coins:10,bonus:0})),'+10 ◎ за задание');assert.equal(nb(QUEST_WORDS.paidTask({coins:10,bonus:0,streak:3})),'+10 ◎ за задание. Серия: 3 дня');assert.equal(nb(QUEST_WORDS.paidTask({coins:30,bonus:20})),'+10 ◎ за задание и +20 ◎ за все три');
 assert.equal(nb(QUEST_WORDS.paidStreak({coins:15,cases:0},249)),'+15 ◎ за серию');assert.equal(nb(QUEST_WORDS.paidStreak({coins:0,cases:1},249)),'Бесплатный кейс за 249 ◎ твой: выбери любой');assert.equal(nb(QUEST_WORDS.paidStreak({coins:100,cases:1},249)),'+100 ◎ за серию. Бесплатный кейс за 249 ◎ твой: выбери любой');
 assert.equal(nb(QUEST_WORDS.paidBadge({coins:200})),'+200 ◎ за достижение');
 assert.equal(nb(QUEST_WORDS.finished([{key:'paste',of:5,coins:10}],QUEST_WORDS)),'Задание выполнено: «Наклей 5 стикеров». Нажми сюда, чтобы забрать 10 ◎.');
 assert.equal(nb(QUEST_WORDS.finished([{key:'destroy',of:2,coins:10},{key:'win',of:1,coins:10}],QUEST_WORDS)),'Выполнено заданий: 2. Нажми сюда, чтобы забрать 20 ◎.');
 assert.equal(QUEST_WORDS.chip(2,3),'Задания 2/3');assert.equal(QUEST_WORDS.chipSays(2,3,1),'Задания дня: выполнено 2 из 3. Можно забрать: 1.');assert.equal(QUEST_WORDS.chipSays(0,3,0),'Задания дня: выполнено 0 из 3.');
 for(const file of ['public/quests.js','worker/quests.js','public/quests.css'])assert.ok(!/заряд/i.test(await readFile(file,'utf8')),file);
});

test('an action that finishes a task is told once: the same day, not what was done already, not what is taken',()=>{
 const before=view({p:4}),after=view({p:5,f:1});
 assert.deepEqual(finishedSince(before,after).map(t=>t.key),['paste','free']);assert.deepEqual(finishedSince(after,view({p:6,f:1})),[]);
 assert.deepEqual(finishedSince(view({p:5}),view({p:5,c:2})),[],'A claim finishes nothing');
 assert.deepEqual(finishedSince(null,after),[],'The first reading of an account is not news');
 assert.deepEqual(finishedSince(view({p:4},{now:NOON-DAY_MS}),after),[],'Another day is other tasks');
});

test('the panel: a task is a row with its words, a bar, a count and at its end what it pays, then «Забрать», then a tick; a press claims once',async()=>{
 const p=page();
 p.pane.update({owner:'me',nick:'Краш_9536',balance:500,quests:view({p:3,f:1})});p.pane.show();
 assert.deepEqual(p.shown.at(-1)[1],'me');
 let rows=p.rows();
 assert.deepEqual(rows.map(r=>[r.key,r.name,r.right,r.cls]),[['paste','Наклей 5 стикеров','3 / 5',''],['free','Забери бесплатные стикеры','Забрать 10 ◎','done'],['daily','Открой кейс дня','войти','']]);
 // Its words and one thing, nothing else: no bar, no second number, no pay beside the count.
 assert.deepEqual(rows.map(r=>r.parts),[['quest-name','quest-bar','quest-count','quest-pay'],['quest-name','quest-bar','quest-count','quest-claim'],['quest-name','quest-bar','quest-count','quest-link']]);
 assert.equal(rows[0].button,null);assert.equal(rows[1].button.is('quest-claim'),true);
 // What a task pays and what counts for it is the row's tooltip.
 assert.deepEqual(rows.map(r=>r.title),['Считается и стикер, сгоревший в бою. Наклейка, которую остановил щит, не считается.\nНаграда: 10 ◎.','Кнопка «Забрать стикеры» над твоими стикерами.\nНаграда: 10 ◎.','Бесплатный кейс дня — раз в сутки. Нужен сохранённый прогресс: войди через Google.\nНаграда: 10 ◎.']);
 // The case of the day of a guest of a server with sign-in: the way to save the progress stands where the count would.
 assert.equal(rows[2].button.title,'Кейс дня — для сохранённого прогресса. Нажми, чтобы войти через Google.');rows[2].button.click();assert.equal(p.signIns,1);assert.deepEqual(p.sent,[]);
 // The heading says how long the day still is, in a word; the sentence is the tooltip of that word.
 const head=p.box.find('quests-today').find('quests-title');assert.deepEqual(head.kids.map(k=>[k.tag,k.textContent]),[['h3','Сегодня'],['small','ещё 12 ч']]);assert.equal(head.kids[1].said,'Новые задания через 12 ч 0 мин.\nНезабранные награды сгорают.');
 // The fourth row, of the same kind, is what all three bring together.
 assert.deepEqual([p.bonus().name,p.bonus().right,p.bonus().cls,p.bonus().parts,p.bonus().title],['Все три','0 / 3','',['quest-name','quest-bar','quest-count','quest-pay'],'За все три задания дня — 20 ◎ сверху.\nПриходит вместе с наградой за третье.']);
 // Everything the sheet says, top to bottom. No word over the title, no balance, no nick, no caption under anything.
 assert.deepEqual(p.sheet(),['Задания','1','Достижения','1','Сегодня','ещё 12 ч','Наклей 5 стикеров','3 / 5','10 ◎','Забери бесплатные стикеры','1 / 1','Забрать 10 ◎','Открой кейс дня','0 / 1','войти','Все три','0 / 3','+20 ◎','Серия','5 ◎','10 ◎','15 ◎','20 ◎','25 ◎','25 ◎',
  'Получено','0 из 19','Коллекционер','10 / 10','Забрать 50 ◎','Наклейщик','0 / 10','+50 ◎','Боец','0 / 10','+50 ◎','Удача','Epic','+50 ◎','Долгожитель','сутки','+100 ◎','Профиль','вход','+100 ◎','Серия','0 / 7','+100 ◎']);
 // Every row has a bar: one piece for a task, as full as the task is far, in the colour of what waits when it is done; three for «Все три».
 assert.deepEqual(rows.map(r=>[r.pips,r.fill]),[['-',[0.6]],['ready',[1]],['-',[0]]]);assert.deepEqual([p.bonus().pips,p.bonus().fill],['got got got',[0,0,0]]);assert.equal(rows[0].pay,'10 ◎');
 // A press: one request, with what is claimed and nothing else; a second press while it is on its way sends nothing.
 // The pressed button says that it is on its way; no other button answers meanwhile, and none changes its words.
 rows[1].button.click();p.rows()[1].button.click();
 assert.deepEqual(p.sent.map(s=>s.body),[{kind:'task',key:'free'}]);assert.equal(nb(p.rows()[1].button.textContent),'Секунду…');
 assert.deepEqual(p.box.all(k=>k.is('quest-claim')||k.tag==='button'&&!k.is('quest-tab')).map(b=>[nb(b.textContent),b.is('quest-claim')?off(b.parentElement):b.disabled]),[['Секунду…',true],['войти',true],['Забрать 50 ◎',true]]);
 // The answer is an account answer: the client hands it to update(), as it does every answer, and then the claim is told.
 const answer={kind:'quest',claim:'task',key:'free',bonus:0,cases:0,streak:1,coins:10,balance:510,quests:view({p:3,f:1,c:8,s:1,sd:DAY,sp:0,e:10})};
 p.pane.update(answer);p.sent[0].resolve(answer);await settle();
 assert.deepEqual(p.told,[['+10 ◎ за задание. Серия: 1 день','Задания выполнены',answer]]);
 rows=p.rows();assert.deepEqual([rows[1].cls,rows[1].right,rows[1].button,rows[1].parts,rows[1].title],['claimed','✓',null,['quest-name','quest-bar','quest-count','quest-got'],'Кнопка «Забрать стикеры» над твоими стикерами.\nНаграда получена.']);
 assert.equal(rows[1].el.find('quest-got').attrs['aria-label'],'получено');
 // A client that gives the panel the place where it keeps the balance sees the coins arrive there (the XP tray).
 assert.equal(p.wallet.textContent,'510');assert.equal(nb(p.head.dataset.gain),'+10');assert.equal(p.head.is('gain'),true);
 // The streak is one row: its words, and seven marks at the end of it. Its prize has a button of its own, under them.
 const streak=()=>p.box.find('quests-streak'),marks=()=>streak().find('streak-marks');
 assert.deepEqual(streak().find('quests-title').kids.map(k=>[k.tag,k.className,k.textContent]),[['h3','','Серия · 1 день']]);
 assert.equal(streak().find('quests-title').kids[0].said,'День идёт в серию, когда в этот день забрана награда хотя бы за одно задание.\nПропущенный день обнуляет серию.');
 assert.deepEqual(streak().kids.map(k=>k.className),['quests-title','streak-marks'],'no button under the week: the day itself is pressed');
 assert.deepEqual(marks().kids.map(m=>m.className.replace('streak-mark','').trim()),['due today press','','','','','','case']);assert.equal(nb(marks().kids[0].said),'День 1: 5 ◎ · можно забрать');
 const due=()=>streak().find('press');assert.deepEqual([due().tag,due().attrs.role,asks(due()),off(due())],['li','button','Забрать 5 ◎',false]);
 due().click();assert.deepEqual(p.sent[1].body,{kind:'streak'});assert.ok(due().is('going')&&off(due()));due().click();assert.equal(p.sent.length,2);
 const paid={kind:'quest',claim:'streak',days:1,cases:0,coins:5,balance:515,quests:view({p:3,f:1,c:8,s:1,sd:DAY,sp:1,e:15})};p.pane.update(paid);p.sent[1].resolve(paid);await settle();
 // Nothing to take: the row of marks is all there is of the streak, with no sentence about how days are counted.
 assert.equal(p.told.at(-1)[0],'+5 ◎ за серию');assert.deepEqual(streak().kids.map(k=>k.className),['quests-title','streak-marks']);assert.equal(p.head.dataset.gain.replace(/\s/g,''),'+5');
 assert.deepEqual(marks().kids.map(m=>m.className.replace('streak-mark','').trim()),['paid today','','','','','','case']);
 // What a day gives, and that it is taken, is its mark's tooltip and what a screen reader says of the mark; the seventh is drawn as a case.
 assert.deepEqual(marks().kids.map(m=>nb(m.said)),['День 1: 5 ◎ · получено','День 2: 10 ◎','День 3: 15 ◎','День 4: 20 ◎','День 5: 25 ◎','День 6: 25 ◎','День 7: бесплатный кейс за 249 ◎ на выбор']);
 assert.deepEqual(marks().kids.map(m=>nb(m.attrs['aria-label'])),marks().kids.map(m=>nb(m.said)));assert.deepEqual(marks().kids.map(m=>m.kids.length),[0,0,0,0,0,0,1]);
});

test('the panel: the third task brings the bonus; the seventh day gives the case, which waits one press from the cases',async()=>{
 const p=page();
 p.pane.update({owner:'me',nick:'Я',balance:0,quests:view({p:5,f:1,c:2|8,s:7,sd:DAY,sp:6},{row:{daily_day:DAY},facts:{saved:true}})});p.pane.show();
 assert.equal(nb(p.rows()[2].button.textContent),'Забрать 10 ◎');assert.deepEqual([p.bonus().right,p.bonus().pay,p.bonus().pips,p.bonus().fill,p.bonus().cls],['2 / 3','+20 ◎','got got got',[1,1,0],'']);
 const streak=()=>p.box.find('quests-streak');
 assert.equal(asks(streak().find('press')),'Забрать кейс');assert.ok(streak().find('press').is('case'));assert.equal(streak().find('quest-free'),null);
 streak().find('press').click();
 const got={kind:'quest',claim:'streak',days:7,cases:1,coins:0,balance:0,quests:view({p:5,f:1,c:2|8,s:7,sd:DAY,sp:7,t:1},{row:{daily_day:DAY},facts:{saved:true}})};p.pane.update(got);p.sent[0].resolve(got);await settle();
 assert.equal(p.told.at(-1)[0],'Бесплатный кейс за 249 ◎ твой: выбери любой');assert.equal(p.told.at(-1)[2].cases,1);
 // No coins came: nothing floats up by the balance.
 assert.equal(p.head.dataset.gain,undefined);
 // The case that waits is a button where the streak's «Забрать» stood, and says what it is for.
 assert.deepEqual(streak().find('quest-acts').kids.map(k=>[k.tag,k.className]),[['button','quest-free']]);
 const free=streak().find('quest-free');assert.equal(free.textContent,'Выбрать бесплатный кейс');assert.equal(nb(free.title),'Бесплатный кейс за серию: любой кейс за 249 ◎. Нажми, чтобы выбрать.');
 free.click();assert.equal(p.cases,1);assert.equal(p.sent.length,1);
 p.rows()[2].button.click();
 const third={kind:'quest',claim:'task',key:'daily',bonus:20,cases:0,coins:30,balance:30,quests:view({p:5,f:1,c:2|4|8|32,s:7,sd:DAY,sp:7,t:1},{row:{daily_day:DAY},facts:{saved:true}})};p.pane.update(third);p.sent[1].resolve(third);await settle();
 assert.equal(p.told.at(-1)[0],'+10 ◎ за задание и +20 ◎ за все три');assert.deepEqual([p.bonus().right,p.bonus().cls,p.bonus().parts],['✓','claimed',['quest-name','quest-bar','quest-count','quest-got']]);assert.ok(p.rows().every(r=>r.got&&r.cls==='claimed'));
 // Everything of today is taken and the case waits: ticks, the marks, the way to the cases. No button is left in the two parts.
 assert.deepEqual(p.box.find('quest-pane').all(k=>k.text).map(k=>nb(k.text)),['Сегодня','ещё 12 ч','Наклей 5 стикеров','5 / 5','Забери бесплатные стикеры','1 / 1','Открой кейс дня','1 / 1','Все три','3 / 3','Серия · 7 дней','5 ◎','10 ◎','15 ◎','20 ◎','25 ◎','25 ◎','Выбрать бесплатный кейс']);
 // Two free cases waiting are counted.
 p.pane.update({quests:view({t:2,s:14,sd:DAY,sp:14})});assert.equal(streak().find('quest-free').textContent,'Выбрать бесплатный кейс ×2');
});

test('the panel: achievements are a row a group: its name, a bar with a piece a step, the next step, and what it pays, «Забрать» or a tick',async()=>{
 const p=page(),facts={got:62,oldest:NOON-30*3600000};
 p.pane.update({owner:'me',nick:'Краш_9536',balance:100,quests:view({P:12,K:4,l:1,sb:3,a:{collector:1}},{facts})});p.pane.show();
 let groups=p.groups();
 // Seven rows in the server's order, whatever waits: 50 stickers, 10 pastes, the first epic and a sticker a day old
 // wait to be taken; one step is taken; the rest is ahead, as a count or, where there is none to show, in a word.
 assert.deepEqual(groups.map(g=>[g.key,g.name,g.pips,g.right,g.cls]),[['collector','Коллекционер','got ready - -','Забрать 100 ◎','done'],['paster','Наклейщик','ready - -','Забрать 50 ◎','done'],['fighter','Боец','- - -','4 / 10',''],
  ['luck','Удача','ready - -','Забрать 50 ◎','done'],['veteran','Долгожитель','ready -','Забрать 100 ◎','done'],['profile','Профиль','- -','вход',''],['streak','Серия','- -','3 / 7','']]);
 for(const g of groups){assert.deepEqual(g.parts.slice(0,3),['quest-name','quest-bar','quest-count']);assert.equal(g.parts.length,4,'one thing at the right end');assert.equal(g.el.find('quest-bar').attrs['aria-hidden'],'true');}
 // What a group is about and what its next step pays is the row's tooltip, and what a screen reader says of the row.
 assert.deepEqual(groups.map(g=>g.title),['Коллекционер: собери 50 разных стикеров\n+100 ◎ · можно забрать','Наклейщик: наклей 10 стикеров\n+50 ◎ · можно забрать','Боец: уничтожь 10 чужих стикеров\n4 из 10 · +50 ◎',
  'Удача: получи из кейса эпический стикер\n+50 ◎ · можно забрать','Долгожитель: продержи стикер на стене сутки\n+100 ◎ · можно забрать','Профиль: сохрани прогресс через Google\n+100 ◎','Серия: забирай награды 7 дней подряд\n3 из 7 · +100 ◎']);
 // A row that waits to be taken is a button to a screen reader, and its name says what a press takes.
 for(const g of groups){assert.equal(nb(g.el.attrs['aria-label']),g.el.is('press')?`${g.name}. ${g.right}`:g.title);assert.equal(g.el.attrs.role,g.el.is('press')?'button':undefined);assert.equal(g.el.is('press'),g.cls==='done');}
 // The heading says how many steps are taken, of how many. No nick, no mark with a number, no line of hints.
 const head=p.box.find('quests-badges').find('quests-title');assert.deepEqual(head.kids.map(k=>[k.tag,k.textContent]),[['h3','Получено'],['small','1 из 19']]);
 assert.deepEqual(p.box.find('quests-badges').kids.map(k=>k.className),['quests-title','quest-rows']);assert.ok(!p.box.textContent.includes('Краш_9536'));assert.ok(!p.box.textContent.includes('✦'));
 assert.equal(p.box.find('quests-badges').all(k=>k.tag==='button').length,0,'no button stands in a row');assert.equal(p.box.find('quests-badges').every('press').length,4,'only what can be taken is pressed');
 // A press takes the step that waits: what is claimed is its group and what the step takes.
 groups[3].button.click();assert.deepEqual(p.sent.map(s=>s.body),[{kind:'achievement',key:'luck',of:'epic'}]);
 // While the claim is on its way no other is sent.
 p.groups()[0].button.click();assert.equal(p.sent.length,1);assert.deepEqual(p.groups().filter(g=>g.button).map(g=>[nb(g.button.textContent),g.button.disabled]),[['Забрать 100 ◎',true],['Забрать 50 ◎',true],['Секунду…',true],['Забрать 100 ◎',true]]);
 const paid={kind:'quest',claim:'achievement',key:'luck',of:'epic',cases:0,coins:50,balance:150,quests:view({P:12,K:4,l:1,sb:3,a:{collector:1,luck:1}},{facts})};p.pane.update(paid);p.sent[0].resolve(paid);await settle();
 assert.equal(p.told.at(-1)[0],'+50 ◎ за достижение');
 // The row moves on to its next step, said in a word; its first pip is filled.
 groups=p.groups();assert.deepEqual([groups[3].pips,groups[3].right,groups[3].cls,groups[3].title],['got - -','Legendary','','Удача: получи из кейса легендарный стикер\n+200 ◎']);assert.equal(p.box.find('quests-badges').find('quests-title').kids[1].textContent,'2 из 19');
 // Two steps of a group wait: the row gives them one after another, the first one first.
 p.pane.update({quests:view({P:120,a:{collector:1,luck:1}},{facts})});
 assert.deepEqual([p.groups()[1].pips,p.groups()[1].right],['ready ready -','Забрать 50 ◎']);p.groups()[1].button.click();assert.deepEqual(p.sent.at(-1).body,{kind:'achievement',key:'paster',of:10});
 const next={kind:'quest',claim:'achievement',key:'paster',of:10,cases:0,coins:50,balance:200,quests:view({P:120,a:{collector:1,luck:1,paster:1}},{facts})};p.pane.update(next);p.sent.at(-1).resolve(next);await settle();
 assert.deepEqual([p.groups()[1].pips,p.groups()[1].right],['got ready -','Забрать 100 ◎']);
 // A group with nothing left: every pip filled, a tick, its name dimmed like a task that is taken.
 p.pane.update({quests:view({P:120,sb:30,a:{streak:3,luck:5}},{facts:{...facts,saved:true}})});
 const done=p.groups().at(-1);assert.deepEqual([done.pips,done.right,done.cls,done.title,done.parts],['got got','✓','claimed','Серия: все награды получены',['quest-name','quest-bar','quest-count','quest-got']]);
 // Steps taken out of order (a mythic before a legendary): the row speaks of the first one ahead.
 assert.deepEqual([p.groups()[3].pips,p.groups()[3].right],['got - got','Legendary']);assert.deepEqual([p.groups()[5].pips,p.groups()[5].right],['ready -','Забрать 100 ◎']);
 // A server without sign-in gives no «сохрани прогресс»: eighteen steps, and one pip in «Профиль».
 p.pane.update({quests:view({},{facts:{signIn:false}})});assert.equal(p.groups().length,7);assert.deepEqual([p.groups()[5].pips,p.groups()[5].right],['-','аватар']);assert.equal(p.box.find('quests-badges').find('quests-title').kids[1].textContent,'0 из 18');
});

test('the panel: two tabs, «Задания» and «Достижения», each with the number of things that wait; the one with something to take is in front; a tab pressed changes nothing but what is seen',async()=>{
 const p=page(),facts={got:62},tabs=()=>p.box.find('quest-tabs').kids.map(t=>[t.kids.length?t.text+' '+t.kids[0].textContent:t.text,t.is('on'),t.attrs['aria-selected']]),panes=()=>p.box.find('quest-panes').kids.map(k=>[k.className,k.attrs['aria-hidden']||'',k.kids.map(part=>part.className.replace('quests-part ','')).join()]);
 // Nothing waits anywhere: «Задания» is in front, and no tab carries a number.
 p.pane.update({owner:'me',nick:'Я',balance:0,quests:view({p:3},{facts:{got:3}})});p.pane.show();
 assert.deepEqual(tabs(),[['Задания',true,'true'],['Достижения',false,'false']]);
 // Both panes are there, one over the other; the one behind is kept from sight and from a screen reader.
 assert.deepEqual(p.box.kids.map(k=>k.className),['quest-tabs','quest-panes','quest-note']);assert.deepEqual(panes(),[['quest-pane','','quests-today,quests-streak'],['quest-pane off','true','quests-badges']]);
 assert.deepEqual([p.box.find('quest-tabs').attrs.role,p.box.find('quest-tab').attrs.role,p.box.find('quest-pane').attrs.role],['tablist','tab','tabpanel']);
 // Only achievements wait: the sheet opens on them.
 p.pane.update({quests:view({p:3},{facts})});p.pane.show();
 assert.deepEqual(tabs(),[['Задания',false,'false'],['Достижения 1',true,'true']]);assert.deepEqual(panes().map(x=>x[0]),['quest-pane off','quest-pane']);
 // Something of today waits as well (a task, the streak's prize, a free case): «Задания» first, each tab with its number.
 p.pane.update({quests:view({p:5,f:1,c:8,s:1,sd:DAY,sp:0,t:1},{facts})});p.pane.show();
 assert.deepEqual(tabs(),[['Задания 3',true,'true'],['Достижения 1',false,'false']]);
 // A press on the other tab: its pane comes in front; nothing is sent, and the sheet's contents are the same.
 const said=p.sheet(),other=()=>p.box.find('quest-tabs').kids[1];other().focus();other().click();
 assert.deepEqual(tabs(),[['Задания 3',false,'false'],['Достижения 1',true,'true']]);assert.deepEqual(panes().map(x=>x[0]),['quest-pane off','quest-pane']);assert.deepEqual(p.sent,[]);assert.deepEqual(p.sheet(),said);
 // The keyboard's place stays on the tab pressed, not on a button of the pane.
 assert.equal(document.activeElement,other());
 // The tab stays where the player put it while the sheet is redrawn: by an answer, by a claim.
 p.pane.update({quests:view({p:5,f:1,c:8,s:1,sd:DAY,sp:0,t:1,K:3},{facts})});assert.equal(tabs()[1][1],true);
 // A claim in the pane in front: the keyboard's place goes on to the next «Забрать» of THIS pane, never to one out of sight.
 const button=p.groups()[0].el;button.focus();button.click();
 const paid={kind:'quest',claim:'achievement',key:'collector',of:10,cases:0,coins:50,balance:50,quests:view({p:5,f:1,c:8,s:1,sd:DAY,sp:0,t:1,K:3,a:{collector:1}},{facts})};p.pane.update(paid);p.sent[0].resolve(paid);await settle();
 assert.equal(asks(document.activeElement),'Забрать 100 ◎');assert.ok(p.box.find('quest-panes').kids[1].contains(document.activeElement));assert.equal(tabs()[1][1],true);
 // Opened again, the sheet is on the tab with something to take.
 document.activeElement=null;p.pane.show();assert.equal(tabs()[0][1],true);
});

test('the panel: a refusal is said and the buttons come back; a lost answer keeps them off until the account is read',async()=>{
 const p=page(),ready=()=>view({f:1});
 p.pane.update({owner:'me',nick:'Я',balance:0,quests:ready()});p.pane.show();
 const button=()=>p.rows()[1].button;
 button().click();p.sent[0].reject(Error('Эта награда уже получена.'));await settle();
 assert.deepEqual(p.failed,[['Эта награда уже получена.','Не получилось']]);assert.equal(button().disabled,false);assert.equal(p.box.find('quests-doubt'),null);
 // Lost on the way: nobody here knows whether it was paid.
 button().click();p.sent[1].reject(new TypeError('Связь пропала, и неизвестно, выполнилось ли действие. Проверь монеты и стикеры, прежде чем повторять.'));await settle();
 assert.equal(p.failed.length,2);assert.equal(button().disabled,true);assert.equal(p.text('quests-doubt'),'Связь пропала, и неизвестно, прошло ли действие. Кнопки включатся, когда сервер ответит.');
 button().click();assert.equal(p.sent.length,2);
 // An answer of another action does not end the doubt; a whole reading of the account does, and shows what is so.
 p.pane.update({balance:0,quests:ready()});assert.equal(button().disabled,true);
 p.pane.update({owner:'me',nick:'Я',balance:10,quests:view({f:1,c:8,s:1,sd:DAY,e:10})});
 assert.equal(p.box.find('quests-doubt'),null);assert.equal(p.rows()[1].got,true);assert.equal(off(p.box.find('quests-streak').find('press')),false);
});

test('the panel: the keyboard\'s place stays in the sheet through a claim, on the next thing to press; a player elsewhere is not pulled in',async()=>{
 const p=page(),facts={signIn:false};
 p.pane.update({owner:'me',nick:'Я',balance:0,quests:view({f:1},{facts})});p.pane.show();
 assert.deepEqual(p.box.all(k=>k.is('quest-claim')||k.tag==='button'&&!k.is('quest-tab')).map(b=>nb(b.textContent)),['Забрать 10 ◎','Забрать 50 ◎']);
 // The row itself is what is pressed: Enter on it sends the claim, Space too; another key sends nothing.
 const first=p.rows()[1].el,type=(el,key)=>{const e={key,target:el,refused:false,preventDefault(){this.refused=true;}};el.onkeydown(e);return e.refused;};
 first.focus();assert.equal(type(first,'a'),false);assert.deepEqual(p.sent,[]);assert.equal(type(first,'Enter'),true);assert.deepEqual(p.sent.map(x=>x.body),[{kind:'task',key:'free'}]);
 // On its way: the place stays on the row, which answers nothing meanwhile.
 assert.equal(document.activeElement,p.rows()[1].el);assert.ok(off(document.activeElement));type(document.activeElement,' ');assert.equal(p.sent.length,1);
 const answer={kind:'quest',claim:'task',key:'free',bonus:0,cases:0,streak:1,coins:10,balance:10,quests:view({f:1,c:8,s:1,sd:DAY,sp:0,e:10},{facts})};p.pane.update(answer);assert.equal(document.activeElement,p.rows()[1].el);
 // The claim has ended and the row has nothing more to give: the place moves on to the next thing that waits, the streak's day. Enter after Enter takes everything.
 p.sent[0].resolve(answer);await settle();
 const due=()=>p.box.find('quests-streak').find('press');assert.equal(document.activeElement,due());assert.equal(asks(due()),'Забрать 5 ◎');
 // A refusal leaves the place where it was.
 type(due(),' ');assert.deepEqual(p.sent[1].body,{kind:'streak'});p.sent[1].reject(Error('Эта награда уже получена.'));await settle();assert.equal(document.activeElement,due());assert.equal(off(due()),false);
 // Whoever is not in the sheet stays where they are, whatever is drawn.
 document.activeElement=null;p.pane.update({balance:10,quests:view({f:1,p:2,c:8,s:1,sd:DAY,sp:0,e:10},{facts})});assert.equal(document.activeElement,null);
 // A lost answer: the place stays on the thing, which is off until the account is read.
 due().focus();due().click();p.sent[2].reject(new TypeError('Связь пропала.'));await settle();
 assert.equal(document.activeElement,due());assert.ok(off(due()));due().click();assert.equal(p.sent.length,3);
 p.pane.update({owner:'me',nick:'Я',balance:10,quests:view({f:1,p:2,c:8,s:1,sd:DAY,sp:0,e:10},{facts})});assert.equal(off(due()),false);document.activeElement=null;
});

test('the panel: a row, a mark or a heading has a note: under a mouse that rests on it, on a finger\'s tap, while the keyboard is on it; one at a time, gone on Escape and with a redraw',async()=>{
 const p=page(),facts={got:62},q=()=>view({p:3,f:1,K:9,s:3,sb:3,sd:DAY,sp:2,c:8},{facts});
 p.pane.update({owner:'me',nick:'Я',balance:0,quests:q()});p.pane.show();
 // Everything that had only a tooltip answers a press: the word about the day's end, every task and «Все три», the
 // streak's heading and each of its seven marks, every group. Each has a place for the keyboard.
 assert.deepEqual(p.spots(),['clock','task:paste','task:free','task:daily','bonus','streak','mark:1','mark:2','mark:3','mark:4','mark:5','mark:6','mark:7','group:collector','group:paster','group:fighter','group:luck','group:veteran','group:profile','group:streak']);
 for(const name of p.spots()){const el=p.spot(name);assert.equal(el.tabIndex,0,name);assert.equal(el.title,'',`${name} has no tooltip of the browser's: its note is the tooltip`);assert.ok(el.said.length>5,name);}
 // The note is the sheet's last element, one for the whole sheet, empty until asked; a screen reader hears what appears in it.
 const note=p.box.kids.at(-1);assert.deepEqual([note.className,note.attrs.role,note.textContent],['quest-note','status','']);assert.equal(p.box.every('quest-note').length,1);
 const titles=()=>p.box.all(k=>k.title).length,all=titles();assert.equal(all,1,'only the link «войти» has a tooltip of its own');
 // A press on a group's row: the note says what the group is about, how far the next step is and what it pays.
 const fighter=p.spot('group:fighter');fighter.click();
 assert.equal(p.note(),'Боец: уничтожь 10 чужих стикеров\n9 из 10 · +50 ◎');assert.ok(fighter.is('noted'));
 // While it shows nothing in the sheet has a tooltip: the two are never on screen together.
 assert.equal(titles(),0);
 // A press on another thing moves the note there (the page hears the press first: it is outside the thing noted).
 const press=name=>{const el=p.spot(name);happen('pointerdown',{target:el});if(el.is('press'))el.key();else el.click();return el;};
 press('task:paste');assert.equal(p.note(),'Считается и стикер, сгоревший в бою. Наклейка, которую остановил щит, не считается.\nНаграда: 10 ◎.');assert.ok(!fighter.is('noted'));assert.equal(p.box.every('noted').length,1);
 // Each kind says its own.
 const says=name=>{press(name);return p.note();};
 assert.equal(says('task:free'),'Кнопка «Забрать стикеры» над твоими стикерами.\nНаграда получена.');
 assert.equal(says('task:daily'),'Бесплатный кейс дня — раз в сутки. Нужен сохранённый прогресс: войди через Google.\nНаграда: 10 ◎.');
 assert.equal(says('bonus'),'За все три задания дня — 20 ◎ сверху.\nПриходит вместе с наградой за третье.');
 assert.equal(says('clock'),'Новые задания через 12 ч 0 мин.\nНезабранные награды сгорают.');
 assert.equal(says('streak'),'День идёт в серию, когда в этот день забрана награда хотя бы за одно задание.\nПропущенный день обнуляет серию.');
 assert.deepEqual([1,2,3,4,5,6,7].map(day=>says(`mark:${day}`)),['День 1: 5 ◎ · получено','День 2: 10 ◎ · получено','День 3: 15 ◎ · можно забрать','День 4: 20 ◎','День 5: 25 ◎','День 6: 25 ◎','День 7: бесплатный кейс за 249 ◎ на выбор']);
 assert.deepEqual(['collector','paster','fighter','luck','veteran','profile','streak'].map(key=>says(`group:${key}`)),['Коллекционер: собери 10 разных стикеров\n+50 ◎ · можно забрать','Наклейщик: наклей 10 стикеров\n0 из 10 · +50 ◎','Боец: уничтожь 10 чужих стикеров\n9 из 10 · +50 ◎',
  'Удача: получи из кейса эпический стикер\n+50 ◎','Долгожитель: продержи стикер на стене сутки\n0 из 24 ч · +100 ◎','Профиль: сохрани прогресс через Google\n+100 ◎','Серия: забирай награды 7 дней подряд\n3 из 7 · +100 ◎']);
 // The same thing pressed again: the note goes, and the tooltips are back.
 const last=p.spot('group:streak');happen('pointerdown',{target:last});last.click();assert.equal(p.note(),'');assert.equal(titles(),all);assert.equal(p.box.every('noted').length,0);
 // A press anywhere else, on the note itself too: gone. A press inside the thing noted is left to the thing.
 fighter.click();happen('pointerdown',{target:fighter.find('quest-name')});assert.ok(p.note());happen('pointerdown',{target:note});assert.equal(p.note(),'');
 fighter.click();happen('pointerdown',{target:p.box.find('quests-badges').find('quests-title')});assert.equal(p.note(),'');assert.equal(titles(),all);
 // A press on the button of a row is the button's: no note, and the claim goes out.
 const daily=p.spot('task:daily'),button=daily.find('quest-link');daily.onpointerdown({pointerType:'touch'});daily.onclick({target:button});assert.equal(p.note(),'');
 // Escape takes the note away and goes no further: the dialog under it stays open. Without a note Escape is not touched.
 fighter.click();let key=happen('keydown',{key:'Escape'});assert.deepEqual([p.note(),key.refused,key.stopped],['',true,true]);
 key=happen('keydown',{key:'Escape'});assert.deepEqual([key.refused,key.stopped],[false,false]);
 fighter.click();key=happen('keydown',{key:'Enter'});assert.deepEqual([!!p.note(),key.refused],[true,false]);
 // A dialog told to close (the phone's Back) gives up the note first, and closes the next time.
 let cancel=happen('cancel');assert.deepEqual([p.note(),cancel.refused],['',true]);cancel=happen('cancel');assert.equal(cancel.refused,false);
 // The keyboard: the note shows while the keyboard's place is on the thing, with no key pressed, and goes when it moves on.
 fighter.key();assert.equal(p.note(),'Боец: уничтожь 10 чужих стикеров\n9 из 10 · +50 ◎');p.spot('group:luck').onblur();assert.ok(p.note());fighter.onblur();assert.equal(p.note(),'');
 // A place a mouse's click put there is not the keyboard's: nothing shows.
 document.activeElement=null;fighter.onfocus();assert.equal(p.note(),'');
 // A mouse: a click on a row does nothing at all.
 const mouse={pointerType:'mouse',target:fighter},rest=()=>new Promise(r=>setTimeout(r,190));
 fighter.onpointerdown(mouse);fighter.onclick({target:fighter});assert.equal(p.note(),'');
 // The pointer resting on a thing shows its note after a moment, and leaving takes it away.
 fighter.onpointerover(mouse);assert.equal(p.note(),'');await rest();assert.equal(p.note(),'Боец: уничтожь 10 чужих стикеров\n9 из 10 · +50 ◎');assert.equal(titles(),0);
 fighter.onpointerdown(mouse);happen('pointerdown',{target:fighter});fighter.onclick({target:fighter});assert.ok(p.note(),'a click under the resting pointer changes nothing');
 fighter.onpointerleave(mouse);assert.equal(p.note(),'');assert.equal(titles(),all);
 // A sweep down the list shows nothing: the pointer was on no row long enough. Where it stops, the note comes.
 for(const key of ['collector','paster','fighter']){const el=p.spot(`group:${key}`);el.onpointerover(mouse);el.onpointerleave(mouse);}
 const luck=p.spot('group:luck');luck.onpointerover(mouse);await rest();assert.equal(p.note(),'Удача: получи из кейса эпический стикер\n+50 ◎');assert.equal(p.box.every('noted').length,1);luck.onpointerleave(mouse);
 // The pointer on a button inside a row is on the button: no note comes, however it got there, and one that shows goes.
 const inside=p.spot('task:daily'),its=inside.find('quest-link'),onIt={pointerType:'mouse',target:{closest:sel=>sel==='button,a'?its:null}};
 inside.onpointerover(onIt);await rest();assert.equal(p.note(),'');inside.onpointerover({pointerType:'mouse',target:inside});await rest();assert.ok(p.note());inside.onpointerover(onIt);assert.equal(p.note(),'');inside.onpointerleave(mouse);
 // A row that waits to be taken: a mouse resting on it shows its note and takes nothing; a finger's tap takes at once and shows no note (below).
 const waits=p.spot('group:collector'),sentBefore=p.sent.length;waits.onpointerover({pointerType:'mouse',target:waits});await rest();assert.ok(p.note().startsWith('Коллекционер: собери'));assert.equal(p.sent.length,sentBefore);waits.onpointerleave(mouse);
 // A finger does not hover: its pointer coming and going shows nothing, its tap does.
 fighter.onpointerover({pointerType:'touch'});await rest();assert.equal(p.note(),'');fighter.click();assert.ok(p.note());fighter.onpointerleave({pointerType:'touch'});assert.ok(p.note());fighter.click();assert.equal(p.note(),'');
 // A reading of the account that says what the sheet shows already draws nothing anew: the note being read stays.
 fighter.click();p.pane.update({owner:'me',nick:'Я',balance:0,quests:q()});assert.equal(p.note(),'Боец: уничтожь 10 чужих стикеров\n9 из 10 · +50 ◎');assert.equal(p.spot('group:fighter'),fighter);
 // The sheet drawn anew for a reason (the tenth destroyed sticker): the note is gone, and the row says the new thing when asked.
 p.pane.update({balance:0,quests:view({p:3,f:1,K:10,s:3,sb:3,sd:DAY,sp:2,c:8},{facts})});assert.equal(p.note(),'');assert.equal(titles(),all);assert.equal(p.box.kids.at(-1),note);
 assert.equal(says('group:fighter'),'Боец: уничтожь 10 чужих стикеров\n+50 ◎ · можно забрать');
 // A claim pressed while a note shows: the note goes with the press.
 p.spot('group:fighter').click();assert.equal(p.note(),'');assert.deepEqual(p.sent.at(-1).body,{kind:'achievement',key:'fighter',of:10});p.sent.at(-1).reject(Error('нет'));await settle();
 // The note about the day's end moves with the clock while it shows.
 press('clock');p.clock=NOON+3*3600000;p.pane.tick();assert.equal(p.note(),'Новые задания через 9 ч 0 мин.\nНезабранные награды сгорают.');assert.equal(p.spot('clock').title,'');
 happen('keydown',{key:'Escape'});assert.equal(p.spot('clock').said,'Новые задания через 9 ч 0 мин.\nНезабранные награды сгорают.');
 // The keyboard's place on a row stays on that row through a redraw.
 p.spot('group:luck').focus();p.pane.update({balance:0,quests:view({p:4,f:1,K:10,s:3,sb:3,sd:DAY,sp:2,c:8},{facts})});assert.equal(document.activeElement,p.spot('group:luck'));document.activeElement=null;
});

test('the panel never shows yesterday\'s tasks as today\'s: at the turn of the day it says so and asks for the account once',()=>{
 const p=page(),q=view({p:5});
 p.pane.update({owner:'me',nick:'Я',balance:0,quests:q});p.pane.show();
 assert.equal(p.rows().length,3);const clock=p.box.find('quests-title').kids[1];
 // The countdown moves by itself, and nothing else is drawn anew for it.
 p.clock=q.nextAt-(3*60+20)*60000;p.pane.tick();assert.deepEqual([clock.textContent,clock.said],['ещё 3 ч','Новые задания через 3 ч 20 мин.\nНезабранные награды сгорают.']);
 p.clock=q.nextAt-90000;p.pane.tick();assert.deepEqual([clock.textContent,clock.said],['ещё 2 мин','Новые задания через 2 мин.\nНезабранные награды сгорают.']);assert.equal(p.box.find('quests-title').kids[1],clock);
 p.clock=q.nextAt-1;p.pane.tick();assert.deepEqual([clock.textContent,clock.said],['ещё 1 мин','Новые задания через меньше минуты.\nНезабранные награды сгорают.']);assert.equal(p.refreshed,0);
 p.clock=q.nextAt;p.pane.tick();
 assert.equal(p.rows().length,0);assert.equal(p.text('quests-none'),'Задания сменились. Читаю новые…');assert.equal(p.refreshed,1);
 p.pane.tick();p.pane.show();assert.equal(p.refreshed,1,'Asked once for one turn');
 // The new day's view arrives: its tasks, from nothing.
 p.clock=q.nextAt+1000;p.pane.update({owner:'me',nick:'Я',balance:0,quests:questView({quests:JSON.stringify({v:1,d:DAY,p:5}),quest_stood:0,daily_day:''},p.clock,{got:15,cost:249})});
 assert.equal(p.rows().length,3);assert.ok(p.rows().every(r=>r.right.startsWith('0 / ')));
});

test('the panel: a guest, a server without tasks, another account; and what playing has just finished is told only while the panel is away',()=>{
 const p=page();
 // No account yet, or a server that has no tasks to give: one plain line.
 p.pane.update({guest:true,owner:'visitor',nick:'',balance:0});p.pane.show();
 assert.equal(p.text('quests-none'),'Секунду: проверяем, что ты не робот…');assert.deepEqual(p.shown.at(-1),[null,'visitor']);
 p.pane.update({owner:'me',nick:'Я',balance:500});assert.equal(p.text('quests-none'),'Секунду…');assert.equal(p.pane.view,null);
 p.pane.update({owner:'me',nick:'Я',balance:500,quests:view({p:4})});assert.equal(p.rows().length,3);
 // The panel is on screen: it shows what happened itself, and nothing is said elsewhere.
 p.pane.update({balance:500,quests:view({p:5})});assert.deepEqual(p.finished,[]);assert.equal(p.rows()[0].cls,'done');
 // Away (the dialog is closed): a paste finishes a task, and that is news once.
 p.box.offsetParent=null;
 p.pane.update({balance:500,quests:view({p:5,f:1})});assert.deepEqual(p.finished,['Задание выполнено: «Забери бесплатные стикеры». Нажми сюда, чтобы забрать 10 ◎.']);
 p.pane.update({balance:500,quests:view({p:6,f:1})});p.pane.update({owner:'me',nick:'Я',balance:500,quests:view({p:6,f:1})});assert.equal(p.finished.length,1);
 // A claim made elsewhere, a new day, another account: none of it is a task finished here.
 p.pane.update({balance:510,quests:view({p:6,f:1,c:2})});
 p.pane.update({owner:'me',nick:'Я',balance:510,quests:view({p:9,f:1},{now:NOON+DAY_MS})});
 p.pane.update({owner:'other',nick:'Он',balance:0,quests:view({p:5,f:1},{now:NOON+DAY_MS})});
 assert.equal(p.finished.length,1);assert.deepEqual(p.shown.at(-1)[1],'other');
 // Coins that came while the panel was away do not float up in it later.
 assert.equal(p.head.dataset.gain,undefined);
});

test('the page: a chip by «Забрать стикеры», a dialog of its own that Back closes, and the streak\'s free opening in the case dialog',async()=>{
 const [app,index,css]=await Promise.all(['public/app.js','public/index.html','public/quests.css'].map(f=>readFile(f,'utf8')));
 // The chip stands in the heading of the sticker strip, between its words and the free stickers; hidden until the server says there are tasks.
 assert.ok(index.includes('<h2 id="quickPickTitle">Быстрая наклейка</h2><button class="quests-chip" id="questsChip" type="button" hidden><span class="quests-sheet" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></svg></span><span id="questsChipText"></span></button><button class="charge-button" id="chargeButton" type="button" hidden></button>'));
 // The dialog's head is its title and the way out, nothing else: no word over the title, no balance.
 assert.ok(index.includes('<dialog class="rules-dialog quests-dialog" id="questsDialog"><div class="dialog-head"><h2>Задания</h2><button class="dialog-close" id="questsClose" aria-label="Закрыть">×</button></div><div class="rules-content quests-panel" id="questsPanel"></div></dialog>'));
 // A wide sheet, on a phone the screen's width.
 assert.match(css,/\.quests-dialog\{width:min\(780px,calc\(100% - 20px\)\);/);
 // Both panes lie in one place, so the sheet keeps its size whichever tab is in front; a row is one grid of four things, two lines on a phone.
 {const sheet=css.slice(css.indexOf('/* The dialog:'));assert.match(sheet,/\.quest-panes\{display:grid\}\n\.quest-pane\{grid-area:1\/1;min-width:0\}\n\.quest-pane\.off\{visibility:hidden\}/);
  assert.match(sheet,/\.quest-row\{display:grid;grid-template-columns:minmax\(0,210px\) minmax\(0,1fr\) 84px 136px;/);assert.match(sheet,/@media\(max-width:620px\)\{[^@]*\.quest-row\{grid-template-columns:minmax\(0,1fr\) auto;/);
  // A bar's piece is as full as the script says; what waits is the gold of the guarantee bar, what is taken is green.
  assert.match(sheet,/\.quest-bar i\{[^}]*linear-gradient\(90deg,var\(--c\) calc\(var\(--fill,0\)\*100%\),/);assert.match(sheet,/\.quest-bar \.ready\{--c:#ffc745\}\n\.quest-bar \.got\{--c:#ffc74580\}/);
  // One strong button, in gold: «Забрать», and the way to a free case.
  assert.match(sheet,/\.quests-panel \.quest-free\{justify-self:end;min-width:136px;height:36px;[^}]*background:linear-gradient\(180deg,#ffd768,#f0b429\);color:#1b1300;/);
  // A row that waits is pressed itself: a pointer, and «Забрать …» at its end as a quiet pill, not a button.
  assert.match(sheet,/\.quest-claim\{justify-self:end;box-sizing:border-box;min-width:128px;[^}]*border-radius:999px;background:#ffc7452e;color:#ffd768;/);assert.match(sheet,/\.quests-panel \.press\[tabindex\]\{cursor:pointer;/);
  // Where the sheet has tabs they stand for the dialog's title, which stays for a screen reader.
  assert.match(sheet,/\.quests-dialog:has\(\.quest-tabs\) \.dialog-head h2\{position:absolute;width:1px;height:1px;/);
  assert.ok(!/quest-(badge|grid|about|nick|meter|burn|foot|pips)|quests-wallet|eyebrow/.test(css));}
 assert.ok(index.includes('<link rel="stylesheet" href="/quests.css">'));
 // The header keeps its seven entries: no eighth for this.
 assert.equal(index.slice(index.indexOf('<nav class="nav"'),index.indexOf('</nav>')).match(/class="nav-link/g).length,7);
 assert.match(app,/^import \{QUEST_WORDS,questsPanel,questsStale,streakFree,freeOdds,taskDone,tasksDone,badgeTag\} from '\.\/quests\.js';$/m);
 // Every account answer reaches the panel, in the page's own order of answers; the chip and the labels follow it.
 assert.match(app,/savePane\.update\(d\);avatarPane\.update\(d\);if\(d\.serverNow\)serverOffset=d\.serverNow-Date\.now\(\);questsPane\.update\(d\);/);
 assert.match(app,/shown:q=>\{const had=quests\?\.streak;quests=q;renderChip\(\);if\(had\?\.free!==q\?\.streak\.free\|\|had\?\.cost!==q\?\.streak\.cost\)renderFreeCases\(\);/);
 assert.ok(app.includes("$('#questsChipText').textContent=stale?QUEST_WORDS.chipStale:QUEST_WORDS.chip(done,of);"));assert.ok(app.includes("b.classList.toggle('ready',waiting>0);"));
 // A claim is an action like any other: one request id, one retry, the answer shown in the order of the page.
 assert.ok(app.includes("send:body=>asked(action('quests/claim',body))"));
 // A lost answer: the account is read at once (and again with the wall's next good read, by accountStale).
 assert.ok(app.includes("failed:e=>{toast(e.message);refused(e);if(e instanceof TypeError)refreshState().catch(()=>{});}"));
 // The dialog is opened like every dialog, so the browser's Back closes it; it never opens over a running reel.
 assert.ok(app.includes("function openQuests(){if(spinState==='spinning')return;questNews=[];for(const d of document.querySelectorAll('dialog[open]'))if(d.id!=='questsDialog')d.close();showDialog($('#questsDialog'));questsPane.show();}"));
 assert.match(app,/const reopen=\{[^}]*questsDialog:openQuests,[^}]*\};/);assert.match(app,/for\(const id of \[[^\]]*'questsDialog'[^\]]*\]\)closeOnBackdrop\(/);
 // A task finished by playing waits for the action's own toast to go; then one toast speaks of every task finished
 // meanwhile that still waits, and leads to the dialog.
 assert.ok(app.includes("if($('#toast').classList.contains('show')){questNewsTimer=setTimeout(say,400);return;}const waiting=questNews.filter(old=>quests?.tasks.some(t=>t.key===old.key&&taskDone(t)&&!t.claimed));questNews=[];if(waiting.length)toast(QUEST_WORDS.finished(waiting,QUEST_WORDS),openQuests);"));
 {const said=[],toastEl={classList:{contains:()=>showing}},timers=[];let showing=true,quests={tasks:[{key:'paste',n:5,of:5,coins:10,claimed:false},{key:'destroy',n:2,of:2,coins:10,claimed:false},{key:'win',n:1,of:1,coins:10,claimed:true}]};
  const context={$:()=>toastEl,QUEST_WORDS,taskDone,toast:(text,action)=>said.push([nb(text),action]),openQuests(){},setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout:n=>{timers[n-1]=null;},get quests(){return quests;}};
  const {runInNewContext}=await import('node:vm'),from=app.indexOf('let questNews=[]'),to=app.indexOf('function renderChip()');assert.ok(from>0&&to>from);
  runInNewContext(app.slice(from,to)+';this.said=questSaid;',context);
  const turn=()=>{const due=timers.map((fn,i)=>[fn,i]).filter(([fn])=>fn);for(const [fn,i] of due){timers[i]=null;fn();}};
  // Two pastes, each finishing a task, while the first one's own toast is still up: nothing is said over it.
  context.said([quests.tasks[0]]);turn();context.said([quests.tasks[1]]);turn();turn();assert.deepEqual(said,[]);
  // That toast has gone: one toast for both, and it opens the dialog.
  showing=false;turn();assert.deepEqual(said.map(s=>s[0]),['Выполнено заданий: 2. Нажми сюда, чтобы забрать 20 ◎.']);assert.equal(said[0][1],context.openQuests);
  turn();assert.equal(said.length,1);
  // A task taken before its turn to be said is not said: the dialog was opened another way.
  context.said([quests.tasks[2]]);turn();assert.equal(said.length,1);
  context.said([quests.tasks[0]]);turn();assert.equal(said.at(-1)[0],'Задание выполнено: «Наклей 5 стикеров». Нажми сюда, чтобы забрать 10 ◎.');}
 // The turn of the day is asked of the server when the page's view is over, never before, and once: the timer set
 // for the turn, the slow tick and the open dialog all come to the same door; the slow tick tries again if the read was lost.
 assert.ok(app.includes("function questsTurned(){if(!quests||!questsStale(quests,now())||questsAsked===quests.nextAt&&performance.now()-questsAskedAt<25000)return;questsAsked=quests.nextAt;questsAskedAt=performance.now();refreshState().catch(()=>{});}"));
 assert.ok(app.includes("function questsTick(){if(document.hidden)return;renderChip();questsPane.tick();questsTurned();}"));assert.ok(app.includes("refresh:()=>questsTurned(),"));assert.ok(app.includes("setInterval(questsTick,30000);"));
 {let clock=1000,reads=0,stale=false;const context={performance:{now:()=>clock},now:()=>0,questsStale:()=>stale,refreshState:async()=>{reads++;},quests:{nextAt:777}};
  const {runInNewContext}=await import('node:vm');runInNewContext('let questsAsked=0,questsAskedAt=0;'+app.slice(app.indexOf('function questsTurned()'),app.indexOf('function questsTick()'))+';this.turned=questsTurned;',context);
  context.turned();assert.equal(reads,0,'The day is not over');
  stale=true;context.turned();context.turned();clock+=5000;context.turned();assert.equal(reads,1,'One read for one turn');
  clock+=30000;context.turned();assert.equal(reads,2,'The read was lost: the slow tick asks again');
  context.quests={nextAt:888};context.turned();assert.equal(reads,3,'Another turn is another read');context.quests=null;context.turned();assert.equal(reads,3);}
 // The case dialog: free by the case of the day first, then by the streak's opening; «Открыть ещё» is always paid.
 assert.ok(app.includes("const freeWay=c=>freeNow(c)?'daily':streakFree(quests,c)?'streak':'',freeOddsOf=c=>{const way=freeWay(c);return way==='daily'?dailyOdds:way?freeOdds(c):null;};"));
 assert.ok(app.includes("try{const free=again?'':freeWay(currentCase),track=$('#reelTrack');"));
 assert.ok(app.includes("b.title=free==='streak'?STREAK_CASE:free?'Бесплатный кейс дня':short?shortHint(c):'';"));
 assert.ok(app.includes("added=d.streak?'Бесплатный стикер за серию добавлен в твой инвентарь.':d.free?"));
 // The label on a case the streak opens free carries the case: the page's one listener of presses opens it.
 assert.ok(app.includes("b.className='daily-entry streak-entry ready';b.dataset.case=c.id;"));assert.match(css,/\.case-card \.streak-entry\{justify-self:end\}/);
 // The mark by the nick in the lists of leaders.
 assert.equal(app.match(/\$\{badgeTag\(l\.badge\)\}/g).length,2);
 // Where the chip is at every width: in the strip's heading, the heading's words giving way on a narrow phone.
 assert.match(css,/@media\(max-width:480px\)\{[^@]*\.favorites-panel \.panel-heading:has\(\.quests-chip:not\(\[hidden\]\)\) h2\{position:absolute;width:1px;height:1px;/);
 assert.match(css,/@media \(min-width:560px\) and \(max-height:520px\)\{[^@]*#view-wall \.favorites-panel \.panel-heading \.quests-chip\{/);
 // The chip's mark is a sheet with lines of text; what waits to be taken is a gold dot on the sheet's corner.
 assert.match(css,/\.quests-sheet svg\{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1\.8;stroke-linecap:round;stroke-linejoin:round\}/);
 assert.match(css,/\.quests-chip\.ready \.quests-sheet::after\{content:"";position:absolute;right:-3px;top:-3px;width:7px;height:7px;border-radius:50%;background:#ffb84d;/);
 assert.ok(!css.includes('.quests-chip.ready::after'));
});
