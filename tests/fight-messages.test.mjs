import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {patched} from '../public/wall-data.js';
import {placementOutcome,pasteOutcome,ghostLook,CLUB_ZONE,RARITIES} from '../public/rules.js';

// A paste fights every live sticker under it (the owner's rule of 9 October 2026). What both clients do with the
// server's answer: the words the player reads, with the totals, and the wall corrected at once. Each client is read as
// text and its own place() is run on stand-ins, as in careless-player.test.mjs and xp-careless.test.mjs.
const app=await readFile('public/app.js','utf8'),xp=await readFile('public/xp.js','utf8'),html=await readFile('public/index.html','utf8'),css=await readFile('public/wallfirst.css','utf8');
const cut=(src,from,to)=>{const a=src.indexOf(from),b=src.indexOf(to,a+from.length);assert.ok(a>=0&&b>a,`still there: «${from}» … «${to}»`);return src.slice(a,b);};
const num=n=>Number(n||0).toLocaleString('ru-RU');
const fight=(id,damage,hp,maxHp,own)=>({id,damage,hp,maxHp,destroyed:hp===0,...(own?{own:true}:{})});
const on=(id,hp,extra={})=>({id,hp,maxHp:hp,owner:'other',...extra});
const reward=(bounty,today=bounty)=>({bounty,bountyToday:today,bountyCap:50});
// What the client's own code hands back is made in its own context: copied here, so it compares as plain values.
const plain=value=>JSON.parse(JSON.stringify(value));

// The main client's place() with one answer from the server and a wall of its own. way: how the wall is read when the
// answer comes: 'old' (from /api/wall: the list on the page is corrected, and the full read follows) or 'near' (by
// squares: the page's memory of the wall, wall-data.js, is told what changed, and a poll follows).
async function main(answer,wall=[],way='old'){
 const said={toasts:[],log:[],reads:0,told:[],waits:[],polls:0};
 const context={num,Map,Set,patched,performance:{now:()=>0},asked:p=>p,action:async()=>answer,toast:m=>said.toasts.push(m),eventLog:m=>said.log.push(m),
  wall:{legacy:way==='old',pasted:change=>said.told.push(change)},clearTimeout(){},setTimeout:(run,ms)=>{said.waits.push(ms);run();},sync(){said.polls++;},
  stickersCount:n=>`${n} стикеров`,SHIELDED_LIMIT:30,timeLeft:()=>'5 мин',now:()=>1000,disarm(){},unpin(){},updateStats(){},showTarget(){},loadWall(){said.reads++;},refused(){},drawSoon(){},$:()=>({})};
 runInNewContext(`let busy=false,armed='s',selected=null,club=false,placementsVersion=0,inventory={s:1},placements=[],fresh=null,nearSaid=0,pasteTimer,wallMode='${way}';const PASTE_POLL=2500;`+"const FRESH_GUARD=700,fx=[],stickers=new Map([['s',{name:'Пепе',hp:600}]]);"
  +cut(app,'const rewardText=','const images=')+cut(app,'async function place(p){','function card(s,owned)')
  +';this.run=async list=>{placements=list;await place({x:1,y:2});return {wall:Object.fromEntries(placements.map(p=>[p.id,p.hp])),version:placementsVersion,selected,fx:fx.map(f=>f.text),fresh};};',context);
 const out=plain(await context.run(wall.map(p=>({...p}))));return {...said,...out};
}
// The same for the XP client: balloons instead of toasts, «сила» instead of HP.
async function desk(answer,wall=[]){
 const said={balloons:[],log:[],errors:[]};
 const context={num,Map,Set,TypeError,performance:{now:()=>0},action:async()=>answer,acceptAccount(){},proposal:w=>w,status(){},outside:()=>false,barred:()=>false,refreshState:async()=>{},refused(){},inClubZone:()=>false,
  fail:(title,text)=>said.errors.push([title,text]),failTitle:(e,title)=>title,timeLeft:()=>'5 мин',now:()=>1000,balloon:(title,text)=>said.balloons.push([title,text]),say:(who,text)=>said.log.push(text),esc:s=>s,
  disarm(){},$:()=>({}),armedStats:()=>'',drawSoon(){},loadWall:async()=>{},previewStatus(){},renderClippy(){}};
 runInNewContext("let busy=false,armed='s',club=false,myPlaced=5,lastBare=false,inventory={s:1},placements=[],fresh=null,pin=null;const FRESH_GUARD=700,fx=[],stickers=new Map([['s',{name:'Пепе',hp:600}]]),OUTCOME_COLOR={},CLUB_REFUSAL='',OUTSIDE_STATUS='',BARE_NOTE='Без защиты.';"
  +cut(xp,'const rewardText=','async function place(w){')+cut(xp,'async function place(w){',"$('#caption button').onclick")
  +';this.run=async list=>{placements=list;await place({x:1,y:2});return {wall:Object.fromEntries(placements.map(p=>[p.id,p.hp])),fx:fx.map(f=>f.text),fresh};};',context);
 const out=plain(await context.run(wall.map(p=>({...p}))));return {...said,...out};
}
// The owner's four examples as the server answers them.
const EPIC={kind:'conquer',placement:{id:'new',hp:2880,maxHp:3000,shieldUntil:9000},damage:30,serverNow:1000,fights:['c4','c3','c2','c1'].map(id=>fight(id,30,0,30)),removed:['c2','c3'],...reward(40)};
const COMMON={kind:'attack',targetId:'fresher',damage:30,hp:0,maxHp:30,destroyed:true,fights:[fight('fresher',30,0,30)],untouched:1,removed:[],...reward(10),serverNow:1000};
const RARE={kind:'attack',targetId:'rare',damage:570,hp:30,maxHp:600,destroyed:false,fights:[fight('common',30,0,30),fight('rare',570,30,600)],untouched:0,removed:[],...reward(10),serverNow:1000};
const LEGENDARY={kind:'conquer',placement:{id:'new',hp:9000,maxHp:15000,shieldUntil:9000},damage:600,serverNow:1000,fights:Array.from({length:10},(_,i)=>fight('r'+i,600,0,600)),removed:[],...reward(50)};

