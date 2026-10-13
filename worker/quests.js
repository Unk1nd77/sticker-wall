import {funnelDay} from './funnel.js';
// Tasks of the day, a streak of days and achievements (the owner's decision of 10 October 2026, the modest budget):
// small amounts of coins for coming back, counted by the server and paid only when the player presses «Забрать».
// Every number of the layer is in this file. Pure code with no request in it: the game's server counts and pays with
// it, the owner's tools read an account's record with it.
//
// The day is the game's UTC day (funnelDay), the same one the free case of the day and the day's scores turn on.

// --- tasks of the day ---------------------------------------------------------------------------------------------
// Each task pays TASK_COINS; the third one of a day brings BONUS_COINS with it: 50 coins a day at most.
export const TASK_COINS=10,BONUS_COINS=20,TASKS_A_DAY=3;
// The pool: task → how many times today. All twelve can be done for free (the owner's decision of 13 October 2026).
//  paste, paste10: stickers pasted; one burned in its fight is a paste made as well (a paste a shield refused is not).
//  kinds: different stickers pasted (by the catalog's sticker, aliases of one picture being one).
//  open: pastes on a free place: ones that touched no live sticker, so fought nobody.
//  win, win3: pastes that left at least one sticker of another player without HP.
//  destroy, destroy5: stickers of other players destroyed; rare: those of them that were rare or better.
//  daily: the free case of the day taken (with sign-in on it needs a saved account).
//  free: the free stickers collected.
//  hour: a sticker the account pasted today has stood alive for an hour (see `stoodToday`).
// The first five are the pool as it was; the order is the order of the bits in an account's record of what is paid
// (`c`), so a key keeps its place for ever and a new one is added at the end.
export const TASKS={win:1,paste:5,daily:1,free:1,destroy:2,paste10:10,kinds:3,open:1,win3:3,destroy5:5,rare:1,hour:1};
// The bonus has the bit it always had, the one after the first five; the tasks added later have the bits after it.
const POOL=Object.keys(TASKS),BONUS_BIT=1<<5,BIT=Object.fromEntries(POOL.map((key,i)=>[key,1<<(i<5?i:i+1)]));
// Tasks of one family ask for the same thing and never come on one day.
const FAMILY={paste:'paste',paste10:'paste',kinds:'kinds',open:'open',win:'win',win3:'win',destroy:'destroy',destroy5:'destroy',rare:'destroy',free:'free',daily:'daily',hour:'hour'};
// The plain ones need no fight and no luck: a day always has one, so the day can always be put into the streak.
const PLAIN=new Set(['paste','paste10','kinds','open','free']);
// The order they are shown in: the plain ones first.
const SHOWN=['paste','paste10','kinds','open','free','daily','hour','destroy','destroy5','rare','win','win3'];
export const DAY_MS=86400000;
// --- the draw of the day ----------------------------------------------------------------------------------------------
// Every day has three tasks, the same for everyone, from the date alone. The days go in fours: the four days of a
// four have all twelve tasks between them, each once. So every task comes exactly once in four days, as often as any
// other, and no day inside a four repeats a task of the day before. A day is three tasks of three families with a
// plain one among them. Which tasks stand together is drawn anew for every four from its number:
//  the last day of a four is drawn first, from the number alone (one of LAST_DAYS: three families, one plain task);
//  the other nine are dealt to the first three days in a drawn order, the first day taking none of the tasks of the
//  last day of the four before (which is known from that four's number alone, so nothing is looked up further back).
const families=keys=>new Set(keys.map(k=>FAMILY[k])).size===keys.length,plainIn=keys=>keys.filter(k=>PLAIN.has(k)).length;
export const LAST_DAYS=POOL.flatMap((a,i)=>POOL.slice(i+1).flatMap((b,j)=>POOL.slice(i+j+2).map(c=>[a,b,c]))).filter(g=>families(g)&&plainIn(g)===1);
// A small generator of numbers from a seed (mulberry32): the same seed, the same numbers, on every machine.
const dice=seed=>()=>{seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};
const shuffled=(list,roll)=>{const out=[...list];for(let i=out.length-1;i>0;i--){const j=Math.floor(roll()*(i+1));[out[i],out[j]]=[out[j],out[i]];}return out;};
// The four days of a four whose last day is `last`, after a four that ended with `before`. Every way of dealing is
// tried if it has to be (nine tasks, three days), so a deal is found whenever there is one; there always is (the
// tests try every pair of last days).
export function fourDays(last,before,roll){
 const rest=shuffled(POOL.filter(k=>!last.includes(k)),roll),days=[[],[],[]];
 const fits=(day,i,key)=>day.length<TASKS_A_DAY&&families([...day,key])&&!(i===0&&before.includes(key))&&(day.length<TASKS_A_DAY-1||PLAIN.has(key)||plainIn(day)>0);
 const deal=at=>{if(at===rest.length)return true;for(const i of shuffled([0,1,2],roll)){if(!fits(days[i],i,rest[at]))continue;days[i].push(rest[at]);if(deal(at+1))return true;days[i].pop();}return false;};
 return deal(0)?[...days,last]:null;
}
const lastOf=n=>LAST_DAYS[Math.floor(dice(n*2+1)()*LAST_DAYS.length)];
// The fours already dealt, the few last asked for: a four is the same whenever it is dealt, this only saves the work.
const dealt=new Map();
const fourOf=n=>{let four=dealt.get(n);if(!four){four=fourDays(lastOf(n),lastOf(n-1),dice(n*2))||fourDays(lastOf(n),[],dice(n*2));if(dealt.size>7)dealt.clear();dealt.set(n,four);}return four;};
export const tasksOf=day=>{const d=Math.floor(Date.parse(day)/DAY_MS),n=Math.floor(d/4);return [...fourOf(n)[d-n*4]].sort((a,b)=>SHOWN.indexOf(a)-SHOWN.indexOf(b));};

