#!/usr/bin/env node
// A month of the wall in one night.
//
// Starts its own local server on a separate port with its own empty database and a fast clock, lets a
// few hundred bots play by the real rules through the real API, and writes a report. Nothing here
// touches the everyday local database or production.
//
//   node scripts/night-sim.mjs                 8 hours, 300 bots, clock x90 (about 30 wall-days)
//   node scripts/night-sim.mjs --hours 4 --scale 180   the same month in half the night
//   node scripts/night-sim.mjs --minutes 3     quick check
//   options: --hours N --minutes N --bots N --scale N --port N --pace N
//   --pace 2 with --scale twice as high plays the same month in half the time: bots act twice as often, so each
//   still gets the same number of turns in a wall-day.
//
// Ctrl+C stops early and still writes the report.
//
// The per-account action limit (worker/rate-limit.js) counts real seconds whatever the clock scale. With the default
// 300 bots one bot acts a few times a minute; with very few bots (--bots 1) it would run into the limit and get 429s.

import {spawn,execFileSync} from 'node:child_process';
import {mkdir,writeFile,copyFile,readdir,rm,stat} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {placementOutcome,footprintSize,extendPrice,inClubZone,CLUB_ZONE,WORLD_SIZE,RARITIES} from '../public/rules.js';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const arg=(name,fallback)=>{const i=process.argv.indexOf('--'+name);return i>0?Number(process.argv[i+1]):fallback;};
const MINUTES=arg('minutes',arg('hours',8)*60),BOTS=arg('bots',300),SCALE=arg('scale',90),PORT=arg('port',4391),PACE=arg('pace',1);
const BASE=`http://127.0.0.1:${PORT}`,STATE=path.join(ROOT,'.wrangler','night-sim');
const STAMP=new Date().toISOString().slice(0,16).replace(/[:T]/g,'-'),OUT=path.join(ROOT,'sim-report',STAMP);
const CENTER=WORLD_SIZE/2,SPREAD=1500,REACH=3500;   // bots live in a 7000 x 7000 patch around the centre
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const pick=list=>list[Math.floor(Math.random()*list.length)];
const gauss=()=>{let u=0;for(let i=0;i<6;i++)u+=Math.random();return (u-3)/1.2;};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const rarities=Object.keys(RARITIES);

/* ---------- server ---------- */
let server,serverLog;
async function startServer(){
 await rm(STATE,{recursive:true,force:true});
 await mkdir(OUT,{recursive:true});
 const vars=path.join(OUT,'sim.vars');
 await writeFile(vars,`LOCAL_PREVIEW=true\nTIME_SCALE=${SCALE}\nTIME_ANCHOR=${Date.now()}\nSIM_GRANT=true\n`);
 execFileSync('npx',['wrangler','d1','migrations','apply','sticker-wall','--local','--persist-to',STATE],{cwd:ROOT,stdio:'pipe',env:{...process.env,CI:'true'}});
 serverLog=createWriteStream(path.join(OUT,'server.log'));
 server=spawn('npx',['wrangler','dev','--port',String(PORT),'--local-upstream','127.0.0.1:'+PORT,'--upstream-protocol','http','--persist-to',STATE,'--env-file',vars],{cwd:ROOT,env:{...process.env,CI:'true'},detached:true});
 server.stdout.pipe(serverLog);server.stderr.pipe(serverLog);
 for(let i=0;i<180;i++){try{if((await fetch(BASE+'/api/catalog')).ok)return;}catch{}await sleep(1000);}
 stopServer();
 throw Error('Сервер симуляции не поднялся, смотри '+path.join(OUT,'server.log'));
}
function stopServer(){try{process.kill(-server.pid);}catch{}}

/* ---------- API ---------- */
// The wall's clock as last heard from the server, carried forward at the simulation's speed.
const clockRef={server:0,real:0},wallNow=()=>clockRef.server+(Date.now()-clockRef.real)*SCALE;
const metrics={started:Date.now(),requests:0,kinds:{},byType:{},levels:{},errors:{},kills:[],drops:{},spent:{},series:[],bots:0,retired:0};
async function call(bot,route,body){
 const t=performance.now();
 let status=0,data={};
 try{
  const r=await fetch(BASE+'/api/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':bot.id,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify({...body,requestId:crypto.randomUUID()}):undefined});
  status=r.status;data=await r.json();
  if(data?.serverNow){clockRef.server=data.serverNow;clockRef.real=Date.now();}
 }catch(e){data={error:e.message};}
 return {status,data,ms:performance.now()-t,ok:status>=200&&status<300};
}
function record(level,bot,result,kind){
 metrics.requests++;
 const slot=metrics.levels[level]??={n:0,ms:[],conflicts:0,failed:0};
 slot.n++;if(slot.ms.length<40000)slot.ms.push(result.ms);else slot.ms[Math.floor(Math.random()*40000)]=result.ms;
 if(!result.ok){
  if(result.status===409)slot.conflicts++;else slot.failed++;
  const key=result.status+' '+String(result.data.error||'').slice(0,60);metrics.errors[key]=(metrics.errors[key]||0)+1;
  return;
 }
 metrics.kinds[kind]=(metrics.kinds[kind]||0)+1;
 const mine=metrics.byType[bot.cls]??={};mine[kind]=(mine[kind]||0)+1;
}