test('main client: after a paste that fought several stickers the message gives the totals, in the words it always used',async()=>{
 let r=await main(EPIC);
 assert.deepEqual(r.toasts,[`Стикер наклеен после победы: ${num(2880)} / ${num(3000)} HP. Уничтожено стикеров: 4. +40 ◎ за уничтоженные чужие стикеры.`]);
 assert.deepEqual(r.log,[`Победа: «Пепе» наклеен с ${num(2880)} HP`,'Награда: +40 ◎ за уничтоженные стикеры']);assert.deepEqual(r.fx,[`${num(2880)} HP`]);assert.equal(r.selected,'new');
 r=await main(COMMON);
 assert.deepEqual(r.toasts,['Оба стикера потеряли все HP. Остались нетронутые стикеры: 1. +10 ◎ за уничтоженный чужой стикер.']);assert.deepEqual(r.fx,['−30 HP']);
 r=await main(RARE);
 assert.deepEqual(r.toasts,['Твой стикер сгорел. Уничтожено стикеров: 1. Следующий потерял 570 HP, у него осталось 30 HP. +10 ◎ за уничтоженный чужой стикер.']);
 assert.deepEqual(r.log,['Атака: Пепе, −600 HP','Награда: +10 ◎ за уничтоженный стикер']);assert.deepEqual(r.fx,['−600 HP']);
 r=await main(LEGENDARY);
 assert.deepEqual(r.toasts,[`Стикер наклеен после победы: ${num(9000)} / ${num(15000)} HP. Уничтожено стикеров: 10. +50 ◎ за уничтоженные чужие стикеры. Дневной лимит наград исчерпан.`]);
 // One sticker under the paste: the three sentences the client had before, word for word.
 r=await main({kind:'attack',targetId:'t',damage:30,hp:0,maxHp:30,destroyed:true,fights:[fight('t',30,0,30)],untouched:0,removed:[],...reward(10),serverNow:1000});
 assert.deepEqual(r.toasts,['Оба стикера потеряли все HP. Клеить поверх можно сразу. +10 ◎ за уничтоженный чужой стикер.']);
 r=await main({kind:'attack',targetId:'t',damage:30,hp:570,maxHp:600,destroyed:false,fights:[fight('t',30,570,600)],untouched:0,removed:[],serverNow:1000});
 assert.deepEqual(r.toasts,['Твой стикер сгорел: −30 HP цели. У неё осталось 570 HP.']);
 r=await main({kind:'conquer',placement:{id:'new',hp:570,maxHp:600,shieldUntil:9000},damage:30,serverNow:1000,fights:[fight('t',30,0,30)],removed:[],...reward(10)});
 assert.deepEqual(r.toasts,['Стикер наклеен после победы: 570 / 600 HP. +10 ◎ за уничтоженный чужой стикер.']);
 // Several burned and the new one with them, nothing left alive under it: the place is free, and the message says so.
 r=await main({kind:'attack',targetId:'b',damage:30,hp:0,maxHp:30,destroyed:true,fights:[fight('a',30,0,30),fight('b',30,0,30)],untouched:0,removed:[],...reward(20),serverNow:1000});
 assert.deepEqual(r.toasts,['Твой стикер сгорел. Уничтожено стикеров: 2. Клеить поверх можно сразу. +20 ◎ за уничтоженные чужие стикеры.']);
 // The same with a live sticker it never reached: the place is not free, and the message does not say it is.
 r=await main({kind:'attack',targetId:'b',damage:30,hp:0,maxHp:30,destroyed:true,fights:[fight('a',30,0,30),fight('b',30,0,30)],untouched:2,removed:[],...reward(20),serverNow:1000});
 assert.deepEqual(r.toasts,['Твой стикер сгорел. Уничтожено стикеров: 2. Остались нетронутые стикеры: 2. +20 ◎ за уничтоженные чужие стикеры.']);
 // Rewards: one's own stickers pay nothing and are not mentioned; three of another player's with 20 coins left of the
 // day's 50 pay 20, and the message says the limit is reached; past the limit the old sentence stands.
 r=await main({kind:'conquer',placement:{id:'new',hp:540,maxHp:600,shieldUntil:9000},damage:30,serverNow:1000,fights:[fight('a',30,0,30,true),fight('b',30,0,30,true)],removed:[]});
 assert.deepEqual(r.toasts,['Стикер наклеен после победы: 540 / 600 HP. Уничтожено стикеров: 2.']);assert.equal(r.log.length,1);
 r=await main({kind:'conquer',placement:{id:'new',hp:480,maxHp:600,shieldUntil:9000},damage:30,serverNow:1000,fights:[fight('a',30,0,30),fight('b',30,0,30,true),fight('c',30,0,30),fight('d',30,0,30)],removed:[],...reward(20,50)});
 assert.deepEqual(r.toasts,['Стикер наклеен после победы: 480 / 600 HP. Уничтожено стикеров: 4. +20 ◎ за уничтоженные чужие стикеры. Дневной лимит наград исчерпан.']);
 r=await main({kind:'conquer',placement:{id:'new',hp:540,maxHp:600,shieldUntil:9000},damage:30,serverNow:1000,fights:[fight('a',30,0,30),fight('b',30,0,30)],removed:[],...reward(0,50)});
 assert.deepEqual(r.toasts,['Стикер наклеен после победы: 540 / 600 HP. Уничтожено стикеров: 2. Дневной лимит наград за уничтожение исчерпан.']);
 // Past the limit of shielded stickers the note about the missing shield is still added.
 r=await main({...EPIC,placement:{...EPIC.placement,shieldUntil:1000}});assert.match(r.toasts[0],/Уничтожено стикеров: 4\. \+40 ◎ за уничтоженные чужие стикеры\. Под щитом уже 30 стикеров — этот наклеен без щита\.$/);
 // A shield turned the sticker away: nothing was fought, the message is the old one.
 r=await main({kind:'shield',target:{id:'guard',shieldUntil:5000},serverNow:1000},[on('guard',30)]);assert.deepEqual(r.toasts,['Щит ещё 5 мин. Стикер сохранён.']);assert.equal(r.version,0);assert.deepEqual(r.wall,{guard:30});
});