// --- the streak -----------------------------------------------------------------------------------------------------
// A day is in the streak when a task of that day was claimed on it. Day k of a streak pays STREAK[k-1] coins; 0 stands
// for the seventh day's prize, one free opening of any case of the second price (the server's catalog says which
// price that is), with the odds of the free case of the day and outside the guarantee. Then the ladder starts again
// while the length goes on counting. A UTC day without a claimed task ends the streak.
// The prize of a day is claimed by itself («Забрать» on the streak). Days of a streak that still lives which were not
// claimed are paid together by the next claim; with the streak they are gone. A free opening, once given, waits
// for as long as it takes and is used once.
export const STREAK=[5,10,15,20,25,25,0];
const prizeOf=n=>{const coins=STREAK[(n-1)%STREAK.length];return coins?{coins,cases:0}:{coins:0,cases:1};};
// What the days after `paid` up to `n` pay together.
export const streakDue=(paid,n)=>{let coins=0,cases=0;for(let k=paid+1;k<=n;k++){const p=prizeOf(k);coins+=p.coins;cases+=p.cases;}return {coins,cases};};

// --- achievements ---------------------------------------------------------------------------------------------------
// One-time, each step paid once: [what it takes, coins]. A number is a count the account must reach; a word is a
// thing that must be so. The steps of a group keep their places: an account's record marks a paid step by its place.
//  collector: different stickers ever obtained (the collection record).
//  paster: pastes made; fighter: stickers of other players destroyed. Both are counted from the day this was built.
//  luck: the first epic, legendary and mythic from any case.
//  veteran: hours one of the account's stickers has stood alive.
//  profile: progress saved with Google; an avatar of one's own bought.
//  streak: days in a row, the longest streak the account has had.
export const ACHIEVEMENTS={
 collector:[[10,50],[50,100],[200,200],[1000,500]],
 paster:[[10,50],[100,100],[1000,300]],
 fighter:[[10,50],[100,150],[1000,500]],
 luck:[['epic',50],['legendary',200],['mythic',500]],
 veteran:[[24,100],[168,300]],
 profile:[['saved',100],['avatar',100]],
 streak:[[7,100],[30,500]]};