/* ---------- bots ---------- */
// Five kinds of player by money: free; "pack", a free player who once bought the 2 $ starter pack; a clan of twenty
// free players; "mid", 8 $ of coins a month; a whale, 300 $ a month (1 $ = 1000 coins, handed out a day at a time
// through the local-only /api/sim-grant).
//
// They behave like people rather than like a random walk:
//  - they are not here all day: a casual player comes once a day for a quarter of an hour, an active one for two
//    or three hours, a whale looks in three times, and the clan gathers at one hour for a raid;
//  - the best sticker goes on the wall first, legendaries and mythics towards the centre; commons are kept as ammunition;
//  - a hit is aimed at something the player can actually destroy, with the cheapest sticker that does it. A paste
//    fights every live sticker under it, the freshest first, so the shot is judged by what is left of the sticker
//    when it reaches its target, and one that would run into the player's own sticker is not taken;
//  - a paying player keeps coins back to extend the shield of the best sticker and stops when an extension costs
//    more than half of what such a sticker costs to get;
//  - a player who had nothing to do two days in a row leaves, and a new one takes the seat.
const CLASSES={free:{share:150,perDay:0},pack:{share:40,perDay:0},clan:{share:20,perDay:0},mid:{share:75,perDay:Math.round(8000/30)},whale:{share:15,perDay:Math.round(300000/30)}};
const CLASS_NAMES={free:'бесплатные',pack:'2 $ разово',clan:'клан',mid:'8 $ в месяц',whale:'киты'};
const KEEPS={pack:'legendary',mid:'epic',whale:'rare'};        // the rarity from which a class pays to keep a shield on
const CLAN_HOUR=20;
const CLUB_SPOT={x:(CLUB_ZONE.x0+CLUB_ZONE.x1)/2,y:Math.max(CLUB_ZONE.y0,CENTER-REACH)+(CLUB_ZONE.y1-Math.max(CLUB_ZONE.y0,CENTER-REACH))/2};
const ROSTER=Object.entries(CLASSES).flatMap(([c,v])=>Array(v.share).fill(c));
let collections=[],counter=0;
const stickers=new Map();
const learn=list=>{for(const s of list||[])if(s)stickers.set(s.id,s);};
const clan={target:null};
const per=(bucket,cls,key,n=1)=>{const m=metrics[bucket]??={};const row=m[cls]??={};row[key]=(row[key]||0)+n;};
const evening=()=>(19+gauss()*4+24)%24;
function sessions(cls){
 if(cls==='clan')return {habit:'clan',windows:[[CLAN_HOUR,1]]};
 if(cls==='whale')return {habit:'whale',windows:[0,1,2].map(()=>[evening(),.4])};
 const active=Math.random()<(cls==='free'?.3:cls==='pack'?.5:.6);
 return active?{habit:'active',windows:[[evening(),2+Math.random()]]}:{habit:'casual',windows:[[evening(),.25+Math.random()*.25]]};
}
const online=(bot,now=wallNow())=>{const h=now/3600000%24;return bot.windows.some(([from,len])=>(h-from+24)%24<len);};
function newBot(i){
 const cls=ROSTER[Math.floor(i*ROSTER.length/BOTS)]||'free',plan=sessions(cls),spread=cls==='whale'?500:SPREAD;
 metrics.bots++;per('classes',cls,'bots');per('habits',cls,plan.habit);
 return {id:`sim-${cls}-${++counter}`,seat:i,cls,...plan,raider:plan.habit==='active'&&Math.random()<.3,home:{x:clamp(CENTER+gauss()*spread,CENTER-REACH,CENTER+REACH),y:clamp(CENTER+gauss()*spread,CENTER-REACH,CENTER+REACH)},balance:0,inventory:{},joined:false,busy:false,day:-1,assets:[],bountyDay:-1,bounty:0,dayActions:0,strikes:0};
}
const classOf=id=>String(id).split('-')[1]||'free';
const rank=r=>rarities.indexOf(r||'common');
const owned=bot=>Object.keys(bot.inventory).filter(id=>bot.inventory[id]>0&&stickers.has(id)).map(id=>stickers.get(id));
function accept(bot,d){if(d.balance!==undefined)bot.balance=d.balance;if(d.inventory)bot.inventory=d.inventory;if(d.charge)bot.charge=d.charge;if(d.bountyToday!==undefined)bot.bounty=d.bountyToday;learn(d.stickers);}
// Every sticker lies straight: stickers are no longer turned, and the server refuses a paste that asks for a turn.
const proposal=(s,x,y)=>({x,y,size:s.size,...footprintSize(s,s.size),rotation:0});
const drop=(bot,d,paid)=>{accept(bot,d);learn([d.sticker]);const rar=d.sticker.rarity;metrics.drops[rar]=(metrics.drops[rar]||0)+1;per('dropsBy',bot.cls,rar);if(d.guaranteed)per('classes',bot.cls,'guaranteed');per('classes',bot.cls,paid?'paid':'daily');};
const chance=r=>RARITIES[r].weight/100;
const chargeReady=(bot,now)=>!bot.charge?0:Math.min(bot.charge.max,bot.charge.ready+(bot.charge.nextAt&&now>=bot.charge.nextAt?1+Math.floor((now-bot.charge.nextAt)/bot.charge.every):0));

