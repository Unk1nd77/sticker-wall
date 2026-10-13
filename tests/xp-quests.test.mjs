import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {RARITIES,BAR_WORDS,guaranteeBar,barFill} from '../public/rules.js';
import {TASKS,ACHIEVEMENTS,STREAK,TASK_COINS,BONUS_COINS,TASKS_A_DAY,DAY_MS,questView,tasksOf} from '../worker/quests.js';
import {funnelDay} from '../worker/funnel.js';

// Tasks of the day, the streak of days and achievements in the XP client, without a browser: the window «Задания»
// (the shared panel of public/quests.js with this client's words and this client's wiring, cut out of public/xp.js and
// run on a stand-in page), the ways into it, the streak's free case in the wizard and in the list of cases, the rules.
// The views are made by the server's own code, so every number shown is held to what the server sends. What a real
// browser shows is checked by hand.
const [xp,html,css,index,app]=await Promise.all(['public/xp.js','public/xp.html','public/xp.css','public/index.html','public/app.js'].map(f=>readFile(f,'utf8')));
const between=(from,to)=>{const a=xp.indexOf(from),b=xp.indexOf(to,a+from.length);assert.ok(a>=0&&b>a,'not found in xp.js: '+from+' … '+to);return xp.slice(a,b);};
class El{
 constructor(tag){this.tag=tag;this.kids=[];this.className='';this.text='';this.html='';this.attrs={};this.dataset={};this.isConnected=true;this.offsetParent={};this.disabled=false;this.hidden=false;this.title='';this.offsetWidth=0;this.offsetHeight=0;
  const self=this;this.style={setProperty(k,v){this[k]=v;}};
  this.classList={add(c){if(!self.is(c))self.className=(self.className+' '+c).trim();},remove(c){self.className=self.className.split(' ').filter(x=>x&&x!==c).join(' ');},toggle(c,on){on?this.add(c):this.remove(c);},contains:c=>self.is(c)};}
 is(c){return this.className.split(' ').includes(c);}
 set textContent(v){this.kids=[];this.html='';this.text=String(v);}
 get textContent(){return this.text+this.kids.map(k=>k.textContent).join('')+this.html.replace(/<[^>]*>/g,'');}
 append(...list){for(const k of list)if(typeof k!=='string'){k.parentElement=this;this.kids.push(k);}}
 get children(){return this.kids;}
 insertAdjacentHTML(where,text){assert.equal(where,'beforeend');this.html+=text;}
 setAttribute(name,value){this.attrs[name]=String(value);}
 contains(el){for(;el;el=el.parentElement)if(el===this)return true;return false;}
 focus(){document.activeElement=this;}
 // A press here is a finger's tap: the thing hears the finger go down, then the click.
 click(){if(this.disabled)return;this.onpointerdown?.({pointerType:'touch',target:this});return this.onclick?.({target:this});}
 // The keyboard's place, put there by the keyboard.
 matches(sel){assert.equal(sel,':focus-visible');return document.activeElement===this;}
 key(){document.activeElement=this;this.onfocus?.();}
 // What the thing's note says: the keyboard comes to it, the note is read, the keyboard goes (a thing whose note shows is only read).
 get said(){let box=this;while(box&&!box.kids.some(k=>k.is('quest-note')))box=box.parentElement;const note=box.kids.find(k=>k.is('quest-note')),open=this.is('noted'),at=document.activeElement;if(!open)this.key();const text=note.textContent;if(!open){this.onblur();document.activeElement=at;}return text;}
 closest(tag){for(let el=this;el;el=el.parentElement)if(el.tag===tag)return el;return null;}
 getBoundingClientRect(){return {left:0,top:0,right:0,bottom:0,width:0,height:0};}
 all(match,found=[]){for(const k of this.kids){if(match(k))found.push(k);k.all(match,found);}return found;}
 find(cls){return this.all(k=>k.is(cls))[0]||null;}
 every(cls){return this.all(k=>k.is(cls));}
}
// The page's own listeners (the panel listens for a press anywhere and for Escape): `happen` is the page being told.
globalThis.document={createElement:tag=>new El(tag),createElementNS:(ns,tag)=>new El(tag),activeElement:null,heard:{},addEventListener(type,fn,capture){assert.equal(capture,true);(this.heard[type]??=[]).push(fn);}};
const happen=(type,e={})=>{const event={stopped:false,refused:false,preventDefault(){this.refused=true;},stopPropagation(){this.stopped=true;},...e};for(const fn of document.heard[type]||[])fn(event);return event;};
const shared=await import('../public/quests.js'),{QUEST_WORDS,questsPanel,freeOdds,streakFree,badgeTag}=shared;
const settle=()=>new Promise(r=>setTimeout(r,5));
// A thing that is pressed to take its reward: what its name says it takes, and whether it answers a press now.
const asks=el=>el.attrs['aria-label'].replace(/[\u00a0\u202f]/g,' ').split('. ').at(el.is('streak-mark')?0:-1),off=el=>el.attrs['aria-disabled']==='true';
const nb=text=>String(text).replace(/[  ]/g,' '),num=n=>Number(n||0).toLocaleString('ru-RU'),esc=s=>String(s??'');
const plural=(n,one,few,many)=>{const a=n%10,b=n%100;return a===1&&b!==11?one:a>=2&&a<=4&&(b<10||b>=20)?few:many;};
// NOON is a day whose tasks are «наклей», «бесплатные», «кейс дня».
const NOON=(()=>{for(let t=Date.UTC(2027,2,1,12);;t+=DAY_MS)if(['paste','free','daily'].every(k=>tasksOf(funnelDay(t)).includes(k)))return t;})(),DAY=funnelDay(NOON);
const view=(record={},{row={},facts={},now=NOON}={})=>questView({quests:JSON.stringify({v:1,d:DAY,p:0,k:0,w:0,f:0,c:0,...record}),quest_stood:0,daily_day:'',avatar_made:0,...row},now,{got:15,signIn:true,saved:false,cost:249,...facts});
const UNSURE='Связь пропала, и неизвестно, выполнилось ли действие. Проверь монеты и стикеры, прежде чем повторять.';
// What this client words its own way, as xp.js has it.
const says=(()=>{const context={QUEST_WORDS,num};runInNewContext(between('const QUEST_SAYS=','const QW=')+';this.says=QUEST_SAYS;',context);return context.says;})(),words={...QUEST_WORDS,...says};
// Nothing this client shows may say these: the free stickers are not «заряд», protection is «защита», strength is
// «сила», and a press is «щёлкни».
const BANNED=/заряд|[^а-яё]щит|\bHP\b|нажми|нажать/i;