export const HOUR_MS=3600000;
const LUCK={epic:1,legendary:2,mythic:4};
// The shortest stand that counts for anything: a paste that destroys a sticker younger than this records nothing.
export const STOOD_MIN_MS=ACHIEVEMENTS.veteran[0][0]*HOUR_MS;
// What an account has, as the steps are measured: a number for each counted group, yes or no for each word.
const COUNTED={collector:f=>f.got,paster:f=>f.pastes,fighter:f=>f.kills,veteran:f=>Math.floor(f.stood/HOUR_MS),streak:f=>f.best};
const HELD={epic:f=>!!(f.luck&1),legendary:f=>!!(f.luck&2),mythic:f=>!!(f.luck&4),saved:f=>!!f.saved,avatar:f=>!!f.avatar};
const reached=(group,of,f)=>typeof of==='number'?COUNTED[group](f)>=of:HELD[of](f);
// The rarities of the top three an account has ever obtained, as the record keeps them (luck). ids: its collection
// record; rarityOf: the catalog's word for a sticker.
export const luckOf=(ids,rarityOf)=>ids.reduce((mask,id)=>mask|(LUCK[rarityOf(id)]||0),0);

// --- the account's record -------------------------------------------------------------------------------------------
// accounts.quests, JSON with short names, written with every action of the account:
//  v: the record is begun (luck holds what the collection record had before it).
//  d: the day the day's counts are of; p, k, w, f: pastes, others' stickers destroyed, wins, collections of free
//     stickers on that day; c: what of that day is paid, a bit a task and one for the bonus.
//     Of that day as well, and not there until there is something to say: u: the different stickers pasted, their ids,
//     three at most (the task asks for no more); o: pastes on a free place; r: others' stickers destroyed that were
//     rare or better; h: 1 when a sticker pasted on that day was destroyed after standing an hour.
//  s, sd, sp: the streak's length, its last day, how many of its days are paid; sb: the longest streak ever.
//  t: free openings waiting.
//  P, K: pastes and destroyed stickers of other players, ever; l: luck (see luckOf).
//  a: achievements paid: group → bits, one a step, by the step's place.
//  e: coins this layer has paid the account in all.
// A row read from a database that has not had its migration has no such column: nothing is counted and nothing shown.
export const quested=a=>typeof a?.quests==='string';
const read=text=>{let q;try{q=JSON.parse(text||'{}');}catch{}return q&&typeof q==='object'&&!Array.isArray(q)?q:{};};
// The record as of `day`: the counts of an earlier day are that day's and start from nothing.
export function questRecord(a,day){const q=read(a.quests);if(q.d!==day){Object.assign(q,{d:day,p:0,k:0,w:0,f:0,c:0});for(const name of ['u','o','r','h'])delete q[name];}return q;}
const dayBefore=day=>funnelDay(Date.parse(day)-DAY_MS);
// The streak as it stands on `day`: alive while its last day is today or yesterday.
const streakOn=(q,day)=>{const alive=q.sd===day||q.sd===dayBefore(day);return {n:alive?q.s||0:0,paid:alive?q.sp||0:0,today:q.sd===day};};
// «Продержи стикер на стене час»: a sticker the account pasted on this day has stood alive for an hour. It is so when
// one of today's stickers that still stands is an hour old (fresh: when the oldest of them was pasted, read from the
// wall by whoever shows or pays), or when one of them was destroyed after its hour (h, written by the paste that
// destroyed it). So it stays so once it is so, and what the page shows and what a claim is paid by are one measure.
// A sticker pasted in the last hour of a day cannot make it: both the paste and the hour are that day's.
export const stoodToday=(q,day,now,fresh)=>q.h||fresh>=Date.parse(day)&&now-fresh>=HOUR_MS?1:0;
const SAME={paste10:'paste',win3:'win',destroy5:'destroy'};
const doneToday=(key,q,a,day,now,x)=>{key=SAME[key]||key;return key==='paste'?q.p:key==='destroy'?q.k:key==='win'?q.w:key==='free'?q.f:key==='kinds'?q.u?.length||0:key==='open'?q.o||0:key==='rare'?q.r||0:key==='hour'?stoodToday(q,day,now,x.fresh||0):a.daily_day===day?1:0;};