// One visit to the site: a look at the wall, the day's chores, then up to three moves.
async function step(bot,level){
 const done=(r,kind)=>{record(level,bot,r,kind);if(r.ok){bot.dayActions++;per('classes',bot.cls,'actions');}return r.ok;};
 if(!bot.joined){
  const r=await call(bot,'state');if(!r.ok)return record(level,bot,r,'state');accept(bot,r.data);bot.joined=true;
  if(bot.cls==='pack'){const g=await call(bot,'sim-grant',{starter:true});if(g.ok){accept(bot,g.data);learn([g.data.sticker]);per('classes',bot.cls,'granted',2000);per('classes',bot.cls,'starter');}}
 }
 per('classes',bot.cls,'turns');
 const mine=owned(bot),treasure=mine.filter(s=>rank(s.rarity)>=rank('epic')).sort((a,b)=>rank(b.rarity)-rank(a.rarity)),crown=treasure.find(s=>rank(s.rarity)>=rank('legendary'));
 const raid=bot.cls==='clan';
 // Where to look: the clan at its target, the owner of a legendary at the centre (a club member sometimes at the
 // club's quarter), a raider wherever the crowd is, everyone else at home.
 const anywhere=()=>({x:clamp(CENTER+gauss()*SPREAD,CENTER-REACH,CENTER+REACH),y:clamp(CENTER+gauss()*SPREAD,CENTER-REACH,CENTER+REACH)});
 const inQuarter=bot.club&&treasure.length&&Math.random()<.33;
 const focus=raid?(clan.target||{x:CENTER+gauss()*500,y:CENTER+gauss()*500}):inQuarter?{x:CLUB_SPOT.x+gauss()*300,y:CLUB_SPOT.y+gauss()*200}:crown?{x:CENTER+gauss()*450,y:CENTER+gauss()*450}:bot.raider?anywhere():bot.home;
 const view=await call(bot,`wall?x=${Math.round(focus.x)}&y=${Math.round(focus.y)}&width=1400&height=1000`);
 if(!view.ok)return record(level,bot,view,'wall');
 learn(view.data.stickers);
 // Destroyed stickers do not take part in anything, and only what stands near a spot can touch it: without these two
 // cuts a bot spends seconds of processor time per move on a crowded wall, and the whole simulation stalls.
 const now=view.data.serverNow,placed=view.data.placements.filter(p=>p.hp>0),day=Math.floor(now/86400000);
 const around=(x,y)=>placed.filter(p=>Math.abs(p.x-x)<450&&Math.abs(p.y-y)<450);
 // one sticker of each rarity stands for the rest: they hit alike
 const kinds=pool=>[...new Map(pool.map(s=>[s.rarity,s])).values()];
 // a new wall-day: yesterday with nothing to do counts towards leaving; coins a paying player buys; the free case
 if(bot.day!==day){
  if(bot.day>=0){bot.strikes=bot.dayActions<=1?bot.strikes+1:0;if(bot.strikes>=2){bot.retired=true;per('classes',bot.cls,'left');return;}}
  bot.day=day;bot.dayActions=0;bot.bounty=0;per('classes',bot.cls,'days');
  const perDay=CLASSES[bot.cls].perDay;
  if(perDay){const g=await call(bot,'sim-grant',{coins:perDay});if(g.ok){bot.balance=g.data.balance;if(g.data.club&&!bot.club){bot.club=true;per('classes',bot.cls,'club');}per('classes',bot.cls,'granted',perDay);}}
  const r=await call(bot,'daily',{});record(level,bot,r,'daily');if(r.ok)drop(bot,r.data,false);
 }
 // the charge, whenever something waits
 if(chargeReady(bot,now)>0){const r=await call(bot,'charge',{});if(done(r,'charge')){accept(bot,r.data);per('classes',bot.cls,'charged',r.data.stickers.length);}else if(r.status===409)bot.charge={...bot.charge,ready:0,nextAt:now+bot.charge.every};}
 // shields worth keeping: one that would run out before the next visit, while an extension costs at most half the sticker
 const keep=KEEPS[bot.cls],gap=(bot.habit==='whale'?10:26)*3600000;let reserve=0;
 if(keep){
  bot.assets=bot.assets.filter(a=>a.shieldUntil>now);
  const worth=a=>extendPrice(a.rarity,a.caseCost,a.extensions)<=a.caseCost/chance(a.rarity)*.5;
  const kept=bot.assets.filter(worth).sort((a,b)=>rank(b.rarity)-rank(a.rarity));
  for(const a of kept.filter(a=>a.shieldUntil-now<gap)){
   const price=extendPrice(a.rarity,a.caseCost,a.extensions);if(price>bot.balance)continue;
   const r=await call(bot,'extend',{placementId:a.id});
   if(done(r,'extend')){accept(bot,r.data);a.shieldUntil=r.data.shieldUntil;a.extensions=r.data.extensions;per('classes',bot.cls,'extended');per('classes',bot.cls,'extendCoins',r.data.price);per('extendedBy',bot.cls,a.rarity);}
   else if(r.status===409||r.status===403)a.shieldUntil=0;
  }
  // coins kept back for the next extension of the best sticker
  const best=kept.filter(worth)[0];if(best)reserve=Math.min(extendPrice(best.rarity,best.caseCost,best.extensions),bot.balance);
 }
 // the rest of the coins are for cases: free players take the cheapest, payers any they can afford
 for(let i=0;i<(bot.cls==='whale'?6:2);i++){
  const can=collections.filter(c=>c.cost<=bot.balance-reserve).sort((a,b)=>a.cost-b.cost);if(!can.length)break;
  const c=CLASSES[bot.cls].perDay?pick(can):can[0],r=await call(bot,'open',{collectionId:c.id});
  if(!done(r,'open'))break;
  drop(bot,r.data,true);metrics.spent[bot.cls]=(metrics.spent[bot.cls]||0)+c.cost;
 }
 // up to three moves on the wall
 for(let move=0;move<3;move++){
  const have=owned(bot);if(!have.length){if(!move)per('classes',bot.cls,'idle');return;}
  const gems=have.filter(s=>rank(s.rarity)>=rank('epic')).sort((a,b)=>rank(b.rarity)-rank(a.rarity)),ammo=have.filter(s=>rank(s.rarity)<rank('epic'));
  const foreign=placed.filter(p=>p.owner!==bot.id&&p.shieldUntil<=now).sort((a,b)=>Math.hypot(a.x-focus.x,a.y-focus.y)-Math.hypot(b.x-focus.x,b.y-focus.y)).slice(0,24);
  const freeSpot=(s,radius)=>{for(let i=0;i<40;i++){const a=Math.random()*Math.PI*2,d=Math.sqrt(Math.random())*radius*(1+i/15);const q=proposal(s,clamp(focus.x+Math.cos(a)*d,200,WORLD_SIZE-200),clamp(focus.y+Math.sin(a)*d,200,WORLD_SIZE-200));if(placementOutcome(q,around(q.x,q.y),s,now).kind==='place'&&(bot.club||!inClubZone(q)))return q;}return null;};
  // on: the fight with t itself, among all the fights of that paste. No shot that never reaches t, none through a shield,
  // none that would also hit a sticker of the bot's own.
  const tries=(pool,t)=>{const local=around(t.x,t.y);return kinds(pool).map(s=>({s,t,q:proposal(s,t.x,t.y)})).map(o=>({...o,out:placementOutcome(o.q,local,o.s,now)})).filter(o=>o.out.kind!=='shield'&&(bot.club||!inClubZone(o.q))&&!o.out.fights.some(f=>f.target.owner===bot.id)).map(o=>({...o,on:o.out.fights.find(f=>f.target.id===t.id)})).filter(o=>o.on);};
  const kills=o=>o.on.hp===0;
  let s,q;
  if(raid){
   // the raid: everything the clan has on the rarest foreign sticker in sight
   const prey=foreign.filter(p=>classOf(p.owner)!=='clan'&&rank(p.rarity)>=rank('epic')).sort((a,b)=>rank(b.rarity)-rank(a.rarity)||b.hp-a.hp)[0];
   clan.target=prey?{x:prey.x,y:prey.y}:null;
   const hit=prey&&tries(have,prey).sort((a,b)=>b.on.damage-a.on.damage)[0];
   if(hit&&hit.on.damage>=prey.hp*.01){s=hit.s;q=hit.q;}
  }
  if(!q&&!raid&&gems.length){
   // the best sticker goes up first, on a free place
   s=gems[0];q=freeSpot(s,rank(s.rarity)>=rank('legendary')?300:260);
  }
  if(!q&&ammo.length){
   // something I can destroy outright, with the cheapest sticker that does it; past the day's cap only half the time
   const paysOff=bot.bounty<50||Math.random()<.5;
   const shots=paysOff?foreign.map(t=>tries(ammo,t).filter(kills).sort((a,b)=>a.s.hp-b.s.hp)[0]).filter(Boolean).sort((a,b)=>a.s.hp-b.s.hp||rank(b.t.rarity)-rank(a.t.rarity)):[];
   if(shots.length){s=shots[0].s;q=shots[0].q;}
   else if(bot.raider){
    // a raider also wears down the rarest thing around, if a hit takes at least a tenth of it
    const prize=foreign.sort((a,b)=>rank(b.rarity)-rank(a.rarity))[0],chip=prize&&tries(ammo,prize).sort((a,b)=>b.on.damage-a.on.damage)[0];
    if(chip&&chip.on.damage>=prize.hp*.1){s=chip.s;q=chip.q;}
   }
   // otherwise claim a place, keeping two stickers as ammunition
   if(!q&&ammo.length>2){s=pick(ammo);q=freeSpot(s,raid?500:300);}
  }
  if(!q){if(!move)per('classes',bot.cls,'idle');return;}
  const expected=placementOutcome(q,around(q.x,q.y),s,now);
  if(expected.kind==='shield'){metrics.skippedShield=(metrics.skippedShield||0)+1;return;}
  const r=await call(bot,'place',{stickerId:s.id,x:q.x,y:q.y});
  if(!done(r,r.data.kind||'place'))return;
  accept(bot,r.data);
  const put=r.data.placement;
  if(put){
   per('placedBy',bot.cls,s.rarity);if(inClubZone(put))per('classes',bot.cls,'quarter');if(!(put.shieldUntil>now))per('classes',bot.cls,'bare');
   placed.push(put);
   if(keep&&rank(s.rarity)>=rank(keep)&&put.shieldUntil>now)bot.assets.push({id:put.id,rarity:s.rarity,caseCost:s.caseCost,extensions:0,shieldUntil:put.shieldUntil});
  }
  if(r.data.bounty)per('classes',bot.cls,'bounty',r.data.bounty);
  // Every sticker the paste fought, as the server tells it: what each lost, and which of them fell.
  for(const f of r.data.fights||[]){
   const i=placed.findIndex(p=>p.id===f.id),t=placed[i];if(!t)continue;
   if(f.damage)per('damageTo',t.rarity||'common',bot.cls,f.damage);
   if(!f.destroyed){placed[i]={...t,hp:f.hp};continue;}
   placed.splice(i,1);
   if(!f.own&&metrics.kills.length<200000){per('classes',bot.cls,'kills');per('killsOf',t.rarity||'common',bot.cls);metrics.kills.push({rarity:t.rarity||'common',by:bot.cls,of:classOf(t.owner),lifeH:(now-t.placedAt)/3600000,shieldH:(t.shieldUntil-t.placedAt)/3600000,afterH:(now-t.shieldUntil)/3600000,day:+(now/86400000-metrics.day0).toFixed(2)});}
  }
 }
}