// The desktop on stand-ins: the part of xp.js that wires the window, run with the real panel. Requests wait until the
// test answers them; timers run when the test turns them.
function desktop({now=NOON}={}){
 const els={},$=id=>els[id]??=new El('div'),timers=[];
 const o={els,$,clock:now,sent:[],balloons:[],fed:[],failed:[],opened:[],closed:[],reads:0,rules:0,front:null};
 $('#balanceButton').append($('#balanceValue'));$('#balloon').hidden=true;$('#w-quests').append($('#questsPanel'));
 const context={$,num,esc,QUEST_WORDS,...shared,Math,Promise,queueMicrotask,document:{hidden:false},performance:{now:()=>o.clock},wins:new Map([['quests',$('#w-quests')]]),onOpen:{},
  setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length;},clearTimeout:n=>{if(timers[n-1])timers[n-1].fn=null;},setInterval:(fn,ms)=>{o.every=[fn,ms];},
  now:()=>o.clock,action:(path,body)=>new Promise((resolve,reject)=>o.sent.push({path,body,resolve,reject})),acceptAccount:d=>{o.pane.update(d);},
  balloon:(title,text,press)=>{o.balloons.push([title,nb(text),press]);},say:(who,text)=>{o.fed.push([who,nb(text)]);},fail:(title,text)=>{o.failed.push([title,text]);},
  refreshState:async()=>{o.reads++;},renderRules:()=>{o.rules++;},openWin:id=>{o.opened.push(id);},closeWin:id=>{o.closed.push(id);},keepInside(){},placeBalloon(){}};
 runInNewContext(`let quests=null,active=null;const UNSURE=${JSON.stringify(UNSURE)};`+between('const failTitle=','async function action(')+between('const QUEST_SAYS=','// The window that says something did not work')
  +';this.pane=questsPane;this.look=()=>({quests,news:questNews.length});this.front=id=>{active=id;};this.toFreeCase=toFreeCase;this.tick=questsTick;',context);
 o.pane=context.pane;o.context=context;o.box=$('#questsPanel');
 // Timers set so far, in the order they were set; one that sets another leaves it for the next turn.
 o.turn=()=>{for(const t of timers.splice(0)){t.fn?.();}};
 o.account=(q,more={})=>o.pane.update({owner:'me',nick:'Бобр_8420',balance:500,quests:q,...more});
 o.mark=()=>({hidden:$('#questsButton').hidden,ready:$('#questsButton').is('ready'),count:$('#questsCount').textContent,title:$('#questsButton').title,label:$('#questsButton').attrs['aria-label'],item:$('#questsItemText').textContent,itemCount:$('#questsItemCount').textContent,itemHidden:$('#questsItem').hidden,iconHidden:$('#questsIcon').hidden});
 o.open=()=>{context.front('quests');context.onOpen.quests();};
 // A row is its words and ONE thing at its right end: `right` is that thing's words («✓» for the tick).
 // A row whose reward waits is itself pressed. `button` is then the place at its end that says «Забрать»: here a press
 // on it is a press on the row, and it is off when the row is.
 const pressed=r=>{if(!r.is('press'))return null;const b=r.find('quest-claim');b.onclick=()=>r.onclick({target:r});b.disabled=r.attrs['aria-disabled']==='true';return b;};
 const row=r=>{const last=r.kids.at(-1);return {el:r,key:r.dataset.key||r.dataset.group,name:r.find('quest-name').textContent,right:last.is('quest-got')?'✓':last.is('quest-pay')?nb(r.find('quest-count').textContent):nb(last.textContent),count:nb(r.find('quest-count').textContent),pay:last.is('quest-pay')?nb(last.textContent):'',fill:r.find('quest-bar').kids.map(k=>+(+k.style['--fill']).toFixed(2)),parts:r.kids.map(k=>k.className),button:pressed(r)||r.all(k=>k.tag==='button')[0]||null,got:!!r.find('quest-got'),hint:nb(r.said),pips:r.find('quest-bar').kids.map(k=>k.className||'-').join(' ')};};
 o.rows=()=>o.box.every('quest-task').map(row);o.bonus=()=>row(o.box.find('quest-bonus'));o.groups=()=>o.box.every('quest-group').map(row);
 // Every piece of text in the window, in order: what a player reads.
 o.sheet=()=>o.box.all(k=>k.text).map(k=>nb(k.text));
 // The note: what it says now (nothing: there is none), and a press on a thing by its name, as the page hears it.
 o.note=()=>nb(o.box.find('quest-note').textContent);o.spot=name=>o.box.all(k=>k.dataset.spot===name)[0]||null;o.press=name=>{const el=o.spot(name);happen('pointerdown',{target:el});if(el.is('press'))el.key();else el.click();return o.note();};
 // Everything the window says: what is written, and what a hover or a screen reader is told.
 o.said=()=>nb([o.box.textContent,...o.box.all(()=>true).flatMap(k=>[k.title,k.attrs['aria-label']||''])].join(' | '));
 return o;
}

test('xp: the words of the window are this client\'s own and say the server\'s numbers, the same ones the main client says',()=>{
 // Each word this client has of its own, with every argument the server can give it: the same numbers in the same
 // order as the main client's word, and none of the words this client does not use.
 const numbers=text=>(nb(text).replace(/(\d) (?=\d)/g,'$1').match(/\d+/g)||[]).join();
 const same=(xp,main,what)=>{assert.equal(numbers(xp),numbers(main),`${what}: «${xp}» / «${main}»`);assert.ok(!BANNED.test(xp),xp);};
 for(const coins of [5,10,25,100,1000]){same(says.claim(coins),QUEST_WORDS.claim(coins),'claim');same(says.pay(coins),QUEST_WORDS.pay(coins),'pay');for(const cases of [0,1])same(says.streakClaim(coins,cases),QUEST_WORDS.streakClaim(coins,cases),'streakClaim');
  same(says.paidStreak({coins,cases:1},249),QUEST_WORDS.paidStreak({coins,cases:1},249),'paidStreak');same(says.paidStreak({coins,cases:0},249),QUEST_WORDS.paidStreak({coins,cases:0},249),'paidStreak');}
 same(says.streakClaim(0,1),QUEST_WORDS.streakClaim(0,1),'streakClaim');same(says.paidStreak({coins:0,cases:1},1249),QUEST_WORDS.paidStreak({coins:0,cases:1},1249),'paidStreak');
 for(const [i,coins] of STREAK.entries())if(coins)same(says.mark(i+1,coins),QUEST_WORDS.mark(i+1,coins),'mark');else same(says.markCase(i+1,249),QUEST_WORDS.markCase(i+1,249),'markCase');
 same(says.freeHint(249),QUEST_WORDS.freeHint(249),'freeHint');
 const done=Object.entries(TASKS).map(([key,of])=>({key,of,coins:TASK_COINS}));
 for(const list of [[done[0]],[done[1]],done.slice(0,2),done.slice(0,3)])same(says.finished(list,words),QUEST_WORDS.finished(list,QUEST_WORDS),'finished');
 assert.equal(says.chip(2,3),'Задания: 2 из 3');
 // As this client writes money: «+10 ◎» for coins that come, «◎ 249» for a price.
 assert.deepEqual([says.claim(10),says.pay(10),says.streakClaim(15,0),says.streakClaim(0,1),says.streakClaim(100,1)].map(nb),['Забрать +10 ◎','+10 ◎','Забрать +15 ◎','Забрать кейс','Забрать +100 ◎ и кейс']);
 assert.deepEqual([says.mark(3,15),says.markCase(7,249),says.freeHint(249)].map(nb),['День 3: +15 ◎','День 7: бесплатный кейс за ◎ 249 на выбор','Бесплатный кейс за серию: любой кейс за ◎ 249. Щёлкни, чтобы выбрать.']);
 assert.deepEqual([says.paidStreak({coins:15,cases:0},249),says.paidStreak({coins:0,cases:1},249),says.paidStreak({coins:100,cases:1},249)].map(nb),['+15 ◎ за серию.','Бесплатный кейс за ◎ 249 твой. Щёлкни здесь, чтобы выбрать.','+100 ◎ за серию. Бесплатный кейс за ◎ 249 твой. Щёлкни здесь, чтобы выбрать.']);
 assert.equal(nb(says.finished([{key:'paste',of:5,coins:10}],words)),'«Наклей 5 стикеров». Щёлкни здесь, чтобы забрать +10 ◎.');assert.equal(says.finishedTitle([1]),'Задание выполнено');
 assert.equal(nb(says.finished([{key:'destroy',of:2,coins:10},{key:'win',of:1,coins:10}],words)),'Выполнено заданий: 2. Щёлкни здесь, чтобы забрать +20 ◎.');assert.equal(says.finishedTitle([1,2]),'Задания выполнены');
 // The three hints that would name the main client's things name this desktop's.
 const ownPaste='Считается и стикер, сгоревший в бою. Наклейка, которую остановила защита, не считается.',ownWin='Чужой стикер должен остаться без силы. Твой при этом может сгореть.';
 assert.deepEqual({...says.hint},{...QUEST_WORDS.hint,paste:ownPaste,paste10:ownPaste,win:ownWin,win3:ownWin,free:'Батарейка внизу справа, рядом с монетами: щёлкни по ней.'});
 // Every word the window can show, of its own or shared, with every task and every step of every achievement.
 const all=[];
 for(const [key,of] of Object.entries(TASKS))all.push(words.task[key](of),words.hint[key]);
 for(const [key,steps] of Object.entries(ACHIEVEMENTS)){for(const [of,coins] of steps)for(const state of [0,1,2])all.push(shared.badgeLine(words,{key,n:3},[of,coins,state]),words.next[key]?.(of)??words.count(3,of));all.push(shared.groupRow(words,{key,n:3,steps:steps.map(step=>[...step,2])}).line);}
 for(const key of Object.keys(words))if(typeof words[key]==='string')all.push(words[key]);
 all.push(words.left('2 ч'),words.turn('2 ч 5 мин'),words.prize(words.pay(10)),words.coins(20),words.streak(0),words.streak(7),words.free(1),words.free(2),words.taken(3,19),words.chipSays(2,3,1),words.paidTask({coins:30,bonus:20,streak:3}),words.paidBadge({coins:50}),words.signIn,words.signInHint,words.signInWhy,words.prizeGot,words.all,words.allHint(words.pay(20)),words.allWhen);
 for(const text of all){assert.equal(typeof text,'string');assert.ok(!BANNED.test(text),text);}
 // The shared words do say «щит» and HP, in the two hints this client replaces: the reason it has its own.
 assert.ok(BANNED.test(QUEST_WORDS.hint.paste)&&BANNED.test(QUEST_WORDS.hint.win));
});