test('main client: the wall is corrected at once from the answer: every sticker fought, the destroyed, the erased, the new one',async()=>{
 const wall=[on('c1',30),on('c2',30),on('c3',30),on('c4',30),on('aside',600)];
 let r=await main(EPIC,wall);
 // c2 and c3 were erased by the server (fully covered); c1 and c4 stay, destroyed; a sticker the paste did not touch is as it was.
 assert.deepEqual(r.wall,{c1:0,c4:0,aside:600,new:2880});assert.equal(r.version,1);assert.equal(r.reads,1,'and the full read follows');
 r=await main(RARE,[on('rare',600),on('common',30),on('aside',30)]);
 assert.deepEqual(r.wall,{rare:30,common:0,aside:30});assert.equal(r.version,1);
 r=await main(COMMON,[on('older',30),on('fresher',30)]);assert.deepEqual(r.wall,{older:30,fresher:0});
 // A spent sticker's answer can name stickers erased too (destroyed under others): they go at once.
 r=await main({...RARE,removed:['common','stale']},[on('rare',600),on('common',30),on('stale',0),on('aside',30)]);assert.deepEqual(r.wall,{rare:30,aside:30});
 // A sticker the page does not have (out of its view) is simply not there to correct.
 r=await main(LEGENDARY,[on('r3',600),on('aside',30)]);assert.deepEqual(r.wall,{r3:0,aside:30,new:9000});
 // The sticker an answer put on the wall is remembered for 0.7 s from that answer (the stand-in clock stands at 0):
 // the next press on it pastes nothing (careless-player.test.mjs). An answer that pasted nothing leaves no such mark:
 // a spent sticker or one a shield turned away may be followed by the next at once, on the same spot.
 assert.deepEqual(r.fresh,{id:'new',until:700});
 r=await main({kind:'place',placement:{id:'plain',hp:600,maxHp:600,shieldUntil:1000},serverNow:1000});assert.deepEqual(r.fresh,{id:'plain',until:700});
 // Read by squares, the same change goes to the page's memory of the wall, which shows it and keeps it against a
 // square that comes as it was a moment before; and in place of the full read a poll follows 2.5 seconds later,
 // when the server's own picture of the versions has the paste in it.
 r=await main(EPIC,wall,'near');
 assert.deepEqual(plain(r.told),[{placement:{ownerClub:false,extensions:0,...EPIC.placement},gone:['c2','c3'],left:[['c4',0],['c3',0],['c2',0],['c1',0]]}]);
 assert.deepEqual([r.reads,r.waits,r.polls],[0,[2500],1]);assert.deepEqual(r.fresh,{id:'new',until:700});assert.equal(r.selected,'new');
 r=await main(RARE,[],'near');assert.deepEqual(plain(r.told),[{placement:null,gone:[],left:[['common',0],['rare',30]]}]);assert.equal(r.fresh,null);
 // A shield turned the paste away: nothing changed on the wall, nothing is told, and the poll still follows.
 r=await main({kind:'shield',target:{id:'t',shieldUntil:5000},serverNow:1000},[],'near');assert.deepEqual(plain(r.told),[]);assert.deepEqual(r.waits,[2500]);
 r=await main(EPIC,wall);assert.deepEqual([r.told.length,r.waits.length,r.polls,r.reads],[0,0,0,1],'The old way: the page\'s own list, and the full read');
 for(const answer of [RARE,COMMON,{kind:'shield',target:{id:'guard',shieldUntil:5000},serverNow:1000}])assert.equal((await main(answer,[on('rare',600),on('common',30),on('fresher',30),on('guard',30)])).fresh,null,answer.kind);
 // The same answer shown twice (a repeat after a lost connection) leaves one copy of the new sticker.
 r=await main(EPIC,[on('new',2880),on('c1',0)]);assert.deepEqual(r.wall,{c1:0,new:2880});
 // An answer stored before a paste could fight several has no list of fights: its one target is corrected, the message is the old one.
 r=await main({kind:'attack',targetId:'t',damage:30,hp:570,maxHp:600,destroyed:false,removed:[],serverNow:1000},[on('t',600)]);
 assert.deepEqual(r.wall,{t:570});assert.deepEqual(r.toasts,['Твой стикер сгорел: −30 HP цели. У неё осталось 570 HP.']);
 r=await main({kind:'conquer',placement:{id:'new',hp:570,maxHp:600,shieldUntil:9000},damage:30,removed:['t'],bounty:10,bountyToday:10,bountyCap:50,serverNow:1000},[on('t',30)]);
 assert.deepEqual(r.wall,{new:570});assert.deepEqual(r.toasts,['Стикер наклеен после победы: 570 / 600 HP. +10 ◎ за уничтоженный чужой стикер.']);
 // A plain paste: nothing fought, the new sticker added, no message of a fight.
 r=await main({kind:'place',placement:{id:'new',hp:600,maxHp:600,shieldUntil:9000},damage:0,fights:[],removed:[],serverNow:1000},[on('aside',30)]);
 assert.deepEqual(r.wall,{aside:30,new:600});assert.deepEqual(r.toasts,[]);assert.deepEqual(r.log,['Наклеен «Пепе» на стену']);
});