/* ---------- measurements ---------- */
const observer={id:'sim-observer'};
async function census(){
 const seen=new Map();
 for(const dx of [-1,1])for(const dy of [-1,1]){const r=await call(observer,`wall?x=${CENTER+dx*REACH/2}&y=${CENTER+dy*REACH/2}&width=${REACH}&height=${REACH}`);if(r.ok){learn(r.data.stickers);for(const p of r.data.placements)seen.set(p.id,p);observer.now=r.data.serverNow;}}
 return [...seen.values()];
}
const pct=(list,p)=>{if(!list.length)return 0;const s=[...list].sort((a,b)=>a-b);return s[Math.min(s.length-1,Math.floor(s.length*p))];};
async function dbBytes(){try{const dir=path.join(STATE,'v3','d1','miniflare-D1DatabaseObject');let total=0;for(const f of await readdir(dir))total+=(await stat(path.join(dir,f))).size;return total;}catch{return 0;}}
async function sample(level){
 const wall=await census(),by={};for(const p of wall){const r=stickers.get(p.stickerId)?.rarity||'common';by[r]=(by[r]||0)+1;}
 const slot=metrics.levels[level]||{ms:[]};
 metrics.series.push({realMin:+((Date.now()-metrics.started)/60000).toFixed(1),wallDay:+((Date.now()-metrics.started)*SCALE/86400000).toFixed(2),alive:wall.filter(p=>p.hp>0).length,dead:wall.filter(p=>!(p.hp>0)).length,shielded:wall.filter(p=>p.hp>0&&p.shieldUntil>(observer.now||0)).length,owners:new Set(wall.map(p=>p.owner)).size,byRarity:by,requests:metrics.requests,level,p95:+pct(slot.ms.slice(-2000),.95).toFixed(1),dbMb:+((await dbBytes())/1048576).toFixed(1)});
 return wall;
}