test('xp: the window shows today\'s tasks, the streak and the achievements as plain rows with the numbers the server sent; «Забрать» pays once, in the tray, a balloon and the feed',async()=>{
 const d=desktop(),q=view({p:3,f:1,P:12,l:1},{facts:{got:62}});
 d.account(q);d.open();
 // A row a task, its words and one thing: how far it is with the view's numbers, «Забрать» with what it pays, or the way to sign in.
 assert.deepEqual(d.rows().map(r=>[r.key,r.name,r.right]),q.tasks.map(t=>[t.key,QUEST_WORDS.task[t.key](t.of),t.key==='daily'?'войти':t.n>=t.of?`Забрать +${t.coins} ◎`:`${t.n} / ${t.of}`]));
 assert.deepEqual(d.rows().map(r=>r.parts),[['quest-name','quest-bar','quest-count','quest-pay'],['quest-name','quest-bar','quest-count','quest-claim'],['quest-name','quest-bar','quest-count','quest-link']]);
 // What counts for a task and what it pays is the row's tooltip, in this desktop's words.
 assert.deepEqual(d.rows().map(r=>r.hint),['Считается и стикер, сгоревший в бою. Наклейка, которую остановила защита, не считается.\nНаграда: +10 ◎.','Батарейка внизу справа, рядом с монетами: щёлкни по ней.\nНаграда: +10 ◎.','Бесплатный кейс дня — раз в сутки. Нужен сохранённый прогресс: войди через Google.\nНаграда: +10 ◎.']);
 assert.equal(d.rows()[2].button.title,'Кейс дня — для сохранённого прогресса. Щёлкни, чтобы войти через Google.');
 assert.deepEqual([d.bonus().name,d.bonus().right,d.bonus().pay],['Все три','0 / 3',`+${q.bonus.coins} ◎`]);
 // The streak: its words and seven marks, each with the day's prize as its tooltip.
 const marks=d.box.find('quests-streak').find('streak-marks').kids;
 assert.deepEqual(marks.map(m=>nb(m.said)),q.streak.ladder.map((coins,i)=>coins?`День ${i+1}: +${coins} ◎`:`День ${i+1}: бесплатный кейс за ◎ ${q.streak.cost} на выбор`));
 // The achievements: a row a group, a pip a step. A group with a step that waits has «Забрать» with that step's coins.
 const groups=d.groups();
 assert.deepEqual(groups.map(g=>g.key),q.achievements.map(g=>g.key));assert.equal(groups.length,7);assert.equal(groups.reduce((n,g)=>n+g.pips.split(' ').length,0),19);
 for(const [i,g] of q.achievements.entries()){const {step,line}=shared.groupRow(words,g);assert.equal(groups[i].hint,nb(line));assert.equal(nb(groups[i].el.attrs['aria-label']),step?.[2]===1?`${groups[i].name}. Забрать +${num(step[1])} ◎`:nb(line));if(step?.[2]===1)assert.equal(groups[i].right,`Забрать +${num(step[1])} ◎`);}
 assert.deepEqual(groups.map(g=>[g.name,g.pips,g.right]),[['Коллекционер','ready ready - -','Забрать +50 ◎'],['Наклейщик','ready - -','Забрать +50 ◎'],['Боец','- - -','0 / 10'],['Удача','ready - -','Забрать +50 ◎'],['Долгожитель','- -','сутки'],['Профиль','- -','вход'],['Серия','- -','0 / 7']]);
 // Everything the window says, top to bottom: no note about what is lost, no nick, no line of hints.
 assert.deepEqual(d.sheet(),['Задания','1','Достижения','3','Сегодня','ещё 12 ч','Наклей 5 стикеров','3 / 5','+10 ◎','Забери бесплатные стикеры','1 / 1','Забрать +10 ◎','Открой кейс дня','0 / 1','войти','Все три','0 / 3','+20 ◎','Серия','5 ◎','10 ◎','15 ◎','20 ◎','25 ◎','25 ◎',
  'Получено','0 из 19','Коллекционер','10 / 10','Забрать +50 ◎','Наклейщик','10 / 10','Забрать +50 ◎','Боец','0 / 10','+50 ◎','Удача','Epic','Забрать +50 ◎','Долгожитель','сутки','+100 ◎','Профиль','вход','+100 ◎','Серия','0 / 7','+100 ◎']);
 assert.ok(!BANNED.test(d.said()),d.said());
 // The mark in the tray and the line in the Start menu say the same day.
 assert.deepEqual(d.mark(),{hidden:false,ready:true,count:String(q.waiting),title:`Задания дня: выполнено 1 из 3. Можно забрать: ${q.waiting}.`,label:`Задания дня: выполнено 1 из 3. Можно забрать: ${q.waiting}.`,item:'Задания: 1 из 3',itemCount:String(q.waiting),itemHidden:false,iconHidden:false});
 // The case of the day of a guest of a server with sign-in: the way to save the progress, in this desktop's window.
 d.rows()[2].button.click();assert.deepEqual([d.closed,d.opened],[['quests'],['save']]);assert.deepEqual(d.sent,[]);
 // A press: one request to the server's address for claims, with what is claimed and nothing else.
 d.rows()[1].button.click();d.rows()[1].button.click();
 assert.deepEqual(d.sent.map(s=>[s.path,s.body]),[['quests/claim',{kind:'task',key:'free'}]]);
 const paid={kind:'quest',claim:'task',key:'free',bonus:0,cases:0,streak:1,coins:10,balance:510,quests:view({p:3,f:1,c:8,s:1,sd:DAY,sp:0,e:10,P:12,l:1},{facts:{got:62}})};
 d.sent[0].resolve(paid);await settle();
 // The answer is an account answer, taken the way every answer is; then the claim is told: a balloon and a line of the feed.
 assert.deepEqual(d.balloons.map(b=>b.slice(0,2)),[['Награда получена','+10 ◎ за задание. Серия: 1 день.']]);assert.equal(d.balloons[0][2],undefined);
 assert.deepEqual(d.fed,[['Ты','получил <b>+10 ◎</b> за задание']]);
 // The coins are seen arriving where the coins always are: the number in the tray, and what came.
 assert.equal(nb(d.$('#balanceValue').textContent),'510');assert.equal(d.$('#balanceButton').dataset.gain,'+10');assert.ok(d.$('#balanceButton').is('gain'));
 assert.equal(d.rows()[1].got,true);
 // The streak has its prize now.
 const streak=()=>d.box.find('quests-streak');const due=()=>streak().find('press');assert.equal(asks(due()),'Забрать +5 ◎');assert.equal(streak().find('quest-acts'),null);
 due().click();assert.deepEqual(d.sent[1].body,{kind:'streak'});
 d.sent[1].resolve({kind:'quest',claim:'streak',days:1,cases:0,coins:5,balance:515,quests:view({p:3,f:1,c:8,s:1,sd:DAY,sp:1,e:15,P:12,l:1},{facts:{got:62}})});await settle();
 assert.deepEqual(d.balloons.at(-1).slice(0,2),['Награда получена','+5 ◎ за серию.']);assert.deepEqual(d.fed.at(-1),['Ты','получил <b>+5 ◎</b> за серию дней']);assert.equal(d.$('#balanceButton').dataset.gain,'+5');
 // An achievement that waits is taken by the button of its group's row.
 d.groups()[0].button.click();assert.deepEqual(d.sent[2].body,{kind:'achievement',key:'collector',of:10});
 d.sent[2].resolve({kind:'quest',claim:'achievement',key:'collector',of:10,cases:0,coins:50,balance:565,quests:view({p:3,f:1,c:8,s:1,sd:DAY,sp:1,e:65,P:12,l:1,a:{collector:1}},{facts:{got:62}})});await settle();
 assert.deepEqual(d.balloons.at(-1).slice(0,2),['Награда получена','+50 ◎ за достижение.']);assert.deepEqual(d.fed.at(-1),['Ты','получил <b>+50 ◎</b> за достижение «Коллекционер»']);
 // The row moves on to its next step; the window shows no nick and no mark with a number (the leaders do).
 assert.deepEqual([d.groups()[0].pips,d.groups()[0].right],['got ready - -','Забрать +100 ◎']);assert.equal(d.box.find('quests-badges').find('quests-title').kids[1].textContent,'1 из 19');
 assert.ok(!d.box.textContent.includes('Бобр_8420'));assert.ok(!d.box.textContent.includes('✦'));assert.equal(nb(d.$('#balanceValue').textContent),'565');
 assert.ok(!BANNED.test(d.said()+d.balloons.join()+d.fed.join()));
});