test('xp client: the same answers in its own words, and the same correction of the wall',async()=>{
 let r=await desk(EPIC,[on('c1',30),on('c2',30),on('c3',30),on('c4',30),on('aside',600)]);
 assert.deepEqual(r.balloons,[['Награда за победу',`Уничтожено стикеров: 4. Твой стикер наклеен с силой ${num(2880)} из ${num(3000)}. +40 ◎ за уничтоженные чужие стикеры.`]]);
 assert.deepEqual(r.log,['наклеил <b>Пепе</b>','получил <b>+40 ◎</b> за уничтоженные стикеры']);assert.deepEqual(r.fx,[`ПОБЕДА · ${num(2880)}`]);assert.deepEqual(r.wall,{c1:0,c4:0,aside:600,new:2880});
 r=await desk(COMMON,[on('older',30),on('fresher',30)]);
 assert.deepEqual(r.balloons,[['Оба стикера сгорели','Остались нетронутые стикеры: 1. +10 ◎ за уничтоженный чужой стикер.']]);assert.deepEqual(r.wall,{older:30,fresher:0});
 r=await desk(RARE,[on('rare',600),on('common',30)]);
 assert.deepEqual(r.balloons,[['Твой стикер сгорел','Уничтожено стикеров: 1. У следующего осталось 30 силы. +10 ◎ за уничтоженный чужой стикер.']]);
 assert.deepEqual(r.log,['ударил стикером <b>Пепе</b>: −600','получил <b>+10 ◎</b> за уничтоженный стикер']);assert.deepEqual(r.fx,['−600']);assert.deepEqual(r.wall,{rare:30,common:0});
 r=await desk(LEGENDARY);
 assert.deepEqual(r.balloons,[['Награда за победу',`Уничтожено стикеров: 10. Твой стикер наклеен с силой ${num(9000)} из ${num(15000)}. +50 ◎ за уничтоженные чужие стикеры. Дневной лимит наград исчерпан.`]]);
 // One sticker under the paste: the balloons the client had before.
 r=await desk({kind:'attack',targetId:'t',damage:30,hp:0,maxHp:30,destroyed:true,fights:[fight('t',30,0,30)],untouched:0,removed:[],...reward(10),serverNow:1000});
 assert.deepEqual(r.balloons,[['Оба стикера сгорели','Место теперь свободно. +10 ◎ за уничтоженный чужой стикер.']]);
 r=await desk({kind:'attack',targetId:'t',damage:30,hp:570,maxHp:600,destroyed:false,fights:[fight('t',30,570,600)],untouched:0,removed:[],serverNow:1000});
 assert.deepEqual(r.balloons,[['Удар прошёл','Твой стикер сгорел, у цели осталось 570 силы.']]);
 // Several burned with the new one: free place or not, as the server says.
 const tie={kind:'attack',targetId:'b',damage:30,hp:0,maxHp:30,destroyed:true,fights:[fight('a',30,0,30),fight('b',30,0,30)],removed:[],...reward(20),serverNow:1000};
 r=await desk({...tie,untouched:0});assert.deepEqual(r.balloons,[['Твой стикер сгорел','Уничтожено стикеров: 2. Место теперь свободно. +20 ◎ за уничтоженные чужие стикеры.']]);
 r=await desk({...tie,untouched:3});assert.deepEqual(r.balloons,[['Твой стикер сгорел','Уничтожено стикеров: 2. Остались нетронутые стикеры: 3. +20 ◎ за уничтоженные чужие стикеры.']]);
 // A win over one's own sticker, and one past the day's limit: the strength left is said either way.
 r=await desk({kind:'conquer',placement:{id:'new',hp:570,maxHp:600,shieldUntil:9000},damage:30,serverNow:1000,fights:[fight('t',30,0,30,true)],removed:[]});
 assert.deepEqual(r.balloons,[['Победа','Твой стикер наклеен с силой 570 из 600.']]);
 r=await desk({kind:'conquer',placement:{id:'new',hp:540,maxHp:600,shieldUntil:9000},damage:30,serverNow:1000,fights:[fight('a',30,0,30),fight('b',30,0,30)],removed:[],...reward(0,50)});
 assert.deepEqual(r.balloons,[['Победа без награды','Уничтожено стикеров: 2. Твой стикер наклеен с силой 540 из 600. Дневной лимит наград за уничтожение исчерпан.']]);
 r=await desk({...EPIC,placement:{...EPIC.placement,shieldUntil:1000}});assert.equal(r.balloons.length,1,'one balloon at a time: the note about protection goes into the victory\'s');assert.match(r.balloons[0][1],/чужие стикеры\. Без защиты\.$/);assert.deepEqual(r.log[0],'наклеил <b>Пепе</b> — без защиты');
 // A plain paste and a shield: as before.
 r=await desk({kind:'place',placement:{id:'new',hp:600,maxHp:600,shieldUntil:9000},damage:0,fights:[],removed:[],serverNow:1000},[on('aside',30)]);assert.deepEqual(r.balloons,[]);assert.deepEqual(r.wall,{aside:30,new:600});
 r=await desk({kind:'shield',target:{id:'guard',shieldUntil:5000},serverNow:1000},[on('guard',30)]);assert.equal(r.balloons.length,0);assert.equal(r.errors.length,1);assert.deepEqual(r.wall,{guard:30});
 // An answer stored before the rule: the one target is corrected, the balloon is the old one.
 r=await desk({kind:'attack',targetId:'t',damage:30,hp:570,maxHp:600,destroyed:false,removed:[],serverNow:1000},[on('t',600)]);assert.deepEqual(r.wall,{t:570});assert.deepEqual(r.balloons,[['Удар прошёл','Твой стикер сгорел, у цели осталось 570 силы.']]);
 assert.ok(!/[^а-яё]щит/i.test(r.balloons.flat().join(' ')));
 // The sticker an answer put on the wall is remembered for 0.7 s (the stand-in clock stands at 0), as in the main
 // client: the next press on it pastes nothing (xp-careless.test.mjs). A spent sticker leaves no such mark.
 assert.deepEqual((await desk(EPIC,[on('c1',30)])).fresh,{id:'new',until:700});
 assert.equal((await desk(RARE,[on('rare',600),on('common',30)])).fresh,null);
});