/* ---------- report ---------- */
const table=(head,rows)=>`| ${head.join(' | ')} |\n|${head.map(()=>'---').join('|')}|\n${rows.map(r=>`| ${r.join(' | ')} |`).join('\n')}\n`;
async function report(final,wall){
 const realMin=(Date.now()-metrics.started)/60000,wallDays=realMin*SCALE/1440,cls=Object.keys(CLASSES),name=c=>CLASS_NAMES[c]||c;
 const levels=Object.entries(metrics.levels).sort((a,b)=>a[0]-b[0]).map(([c,s])=>[c,s.n,pct(s.ms,.5).toFixed(1),pct(s.ms,.95).toFixed(1),pct(s.ms,.99).toFixed(1),s.conflicts,(s.conflicts/Math.max(1,s.n)*100).toFixed(2)+'%',s.failed]);
 const C=metrics.classes||{},num=v=>Math.round(v||0);
 const live=(wall||[]).filter(p=>p.hp>0),area=p=>(p.w??p.size)*(p.h??p.size),total=live.reduce((n,p)=>n+area(p),0)||1;
 const players=cls.map(c=>{const m=C[c]||{},n=m.bots||1;return [name(c),m.bots||0,((m.paid||0)/n).toFixed(1),((m.daily||0)/n).toFixed(1),num((m.granted||0)/n),num((m.bounty||0)/n),((m.kills||0)/n).toFixed(1),((m.idle||0)/Math.max(1,m.turns||0)*100).toFixed(0)+'%',m.guaranteed||0,m.bare||0];});
 const ticks=metrics.online?.all?.ticks||1,seats=c=>CLASSES[c].share*BOTS/ROSTER.length;
 const presence=cls.map(c=>{const m=C[c]||{},days=m.days||1,h=metrics.habits?.[c]||{};return [name(c),Object.entries(h).map(([k,v])=>k+': '+v).join(', '),((metrics.online?.[c]?.bots||0)/ticks).toFixed(1),((metrics.online?.[c]?.bots||0)/ticks/seats(c)*100).toFixed(1)+'%',((m.actions||0)/days).toFixed(1),((m.charged||0)/days).toFixed(1),((m.kills||0)/days).toFixed(1),num((m.bounty||0)/days),m.left||0];});
 const money=cls.map(c=>{const m=C[c]||{},n=m.bots||1,cases=metrics.spent[c]||0,ext=m.extendCoins||0;return [name(c),num(cases/n),num(ext/n),cases+ext?(ext/(cases+ext)*100).toFixed(0)+'%':'—',m.extended||0,...rarities.map(r=>metrics.extendedBy?.[c]?.[r]||0),m.club||0,m.quarter||0];});
 const quarter=live.filter(p=>inClubZone(p));
 const drops=cls.map(c=>[name(c),...rarities.map(r=>metrics.dropsBy?.[c]?.[r]||0)]);
 const holds=cls.map(c=>{const mine=live.filter(p=>classOf(p.owner)===c);return [name(c),mine.length,(mine.reduce((n,p)=>n+area(p),0)/total*100).toFixed(1)+'%',mine.filter(p=>p.shieldUntil>(observer.now||0)).length,...rarities.map(r=>mine.filter(p=>(p.rarity||'common')===r).length)];});
 const life=rarities.map(r=>{const k=metrics.kills.filter(x=>x.rarity===r);return [r,cls.reduce((n,c)=>n+(metrics.placedBy?.[c]?.[r]||0),0),k.length,pct(k.map(x=>x.shieldH),.5).toFixed(1),pct(k.map(x=>x.lifeH),.5).toFixed(1),pct(k.map(x=>x.afterH),.5).toFixed(1),pct(k.map(x=>x.afterH),.9).toFixed(1),...cls.map(c=>metrics.killsOf?.[r]?.[c]||0)];});
 const damage=rarities.map(r=>{const d=metrics.damageTo?.[r]||{},sum=Object.values(d).reduce((a,b)=>a+b,0)||1;return [r,num(sum),...cls.map(c=>((d[c]||0)/sum*100).toFixed(0)+'%')];});
 const top=metrics.kills.filter(k=>k.rarity==='mythic'||k.rarity==='legendary').sort((a,b)=>a.day-b.day);
 const mythic=top.filter(k=>k.rarity==='mythic').map(k=>[k.day,name(k.of),name(k.by),k.shieldH.toFixed(0),k.afterH.toFixed(1)]);
 const alive=rarities.map(r=>{const w=live.filter(p=>(p.rarity||'common')===r),age=w.map(p=>((observer.now||0)-p.placedAt)/3600000);return [r,w.length,w.filter(p=>p.shieldUntil>(observer.now||0)).length,pct(age,.5).toFixed(1),pct(age,.9).toFixed(1)];});
 const spent=Object.values(metrics.spent).reduce((a,b)=>a+b,0);
 const md=`# Ночная симуляция стены: экономика${final?'':' (промежуточный отчёт)'}

Реального времени: ${realMin.toFixed(0)} мин · время стены: ${wallDays.toFixed(1)} суток (ускорение ×${SCALE}) · ботов: ${BOTS} · запросов-действий: ${metrics.requests}

Правила: docs/economy.md. Курс 1 $ = 1000 монет; «8 $ в месяц» получает ${CLASSES.mid.perDay} монет в сутки стены, кит — ${CLASSES.whale.perDay} (300 $ в месяц), «2 $ разово» — стартовый набор в первый день. Боты заходят сессиями, клеят лучшее первым, бьют то, что могут добить, копят на продление. Клан — ${CLASSES.clan.share} бесплатных игроков, которые вместе бьют самый редкий чужой стикер.

## Игроки
На одного бота за весь прогон. «Простой» — доля ходов, когда нечем или некуда ходить. «Без щита» — наклеено сверх потолка в 30 щитов.
${table(['класс','ботов','платных кейсов','кейсов дня','куплено монет','монет за уничтожение','уничтожил','простой','выпало по гарантии, всего','без щита, всего'],players)}
## Онлайн и занятость
«Онлайн» — сколько ботов класса в среднем на сайте в один момент. Дальше — на одного игрока за сутки, в которые он заходил. «Ушли» — два дня подряд было нечего делать.
${table(['класс','привычки','онлайн в среднем','доля класса онлайн','действий в день','стикеров из заряда в день','уничтожил в день','монет за уничтожение в день','ушли'],presence)}
В среднем на сайте одновременно: ${((metrics.online?.all?.bots||0)/ticks).toFixed(1)} из ${BOTS}.

## Куда уходят монеты
На одного бота: монеты на кейсы и на продление щита. Клуб открывается при 100 000 купленных монет.
${table(['класс','на кейсы','на продление','доля продления','продлений всего',...rarities.map(r=>'продлено: '+r),'вошли в клуб','наклеено в квартале клуба'],money)}
В квартале клуба в конце: ${quarter.length} живых стикеров, владельцев: ${new Set(quarter.map(p=>p.owner)).size}.

## Что выпало
${table(['класс',...rarities],drops)}
## Кто держит стену в конце
Живые стикеры на участке 7000×7000. Убитых, но ещё видимых: ${(wall||[]).length-live.length}.
${table(['класс','стикеров','доля площади','под щитом',...rarities],holds)}
## Сколько живёт стикер
По уничтоженным. «После щита» — часы стены от конца щита до гибели.
${table(['редкость','наклеено','уничтожено','щит, ч (медиана)','жизнь, ч (медиана)','после щита, ч (медиана)','после щита, ч (90%)',...cls.map(c=>'убил: '+name(c))],life)}
## Кто чем бьёт
Доля снятого HP по классам.
${table(['цель','снято HP',...cls.map(name)],damage)}
## Гибель мифических
${mythic.length?table(['сутки стены','чей','кто добил','щит был, ч','прожил после щита, ч'],mythic):'За прогон не уничтожен ни один мифический.\n'}
Легендарных уничтожено: ${top.length-mythic.length}.

## Что осталось на стене
${table(['редкость','на стене','под щитом','медиана возраста, ч','90% моложе, ч'],alive)}
Отказов от хода из-за чужого щита: ${metrics.skippedShield||0}. Отказов от удара, который снял бы меньше 2% HP: ${metrics.skippedWeak||0}.

## Экономика
Потрачено монет на кейсы: ${spent} (${Object.entries(metrics.spent).map(([t,v])=>name(t)+': '+v).join(', ')}).

## Действия
${table(['действие','всего',...cls.map(name)],Object.keys(metrics.kinds).sort().map(k=>[k,metrics.kinds[k],...cls.map(c=>metrics.byType[c]?.[k]||0)]))}
## Одновременные игроки
«Конфликт» — сервер шесть раз пересчитал исход и сдался (ответ 409).
${table(['одновременно','запросов','медиана, мс','95%, мс','99%, мс','конфликтов','доля','прочих ошибок'],levels)}
## Рост стены
${table(['сутки стены','живых','под щитом','убитых на виду','владельцев','запросов всего','одновременно','95%, мс','база, МБ'],metrics.series.filter((_,i,a)=>i%Math.max(1,Math.floor(a.length/40))===0||i===a.length-1).map(s=>[s.wallDay,s.alive,s.shielded,s.dead,s.owners,s.requests,s.level,s.p95,s.dbMb]))}
## Ошибки
${Object.keys(metrics.errors).length?table(['ответ','раз'],Object.entries(metrics.errors).sort((a,b)=>b[1]-a[1]).slice(0,15)):'Ошибок не было.\n'}`;
 await writeFile(path.join(OUT,'report.md'),md);
 await writeFile(path.join(OUT,'report.json'),JSON.stringify({minutes:realMin,wallDays,scale:SCALE,bots:BOTS,...metrics,levels:Object.fromEntries(Object.entries(metrics.levels).map(([c,s])=>[c,{n:s.n,conflicts:s.conflicts,failed:s.failed,p50:pct(s.ms,.5),p95:pct(s.ms,.95),p99:pct(s.ms,.99)}])),kills:metrics.kills.length>5000?metrics.kills.filter(k=>k.rarity==='mythic'||k.rarity==='legendary'||Math.random()<5000/metrics.kills.length):metrics.kills}));
}