// --- counting, inside the action that earns it ---------------------------------------------------------------------
// A paste that was not refused. kills: stickers of other players it destroyed; won: it left one of theirs without HP,
// whether or not it stayed itself (a common against a whole common burns with it, and that is a win all the same).
// more, what the newer tasks count: id: the sticker pasted; open: it touched no live sticker; rare: how many of the
// destroyed stickers of others were rare or better; hour: it destroyed a sticker of this very account that was pasted
// today and had stood an hour.
export const KINDS_KEPT=TASKS.kinds;
export function countPaste(q,kills,won,more={}){
 q.p++;q.P=(q.P||0)+1;q.k+=kills;q.K=(q.K||0)+kills;if(won)q.w++;
 if(more.id!==undefined&&!(q.u?.length>=KINDS_KEPT)&&!q.u?.includes(more.id))q.u=[...(q.u||[]),more.id];
 if(more.open)q.o=(q.o||0)+1;
 if(more.rare>0)q.r=(q.r||0)+more.rare;
 if(more.hour)q.h=1;
}
// The rarities «редкий или реже» is said of: every one but the commonest.
export const isRare=rarity=>rarity!==undefined&&rarity!=='common';
export function countFree(q){q.f++;}
// A sticker that came out of a case, any case.
export function countDrop(q,rarity){q.l=(q.l||0)|(LUCK[rarity]||0);}

// --- what the pages are shown ----------------------------------------------------------------------------------------
// x: what the record itself does not hold. got: different stickers ever obtained; oldest: when the oldest sticker of
// the account that still stands was pasted; saved: the progress is saved with Google; signIn: the server offers that;
// luck: what the collection record says of luck, for a record not begun yet; cost: the price of the cases the
// streak's free opening is for; fresh: when the oldest sticker the account pasted today that still stands was pasted.
const factsOf=(a,q,now,x)=>({got:x.got||0,pastes:q.P||0,kills:q.K||0,luck:(q.l||0)|(x.luck||0),stood:Math.max(a.quest_stood||0,x.oldest>0?now-x.oldest:0),saved:!!x.saved,avatar:(a.avatar_made||0)>0,best:q.sb||0});
// tasks: today's three: {key,n,of,coins,claimed} and needsSignIn on the case of the day a guest cannot take.
// bonus: {coins,claimed}. streak: n days in a row, today counted or not, paid of them, the ladder (0: the free
// opening), the price of its cases, free openings waiting, and claim {coins,cases} when «Забрать» has something to pay.
// achievements: a group is {key,n,steps}; n is the count for a counted group; a step is [what it takes, coins, state]
// with state 0 not reached, 1 reached and waiting to be claimed, 2 paid. waiting: how many things wait for a press,
// the free openings among them. day, nextAt: the day all this is of and when the next one starts.
export function questView(a,now,x={}){
 if(!quested(a))return null;
 const day=funnelDay(now),q=questRecord(a,day),s=streakOn(q,day),due=streakDue(s.paid,s.n),facts=factsOf(a,q,now,x),free=q.t||0;
 const tasks=tasksOf(day).map(key=>({key,n:Math.min(TASKS[key],doneToday(key,q,a,day,now,x)),of:TASKS[key],coins:TASK_COINS,claimed:!!(q.c&BIT[key]),...(key==='daily'&&x.signIn&&!x.saved?{needsSignIn:true}:{})}));
 // Saving the progress is no step while the server offers no sign-in: nobody could reach it.
 const achievements=Object.entries(ACHIEVEMENTS).map(([key,steps])=>({key,...(COUNTED[key]?{n:COUNTED[key](facts)}:{}),steps:steps.map(([of,coins],i)=>[of,coins,(q.a?.[key]||0)>>i&1?2:reached(key,of,facts)?1:0]).filter(([of])=>of!=='saved'||x.signIn)}));
 const claim=due.coins||due.cases?{claim:due}:{};
 const waiting=tasks.filter(t=>t.n>=t.of&&!t.claimed).length+(claim.claim?1:0)+achievements.reduce((n,g)=>n+g.steps.filter(step=>step[2]===1).length,0)+free;
 return {day,nextAt:Date.parse(day)+DAY_MS,tasks,bonus:{coins:BONUS_COINS,claimed:!!(q.c&BONUS_BIT)},streak:{n:s.n,today:s.today,paid:s.paid,ladder:STREAK,cost:x.cost||0,free,...claim},achievements,waiting};
}