test('xp: a press on a row, a check box of the streak or a heading says what its tooltip says, in a yellow note by it, in this desktop\'s words',async()=>{
 const d=desktop(),facts={got:62},q=k=>view({p:3,f:1,K:k,s:3,sb:3,sd:DAY,sp:2,c:8},{facts});
 d.account(q(9));d.open();assert.equal(d.note(),'');
 assert.equal(d.press('group:fighter'),'Боец: уничтожь 10 чужих стикеров\n9 из 10 · +50 ◎');assert.ok(d.spot('group:fighter').is('noted'));
 assert.equal(d.press('task:paste'),'Считается и стикер, сгоревший в бою. Наклейка, которую остановила защита, не считается.\nНаграда: +10 ◎.');
 assert.equal(d.press('task:free'),'Батарейка внизу справа, рядом с монетами: щёлкни по ней.\nНаграда получена.');
 assert.equal(d.press('task:daily'),'Бесплатный кейс дня — раз в сутки. Нужен сохранённый прогресс: войди через Google.\nНаграда: +10 ◎.');
 assert.equal(d.press('bonus'),'За все три задания дня — +20 ◎ сверху.\nПриходит вместе с наградой за третье.');
 assert.deepEqual([2,3,4,7].map(day=>d.press(`mark:${day}`)),['День 2: +10 ◎ · получено','День 3: +15 ◎ · можно забрать','День 4: +20 ◎','День 7: бесплатный кейс за ◎ 249 на выбор']);
 assert.equal(d.press('clock'),'Новые задания через 12 ч 0 мин.\nНезабранные награды сгорают.');
 assert.equal(d.press('group:veteran'),'Долгожитель: продержи стикер на стене сутки\n0 из 24 ч · +100 ◎');
 // Whatever is pressed, the note says none of the words this desktop does not use, and while it shows nothing has a tooltip.
 const names=d.box.all(k=>k.dataset.spot&&!k.is('quest-tab')).map(k=>k.dataset.spot);assert.equal(names.length,20);
 for(const name of names){const said=d.press(name);assert.ok(said.length>8,name);assert.ok(!BANNED.test(said),said);assert.equal(d.box.all(k=>k.title).length,0);}
 // Escape takes the note away and goes no further: this desktop's own Escape, which lets go of the sticker in hand, does not hear it.
 let key=happen('keydown',{key:'Escape'});assert.deepEqual([d.note(),key.stopped,key.refused],['',true,true]);assert.equal(d.box.all(k=>k.title).length,1);
 key=happen('keydown',{key:'Escape'});assert.equal(key.stopped,false);
 // A mouse: a click does nothing; the pointer resting on the row shows the note, and leaving takes it away.
 const row=d.spot('group:veteran'),mouse={pointerType:'mouse',target:row};row.onpointerdown(mouse);row.onclick({target:row});assert.equal(d.note(),'');
 row.onpointerover(mouse);await new Promise(r=>setTimeout(r,190));assert.equal(d.note(),'Долгожитель: продержи стикер на стене сутки\n0 из 24 ч · +100 ◎');row.onpointerleave(mouse);assert.equal(d.note(),'');
 // The wall is beside the window: a paste that changes the sheet takes the note away; an answer that changes nothing of it leaves it.
 d.press('group:fighter');d.account(q(9));assert.ok(d.note());d.account(q(10));assert.equal(d.note(),'');
 assert.equal(d.press('group:fighter'),'Боец: уничтожь 10 чужих стикеров\n+50 ◎ · можно забрать');
 // The note is this desktop's yellow one, laid out inside the window's sheet; the way to a free case is an ordinary button.
 assert.match(css,/\.quests-panel\{position:relative;/);assert.match(css,/\.quest-note\{position:absolute;[^}]*border:1px solid #000;border-radius:3px;background:#ffffe1;/);assert.match(css,/\.quest-note:empty\{padding:0;border:0;box-shadow:none\}/);
 assert.match(css,/\.quests-panel \.quest-free\{flex:none;min-height:23px;padding:3px 12px;border:1px solid #003c74;border-radius:3px;background:linear-gradient\(#fff,#ecebe5 86%,#d8d0c4\);color:#000;/);
});

test('xp: the third task brings the bonus; the seventh day gives a case, and the balloon and the button lead to the list of cases',async()=>{
 const d=desktop(),all={row:{daily_day:DAY},facts:{saved:true}};
 d.account(view({p:5,f:1,c:2|8,s:7,sd:DAY,sp:6},all));d.open();
 d.rows()[2].button.click();
 d.sent[0].resolve({kind:'quest',claim:'task',key:'daily',bonus:20,cases:0,coins:30,balance:530,quests:view({p:5,f:1,c:2|4|8|32,s:7,sd:DAY,sp:6},all)});await settle();
 assert.deepEqual(d.balloons.at(-1).slice(0,2),['Награда получена','+10 ◎ за задание и +20 ◎ за все три.']);assert.deepEqual(d.fed.at(-1),['Ты','получил <b>+30 ◎</b> за задание и за все три']);assert.equal(d.$('#balanceButton').dataset.gain,'+30');
 const streak=()=>d.box.find('quests-streak');
 assert.equal(asks(streak().find('press')),'Забрать кейс');streak().find('press').click();
 d.sent[1].resolve({kind:'quest',claim:'streak',days:7,cases:1,coins:0,balance:530,quests:view({p:5,f:1,c:2|4|8|32,s:7,sd:DAY,sp:7,t:1},all)});await settle();
 assert.deepEqual(d.balloons.at(-1).slice(0,2),['Награда получена','Бесплатный кейс за ◎ 249 твой. Щёлкни здесь, чтобы выбрать.']);assert.deepEqual(d.fed.at(-1),['Ты','получил <b>бесплатный кейс</b> за серию дней']);
 // The balloon is the way to the cases: the window goes, the list of cases comes.
 assert.equal(d.balloons.at(-1)[2],d.context.toFreeCase);d.closed.length=d.opened.length=0;d.balloons.at(-1)[2]();assert.deepEqual([d.closed,d.opened],[['quests'],['cases']]);
 // The case that waits is a button of this desktop where the streak's «Забрать» stood.
 assert.deepEqual(streak().find('quest-acts').kids.map(k=>[k.tag,k.className]),[['button','quest-free']]);
 const free=streak().find('quest-free');assert.equal(free.textContent,'Выбрать бесплатный кейс');assert.equal(nb(free.title),'Бесплатный кейс за серию: любой кейс за ◎ 249. Щёлкни, чтобы выбрать.');
 d.closed.length=d.opened.length=0;free.click();assert.deepEqual([d.closed,d.opened],[['quests'],['cases']]);
 // The free case that waits is one of the things the mark counts.
 assert.equal(d.mark().count,String(d.context.look().quests.waiting));assert.ok(d.context.look().quests.waiting>=1);
 // Unpaid days of a living streak are paid together, coins and the case in one line of the feed.
 d.account(view({s:7,sd:DAY,sp:4},all));streak().find('press').click();assert.ok(streak().find('press').is('going')&&off(streak().find('press')));
 d.sent[2].resolve({kind:'quest',claim:'streak',days:7,cases:1,coins:50,balance:580,quests:view({s:7,sd:DAY,sp:7,t:1},all)});await settle();
 assert.deepEqual(d.balloons.at(-1).slice(0,2),['Награда получена','+50 ◎ за серию. Бесплатный кейс за ◎ 249 твой. Щёлкни здесь, чтобы выбрать.']);assert.deepEqual(d.fed.at(-1),['Ты','получил <b>+50 ◎</b> и <b>бесплатный кейс</b> за серию дней']);
});

test('xp: a task finished by playing is said in a balloon that opens the window, after the action\'s own balloon, unless the window is in front',()=>{
 const d=desktop();
 d.account(view({p:4}));d.turn();assert.deepEqual(d.balloons,[],'The first reading of an account is not news');
 // A paste finishes a task while the window is closed: the mark is lit at once, the balloon follows.
 d.account(view({p:5}));
 assert.deepEqual([d.mark().ready,d.mark().count,d.mark().item],[true,'2','Задания: 1 из 3']);
 d.turn();
 assert.deepEqual(d.balloons.map(b=>b.slice(0,2)),[['Задание выполнено','«Наклей 5 стикеров». Щёлкни здесь, чтобы забрать +10 ◎.']]);
 d.balloons[0][2]();assert.deepEqual(d.opened,['quests']);
 // The action has a balloon of its own (how the fight went): this one waits for it to go, and then speaks of every
 // task finished meanwhile that still waits.
 const fight=desktop();fight.account(view({p:4},{row:{daily_day:''}}));
 fight.$('#balloon').hidden=false;fight.account(view({p:5}));fight.turn();fight.account(view({p:5,f:1}));fight.turn();fight.turn();
 assert.deepEqual(fight.balloons,[]);
 fight.$('#balloon').hidden=true;fight.turn();
 assert.deepEqual(fight.balloons.map(b=>b.slice(0,2)),[['Задания выполнены','Выполнено заданий: 2. Щёлкни здесь, чтобы забрать +20 ◎.']]);fight.turn();assert.equal(fight.balloons.length,1);
 // The window is open but another window is in front (the wall the player pastes on): the balloon comes all the same.
 const behind=desktop();behind.account(view({p:4}));behind.open();behind.context.front('wall');behind.account(view({p:5}));behind.turn();
 assert.equal(behind.balloons.length,1);assert.equal(behind.rows()[0].button.is('quest-claim'),true,'And the window shows it too');
 // «Задания» itself in front: it shows what happened, and nothing is said over it.
 const front=desktop();front.account(view({p:4}));front.open();front.account(view({p:5}));front.turn();
 assert.deepEqual(front.balloons,[]);assert.equal(nb(front.rows()[0].button.textContent),'Забрать +10 ◎');
 // A task taken before its balloon's turn is not spoken of; opening the window drops what waited to be said.
 const taken=desktop();taken.account(view({p:4}));taken.$('#balloon').hidden=false;taken.account(view({p:5}));taken.turn();taken.account(view({p:5,c:2,s:1,sd:DAY}));taken.$('#balloon').hidden=true;taken.turn();
 assert.deepEqual(taken.balloons,[]);
 const opened=desktop();opened.account(view({p:4}));opened.$('#balloon').hidden=false;opened.account(view({p:5}));opened.turn();assert.equal(opened.context.look().news,1);opened.open();assert.equal(opened.context.look().news,0);
 // A claim, a new day and another account are no task finished here.
 const other=desktop();other.account(view({p:5}));other.account(view({p:5,c:2,s:1,sd:DAY}));other.account(view({p:9,f:1},{now:NOON+DAY_MS}));other.turn();
 assert.deepEqual(other.balloons,[]);
 const two=desktop();two.account(view({p:4}));two.pane.update({owner:'other',nick:'Он',balance:0,quests:view({p:5})});two.turn();assert.deepEqual(two.balloons,[],'What another account has done is not this one\'s news');
});

test('xp: a refusal and a lost answer go to the window that says something did not work, and the account is read again',async()=>{
 const d=desktop();d.account(view({f:1}));d.open();
 const button=()=>d.rows()[1].button;
 button().click();d.sent[0].reject(Object.assign(Error('Эта награда уже получена.'),{status:409}));await settle();
 assert.deepEqual(d.failed,[['Награда не получена','Эта награда уже получена.']]);assert.equal(d.reads,1);assert.equal(button().disabled,false);assert.deepEqual(d.balloons,[]);assert.deepEqual(d.fed,[]);
 // Lost twice (xp.js's own action() says so with this sentence): nobody knows whether it was paid.
 button().click();d.sent[1].reject(new TypeError(UNSURE));await settle();
 assert.deepEqual(d.failed.at(-1),['Нет ответа от сервера',UNSURE]);assert.equal(d.reads,2);
 assert.equal(button().disabled,true);assert.equal(d.box.find('quests-doubt').textContent,'Связь пропала, и неизвестно, прошло ли действие. Кнопки включатся, когда сервер ответит.');
 // The account read again says what is so, and the buttons are back.
 d.pane.update({owner:'me',nick:'Бобр_8420',balance:510,quests:view({f:1,c:8,s:1,sd:DAY,e:10})});
 assert.equal(d.box.find('quests-doubt'),null);assert.equal(d.rows()[1].got,true);assert.equal(off(d.box.find('quests-streak').find('press')),false);
 // The same path the avatar's window has, and the same request path every action has.
 assert.ok(xp.includes("send:async body=>{const d=await action('quests/claim',body);acceptAccount(d);return d;},"));
 assert.equal(xp.split("failed:(e,title)=>{fail(failTitle(e,title),e.message);refreshState().catch(()=>{});},").length,3,'the avatar window and this one');
});

test('xp: at the turn of the day nothing of yesterday is shown as today\'s, and the account is read once',()=>{
 const d=desktop(),q=view({p:5});
 d.account(q);d.open();assert.equal(d.rows().length,3);
 // The page keeps one timer for the turn itself and a slow tick.
 assert.deepEqual(d.every[1],30000);assert.equal(d.every[0],d.context.tick);
 d.clock=q.nextAt-1;d.context.tick();assert.equal(d.reads,0);assert.equal(d.mark().ready,true);
 d.clock=q.nextAt;d.context.tick();
 assert.equal(d.rows().length,0);assert.equal(d.box.find('quests-none').textContent,'Задания сменились. Читаю новые…');
 assert.deepEqual([d.mark().ready,d.mark().count,d.mark().item,d.mark().title,d.mark().itemCount],[false,'','Задания …','Задания сменились. Читаю новые…','']);
 assert.equal(d.reads,1);d.context.tick();d.turn();d.context.tick();assert.equal(d.reads,1,'One read for one turn');
 d.clock+=30000;d.context.tick();assert.equal(d.reads,2,'The read was lost: the slow tick asks again');
 // The new day arrives: its tasks, from nothing.
 d.account(questView({quests:JSON.stringify({v:1,d:DAY,p:5}),quest_stood:0,daily_day:''},d.clock,{got:15,cost:249}));
 assert.equal(d.rows().length,3);assert.ok(d.rows().every(r=>r.right.startsWith('0 / ')));assert.equal(d.mark().item,'Задания: 0 из 3');
 // A hidden page asks nothing.
 const hidden=desktop(),v=view({});hidden.account(v);hidden.context.document.hidden=true;hidden.clock=v.nextAt+5;hidden.context.tick();assert.equal(hidden.reads,0);
 assert.ok(xp.includes("function questsTurned(){if(!quests||!questsStale(quests,now())||questsAsked===quests.nextAt&&performance.now()-questsAskedAt<25000)return;questsAsked=quests.nextAt;questsAskedAt=performance.now();refreshState().catch(()=>{});}"));
});

test('xp: the ways in are an icon, a line of the Start menu and a mark in the tray by the battery, and none is there without tasks',async()=>{
 // A guest, a server without tasks: no icon, no line, no mark; the window, if it is open, says one plain line.
 const d=desktop();
 d.pane.update({owner:'visitor',guest:true,nick:'',balance:0});
 assert.deepEqual([d.mark().hidden,d.mark().itemHidden,d.mark().iconHidden],[true,true,true]);
 d.open();assert.equal(d.box.find('quests-none').textContent,'Аккаунт ещё создаётся…');
 d.account(view({}));assert.deepEqual([d.mark().hidden,d.mark().itemHidden,d.mark().iconHidden],[false,false,false]);
 // Nothing waits: the mark is there, unlit and without a number; its tooltip still says how far the day is.
 d.account(view({p:2},{facts:{got:3}}));assert.deepEqual([d.mark().ready,d.mark().count,d.mark().title,d.mark().itemCount],[false,'','Задания дня: выполнено 0 из 3.','']);
 d.pane.update({owner:'me',nick:'Бобр_8420',balance:500});assert.deepEqual([d.mark().hidden,d.mark().itemHidden,d.mark().iconHidden],[true,true,true]);
 // The page: an icon among the icons, the window as a dialog of this desktop, the line under the free stickers, the mark before the battery.
 assert.match(html,/<button data-open="cases"><i>📦<\/i><span>Кейсы<\/span><\/button>\n    <button data-open="quests" id="questsIcon" hidden><i>📋<\/i><span>Задания<\/span><\/button>/);
 assert.match(html,/<section class="win dialog" id="w-quests" data-title="Задания" data-icon="📋" hidden>\s*<div class="dialog-body"><div class="quests-panel" id="questsPanel"><\/div><\/div>\s*<div class="dialog-foot"><button class="btn" data-close="quests">Закрыть<\/button><\/div>/);
 assert.match(html,/id="chargeItemText">Бесплатные стикеры<\/span><\/button>\n    <button data-open="quests" id="questsItem" hidden><i>📋<\/i><span id="questsItemText">Задания<\/span><b class="wait" id="questsItemCount"><\/b><\/button>/);
 assert.match(html,/<div class="tray"><button data-open="quests" id="questsButton" class="quests-mark" hidden><svg [^>]*aria-hidden="true">.*?<\/svg><b id="questsCount"><\/b><\/button><button data-charge id="chargeButton"/);
 // Every account answer reaches the panel, once the server's clock is known; the panel is given the tray's own number.
 assert.match(xp,/ if\(d\.serverNow\)serverOffset=d\.serverNow-Date\.now\(\);\n questsPane\.update\(d\);\n/);
 assert.match(xp,/guestNote:\(\)=>'Аккаунт ещё создаётся…',wallet:\$\('#balanceValue'\),words:QUEST_SAYS\}\);/);
 assert.ok(xp.includes("onOpen.quests=()=>{questNews=[];questsPane.show();};"));
 assert.match(xp,/^import \{QUEST_WORDS,questsPanel,questsStale,streakFree,taskDone,tasksDone,badgeTag,finishedSince\} from '\.\/quests\.js';$/m);
 // Entering the desktop with something to take, and nothing else to say: one balloon that opens the window.
 const enter=between('function enterDesktop(){',"$('#loginUser').onclick");
 assert.ok(enter.includes("else if(quests?.waiting>0&&!questsStale(quests,now()))balloon('Задания',`${QW.chipSays(tasksDone(quests),quests.tasks.length,quests.waiting)} Щёлкни здесь.`,()=>openWin('quests'));"));
 assert.ok(enter.indexOf("balloon('Стикеры готовы'")<enter.indexOf("balloon('Задания'"),'After the free stickers');
 // The stylesheet: the window is whole on a phone (it stands at the top and may take the screen above the taskbar),
 // the mark gives up its number on a narrow one, a nick's mark stays in its line in the leaders, and what came is
 // shown over the number in the tray.
 assert.match(css,/@media\(max-width:900px\)\{\n  #w-quests\{top:6px!important;max-height:calc\(100% - var\(--bar\) - 12px\);max-height:calc\(100dvh - var\(--bar\) - 12px\)\}/);
 assert.match(css,/@media\(max-width:420px\)\{\n  \.quests-mark b\{display:none\}/);
 // One column at every width: nothing of the window stands beside anything else, and nothing of the grid of badges is left.
 {const sheet=css.slice(css.indexOf('/* The window «Задания»:'));assert.ok(sheet.length>500);assert.ok(!/quest-(badge|grid|about|nick|meter|burn|foot|pips)/.test(css));
  // This desktop's tab control with both pages in one place, and its progress bar in every row.
  assert.match(sheet,/\.quest-panes\{display:grid;[^}]*border:1px solid #919b9c;background:#fcfcfe\}/);assert.match(sheet,/\.quest-pane\.off\{visibility:hidden\}/);assert.match(sheet,/\.quest-bar\{display:flex;[^}]*border:1px solid #686868;border-radius:3px;background:#fff;/);}
 assert.match(css,/\.nick-badge,\.leaders span\.nick-badge\{display:inline;/);
 assert.match(css,/#balanceButton\.gain::after\{content:attr\(data-gain\);position:absolute;inset:0 -3px;/);
 assert.match(html,/<link rel="stylesheet" href="\/xp\.css\?v=17">/);
 // The leaders: the mark by the nick, where the main client has it.
 assert.ok(xp.includes("const who=l=>`${avatarTag(l.owner,l.avatar)}${esc(l.nick||'Игрок')}${badgeTag(l.badge)}${l.club?CLUB_MARK:''}`;"));
 assert.equal(app.match(/\$\{badgeTag\(l\.badge\)\}/g).length,2);
 for(const file of [html,css])assert.ok(!/заряд/i.test(file));
});

// The wizard and the list of cases on stand-ins: the pieces of xp.js that draw them, with the page's own freeWay.
// guarantee: what the server has said of each price's bar. drop: what the next opening's answer says besides the
// usual. during: the wizard's main column as it was when the server was asked.
function cases({daily=null,quests=null,balance=1000,guarantee={},drop={}}={}){
 const els={},$=id=>els[id]??={innerHTML:'',textContent:'',disabled:false,value:'',onclick:null},sent=[],o={els,sent,balloons:[],timers:[],during:''};
 const odds=Object.fromEntries(Object.entries(RARITIES).map(([r,m])=>[r,m.weight]));
 const collections=[{id:'pepe-1',number:1,name:'Pepe 1',cost:149,count:849,odds,family:'pepe'},{id:'pepe-2',number:2,name:'Pepe 2',cost:249,count:847,odds,family:'pepe'},{id:'cats-5',number:3,name:'Cats 5',cost:249,count:752,odds:{common:77.7,rare:22.2,legendary:.1},family:'cats'}];
 const context={$,num,esc,plural,searchText:value=>String(value??'').trim(),RARITIES,RARITY_NAME:{common:'Обычный',rare:'Редкий',epic:'Эпический',legendary:'Легендарный',mythic:'Мифический'},guaranteeBar,BAR_WORDS,streakFree,collections,daily,quests,balance,
  caseArtwork:()=>'<i></i>',color:()=>'#000',hours:String,now:()=>NOON,Math,Object,String,Promise,sleep:async()=>{},learn(){},say(){},cascade(){},fail:(title,text)=>{o.failed=[title,text];},refreshState:async()=>{},armSticker(){},
  // The account's answer is taken as xp.js takes it: the bar of the opening's own price, and the wizard drawn anew.
  acceptAccount:d=>{if(d.guarantee)context.told(d.guarantee.cost,{opened:d.guarantee.opened,needed:d.guarantee.needed});context.draw();},setTimeout:(run,ms)=>{o.timers.push({run,ms});},
  balloon:(title,text)=>{o.balloons.push([title,nb(text)]);},save:{},worthSaving:()=>false,hintDue:()=>false,openWin(){},
  action:async(path,body)=>{sent.push([path,{...body}]);o.during=nb($('#caseMain').innerHTML);return {sticker:{id:'s',name:'Sadge',rarity:'common',url:'',hp:30,shieldHours:6,...drop.sticker},collectionId:body.collectionId,fresh:true,free:path!=='open',streak:path==='quests/open',...(path==='open'?{guarantee:drop.guarantee}:{})};}};
 runInNewContext(`let collected={},guarantee=${JSON.stringify(guarantee)},caseIndex=0,wizard="pick",lastDrop=null;const currentCase=()=>collections[caseIndex];`+between('const untilNext=','let quests=null;').replace(/^let .*$/m,'')+between('const freeWay=','// guarantee: by case price')+between('const LUCK_PAUSE=','// The mark a club member')
  +between('function renderWizard(){','function shiftCase(')+between("$('#caseOpen').onclick=async()=>{","$('#balanceButton').onclick")+between('function renderCases(){',"$('#caseSearch').oninput")
  +';this.show=i=>{caseIndex=i;wizard="pick";renderWizard();};this.list=renderCases;this.way=i=>freeWay(collections[i]);this.told=(cost,bar)=>{guarantee[cost]=bar;};this.draw=renderWizard;this.full=()=>luckFull;',context);
 o.show=i=>{context.show(i);return {side:nb($('#caseSide').innerHTML),main:nb($('#caseMain').innerHTML),button:nb($('#caseOpen').textContent),off:$('#caseOpen').disabled};};
 o.open=async()=>{await $('#caseOpen').onclick();return sent.at(-1);};
 o.main=()=>nb($('#caseMain').innerHTML);o.full=context.full;
 o.list=()=>{context.list();return {html:nb($('#casesGrid').innerHTML),status:nb($('#casesStatus').textContent)};};
 o.way=context.way;
 // The bar of the guarantee in a piece of the wizard: its tooltip, what a screen reader says, its caption, how full.
 o.bar=html=>{const m=/<button class="luck" data-hint="guarantee" title="([^"]*)" aria-label="([^"]*)"><span>([^<]*)<\/span><span class="progress" style="--fill:([\d.]+)"><i><\/i><\/span><\/button>/.exec(html);return m&&{html:m[0],title:m[1],label:m[2],caption:m[3],fill:m[4]};};
 return o;
}
// Nothing in a piece of the wizard or of the list names a chance: no percentage, no line of odds, no count to a guarantee.
const noChances=html=>{for(const gone of ['%','Что может выпасть','odds-key','class="pity"','Гарантия ·','до легендарного:','до мифического:','До легендарного:','До мифического:','в 8 раз реже','Гарантия не считается'])assert.ok(!html.includes(gone),gone);};

test('xp: all the wizard says about chances is one caption and one progress bar: no odds, no percentages, no counts, in the list of cases neither',async()=>{
 const c=cases({guarantee:{149:{opened:5,needed:20},249:{opened:19,needed:20}},drop:{guarantee:{cost:149,opened:6,needed:20}}});
 // Before an opening: the caption and the bar, between the picture and the way to the case's stickers. No number in
 // sight; how many cases are left is the tooltip, and what a screen reader says of the bar.
 let w=c.show(0),bar=c.bar(w.main);
 assert.deepEqual({...bar,html:''},{html:'',title:'До гарантированного легендарного осталось платных кейсов этой цены: 15. Бесплатные кейсы не считаются.',label:BAR_WORDS.left(15),caption:'До гарантированного легендарного',fill:barFill(5/19).toFixed(4)});
 assert.ok(w.main.includes(`<div class="case-pic"><i></i></div>${bar.html}<button class="linkish" data-browse="pepe-1">Посмотреть все стикеры кейса</button>`));
 noChances(w.main);assert.deepEqual(w.main.replace(/<[^>]*>|&nbsp;/g,'|').split('|').map(t=>t.trim()).filter(Boolean),['Pepe 1','До гарантированного легендарного','Посмотреть все стикеры кейса']);
 // Full: the next paid case of this price is the certain one. The other case of that price has the same bar.
 for(const i of [1,2]){bar=c.bar(c.show(i).main);assert.equal(bar.fill,'1.0000');assert.equal(bar.title,BAR_WORDS.next);}
 // While the case is being unpacked the bar is not there; under the prize it is, moved by the opening.
 w=c.show(0);assert.deepEqual(await c.open(),['open',{collectionId:'pepe-1'}]);
 assert.ok(c.during.includes('Распаковка кейса…'));assert.equal(c.bar(c.during),null);noChances(c.during);
 bar=c.bar(c.main());assert.equal(bar.fill,barFill(6/19).toFixed(4));assert.equal(bar.title,BAR_WORDS.left(14));assert.ok(c.main().endsWith(`В инвентарь</button></div>${bar.html}</div>`));
 noChances(c.main());assert.equal(c.timers.length,0);assert.equal(c.full(),false);
 // A legendary from a paid case: the bar is shown full, and a moment later it starts again, in its place.
 const gold=cases({guarantee:{149:{opened:5,needed:20}},drop:{sticker:{rarity:'legendary'},guarantee:{cost:149,opened:0,needed:40}}});
 gold.show(0);await gold.open();
 bar=gold.bar(gold.main());assert.equal(bar.fill,'1');assert.equal(bar.title,BAR_WORDS.left(40));assert.equal(gold.full(),true);
 assert.equal(gold.timers.length,1);assert.ok(gold.timers[0].ms>=600&&gold.timers[0].ms<=1500);
 const moved=[];gold.els['#caseMain .luck .progress']={style:{setProperty:(k,v)=>moved.push([k,v])}};gold.timers[0].run();
 assert.deepEqual(moved,[['--fill','0.0000']]);assert.equal(gold.full(),false);assert.equal(gold.bar(gold.show(0).main).fill,'0.0000');
 // A free opening moves nothing and restarts nothing, whatever it gives; the wizard says nothing of its odds.
 const free=cases({guarantee:{149:{opened:5,needed:20},249:{opened:5,needed:20}},daily:{collectionId:'pepe-1',available:true,needsSignIn:false,nextAt:0},drop:{sticker:{rarity:'legendary'}}});
 w=free.show(0);assert.equal(w.button,'Открыть бесплатно');noChances(w.main);assert.equal(free.bar(w.main).fill,barFill(5/19).toFixed(4));
 assert.ok(w.main.endsWith('<p class="daily ready">Сегодня этот кейс открывается бесплатно</p>'));
 assert.deepEqual(await free.open(),['daily',{collectionId:'pepe-1'}]);assert.equal(free.timers.length,0);assert.equal(free.full(),false);assert.equal(free.bar(free.main()).fill,barFill(5/19).toFixed(4));noChances(free.main());
 // A guest, or a price the server has said nothing of: an empty bar and a tooltip without a number.
 bar=cases().bar(cases().show(0).main);assert.equal(bar.fill,'0.0000');assert.equal(bar.title,BAR_WORDS.none);
 // The list of cases: the name, the price, the progress; no line of the guarantee.
 const list=c.list().html;noChances(list);assert.ok(!list.includes('pity'));assert.equal(list.match(/<small>/g).length,6);
 // A click on the bar says its tooltip in a balloon: a phone has no hover.
 assert.ok(xp.includes(" const hint=e.target.closest('[data-hint=\"guarantee\"]');\n if(hint)balloon('Гарантия',hint.title);\n"));
 // The server's words for a price are kept as they come, and the bar is this desktop's own progress bar, in gold.
 assert.ok(xp.includes(' if(d.guarantee){if(d.guarantee.cost)guarantee[d.guarantee.cost]={opened:d.guarantee.opened,needed:d.guarantee.needed};else guarantee=d.guarantee;}'));
 assert.match(css,/\.luck \.progress i\{display:block;width:calc\(var\(--fill,0\)\*100%\);height:100%;--c:#e8b21c;transition:width \.5s steps\(8\)\}/);
 for(const gone of ['.odds-key','.pity'])assert.ok(!css.includes(gone),gone);
 assert.match(xp,/^import \{WORLD_SIZE,RARITIES,guaranteeBar,BAR_WORDS,CLUB_ZONE,[^}]*\} from '\.\/rules\.js';$/m);assert.ok(!/\bGUARANTEE\b|dailyOdds|freeOdds/.test(xp));
});

test('xp: the streak\'s free case in the wizard and in the list of cases: any case of its price, after the case of the day',async()=>{
 const waiting=view({t:1,s:7,sd:DAY,sp:7});
 // Nothing waits: the wizard and the list are as they were.
 const plain=cases({quests:view({})});
 assert.deepEqual([0,1,2].map(plain.way),['','','']);
 let w=plain.show(1);assert.equal(w.button,'Открыть за ◎ 249');assert.ok(!w.side.includes('side-free'));assert.ok(!plain.list().html.includes('бесплатно'));assert.equal(plain.list().status,'3 кейса · на счету ◎ 1 000');
 assert.deepEqual(await plain.open(),['open',{collectionId:'pepe-2'}]);
 // A free case waits: every case of its price is opened with it, with no coins at all.
 const c=cases({quests:waiting,balance:0});
 assert.deepEqual([0,1,2].map(c.way),['','streak','streak']);
 w=c.show(1);
 assert.equal(w.button,'Открыть бесплатно');assert.equal(w.off,false);assert.ok(w.side.endsWith('<p class="side-free">Бесплатно за серию</p>'));
 // Nothing is said of its odds (the owner's decision of 12 October 2026); the bar of the guarantee stays as it is.
 noChances(w.main);assert.ok(c.bar(w.main));
 // The reel of the main client is still drawn by the free odds of the shared module: its legendary eight times rarer.
 const free=freeOdds({odds:RARITIES&&Object.fromEntries(Object.entries(RARITIES).map(([r,m])=>[r,m.weight]))});assert.equal(RARITIES.legendary.weight/free.legendary,8);
 const few=freeOdds({odds:{common:77.7,rare:22.2,legendary:.1}});assert.deepEqual(Object.keys(few),['common','rare','legendary']);assert.ok(few.legendary<.3&&few.legendary!==.225);
 assert.ok(app.includes("return way==='daily'?dailyOdds:way?freeOdds(c):null;"));
 // The button does what it says: the server's address for the streak's opening.
 assert.deepEqual(await c.open(),['quests/open',{collectionId:'pepe-2'}]);assert.deepEqual(c.balloons.at(-1),['Бесплатный кейс за серию','«Sadge», обычный, новый в коллекции. Щёлкни, чтобы наклеить.']);
 // A case of another price: a note in the side column leads to the cases the streak opens; this one is paid.
 w=c.show(0);assert.equal(w.button,'Не хватает монет');assert.equal(w.off,true);
 assert.ok(w.side.endsWith('<button class="side-free" data-free-case title="Бесплатный кейс за серию: любой кейс за ◎ 249. Щёлкни, чтобы выбрать.">Бесплатный кейс за серию: любой за ◎ 249</button>'));noChances(w.main);
 assert.ok(xp.includes(" if(e.target.closest('[data-free-case]'))toFreeCase();\n"));assert.ok(xp.includes("function toFreeCase(){closeWin('quests');openWin('cases');}"));
 // The list marks every case the streak opens, as it marks the case of the day, and its status bar says the price.
 let list=c.list();
 assert.deepEqual([...list.html.matchAll(/data-case="([^"]+)"[^]*?<small>Собрано [^<]*?( · [^<]*)?<\/small>/g)].map(m=>[m[1],m[2]||'']),[['pepe-1',''],['pepe-2',' · за серию бесплатно'],['cats-5',' · за серию бесплатно']]);
 assert.equal(list.status,'3 кейса · на счету ◎ 0 · бесплатно за серию: любой за ◎ 249');
 // The case of the day is a case of that price too: it goes first (it is lost with the day), by its own address, with
 // its own words; the streak's opening stays for the next press and for the other cases.
 const both=cases({quests:waiting,daily:{collectionId:'pepe-2',available:true,needsSignIn:false,nextAt:0},balance:0});
 assert.deepEqual([0,1,2].map(both.way),['','daily','streak']);
 w=both.show(1);assert.equal(w.button,'Открыть бесплатно');assert.ok(w.main.includes('<p class="daily ready">Сегодня этот кейс открывается бесплатно</p>'));noChances(w.main);
 assert.ok(w.side.includes('<button class="side-free" data-free-case'),'The note is the way to the other cases');
 assert.deepEqual(await both.open(),['daily',{collectionId:'pepe-2'}]);assert.deepEqual(both.balloons.at(-1)[0],'Бесплатный кейс дня');
 list=both.list();assert.ok(list.html.includes(' · сегодня бесплатно</small>'));assert.equal(list.html.match(/ · за серию бесплатно<\/small>/g).length,1);
 // The case of the day taken: the same case is now opened by the streak.
 const after=cases({quests:waiting,daily:{collectionId:'pepe-2',available:false,needsSignIn:false,nextAt:NOON+3600000},balance:0});
 assert.deepEqual([0,1,2].map(after.way),['','streak','streak']);assert.deepEqual(await (after.show(1),after.open()),['quests/open',{collectionId:'pepe-2'}]);
 // The same order of the two free ways as the main client.
 assert.ok(xp.includes("const freeWay=c=>freeNow(c)?'daily':streakFree(quests,c)?'streak':'';"));assert.ok(app.includes("const freeWay=c=>freeNow(c)?'daily':streakFree(quests,c)?'streak':'',"));
 assert.ok(xp.includes("action(free==='daily'?'daily':free?'quests/open':'open',{collectionId:c.id})"));assert.ok(app.includes("action(free==='daily'?'daily':free?'quests/open':'open',{collectionId:currentCase.id})"));
});

test('the rules of both clients say the same of the tasks, the streak and the achievements, with the server\'s numbers',()=>{
 const week=STREAK.reduce((sum,n)=>sum+n,0),sentence=`Каждый день ${TASKS_A_DAY} задания: по ${TASK_COINS} монет, за все — ещё ${BONUS_COINS}. Награду забирают в окне «Задания» в тот же день: потом она сгорает. День с забранным заданием идёт в серию: за ${STREAK.length} дней подряд — ${week} монет и бесплатный кейс. Достижения — разовые награды; сколько их взято, показывает значок ✦ у ника.`;
 assert.deepEqual([TASKS_A_DAY,TASK_COINS,BONUS_COINS,STREAK.length,week,STREAK.at(-1)],[3,10,20,7,100,0]);
 // The main client: one paragraph of its rules dialog.
 const dialog=/<dialog class="rules-dialog" id="rulesDialog">[\s\S]*?<\/dialog>/.exec(index)[0];
 assert.ok(dialog.includes(`чем в платном.</p><p>${sentence}</p><p>Полоска в окне кейса показывает,`));
 // The XP client writes its rules as a text file, with the numbers the server's view names; an account that has no
 // tasks (a guest, a server without them) reads nothing of them.
 const shown={},context={num,plural,RARITIES,RARITY_NAME:{common:'Обычный',rare:'Редкий',epic:'Эпический',legendary:'Легендарный',mythic:'Мифический'},hours:h=>h+' ч',$:()=>shown};
 runInNewContext('let charge=null,quests=null;'+between('function renderRules(){','let reportStickerId=null;')+';this.render=q=>{quests=q;renderRules();};',context);
 context.render(view({}));const text=shown.textContent,at=text.indexOf('ЗАДАНИЯ\n'),end=text.indexOf('\n\n',at);
 assert.ok(at>0&&end>at);assert.equal(text.slice(at+8,end).replace(/\n/g,' '),sentence);assert.ok(text.slice(end).startsWith('\n\nКВАРТАЛ КЛУБА\n'));
 for(const line of text.split('\n'))assert.ok(line.length<=61,line);
 assert.ok(!/заряд|[^а-яё]щит/i.test(text));
 context.render(null);assert.ok(!shown.textContent.includes('ЗАДАНИЯ'));assert.ok(shown.textContent.includes('КВАРТАЛ КЛУБА'));
 // Other numbers from the server are said, in correct Russian, without a word of this file changing.
 context.render({...view({}),tasks:[{coins:1},{coins:1}],bonus:{coins:5},streak:{ladder:[2,0]}});
 assert.ok(shown.textContent.includes('Каждый день 2 задания: по 1 монете, за все — ещё 5.'));assert.ok(shown.textContent.includes('за 2 дня подряд —\n2 монеты и бесплатный кейс.'));
 // They are drawn anew when the numbers they name arrive or change, not with every answer.
 assert.ok(xp.includes("const questNumbers=q=>q?[q.tasks.length,q.tasks[0]?.coins,q.bonus.coins,q.streak.ladder].join():'';"));
 const d=desktop();d.account(view({}));assert.equal(d.rules,1);d.account(view({p:3}));d.account(view({p:5,f:1}));assert.equal(d.rules,1);d.pane.update({owner:'me',nick:'Я',balance:0});assert.equal(d.rules,2);
});