/* ---------- run ---------- */
// One cycle: bots act in simultaneous bursts of 10, then of 25. The gaps keep the
// overall pace near 15-20 actions a second in every phase, so only simultaneity changes.
const PHASES=[{level:10,gap:600/PACE},{level:25,gap:1500/PACE}];
let stopping=false;
process.on('SIGINT',()=>{if(stopping)process.exit(1);stopping=true;console.log('\nОстанавливаю и пишу отчёт…');});

await startServer();
if(process.platform==='darwin')spawn('caffeinate',['-i','-w',String(process.pid)],{stdio:'ignore',detached:true}).unref();
collections=(await (await fetch(BASE+'/api/catalog')).json()).collections;
// Self-check: the experiment is meaningless if the clock is not fast or shields are off.
{const a=await call(observer,'state');metrics.day0=a.data.serverNow/86400000;await sleep(1000);const b=await call(observer,'state');const ratio=(b.data.serverNow-a.data.serverNow)/1000/((b.ms+1000)/1000);
 if(!(ratio>SCALE*.6))throw (stopServer(),Error(`Часы сервера не ускорены (×${ratio.toFixed(1)} вместо ×${SCALE}).`));
 learn(a.data.stickers);const s=stickers.get(Object.keys(a.data.inventory)[0]);const p=await call(observer,'place',{stickerId:s.id,x:400,y:400});
 if(!(p.data.placement?.shieldUntil>p.data.serverNow))throw (stopServer(),Error('Щиты выключены — симуляция шла бы не по настоящим правилам.'));}