// --- paying -----------------------------------------------------------------------------------------------------------
// What a refusal says. Each is the whole answer: nothing is paid and nothing is kept of the request.
export const QUEST_WORDS={
 later:'Задания ещё не включены. Попробуй позже.',
 other:'Сегодня этого задания нет: задания сменились. Посмотри новые.',
 early:'Задание ещё не выполнено.',
 paid:'Эта награда уже получена.',
 noStreak:'За серию сейчас нечего забирать. Забери награду за задание — и день пойдёт в серию.',
 notYet:'Достижение ещё не получено.',
 noFree:'Бесплатного кейса за серию сейчас нет.',
 wrongCase:cost=>`Бесплатный кейс за серию — любой кейс за ◎ ${cost}.`};
// One claim. body: {kind:'task',key} · {kind:'streak'} · {kind:'achievement',key,of}. q: the record as of today, changed
// here when the claim is good; x as for questView. Returns {refuse:[words,status]} or what the claim did:
// {claim,…,coins,cases} — coins to add to the balance (a task's bonus among them, named apart), cases: free openings given.
export function questClaim(a,q,now,body,x={}){
 const day=funnelDay(now),pay=(coins,done)=>{q.e=(q.e||0)+coins;return {kind:'quest',...done,coins};};
 if(body.kind==='task'){
  if(!Object.hasOwn(TASKS,body.key))return {refuse:['Неверный запрос',400]};
  const today=tasksOf(day);
  if(!today.includes(body.key))return {refuse:[QUEST_WORDS.other,409]};
  if(q.c&BIT[body.key])return {refuse:[QUEST_WORDS.paid,409]};
  if(doneToday(body.key,q,a,day,now,x)<TASKS[body.key])return {refuse:[QUEST_WORDS.early,409]};
  q.c|=BIT[body.key];
  // The third task of the day brings the bonus with it.
  const bonus=!(q.c&BONUS_BIT)&&today.every(key=>q.c&BIT[key])?BONUS_COINS:0;if(bonus)q.c|=BONUS_BIT;
  // The first claim of a day puts the day into the streak: one longer than yesterday's, or a new one.
  let streak={};
  if(q.sd!==day){const on=q.sd===dayBefore(day);q.s=on?(q.s||0)+1:1;if(!on)q.sp=0;q.sd=day;q.sb=Math.max(q.sb||0,q.s);streak={streak:q.s};}
  return pay(TASK_COINS+bonus,{claim:'task',key:body.key,bonus,cases:0,...streak});
 }
 if(body.kind==='streak'){
  const s=streakOn(q,day),due=streakDue(s.paid,s.n);
  if(!due.coins&&!due.cases)return {refuse:[QUEST_WORDS.noStreak,409]};
  q.sp=s.n;q.t=(q.t||0)+due.cases;
  return pay(due.coins,{claim:'streak',days:s.n,cases:due.cases});
 }
 if(body.kind==='achievement'){
  const steps=Object.hasOwn(ACHIEVEMENTS,body.key)?ACHIEVEMENTS[body.key]:null,i=steps?steps.findIndex(([of])=>of===body.of):-1;
  if(i<0)return {refuse:['Неверный запрос',400]};
  if((q.a?.[body.key]||0)>>i&1)return {refuse:[QUEST_WORDS.paid,409]};
  if(!reached(body.key,body.of,factsOf(a,q,now,x)))return {refuse:[QUEST_WORDS.notYet,409]};
  q.a={...q.a,[body.key]:(q.a?.[body.key]||0)|1<<i};
  return pay(steps[i][1],{claim:'achievement',key:body.key,of:body.of,cases:0});
 }
 return {refuse:['Неверный запрос',400]};
}
// How many achievements an account has taken: the number of the mark by its nick in the lists of leaders.
export const questBadge=text=>Object.values(read(text).a||{}).reduce((n,bits)=>{for(let b=Number(bits)>>>0;b;b&=b-1)n++;return n;},0);
// For the owner's tools: the streak an account is on now and the coins this layer has paid it in all.
export function questTotals(text,now){const day=funnelDay(now),q=read(text);return {streak:streakOn(q,day).n,coins:q.e||0};}
