import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {RARITIES,DAILY_WEIGHTS} from '../public/rules.js';
import {TASKS,ACHIEVEMENTS,STREAK,DAY_MS,questView,tasksOf} from '../worker/quests.js';
import {funnelDay} from '../worker/funnel.js';

// The page's side of the tasks of the day, the streak and the achievements (public/quests.js), without a browser:
// what the server's view means for a page, the words, and the panel both clients show, on a stand-in page with just
// enough of the DOM for it to draw into. The views are made by the server's own code (worker/quests.js), so the two
// sides are held to one shape. What a real browser shows is checked by hand, at five sizes.
class El{
 constructor(tag){this.tag=tag;this.kids=[];this.className='';this.text='';this.html='';this.attrs={};this.dataset={};this.isConnected=true;this.offsetParent={};this.disabled=false;this.title='';this.offsetWidth=0;
  const self=this;this.style={setProperty(k,v){this[k]=v;}};
  this.classList={add(c){if(!self.is(c))self.className=(self.className+' '+c).trim();},remove(c){self.className=self.className.split(' ').filter(x=>x&&x!==c).join(' ');},toggle(c,on){on?this.add(c):this.remove(c);},contains:c=>self.is(c)};}
 is(c){return this.className.split(' ').includes(c);}
 set textContent(v){this.kids=[];this.html='';this.text=String(v);}
 get textContent(){return this.text+this.kids.map(k=>k.textContent).join('')+this.html.replace(/<[^>]*>/g,'');}
 append(...list){for(const k of list)if(typeof k!=='string'){k.parentElement=this;this.kids.push(k);}}
 get children(){return this.kids;}
 insertAdjacentHTML(where,html){assert.equal(where,'beforeend');this.html+=html;}
 setAttribute(name,value){this.attrs[name]=String(value);}
 contains(){return false;}
 click(){if(!this.disabled)return this.onclick?.();}
 all(test,found=[]){for(const k of this.kids){if(test(k))found.push(k);k.all(test,found);}return found;}
 find(cls){return this.all(k=>k.is(cls))[0]||null;}
 every(cls){return this.all(k=>k.is(cls));}
}
globalThis.document={createElement:tag=>new El(tag),createElementNS:(ns,tag)=>new El(tag),activeElement:null};
const {QUEST_WORDS,questsPanel,taskDone,tasksDone,questsStale,streakFree,freeOdds,badgeCount,badgeTag,badgeLine,streakMarks,finishedSince}=await import('../public/quests.js');
const settle=()=>new Promise(r=>setTimeout(r,5));
const nb=text=>text.replace(/[\u00a0\u202f]/g,' ');
// A view as the server makes it: the account's record, what it has, and the day. NOON is a day whose tasks are
// «наклей», «бесплатные», «кейс дня».
const NOON=(()=>{for(let t=Date.UTC(2027,2,1,12);;t+=DAY_MS)if(['paste','free','daily'].every(k=>tasksOf(funnelDay(t)).includes(k)))return t;})(),DAY=funnelDay(NOON),YESTERDAY=funnelDay(NOON-DAY_MS);
const view=(record={},{row={},facts={},now=NOON}={})=>questView({quests:JSON.stringify({v:1,d:DAY,p:0,k:0,w:0,f:0,c:0,...record}),quest_stood:0,daily_day:'',avatar_made:0,...row},now,{got:15,signIn:true,saved:false,cost:249,...facts});
// The panel on a stand-in page. Requests wait until the test answers them.
function page({now=NOON}={}){
 const box=new El('div'),head=new El('span'),wallet=new El('span');head.append(wallet);
 const o={box,wallet,head,sent:[],told:[],failed:[],shown:[],finished:[],refreshed:0,cases:0,signIns:0,clock:now};
 o.pane=questsPanel(box,{send:body=>new Promise((resolve,reject)=>o.sent.push({body,resolve,reject})),told:(text,title,d)=>o.told.push([nb(text),title,d]),failed:(e,title)=>o.failed.push([e.message,title]),
  shown:(q,owner)=>o.shown.push([q,owner]),finished:list=>o.finished.push(nb(QUEST_WORDS.finished(list,QUEST_WORDS))),now:()=>o.clock,refresh:()=>{o.refreshed++;},toCases:()=>{o.cases++;},toSignIn:()=>{o.signIns++;},guestNote:()=>'Секунду: проверяем, что ты не робот…',wallet});
 o.rows=()=>box.every('quest-task').map(r=>({key:r.dataset.key,cls:r.className.replace('quest-task','').trim(),name:r.find('quest-name').textContent,count:r.find('quest-meter').textContent,button:r.all(k=>k.tag==='button')[0]||null,pay:nb(r.find('quest-pay')?.textContent||''),got:!!r.find('quest-got')}));
 o.badges=()=>box.every('quest-badge').map(b=>({el:b,group:b.dataset.group,label:b.find('quest-bar')?b.kids.find(k=>k.tag==='b').textContent:b.kids.find(k=>k.tag==='b').textContent,cls:b.className.replace('quest-badge','').trim(),title:nb(b.title),off:b.disabled}));
 o.text=cls=>nb(box.find(cls)?.textContent||'');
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
 assert.deepEqual(Object.entries(TASKS).map(([key,of])=>QUEST_WORDS.task[key](of)),['Победи в бою','Наклей 5 стикеров','Открой кейс дня','Забери бесплатные стикеры','Уничтожь 2 чужих стикера']);
 // The numbers are the server's: other numbers are said in correct Russian.
 assert.deepEqual([1,2,5,21].map(n=>QUEST_WORDS.task.paste(n)),['Наклей 1 стикер','Наклей 2 стикера','Наклей 5 стикеров','Наклей 21 стикер']);
 assert.deepEqual([1,3,5].map(n=>QUEST_WORDS.task.destroy(n)),['Уничтожь 1 чужой стикер','Уничтожь 3 чужих стикера','Уничтожь 5 чужих стикеров']);
 assert.deepEqual([0,1,2,5,7,21,30].map(n=>QUEST_WORDS.streak(n)),['Серия дней','Серия: 1 день','Серия: 2 дня','Серия: 5 дней','Серия: 7 дней','Серия: 21 день','Серия: 30 дней']);
 const lines=[];
 for(const [key,steps] of Object.entries(ACHIEVEMENTS))for(const [of,coins] of steps){
  assert.ok(QUEST_WORDS.group[key],key);const about=QUEST_WORDS.about[key](of),label=QUEST_WORDS.label[key](of);
  assert.ok(typeof about==='string'&&about.length>5,`${key} ${of}`);assert.ok(typeof label==='string'&&label.length>0&&nb(label).length<=7,`${key} ${of}: «${label}» fits a small badge`);
  lines.push(nb(badgeLine(QUEST_WORDS,{key,n:3},[of,coins,0])));
 }
 assert.deepEqual(lines,['Коллекционер: собери 10 разных стикеров · 3 из 10 · +50 ◎','Коллекционер: собери 50 разных стикеров · 3 из 50 · +100 ◎','Коллекционер: собери 200 разных стикеров · 3 из 200 · +200 ◎','Коллекционер: собери 1 000 разных стикеров · 3 из 1 000 · +500 ◎',
  'Наклейщик: наклей 10 стикеров · 3 из 10 · +50 ◎','Наклейщик: наклей 100 стикеров · 3 из 100 · +100 ◎','Наклейщик: наклей 1 000 стикеров · 3 из 1 000 · +300 ◎',
  'Боец: уничтожь 10 чужих стикеров · 3 из 10 · +50 ◎','Боец: уничтожь 100 чужих стикеров · 3 из 100 · +150 ◎','Боец: уничтожь 1 000 чужих стикеров · 3 из 1 000 · +500 ◎',
  'Удача: первый эпик из кейса · +50 ◎','Удача: первый легендарный из кейса · +200 ◎','Удача: первый мифический из кейса · +500 ◎',
  'Долгожитель: твой стикер простоял живым сутки · 3 из 24 · +100 ◎','Долгожитель: твой стикер простоял живым 7 суток · 3 из 168 · +300 ◎',
  'Профиль: сохрани прогресс через Google · +100 ◎','Профиль: поставь свою аватарку · +100 ◎','Серия: 7 дней подряд · 3 из 7 · +100 ◎','Серия: 30 дней подряд · 3 из 30 · +500 ◎']);
 // Reached and waiting, and taken.
 assert.equal(nb(badgeLine(QUEST_WORDS,{key:'paster',n:12},[10,50,1])),'Наклейщик: наклей 10 стикеров · +50 ◎ · можно забрать');assert.equal(nb(badgeLine(QUEST_WORDS,{key:'paster',n:12},[10,50,2])),'Наклейщик: наклей 10 стикеров · получено');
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

test('the panel: three tasks with what they pay, the pay becomes «Забрать» when the task is done, and a press claims it once',async()=>{
 const p=page();
 p.pane.update({owner:'me',nick:'Краш_9536',balance:500,quests:view({p:3,f:1})});p.pane.show();
 assert.deepEqual(p.shown.at(-1)[1],'me');assert.equal(p.wallet.textContent,'500');
 let rows=p.rows();
 assert.deepEqual(rows.map(r=>[r.key,r.name,r.count,r.cls]),[['paste','Наклей 5 стикеров','3/5',''],['free','Забери бесплатные стикеры','1/1','done'],['daily','Открой кейс дня','0/1','']]);
 assert.equal(rows[0].pay,'10 ◎');assert.equal(rows[0].button,null);assert.equal(nb(rows[1].button.textContent),'Забрать 10 ◎');assert.equal(rows[1].button.is('quest-claim'),true);
 // The case of the day of a guest of a server with sign-in: the way to save the progress stands where the pay would.
 assert.equal(rows[2].button.textContent,'нужен вход');rows[2].button.click();assert.equal(p.signIns,1);assert.deepEqual(p.sent,[]);
 assert.equal(p.text('quests-title'),'Сегодняновые через 12 ч 0 мин');assert.equal(p.text('quest-burn'),'Незабранное сгорает');assert.equal(p.text('quest-bonus'),'Все три: +20 ◎');
 // A press: one request, with what is claimed and nothing else; a second press while it is on its way sends nothing.
 rows[1].button.click();p.rows()[1].button.click();
 assert.deepEqual(p.sent.map(s=>s.body),[{kind:'task',key:'free'}]);assert.equal(nb(p.rows()[1].button.textContent),'Секунду…');assert.ok(p.box.all(k=>k.tag==='button'&&k.is('quest-claim')).every(b=>b.disabled));
 // The answer is an account answer: the client hands it to update(), as it does every answer, and then the claim is told.
 const answer={kind:'quest',claim:'task',key:'free',bonus:0,cases:0,streak:1,coins:10,balance:510,quests:view({p:3,f:1,c:8,s:1,sd:DAY,sp:0,e:10})};
 p.pane.update(answer);p.sent[0].resolve(answer);await settle();
 assert.deepEqual(p.told,[['+10 ◎ за задание. Серия: 1 день','Задания выполнены',answer]]);
 rows=p.rows();assert.deepEqual([rows[1].cls,rows[1].got,rows[1].button],['claimed',true,null]);
 // The coins are seen arriving: the balance in the panel's head, and what came.
 assert.equal(p.wallet.textContent,'510');assert.equal(nb(p.head.dataset.gain),'+10');assert.equal(p.head.is('gain'),true);
 // The streak has its own prize now, and its own button.
 const streak=p.box.find('quests-streak');assert.equal(streak.find('quests-title').kids[0].textContent,'Серия: 1 день');assert.equal(nb(streak.find('quest-claim').textContent),'Забрать 5 ◎');
 streak.find('quest-claim').click();assert.deepEqual(p.sent[1].body,{kind:'streak'});
 const paid={kind:'quest',claim:'streak',days:1,cases:0,coins:5,balance:515,quests:view({p:3,f:1,c:8,s:1,sd:DAY,sp:1,e:15})};p.pane.update(paid);p.sent[1].resolve(paid);await settle();
 assert.equal(p.told.at(-1)[0],'+5 ◎ за серию');assert.equal(p.box.find('quests-streak').find('quest-claim'),null);assert.equal(p.head.dataset.gain.replace(/\s/g,''),'+5');
 assert.deepEqual(p.box.every('streak-mark').map(m=>m.className.replace('streak-mark','').trim()),['paid today','','','','','','case']);
 assert.deepEqual(p.box.every('streak-mark').map(m=>nb(m.title)),['День 1: 5 ◎','День 2: 10 ◎','День 3: 15 ◎','День 4: 20 ◎','День 5: 25 ◎','День 6: 25 ◎','День 7: бесплатный кейс за 249 ◎ на выбор']);
});

test('the panel: the third task brings the bonus; the seventh day gives the case, which waits one press from the cases',async()=>{
 const p=page();
 p.pane.update({owner:'me',nick:'Я',balance:0,quests:view({p:5,f:1,c:2|8,s:7,sd:DAY,sp:6},{row:{daily_day:DAY},facts:{saved:true}})});p.pane.show();
 assert.equal(nb(p.rows()[2].button.textContent),'Забрать 10 ◎');assert.equal(p.text('quest-bonus'),'Все три: +20 ◎');
 const streak=()=>p.box.find('quests-streak');
 assert.equal(streak().find('quest-claim').textContent,'Забрать кейс');assert.equal(streak().find('quest-free'),null);
 streak().find('quest-claim').click();
 const got={kind:'quest',claim:'streak',days:7,cases:1,coins:0,balance:0,quests:view({p:5,f:1,c:2|8,s:7,sd:DAY,sp:7,t:1},{row:{daily_day:DAY},facts:{saved:true}})};p.pane.update(got);p.sent[0].resolve(got);await settle();
 assert.equal(p.told.at(-1)[0],'Бесплатный кейс за 249 ◎ твой: выбери любой');assert.equal(p.told.at(-1)[2].cases,1);
 // No coins came: nothing floats up by the balance.
 assert.equal(p.head.dataset.gain,undefined);
 const free=streak().find('quest-free');assert.equal(free.textContent,'Бесплатный кейс');assert.equal(nb(free.title),'Бесплатный кейс за серию: любой кейс за 249 ◎. Нажми, чтобы выбрать.');
 free.click();assert.equal(p.cases,1);assert.equal(p.sent.length,1);
 p.rows()[2].button.click();
 const third={kind:'quest',claim:'task',key:'daily',bonus:20,cases:0,coins:30,balance:30,quests:view({p:5,f:1,c:2|4|8|32,s:7,sd:DAY,sp:7,t:1},{row:{daily_day:DAY},facts:{saved:true}})};p.pane.update(third);p.sent[1].resolve(third);await settle();
 assert.equal(p.told.at(-1)[0],'+10 ◎ за задание и +20 ◎ за все три');assert.equal(p.text('quest-bonus'),'Все три: +20 ◎ ✓');assert.ok(p.box.find('quest-bonus').is('claimed'));assert.ok(p.rows().every(r=>r.got));
 // Two free cases waiting are counted.
 p.pane.update({quests:view({t:2,s:14,sd:DAY,sp:14})});assert.equal(streak().find('quest-free').textContent,'Бесплатных кейсов: 2');
});

test('the panel: achievements as badges, the ones that wait first; a press takes one that waits and only tells of any other',async()=>{
 const p=page();
 p.pane.update({owner:'me',nick:'Краш_9536',balance:100,quests:view({P:12,K:4,l:1,sb:3,a:{collector:1}},{facts:{got:62,oldest:NOON-30*3600000}})});p.pane.show();
 const badges=p.badges();
 assert.equal(badges.length,19);
 // Waiting: 50 stickers, 10 pastes, the first epic, a sticker a day old. Then the ones ahead, then the one taken.
 assert.deepEqual(badges.map(b=>b.cls),[...Array(4).fill('ready'),...Array(14).fill(''),'got']);
 assert.deepEqual(badges.slice(0,4).map(b=>[b.group,b.label]),[['collector','50'],['paster','10'],['luck','Epic'],['veteran','24 ч']]);assert.deepEqual([badges.at(-1).group,badges.at(-1).label],['collector','10']);
 assert.equal(badges[0].title,'Коллекционер: собери 50 разных стикеров · +100 ◎ · можно забрать');assert.equal(badges[0].el.attrs['aria-label'],badges[0].el.title);
 assert.equal(nb(badges[0].el.kids.find(k=>k.tag==='i').textContent),'+100 ◎');
 // The colour of a rarity is the game's own.
 assert.equal(badges[2].el.style['--badge-color'],RARITIES.epic.color);
 // The nick as the lists of leaders show it, and how many are taken.
 assert.equal(p.text('quest-nick'),'Краш_9536✦1');assert.equal(p.box.find('quest-nick').html,badgeTag(1));assert.equal(p.box.find('quests-badges').find('quests-title').kids.at(-1).textContent,'1 из 19');
 // The line under the grid speaks of the first one that waits until a badge is pressed.
 assert.equal(p.text('quest-about'),'Коллекционер: собери 50 разных стикеров · +100 ◎ · можно забрать');
 const ahead=badges.find(b=>b.group==='fighter'&&b.label==='10');ahead.el.click();
 assert.deepEqual(p.sent,[]);assert.equal(p.text('quest-about'),'Боец: уничтожь 10 чужих стикеров · 4 из 10 · +50 ◎');assert.ok(ahead.el.is('picked'));
 badges.at(-1).el.click();assert.equal(p.text('quest-about'),'Коллекционер: собери 10 разных стикеров · получено');assert.ok(!ahead.el.is('picked'));assert.deepEqual(p.sent,[]);
 // One that waits is taken by the press: what is claimed is its group and what it takes.
 badges[2].el.click();assert.deepEqual(p.sent.map(s=>s.body),[{kind:'achievement',key:'luck',of:'epic'}]);
 // While the claim is on its way no other is sent; a badge that only tells still tells.
 p.badges()[0].el.click();assert.equal(p.sent.length,1);assert.ok(p.badges().slice(0,4).every(b=>b.off));assert.ok(p.badges().slice(4).every(b=>!b.off));
 const paid={kind:'quest',claim:'achievement',key:'luck',of:'epic',cases:0,coins:50,balance:150,quests:view({P:12,K:4,l:1,sb:3,a:{collector:1,luck:1}},{facts:{got:62,oldest:NOON-30*3600000}})};p.pane.update(paid);p.sent[0].resolve(paid);await settle();
 assert.equal(p.told.at(-1)[0],'+50 ◎ за достижение');assert.equal(p.wallet.textContent,'150');
 assert.deepEqual(p.badges().map(b=>b.cls.replace(' picked','')),[...Array(3).fill('ready'),...Array(14).fill(''),'got','got']);assert.equal(p.text('quest-nick'),'Краш_9536✦2');
 // A server without sign-in gives no «сохрани прогресс»: eighteen badges.
 p.pane.update({quests:view({},{facts:{signIn:false}})});assert.equal(p.badges().length,18);assert.ok(!p.badges().some(b=>b.label==='вход'));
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
 assert.equal(p.box.find('quests-doubt'),null);assert.equal(p.rows()[1].got,true);assert.equal(p.box.find('quests-streak').find('quest-claim').disabled,false);
});

test('the panel never shows yesterday\'s tasks as today\'s: at the turn of the day it says so and asks for the account once',()=>{
 const p=page(),q=view({p:5});
 p.pane.update({owner:'me',nick:'Я',balance:0,quests:q});p.pane.show();
 assert.equal(p.rows().length,3);const clock=p.box.find('quests-title').kids[1];
 // The countdown moves by itself, and nothing else is drawn anew for it.
 p.clock=q.nextAt-90000;p.pane.tick();assert.equal(clock.textContent,'новые через 2 мин');assert.equal(p.box.find('quests-title').kids[1],clock);
 p.clock=q.nextAt-1;p.pane.tick();assert.equal(clock.textContent,'новые через меньше минуты');assert.equal(p.refreshed,0);
 p.clock=q.nextAt;p.pane.tick();
 assert.equal(p.rows().length,0);assert.equal(p.text('quests-none'),'Задания сменились. Читаю новые…');assert.equal(p.refreshed,1);
 p.pane.tick();p.pane.show();assert.equal(p.refreshed,1,'Asked once for one turn');
 // The new day's view arrives: its tasks, from nothing.
 p.clock=q.nextAt+1000;p.pane.update({owner:'me',nick:'Я',balance:0,quests:questView({quests:JSON.stringify({v:1,d:DAY,p:5}),quest_stood:0,daily_day:''},p.clock,{got:15,cost:249})});
 assert.equal(p.rows().length,3);assert.ok(p.rows().every(r=>r.count.startsWith('0/')));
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
 assert.ok(index.includes('<h2 id="quickPickTitle">Быстрая наклейка</h2><button class="quests-chip" id="questsChip" type="button" hidden></button><button class="charge-button" id="chargeButton" type="button" hidden></button>'));
 assert.match(index,/<dialog class="rules-dialog quests-dialog" id="questsDialog"><div class="dialog-head">.*<span id="questsBalance">0<\/span> ◎<\/span><button class="dialog-close" id="questsClose" aria-label="Закрыть">×<\/button><\/div><div class="rules-content quests-panel" id="questsPanel"><\/div><\/dialog>/);
 assert.ok(index.includes('<link rel="stylesheet" href="/quests.css">'));
 // The header keeps its seven entries: no eighth for this.
 assert.equal(index.slice(index.indexOf('<nav class="nav"'),index.indexOf('</nav>')).match(/class="nav-link/g).length,7);
 assert.match(app,/^import \{QUEST_WORDS,questsPanel,questsStale,streakFree,freeOdds,taskDone,tasksDone,badgeTag\} from '\.\/quests\.js';$/m);
 // Every account answer reaches the panel, in the page's own order of answers; the chip and the labels follow it.
 assert.match(app,/savePane\.update\(d\);avatarPane\.update\(d\);if\(d\.serverNow\)serverOffset=d\.serverNow-Date\.now\(\);questsPane\.update\(d\);/);
 assert.match(app,/shown:q=>\{const had=quests\?\.streak;quests=q;renderChip\(\);if\(had\?\.free!==q\?\.streak\.free\|\|had\?\.cost!==q\?\.streak\.cost\)renderFreeCases\(\);/);
 assert.ok(app.includes("b.textContent=stale?QUEST_WORDS.chipStale:QUEST_WORDS.chip(done,of);"));assert.ok(app.includes("b.classList.toggle('ready',waiting>0);"));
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
});