console.log(`Симуляция идёт: ${MINUTES} мин, ${BOTS} ботов, часы ×${SCALE}, темп ×${PACE}. Отчёт: ${path.relative(ROOT,OUT)}/report.md`);

const bots=Array.from({length:BOTS},(_,i)=>newBot(i)),endAt=Date.now()+MINUTES*60000,phaseMs=Math.min(15,MINUTES/8)*60000;
let lastSample=0,lastSave=Date.now(),wall=[];
while(Date.now()<endAt&&!stopping){
 const phase=PHASES[Math.floor((Date.now()-metrics.started)/phaseMs)%PHASES.length];
 const idle=bots.filter(b=>!b.busy&&online(b)&&Date.now()>=(b.restUntil||0));per('online','all','ticks');per('online','all','bots',idle.length);for(const b of idle)per('online',b.cls,'bots');
 const crew=[];while(crew.length<phase.level&&idle.length)crew.push(idle.splice(Math.floor(Math.random()*idle.length),1)[0]);
 const started=Date.now();
 await Promise.all(crew.map(async bot=>{bot.busy=true;try{await step(bot,phase.level);}catch(e){metrics.errors['bot '+e.message.slice(0,60)]=(metrics.errors['bot '+e.message.slice(0,60)]||0)+1;}bot.busy=false;bot.restUntil=Date.now()+(4+Math.random()*4)*60000/SCALE;if(bot.retired)bots[bot.seat]=newBot(bot.seat);}));   // a person makes a move every few minutes, not every second
 if(Date.now()-lastSample>60000){wall=await sample(phase.level);lastSample=Date.now();const s=metrics.series.at(-1);console.log(`${s.realMin} мин · сутки стены ${s.wallDay} · живых ${s.alive}, под щитом ${s.shielded} · запросов ${s.requests} · одновременно ${phase.level}`);}
 if(Date.now()-lastSave>300000){await report(false,wall);lastSave=Date.now();}
 // Safety stop: never let the simulation database grow past 4 GB.
 if((metrics.series.at(-1)?.dbMb||0)>4000){console.log('База выросла больше 4 ГБ — останавливаюсь раньше срока.');break;}
 await sleep(Math.max(0,phase.gap-(Date.now()-started)));
}
wall=await sample(0);
await report(true,wall);
stopServer();await sleep(1500);
try{const dir=path.join(STATE,'v3','d1','miniflare-D1DatabaseObject');await mkdir(path.join(OUT,'database'),{recursive:true});for(const f of await readdir(dir))await copyFile(path.join(dir,f),path.join(OUT,'database',f));}catch{}
console.log(`Готово. Отчёт: ${path.join(OUT,'report.md')}`);
process.exit(0);