test('the sticker in hand: refused in the club\'s quarter for one who is not a member, lost when its fight burns it, fine otherwise',()=>{
 const at=(x,y)=>({x,y,size:100,rotation:0}),placed=(rarity,hp=RARITIES[rarity].hp,shieldUntil=0)=>[{...at(500,500),id:'t',rarity,layer:1,hp,maxHp:RARITIES[rarity].hp,shieldUntil}],common={rarity:'common',hp:RARITIES.common.hp},rare={rarity:'rare',hp:RARITIES.rare.hp};
 const look=(spot,list,s,member)=>ghostLook(pasteOutcome(spot,list,s,10,member)),inside=at(CLUB_ZONE.x0+500,CLUB_ZONE.y0+500);
 // The quarter: a non-member is refused whatever lies there, as the server refuses before it looks; a member is not.
 assert.deepEqual(pasteOutcome(inside,[],common,10,false),{kind:'club'});assert.equal(look(inside,[],common,false),'refused');assert.equal(look(inside,[],common,true),'fine');
 assert.equal(look(at(CLUB_ZONE.x0+20,CLUB_ZONE.y0+500),[],common,false),'refused');assert.equal(look(at(CLUB_ZONE.x0-50,CLUB_ZONE.y0+500),[],common,false),'fine');
 // Outside it the look is the rules' own outcome: as much HP or more under the sticker burns it, a shield refuses.
 assert.equal(look(at(500,500),[],common,false),'fine');
 assert.equal(look(at(500,500),placed('common'),common,false),'lost');assert.equal(look(at(500,500),placed('rare'),common,false),'lost');
 assert.equal(look(at(500,500),placed('common'),rare,false),'fine');assert.equal(look(at(500,500),placed('common',RARITIES.common.hp,99),rare,false),'refused');
 for(const [list,s] of [[placed('common'),common],[placed('common'),rare],[[],common]])assert.deepEqual(pasteOutcome(at(500,500),list,s,10,false),placementOutcome(at(500,500),list,s,10));
});
test('with a sticker in hand both clients outline every sticker it would fight, and the xp status bar counts them',()=>{
 // Outlines only: one for each fight the rules foresee, in the colour of the outcome; with a shield, the one sticker whose shield it is.
 // The main client has three looks (ghostLook): green, pasted; violet, refused (a shield, the club's quarter); red, the sticker burns.
 const inHand=cut(app,' const inked=at=>{const p=proposal(at);','\n');
 assert.ok(app.includes("const GHOST={fine:'#45b585',refused:'#bd74f4',lost:'#e5484d'};"));
 assert.ok(app.includes("const outcomeAt=at=>pasteOutcome(proposal(at),placements,stickers.get(armed),now(),club);"));
 assert.match(inHand,/const result=outcomeAt\(at\),look=ghostLook\(result\),color=GHOST\[look\];if\(look==='lost'\)drawLost\(p,color\);else\{drawImage\(p,\.65\);ctx\.setLineDash\(\[5,4\]\);footprint\(p,color,true\);\}/);
 assert.match(inHand,/ctx\.setLineDash\(\[2,3\]\);for\(const f of result\.fights\|\|\(result\.target\?\[result\]:\[\]\)\)footprint\(f\.target,color\);ctx\.setLineDash\(\[\]\);return result;\};$/);
 // A sticker that will burn is drawn like any sticker in hand, in red dashes, with a small flame on its corner: a drawn path, no words, no tint.
 const lost=cut(app,'function drawLost(p,color){','\nfunction footprint(');
 assert.ok(lost.includes('drawImage(p,.65);ctx.save();ctx.setLineDash([5,4]);footprint(p,color,true);'));
 assert.ok(lost.includes('h=Math.max(16,Math.min(30,side/3))')&&lost.includes('flamePath(FLAME,x,y,w,h);')&&lost.includes("ctx.strokeStyle='#fff';"));
 assert.ok(!/fillText|strokeText|globalAlpha|lineTo/.test(lost));
 // Under a mouse the bar of the sticker in hand says it in a line of its own, written only when it changes, never while a paste is pinned.
 assert.ok(app.includes("const held=inHand()?inked(world(pointer.x,pointer.y)):null;showBurn(held&&mouseHand&&!pin&&ghostLook(held)==='lost'?'Стикер сгорит':'');"));
 assert.ok(app.includes("function showBurn(text){const line=$('#armedBurn');if(line.textContent!==text)line.textContent=text;if(line.hidden!==!text)line.hidden=!text;}"));
 assert.ok(app.includes("function disarm(){armed=null;pin=null;renderPlan();showBurn('');"));
 assert.match(css,/\.placement-tools \.armed-burn\{margin-top:3px;color:#ff7b7f;/);assert.match(css,/\.placement-tools>div\{display:flex;flex-direction:column;justify-content:center;min-height:50px\}/);
 assert.match(xp,/if\(!closed\)\{ctx\.setLineDash\(\[2,3\]\);for\(const t of result\.fights\?result\.fights\.map\(f=>f\.target\):\[result\.target\]\)outline\(t,stroke\);\}/);
 // The owner's standing decision: nothing is drawn over the wall to foretell the outcome. No text is drawn with the sticker in hand.
 assert.ok(!/fillText|strokeText/.test(inHand));
 assert.ok(!/fillText|strokeText/.test(cut(xp,' const inked=at=>{\n',' const ts=performance.now();')));
 // The xp status bar, which said the outcome in words before, now says it for all the fights.
 const lines=[],spot={x:500,y:500,size:100,rotation:0},placed=(id,rarity,layer,hp=RARITIES[rarity].hp)=>({...spot,id,rarity,layer,hp,maxHp:RARITIES[rarity].hp,shieldUntil:0});
 const plural=(n,one,few,many)=>{const a=n%10,b=n%100;return a===1&&b!==11?one:a>=2&&a<=4&&(b<10||b>=20)?few:many;};
 const context={num,plural,placementOutcome,status:t=>lines.push(t),outside:()=>false,barred:()=>false,now:()=>10,timeLeft:()=>'5 мин',proposal:()=>spot,freeSpot:()=>'Свободно.'};
 // What it says of a place is one function, forecast(): the bar under the pointer and the wait for a second tap both say it.
 assert.match(xp,/\nfunction previewStatus\(w\)\{status\(forecast\(w\)\);\}\nfunction forecast\(w\)\{\n/);
 runInNewContext("let armed='s',placements=[];const stickers=new Map(),OUTSIDE_STATUS='',CLUB_STATUS='';"+cut(xp,'function previewStatus(w){','// Protection is the server')+';this.say=(rarity,hp,list)=>{stickers.set("s",{rarity,hp});placements=list;previewStatus({});};',context);
 const say=(rarity,list)=>{context.say(rarity,RARITIES[rarity].hp,list);return lines.pop();};
 assert.equal(say('epic',[1,2,3,4].map(i=>placed('c'+i,'common',i))),`Победа: твой стикер уничтожит 4 стикера и встанет сюда с силой ${num(2880)} из ${num(3000)}.`);
 // A common over two commons burns with the fresher one, and the older one under it is never reached: the line used
 // to say «цель потеряет 30 силы, останется 0» and nothing of either. Now it says what the balloon will say.
 assert.equal(say('common',[placed('a','common',1),placed('b','common',2)]),'Атака: твой стикер и цель сгорят оба. Останутся нетронутые стикеры: 1.');
 assert.equal(say('common',[placed('b','common',2)]),'Атака: твой стикер и цель сгорят оба. Место освободится.');
 assert.equal(say('rare',[placed('r','rare',3),placed('c','common',2),placed('d','common',1)]),'Атака: твой стикер и цель сгорят оба. Останутся нетронутые стикеры: 2.');
 assert.equal(say('rare',[placed('c','common',3),placed('e','epic',2,570),placed('d','common',1)]),'Атака: твой стикер уничтожит 2 стикера и сгорит сам. Останутся нетронутые стикеры: 1.');
 assert.equal(say('rare',[placed('c','common',3),placed('e','epic',2,570)]),'Атака: твой стикер уничтожит 2 стикера и сгорит сам. Место освободится.');
 // The target survives: what it loses and what it keeps, in words that read right for any number (a common takes 1 off a legendary).
 assert.equal(say('common',[placed('r','rare',1)]),'Атака: твой стикер сгорит, сила цели упадёт на 30, до 570.');
 assert.equal(say('common',[placed('l','legendary',1)]),`Атака: твой стикер сгорит, сила цели упадёт на 1, до ${num(14999)}.`);
 assert.ok(!/потеряет \$\{num\(out\.damage\)\} силы/.test(xp),'«потеряет 1 силы» is gone');
 assert.equal(say('rare',[placed('r','rare',1),placed('c','common',2)]),'Атака: твой стикер уничтожит 1 стикер и сгорит, у следующего останется 30 силы.');
 assert.equal(say('legendary',Array.from({length:10},(_,i)=>placed('r'+i,'rare',i+1))),`Победа: твой стикер уничтожит 10 стикеров и встанет сюда с силой ${num(9000)} из ${num(15000)}.`);
 assert.equal(say('rare',[placed('a','rare',1,570),placed('c','common',2)]),'Атака: твой стикер уничтожит 2 стикера и сгорит сам. Место освободится.');
 assert.equal(say('rare',[placed('c','common',1)]),'Победа: твой стикер встанет сюда с силой 570 из 600.');
 assert.equal(say('rare',[]),'Свободно.');
 assert.equal(say('rare',[{...placed('c','common',1),shieldUntil:99}]),'Тут защита ещё 5 мин — стикер не потратится.');
});

test('main client: what a paste that waits for its second tap will do is said in the bar of the sticker in hand, in the words of the toast that follows it',()=>{
 const spot={x:500,y:500,size:100,rotation:0},placed=(id,rarity,layer,hp=RARITIES[rarity].hp)=>({...spot,id,rarity,layer,hp,maxHp:RARITIES[rarity].hp,shieldUntil:0});
 const bar={pinned:false,aloft:false,place:'low',classList:{toggle:(c,on)=>{assert.equal(c,'pinned');bar.pinned=on;},add:c=>{assert.equal(c,'aloft');bar.aloft=true;},remove:c=>{assert.equal(c,'aloft');bar.aloft=false;}}},line={hidden:true,textContent:''};
 // covered: where the waiting sticker would be under the bar: 'low' (the bar's own place), 'both', or nowhere.
 let covered='';
 // far: the wall is too far away to paste on. clock: the page's own, for the few seconds the bar says the wall has come near.
 let far=false,clock=10000;
 const context={num,timeLeft:()=>'5 мин',$:id=>id==='#armedPlan'?line:id==='#placementTools'?bar:assert.fail(id),stickers:new Map(),overPin:b=>{assert.equal(b,bar);assert.ok(context.waits(),'Asked only while a sticker waits');return covered==='both'||covered==='low'&&!bar.aloft;},farNow:()=>far,performance:{now:()=>clock}};
 runInNewContext("let armed=null,pin=null,wall=[],nearSaid=0;const outcomeAt=()=>judge(stickers.get(armed),wall);"+cut(app,'function fightPlan(out,s){','\nasync function place(p){')
  +';this.plan=fightPlan;this.call=PIN_CALL;this.calls={FAR_CALL,NEAR_CALL};this.waits=()=>!!pin;this.show=(id,at,list)=>{armed=id;pin=at;wall=list;renderPlan();};this.came=until=>{nearSaid=until;};',context);
 context.judge=(s,list)=>placementOutcome(spot,list,s,10);
 const plan=(rarity,list)=>context.plan(placementOutcome(spot,list,{rarity,hp:RARITIES[rarity].hp},10),{hp:RARITIES[rarity].hp});
 // A win: what the sticker keeps, and how many it destroys when more than one.
 assert.equal(plan('epic',[1,2,3,4].map(i=>placed('c'+i,'common',i))),`Стикер встанет после победы: ${num(2880)} / ${num(3000)} HP. Уничтожит стикеров: 4.`);
 assert.equal(plan('rare',[placed('c','common',1)]),'Стикер встанет после победы: 570 / 600 HP.');
 // A spent sticker: with the one it reached, with the live ones it never got to, with what the last one keeps.
 assert.equal(plan('common',[placed('a','common',1),placed('b','common',2)]),'Оба стикера потеряют все HP. Останутся нетронутые стикеры: 1.');
 assert.equal(plan('common',[placed('b','common',2)]),'Оба стикера потеряют все HP.');
 assert.equal(plan('common',[placed('r','rare',1)]),'Твой стикер сгорит: −30 HP цели. У неё останется 570 HP.');
 assert.equal(plan('rare',[placed('r','rare',1),placed('c','common',2)]),'Твой стикер сгорит. Уничтожит стикеров: 1. Следующий потеряет 570 HP, у него останется 30 HP.');
 assert.equal(plan('rare',[placed('a','rare',1,570),placed('c','common',2)]),'Твой стикер сгорит. Уничтожит стикеров: 2.');
 assert.equal(plan('rare',[placed('c','common',3),placed('e','epic',2,570),placed('d','common',1)]),'Твой стикер сгорит. Уничтожит стикеров: 2. Останутся нетронутые стикеры: 1.');
 // They are the toast's own sentences, said beforehand: the same scene pasted gives them in the past tense.
 const past=text=>text.replace('Стикер встанет после победы','Стикер наклеен после победы').replace('Уничтожит стикеров','Уничтожено стикеров').replace('Твой стикер сгорит','Твой стикер сгорел').replace('потеряют все HP','потеряли все HP').replace('Следующий потеряет','Следующий потерял').replace('останется','осталось').replace('Останутся нетронутые','Остались нетронутые');
 assert.equal(past(plan('epic',[1,2,3,4].map(i=>placed('c'+i,'common',i)))),`Стикер наклеен после победы: ${num(2880)} / ${num(3000)} HP. Уничтожено стикеров: 4.`);
 assert.equal(past(plan('common',[placed('r','rare',1)])),'Твой стикер сгорел: −30 HP цели. У неё осталось 570 HP.');
 assert.equal(past(plan('rare',[placed('r','rare',1),placed('c','common',2)])),'Твой стикер сгорел. Уничтожено стикеров: 1. Следующий потерял 570 HP, у него осталось 30 HP.');
 assert.equal(past(plan('common',[placed('a','common',1),placed('b','common',2)])),'Оба стикера потеряли все HP. Остались нетронутые стикеры: 1.');
 // The wall changed while the paste waited: the bar says what is there now. The second tap sends the paste all the same.
 assert.equal(plan('rare',[]),'Здесь теперь свободно.');
 assert.equal(plan('rare',[{...placed('c','common',1),shieldUntil:99}]),'Здесь теперь щит ещё 5 мин: стикер не наклеится.');
 // The bar: one more row while a paste waits, with the plan and the way to make the paste; gone with the wait.
 assert.equal(context.call,'Коснись стикера ещё раз, чтобы наклеить.');
 context.stickers.set('s',{rarity:'rare',hp:600});
 context.show('s',{x:500,y:500},[placed('a','common',1),placed('b','common',2)]);
 assert.equal(line.hidden,false);assert.equal(bar.pinned,true);assert.equal(line.textContent,'Стикер встанет после победы: 540 / 600 HP. Уничтожит стикеров: 2. Коснись стикера ещё раз, чтобы наклеить.');
 assert.equal(bar.aloft,false,'The sticker is clear of the bar: the bar stays where it always is');
 // The bar, taller by that row, would lie over the waiting sticker: it stands at the top of the wall instead. Over it
 // there too (a wall too small for both): it stays where it was. Dragged clear again: back to its place.
 covered='low';context.show('s',{x:500,y:500},[placed('a','common',1)]);assert.equal(bar.aloft,true);
 covered='both';context.show('s',{x:500,y:500},[placed('a','common',1)]);assert.equal(bar.aloft,false);
 covered='low';context.show('s',{x:500,y:500},[placed('a','common',1)]);assert.equal(bar.aloft,true);
 covered='';context.show('s',{x:500,y:500},[placed('a','common',1)]);assert.equal(bar.aloft,false);
 covered='low';context.show('s',null,[]);assert.equal(line.hidden,true);assert.equal(bar.pinned,false);assert.equal(line.textContent,'');assert.equal(bar.aloft,false,'Nothing waits: the bar is as it always was');covered='';
 context.show(null,{x:500,y:500},[]);assert.equal(line.hidden,true,'No sticker in hand: nothing waits');
 // The same row says what a far wall has to say (the owner's decision of 11 October 2026): with a sticker in hand
 // over a wall too far away to paste on, that a press brings the wall closer; and for a few seconds after such a
 // press, that the wall has come and the next press pastes.
 far=true;context.show('s',null,[]);
 assert.equal(line.hidden,false);assert.equal(bar.pinned,true);assert.equal(line.textContent,'Отсюда стикер не наклеить: стена слишком далеко. Нажми на неё — она приблизится к этому месту.');assert.equal(bar.aloft,false);
 covered='low';context.show('s',{x:500,y:500},[placed('a','common',1)]);assert.equal(line.textContent,context.calls.FAR_CALL,'Far out no paste waits, whatever was pinned before');assert.equal(bar.aloft,false);covered='';
 far=false;context.came(clock+6000);context.show('s',null,[]);assert.equal(line.textContent,'Стена приблизилась. Теперь нажми туда, куда наклеить стикер.');assert.equal(bar.pinned,true);
 context.show('s',{x:500,y:500},[placed('a','common',1)]);assert.match(line.textContent,/Коснись стикера ещё раз, чтобы наклеить\.$/,'A paste that waits is said first');
 clock+=6000;context.show('s',null,[]);assert.equal(line.hidden,true,'Said for six seconds');assert.equal(bar.pinned,false);
 far=true;context.show(null,null,[]);assert.equal(line.hidden,true,'An empty hand is told nothing');far=false;
 // Nothing of it is written over the wall: the wall gets the sticker and the outlines, as with the pointer.
 assert.ok(!/fillText|strokeText/.test(cut(app,' const inked=at=>{','\n')));
});

test('a sticker pasted without a shield is not said to have had one that ended',()=>{
 // The wall gives each sticker the time it was pasted and the time its shield ends: past the limit of shielded
 // stickers the two are the same moment.
 const at=1000,line={};
 runInNewContext(cut(app,'const shieldLine=','\n')+';this.say=shieldLine;',Object.assign(line,{now:()=>at+60000,timeLeft:ms=>Math.ceil(ms/60000)+' мин'}));
 assert.equal(line.say({placedAt:at,shieldUntil:at,hp:30}),'Без щита · можно атаковать');
 assert.equal(line.say({placedAt:at,shieldUntil:at+30000,hp:30}),'Щит закончился · можно атаковать');
 assert.equal(line.say({placedAt:at,shieldUntil:at+180000,hp:30}),'Щит ещё 2 мин');
 assert.equal(line.say({placedAt:at,shieldUntil:at,hp:0}),'Открыт для переклейки');
 // A sticker the page was not told the paste time of (an answer stored before the wall gave it) is said as before.
 assert.equal(line.say({shieldUntil:at,hp:30}),'Щит закончился · можно атаковать');
 assert.ok(app.includes('<p>${shieldLine(p)}</p>'),'The card of a sticker says this line');
 // XP says it in its own words, in the tip and in the sheet of a sticker.
 const own={};runInNewContext(cut(xp,'const bare=','\n')+';this.bare=bare;',own);
 assert.equal(own.bare({placedAt:at,shieldUntil:at}),true);assert.equal(own.bare({placedAt:at,shieldUntil:at+1}),false);assert.equal(own.bare({shieldUntil:at}),false);
 assert.ok(xp.includes("p.hp>0?`${bare(p)?'Без защиты':'Защита кончилась'} — можно бить`:'Сила на нуле — место свободно'"));
 assert.ok(xp.includes("<dt>Защита:</dt><dd>${shielded?`ещё ${timeLeft(p.shieldUntil-now())}`:p.hp>0?`${bare(p)?'не было':'кончилась'} — можно бить`:'нет'}</dd>"));
 assert.ok(!xp.includes("'Защита кончилась — можно бить'")&&!app.includes("'Щит закончился · можно атаковать'"),'Neither client says it of every sticker any more');
});

test('the rules both clients show state the new rule and no longer name the free sticker «заряд»',()=>{
 const rules=cut(html,'<dialog class="rules-dialog" id="rulesDialog">','</dialog>');
 assert.ok(rules.includes('<p>Новый стикер дерётся со всеми живыми стикерами, которые задел, даже краем, и со своими тоже: сначала с самым свежим, потом с теми, что старше, и в каждый бой идёт с тем HP, что у него осталось. Остался без HP — сгорел, до остальных удар не дошёл; выстоял против всех — наклеен с остатком HP.</p>'));
 assert.ok(rules.includes('Каждые 10 минут копится бесплатный обычный стикер, до 6 штук, даже пока тебя нет. За каждый добитый чужой стикер — 10 монет, не больше 50 в день.'));
 assert.ok(!/заряд/i.test(rules));
 // The numbers of the rules line are the game's own.
 assert.deepEqual([RARITIES.common.hp,RARITIES.rare.hp,RARITIES.epic.hp,RARITIES.legendary.hp,RARITIES.mythic.hp],[30,600,3000,15000,45000]);
 // The xp client writes its rules as a text file. With and without the numbers of the free sticker (a guest has none yet).
 const shown={},context={num,RARITIES,RARITY_NAME:{common:'Обычный',rare:'Редкий',epic:'Эпический',legendary:'Легендарный',mythic:'Мифический'},hours:h=>h+' ч',$:()=>shown};
 runInNewContext('let charge=null,quests=null;'+cut(xp,'function renderRules(){','let reportStickerId=null')+';this.render=c=>{charge=c;renderRules();};',context);
 context.render({every:600000,max:6});const text=shown.textContent;
 assert.ok(text.includes('Новый стикер дерётся со всеми живыми стикерами, которые\nзадел, даже краешком, и со своими тоже. Сначала проверяются\nвсе защиты: хватит одной, и стикер вернётся в инвентарь.\nПотом он бьёт по очереди, от самого свежего к старым,\nи в каждый бой идёт с той силой, что у него осталась.\nКончилась сила — сгорел, до остальных удар не дошёл.\nВыстоял против всех — наклеен с остатком.'));
 assert.ok(text.includes('БЕСПЛАТНЫЕ СТИКЕРЫ\nРаз в 10 мин копится бесплатный обычный стикер,\nдо 6 шт., даже пока тебя нет.'));
 assert.ok(!/заряд/i.test(text));assert.ok(!text.includes('удар принимает верхний'));assert.ok(!/[^а-яё]щит/i.test(text));
 for(const line of text.split('\n'))assert.ok(line.length<=62,line);
 context.render(null);assert.ok(!shown.textContent.includes('БЕСПЛАТНЫЕ СТИКЕРЫ'));assert.ok(shown.textContent.includes('Новый стикер дерётся со всеми'));
});
