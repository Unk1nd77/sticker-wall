import {WORLD_SIZE, RARITIES, REGION_SIZE, REGION_SPAN, NEIGHBOUR_REACH, SHIELDED_LIMIT, DAILY_WEIGHTS, GUARANTEE, CLUB_COINS, STARTER_COINS, extendPrice, inClubZone, shieldHoursFor, placementOutcome, overlaps, coverFrames, hiddenAmong, weightedPick, corners, canonicalInventory, footprintSize, regionOf, regionsAround, generateNick, cleanNick, NICK_RULE} from '../public/rules.js';
import {CASE_HEROES} from '../public/case-heroes.js';
import {rateLimit,rateSweepOf,rateMessage,firstToday,addressKey,readLimit,signLimit,pictureLimit,dayTaken,dayCount,REPORTS_PER_DAY,IP_ACTION_LIMITS,IP_ACCOUNT_LIMITS} from './rate-limit.js';
import {actionSweep} from './sweep.js';
import {funnelDay,funnelBump,funnelMark,funnelDue,counted,FUNNEL_STEPS} from './funnel.js';
import {googleSubject,GOOGLE_CERTS} from './google.js';
import {AVATAR_PRICE,AVATAR_PER_DAY,avatarPixels,avatarBmp,avatarView} from './avatar.js';
import {BOUNTY_DAILY_CAP,BOUNTY_PER_KILL,DAILY_PER_ADDRESS,nextDayAt,bountyToday,bountyFor,chargeView,collect,dailyTaken,dailyRoom,dailyCount} from './retention.js';
import {squareRead} from './wall-read.js';
import {overviewTick} from './overview.js';
import {QUEST_WORDS,STOOD_MIN_MS,HOUR_MS,quested,questRecord,questView,questClaim,questBadge,countPaste,countFree,countDrop,luckOf,isRare} from './quests.js';
import {legendaryWithin,paidWeights,luckRecord,runOf,barOf} from './luck.js';
import {PICTURE_PATH,ownPictures,pictureKey,pictureUrl,servePicture} from './pictures.js';
import {payConfig,payView,createPayment,payNotice,payBack,payTick,paymentState,paymentsOf,testPay,creditPayment,PACKS} from './pay.js';
import {starsConfig,starsWebhook,botName} from './stars.js';
import {loginLink,takeLogin,releaseLogin,sweepLogins,accountOfTelegram,TELEGRAM_PROVIDER} from './telegram-login.js';
let catalogPromise;
// Every answer of the API is JSON and says so: a browser must not take it for anything else, whatever is inside.
const HEADERS={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const json=(data,status=200)=>Response.json(data,{status,headers:HEADERS});
// The one answer that is not JSON: a player's avatar, a picture written by the server itself (see /api/avatar below).
// It says what it is and must not be taken for anything else; it never changes under its address; only this site's
// own pages may show it; opened by itself it can run nothing.
const PICTURE_HEADERS={'Content-Type':'image/bmp','Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; sandbox"};
// An account as an address may name it: the 64 hex characters of a real one, or a local preview's test name.
const AVATAR_OWNER=/^[\w.:@-]{1,80}$/;
const fail=(message,status=400,headers)=>{throw Object.assign(new Error(message),{status,shown:true,headers});};
// The error log is what the owner reads to find a fault, and every line of it costs. A refusal written for the player
// (not enough coins, the charge is not ready, a shield, too many requests) is the game working: it is answered and
// not logged, or any player could fill the log at will. Logged: whatever was not written for the player, and every
// answer of the 5xx kind, with the address asked. From one instance no more than LOG_LINES lines a minute, so a fault
// that hits every request cannot flood the log either; the next line says how many were left out.
const LOG_LINES=20;let logFrom=0,logged=0,unlogged=0;
const trace=(where,e)=>{try{const now=Date.now();if(now-logFrom>=60000||now<logFrom){logFrom=now;logged=0;}if(logged>=LOG_LINES){unlogged++;return;}logged++;console.error('StickerWall API',String(where).slice(0,80),e?.message||e,...(unlogged?[`(and ${unlogged} more not logged)`]:[]));unlogged=0;}catch{}};
// Only messages written here for the player (fail) are shown; anything else, whatever it carries, becomes a plain 503.
const errorResponse=(e,where='')=>{if(!e?.shown||e.status>=500)trace(where,e);return e?.shown?Response.json({error:e.message},{status:e.status,headers:{...HEADERS,...e.headers}}):json({error:'Не удалось сохранить действие. Проверь соединение и повтори.'},503);};
// A field of a body is used only as the plain value it is expected to be. JSON can put an object or an array in any
// place, and turning one into a number or a text can throw (an object with a toString of its own, an array nested
// thousands deep): that is a wrong request, not a fault of the server.
// A number field: a number, or a text that reads as one (pages and scripts send both). `empty` stands for a field
// that is missing or holds a text that is no number. Anything else in its place is refused.
const numberField=(v,empty=NaN)=>v===undefined||v===null?empty:typeof v==='number'?v:typeof v==='string'?(Number.isNaN(Number(v))?empty:Number(v)):fail('Неверный запрос');
// A search compares texts in lower case, without spaces at the ends and with every run of spaces as one space: a
// phone's keyboard adds a space after a word, and «sadge » must find what «sadge» finds.
const searchText=text=>String(text??'').toLowerCase().replace(/\s+/g,' ').trim();
async function catalog(env,request){
 if(!catalogPromise)catalogPromise=Promise.all(['catalog.json','collections.json','retired-catalog.json'].map(path=>env.ASSETS.fetch(new Request(new URL('/'+path,request.url))).then(r=>{if(!r.ok)throw Error('Каталог недоступен');return r.json();}))).then(([stickers,collections,retired])=>{
  // Strength is set by rarity alone and the shield by rarity and the price of the sticker's case. The catalog files
  // store neither: both are set here, for retired stickers too.
  const cheapest=Math.min(...collections.map(c=>c.cost)),costOf=new Map(collections.map(c=>[c.id,c.cost]));
  for(const s of [...stickers,...retired]){s.hp=RARITIES[s.rarity].hp;s.caseCost=costOf.get(s.collectionId)||cheapest;s.shieldHours=shieldHoursFor(s.rarity,s.caseCost,cheapest);}
  // Every picture on another site gets its address on this one (worker/pictures.js), before anything below copies a
  // sticker anywhere: no answer hands a page an address on cdn.7tv.app. pictures: key → the original address.
  const pictures=ownPictures([...stickers,...retired]);
  // Names do not establish image identity or collection relevance. Only recorded
  // visual decisions and confirmed aliases affect case eligibility.
  const available=stickers.filter(s=>!s.caseExcluded),byCollection=new Map(collections.map(c=>[c.id,[]]));
  for(const s of available)byCollection.get(s.collectionId)?.push(s);
  for(const c of collections){const list=byCollection.get(c.id);c.count=list.length;c.preview=Object.keys(RARITIES).map(r=>list.find(s=>s.rarity===r)).filter(Boolean);c.rarityCounts=Object.fromEntries(Object.keys(RARITIES).map(r=>[r,list.filter(s=>s.rarity===r).length]));const weight=Object.entries(c.rarityCounts).reduce((sum,[r,n])=>sum+(n?RARITIES[r].weight:0),0);c.odds=Object.fromEntries(Object.entries(c.rarityCounts).filter(([,n])=>n).map(([r])=>[r,+(RARITIES[r].weight/weight*100).toFixed(4)]));}
  // A cover must advertise a sticker that can actually drop from this case.
  // Its record names the picture's original address too; a page is given ours (no page loads it today).
  const own=url=>{const key=pictureKey(url);return key?pictureUrl(key):url;};
  for(const c of collections){const hero=CASE_HEROES[c.id];c.hero=hero&&byCollection.get(c.id).some(s=>s.id===hero.id)?{...hero,catalogUrl:own(hero.catalogUrl),sourceUrl:own(hero.sourceUrl)}:null;}
  const byId=new Map(stickers.map(s=>[s.id,s])),live=collections.filter(c=>c.count);
  // What a search is compared with: each name as searchText leaves it, made once.
  const names=new Map(available.map(s=>[s.id,searchText(s.name)]));
  // Aliases of one image are one sticker (see canonicalInventory). collectionsOf: for a sticker's own id, the case
  // of every sticker it stands for, so an obtained sticker counts wherever a case offers it.
  const canon=id=>{const identity=byId.get(id)?.visualIdentity;return identity&&byId.has(identity)?identity:id;},collectionsOf=new Map();
  for(const s of available){const id=canon(s.id);if(!collectionsOf.has(id))collectionsOf.set(id,[]);collectionsOf.get(id).push(s.collectionId);}
  // The free daily case is the cheapest one there is.
  const dailyOf=c=>{const w=Object.entries(c.rarityCounts).reduce((n,[r,k])=>n+(k?DAILY_WEIGHTS[r]:0),0);return Object.fromEntries(Object.entries(c.rarityCounts).filter(([,k])=>k).map(([r])=>[r,+(DAILY_WEIGHTS[r]/w*100).toFixed(4)]));};
  // Commons by the price of their case, lowest price first: all of one step are equal in strength and in shield.
  const steps=[...new Set(live.map(c=>c.cost))].sort((a,b)=>a-b),commonsAt=cost=>live.filter(c=>c.cost===cost).flatMap(c=>byCollection.get(c.id)).filter(s=>s.rarity==='common');
  return {stickers,available,collections:live,byId,names,pictures,wallById:new Map([...retired,...stickers].map(s=>[s.id,s])),byCollection,canon,collectionsOf,cheapest,
   // The prices cases are sold at, lowest first: each has its own bar of the legendary guarantee (guaranteeView).
   costs:steps,
   // The free opening a streak of seven days gives is for any case of the second price (quests.js); with one price only, of that one.
   streakCost:steps[1]??steps[0],
   // The charge draws a common sticker from every case of the lowest price: same strength and shield, more variety.
   // The free kit of a new player (see freeKit) is drawn from the same commons and from those of the next price.
   // An alias of another picture is left out of the kit: in the inventory it would fold into the picture it stands for.
   chargePool:commonsAt(steps[0]),kitPools:steps.slice(0,2).map(cost=>commonsAt(cost).filter(s=>canon(s.id)===s.id)),daily:live.reduce((least,c)=>c.cost<least.cost?c:least,live[0]),dailyOdds:dailyOf(live.reduce((least,c)=>c.cost<least.cost?c:least,live[0]))};
 }).catch(e=>{catalogPromise=null;throw e;});
 return catalogPromise;
}
// A sticker's shield in milliseconds, a whole number of them. A sticker of a dearer case has its hours stretched by
// the ratio of the prices (shieldHoursFor), which seldom comes out even; the wall keeps and sends whole milliseconds.
// times: that many shields in a row, rounded together and not one by one. An extension adds the difference between
// two such sums (see /api/extend), so the fractions of many extensions never add up: a shield with any number of
// them ends within half a millisecond of where the exact lengths would end it.
const shieldMs=(sticker,times=1)=>Math.round(sticker.shieldHours*3600000*times);
// Local experiments can run the wall's clock faster from a fixed anchor (TIME_SCALE, TIME_ANCHOR), so a
// shield measured in days runs out in minutes. Only in local preview; production always uses real time.
let clock=()=>Date.now(),clockScale=1;
function setClock(env){
 const scale=Number(env.TIME_SCALE),anchor=Number(env.TIME_ANCHOR);
 const fast=env.LOCAL_PREVIEW==='true'&&scale>1&&anchor>0;
 clock=fast?()=>Math.round(anchor+(Date.now()-anchor)*scale):()=>Date.now();clockScale=fast?scale:1;
}
// The cookie is SameSite=Lax: a link to the site followed from somewhere else arrives with it. With Strict it arrived
// without, got a new cookie in the answer, and the browser kept that one instead of the player's own. Requests another
// site makes by itself (pictures, frames, forms) still come without it, and no action is a GET.
async function userSession(request,env){
 if(env.LOCAL_PREVIEW==='true'&&['localhost','127.0.0.1'].includes(new URL(request.url).hostname))return {id:request.headers.get('x-preview-user')||'preview-player',preview:true};
 const cookie=request.headers.get('Cookie')||'',match=cookie.match(/(?:^|;\s*)sw_session=([a-f0-9]{64})(?:;|$)/);
 const token=match?.[1]||Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 return {id:Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join(''),cookie:match?null:`sw_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000`};
}
// The network address behind the request as the key of the per-address limits and of the visitor count: the one place
// it is made (see addressKey). Keyed with TURNSTILE_SECRET, which production always has, so what the database keeps
// cannot be turned back into addresses; no secret of its own is needed for that.
// Cloudflare always sets the header; without it everyone shares one key, which only makes the limits stricter.
const clientKey=(request,env)=>addressKey('ip:',request.headers.get('CF-Connecting-IP'),env.TURNSTILE_SECRET);
// A request another site made, as the browser itself reports it. It never gets a new cookie: sent without the player's
// own (a form posted from another page is such a request even with SameSite=Lax), it would replace it in the browser.
const foreign=request=>request.headers.get('Sec-Fetch-Site')==='cross-site'||(request.headers.get('Origin')||new URL(request.url).origin)!==new URL(request.url).origin;
// A request body is read as it comes and never past BODY_MAX bytes, whatever the request says about its length.
const BODY_MAX=16000,JSON_TYPE=/^application\/json\s*(;|$)/i;
async function readBody(request){
 if(Number(request.headers.get('Content-Length')||0)>BODY_MAX)fail('Слишком большой запрос',413);
 const reader=request.body?.getReader(),decoder=new TextDecoder();let raw='',size=0;
 if(reader)for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>BODY_MAX){await reader.cancel().catch(()=>{});fail('Слишком большой запрос',413);}raw+=decoder.decode(value,{stream:true});}
 let body;try{body=JSON.parse(raw+decoder.decode());}catch{}
 if(!body||typeof body!=='object'||Array.isArray(body))fail('Неверный запрос',400);
 return body;
}
// Addresses already counted as visitors today, remembered by this instance so that repeats cost no database write.
const visitors=new Set();
const mapPlacement=(p,cat)=>({...footprintSize(cat.wallById.get(p.sticker_id),p.size),id:p.id,stickerId:p.sticker_id,rarity:cat.wallById.get(p.sticker_id)?.rarity||'common',owner:p.owner,ownerNick:p.owner_nick||'',ownerClub:(p.owner_purchased||0)>=CLUB_COINS,extensions:p.extensions||0,x:p.x,y:p.y,size:p.size,rotation:p.rotation,hp:p.hp,maxHp:p.max_hp,shieldUntil:p.shield_until,placedAt:p.placed_at,layer:p.layer});
const START_BALANCE=500;
// What a new account starts with. START_BALANCE is the game's number. For a test period the owner can give new
// players more through the variable START_BALANCE in wrangler.jsonc; without the variable the game's number stands.
let startBalance=START_BALANCE;
const setStart=env=>{const n=Number(env.START_BALANCE);startBalance=Number.isInteger(n)&&n>0&&n<=1e7?n:START_BALANCE;};
// Placeholder to tune: the most browsers kept signed in to one saved account; one more signs the oldest out.
const SESSIONS_PER_ACCOUNT=20;
const freshNick=()=>generateNick(()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296);
// Accounts older than nicknames get one the first time they are read.
async function named(db,a){
 if(a&&!a.nick){await db.prepare("UPDATE accounts SET nick=? WHERE id=? AND nick=''").bind(freshNick(),a.id).run();a.nick=(await db.prepare('SELECT nick FROM accounts WHERE id=?').bind(a.id).first()).nick;}
 return a;
}
// Accounts older than the collection record get it the first time they are read: every sticker their inventory has
// an entry for (until the record is made, a used-up sticker keeps its entry at zero: see inventoryOf) and every
// sticker of theirs on the wall.
// A database still waiting for its migrations has no such record: the account stays unseeded and is tried again on
// the next read, so the wall and the state keep answering and only the collection counts are missing meanwhile.
async function seeded(db,a,cat){
 if(a&&!a.collection_seeded)try{
  const wall=await db.prepare('SELECT DISTINCT sticker_id FROM placements WHERE owner=?').bind(a.id).all();
  const ids=[...new Set([...Object.keys(JSON.parse(a.inventory)),...wall.results.map(r=>r.sticker_id)].filter(id=>cat.byId.has(id)).map(cat.canon))];
  await db.batch([collect(db,a.id,ids,clock()),db.prepare('UPDATE accounts SET collection_seeded=1 WHERE id=?').bind(a.id)]);a.collection_seeded=1;
 }catch(e){trace('collection record',e);}
 return a;
}
// The account's stickers as the game counts them: aliases of one picture folded into one (canonicalInventory), and no
// entry for a sticker that is used up. The map is sent with answers and written back with every action, so it must
// hold what the player has, not everything the player ever had: that is the collection record's to remember.
// Accounts written before this rule still hold entries at zero; they are dropped here, on reading, and so are gone
// from the database the next time the account is written. One case keeps them: an account whose collection record is
// not made yet (a database waiting for its migrations), because seeded() makes that record from these very entries.
const inventoryOf=(a,cat)=>{const all=canonicalInventory(JSON.parse(a.inventory),cat.byId);if(a.collection_seeded)for(const id of Object.keys(all))if(!(all[id]>0))delete all[id];return all;};
// Every sticker the account has ever obtained. Nothing while the record's table is not there yet.
const collectedIds=(db,id)=>db.prepare('SELECT sticker_id FROM collected WHERE account=?').bind(id).all().then(rows=>rows.results.map(r=>r.sticker_id),()=>[]);
// How many of them each case has.
function collectedCounts(ids,cat){
 const counts={};
 for(const id of ids)for(const c of cat.collectionsOf.get(id)||[])counts[c]=(counts[c]||0)+1;
 return counts;
}
// Tasks of the day, the streak and achievements (quests.js). The account's row holds its record of them; the three
// things the record does not hold are read here: how many different stickers the account has ever obtained, when the
// oldest of its stickers that still stands was pasted, and whether its progress is saved with Google.
// signInOn: the server offers sign-in. Set with the clock, once a request.
let signInOn=false;
const setSignIn=env=>{signInOn=!!env.GOOGLE_CLIENT_ID;};
// 0 when none of the account's stickers stands. Migration 0017 has an index that finds the row in one step.
const oldestOf=(db,id)=>db.prepare('SELECT placed_at FROM placements WHERE owner=? AND hp>0 ORDER BY placed_at LIMIT 1').bind(id).first().then(r=>r?.placed_at||0);
// When the oldest sticker the account pasted today that still stands was pasted, 0 when there is none: what the task
// «Продержи стикер на стене час» is measured by (stoodToday of quests.js). The same index finds it.
const dayStart=now=>Date.parse(funnelDay(now));
const freshOf=(db,id,now)=>db.prepare('SELECT placed_at FROM placements WHERE owner=? AND hp>0 AND placed_at>=? ORDER BY placed_at LIMIT 1').bind(id,dayStart(now)).first().then(r=>r?.placed_at||0);
const rarityIn=cat=>id=>cat.wallById.get(id)?.rarity;
// What the pages are shown, or nothing for a database that has not had the migration. x: {got,oldest,fresh,saved,signIn}.
// A record that is not begun says nothing of luck yet, and the collection record does: `ids` when the caller has
// read it, otherwise it is read here (once in an account's life: its first action that counts begins the record).
async function questsOf(db,a,cat,now,x,ids){
 if(!quested(a))return null;
 const luck=questRecord(a,funnelDay(now)).v?0:luckOf(ids||await collectedIds(db,a.id),rarityIn(cat));
 return questView(a,now,{...x,luck,cost:cat.streakCost});
}
// A handler counts in the account's record through this, inside its own action: what is left in a.quests is written
// by mutate together with the balance and the inventory, under the same guard, so a repeated request counts nothing
// twice and a request decided again counts from the account as it then is. Returns what `count` returns.
async function counting(db,a,cat,now,count){
 if(!quested(a))return null;
 const q=questRecord(a,funnelDay(now));
 if(!q.v){q.l=(q.l||0)|luckOf(await collectedIds(db,a.id),rarityIn(cat));q.v=1;}
 const out=count(q);a.quests=JSON.stringify(q);
 return out;
}
// The same things in one statement, for the handler that pays and for the answer of an action. The day's first
// millisecond is written into the statement as a number (it is the server's own, never a request's).
const questFacts=now=>`(SELECT count(*) FROM collected WHERE account=a.id) AS quest_got,(SELECT placed_at FROM placements WHERE owner=a.id AND hp>0 ORDER BY placed_at LIMIT 1) AS quest_oldest,(SELECT placed_at FROM placements WHERE owner=a.id AND hp>0 AND placed_at>=${Number(dayStart(now))} ORDER BY placed_at LIMIT 1) AS quest_fresh,(SELECT count(*) FROM identities WHERE provider='google' AND account=a.id) AS quest_saved`;
const factsIn=row=>({got:row?.quest_got||0,oldest:row?.quest_oldest||0,fresh:row?.quest_fresh||0,saved:signInOn&&row?.quest_saved>0,signIn:signInOn});
const isCollected=(db,id,sticker)=>db.prepare('SELECT 1 AS yes FROM collected WHERE account=? AND sticker_id=?').bind(id,sticker).first();
// For each case price there is: what its bar of the legendary guarantee needs (barOf of luck.js), and nothing else.
// The mythic guarantee is silent, and no chance is told to a page here.
const guaranteeView=(pity,cat)=>{const {runs}=luckRecord(pity);return Object.fromEntries(cat.costs.map(cost=>[cost,barOf(runs,cost)]));};
// Coins bought with money. There are no payments yet: the only caller is the local simulation; a payment handler
// would call the same thing. starter: the one-time pack, its coins and one legendary from the cheapest case.
async function purchase(db,owner,cat,coins,starter){
 for(let attempt=0;attempt<6;attempt++){
  const a=await db.prepare('SELECT balance,inventory,revision,purchased,starter,collection_seeded FROM accounts WHERE id=?').bind(owner).first();if(!a)fail('Аккаунт не найден',404);
  if(starter&&a.starter)fail('Стартовый набор уже куплен.',409);
  const inventory=inventoryOf(a,cat),add=starter?STARTER_COINS:coins;let gift=null;
  if(starter){gift=weightedPick(cat.byCollection.get(cat.daily.id).filter(s=>s.rarity==='legendary'),()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296);inventory[gift.id]=(inventory[gift.id]||0)+1;}
  const done=await db.prepare('UPDATE accounts SET balance=balance+?,purchased=purchased+?,inventory=?,starter=?,revision=revision+1 WHERE id=? AND revision=? RETURNING revision').bind(add,add,JSON.stringify(inventory),starter?1:a.starter,owner,a.revision).first();
  if(done){if(gift)await collect(db,owner,[cat.canon(gift.id)],clock()).run();return {balance:a.balance+add,purchased:a.purchased+add,club:a.purchased+add>=CLUB_COINS,sticker:gift,inventory:visibleInventory(canonicalInventory(inventory,cat.byId),cat)};}
 }
 fail('Не удалось зачислить покупку. Повтори попытку.',409);
}
// The free daily case, coins earned for kills today, collection progress, and the tasks of the day with the streak and
// the achievements (quests: not there until the database has had migration 0017).
// signIn: sign-in is on; saved: this account has an identity. Without one, with sign-in on, the case of the day needs it.
async function retentionView(db,a,cat,signIn,saved){
 const now=clock(),day=funnelDay(now),free=a.daily_day!==day,needsSignIn=signIn&&!saved;
 const [ids,oldest,fresh]=await Promise.all([collectedIds(db,a.id),quested(a)?oldestOf(db,a.id):0,quested(a)?freshOf(db,a.id,now):0]),quests=await questsOf(db,a,cat,now,{got:ids.length,oldest,fresh,saved:signIn&&saved,signIn},ids);
 return {daily:{collectionId:cat.daily.id,available:free&&!needsSignIn,needsSignIn,nextAt:free?0:nextDayAt(now)},bounty:{today:bountyToday(a,day),cap:BOUNTY_DAILY_CAP,perKill:BOUNTY_PER_KILL},charge:(({from,...c})=>c)(chargeView(a.charge_at,now)),collected:collectedCounts(ids,cat),guarantee:guaranteeView(a.pity,cat),club:(a.purchased||0)>=CLUB_COINS,purchased:a.purchased||0,starterTaken:!!a.starter,...(quests?{quests}:{})};
}
async function findAccount(db,id,cat){
 const a=await seeded(db,await named(db,await db.prepare('SELECT * FROM accounts WHERE id=?').bind(id).first()),cat);
 return a?{...a,inventory:inventoryOf(a,cat)}:null;
}
// With TURNSTILE_SECRET set, an account (starter kit and coins) is created only by /api/join after
// Cloudflare confirms a human. Without the secret the old behaviour stays: created on first contact.
async function verifyHuman(env,token,request){
 if(typeof token!=='string'||!token||token.length>2048)fail('Не удалось проверить, что ты не робот. Попробуй ещё раз.',403);
 const form=new FormData();form.append('secret',env.TURNSTILE_SECRET);form.append('response',token);
 const ip=request.headers.get('CF-Connecting-IP');if(ip)form.append('remoteip',ip);
 const check=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:form}).then(r=>r.json()).catch(()=>({}));
 if(!check.success)fail('Проверка не пройдена. Обнови страницу и попробуй ещё раз.',403);
}
// The free kit of a new player: fifteen different commons, one copy of each, three from the cases of the lowest price
// and twelve from the cases of the next (with one price only, all fifteen from it). In a fight that is what the
// first kit was, five pictures three times each; but with it every new player brought the same five to the wall.
// Which fifteen is decided by the account id alone, not by chance. Two first requests of one new account can arrive
// together: one creates the account, and both record their kit as obtained (see account). Kits drawn at random
// would differ, and the record would hold stickers the player never had; a kit drawn from the id is the same in both.
// Two bytes of the id's digest point at each sticker (thirty-two bytes: enough for sixteen); one already in the kit
// gives way to the next in its list.
const KIT_SPLIT=[3,12];
async function freeKit(cat,id){
 const roll=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('free-kit:'+id))),kit={},[low=[],next=[]]=cat.kitPools;let at=0;
 for(const [pool,n] of next.length?[[low,KIT_SPLIT[0]],[next,KIT_SPLIT[1]]]:[[low,KIT_SPLIT[0]+KIT_SPLIT[1]]])for(let left=Math.min(n,pool.length);left>0;left--,at+=2){let i=(roll[at]<<8|roll[at+1])%pool.length;while(kit[pool[i].id])i=(i+1)%pool.length;kit[pool[i].id]=1;}
 return kit;
}
// seen: local preview has no cookies, so there a session counts as visited together with its account.
// client: the address key when the request may create an account, which is then limited per address.
async function account(db,id,cat,seen,client){
 let a=await seeded(db,await named(db,await db.prepare('SELECT * FROM accounts WHERE id=?').bind(id).first()),cat);
 // A small taste, commons only: enough to try the wall, not enough to skip the cases.
 if(!a){
  if(client){const wait=await rateLimit(db,'ip-new:'+client,clock(),clockScale,IP_ACCOUNT_LIMITS);if(wait)fail('С этого адреса пришло слишком много новых игроков. Попробуй позже.',429,{'Retry-After':String(Math.ceil(wait/1000))});}
  const kit=await freeKit(cat,id);
  const day=funnelDay(clock());
  await counted(db,[db.prepare('INSERT OR IGNORE INTO accounts (id,balance,inventory,revision,migrated,nick,created_day,collection_seeded) VALUES (?,?,?,0,0,?,?,1)').bind(id,startBalance,JSON.stringify(kit),freshNick(),day),collect(db,id,[...new Set(Object.keys(kit).map(cat.canon))],clock()),db.prepare('INSERT OR IGNORE INTO world (id,revision) VALUES (1,0)')],
   [...(seen?[funnelBump(db,day,'visited','EXISTS (SELECT 1 FROM accounts WHERE id=? AND funnel&1=0)',[id])]:[]),...funnelMark(db,id,'verified',day)]);
  a=await db.prepare('SELECT * FROM accounts WHERE id=?').bind(id).first();
 }return {...a,inventory:inventoryOf(a,cat)};
}
// What an answer shows of the inventory: stickers the catalog still has, and of those only the ones in hand.
const visibleInventory=(inventory,cat)=>Object.fromEntries(Object.entries(inventory).filter(([id,copies])=>copies>0&&cat.byId.has(id)));
// Sign-in (GOOGLE_CLIENT_ID set). What the page needs to offer it: the public client id, whether this account has an
// identity (linked), whether this browser reached it by signing in (signedIn: signing out returns it to its own guest
// account; the browser the account was made in signs out to a new guest), and whether to remind a guest who came back on a later day (saveHint). No identity ever leaves the server.
// An account is saved when it has an identity of any provider: Google, or Telegram (since 11 November 2026).
// provider: one provider only.
const identityOf=(db,account,provider)=>provider?db.prepare('SELECT subject FROM identities WHERE provider=? AND account=?').bind(provider,account).first():db.prepare('SELECT subject FROM identities WHERE account=? LIMIT 1').bind(account).first();
// telegramBot: the bot's @name, when the Telegram bot is on (stars.js): the page offers «Войти через Telegram».
async function signView(db,google,a,self,env){
 if(!google)return {};
 const linked=!!a&&!!await identityOf(db,a.id),tg=starsConfig(env),telegramBot=tg.on?await botName(tg):null;
 return {googleClientId:google,linked,signedIn:!!a&&a.id!==self,saveHint:!!a&&!linked&&funnelDay(clock())>a.created_day,...(telegramBot?{telegramBot}:{})};
}
// Something a guest would be sorry to leave behind: stickers on the wall, coins spent, a nickname of their own.
async function guestProgress(db,a){
 const placed=(await db.prepare('SELECT count(*) AS n FROM placements WHERE owner=?').bind(a.id).first()).n;
 return placed>0||a.balance!==startBalance||a.funnel&FUNNEL_STEPS.nick_changed?{nick:a.nick,placed,spent:Math.max(0,startBalance-a.balance)}:null;
}
function accountView(a,cat){return {nick:a.nick,balance:a.balance,avatar:avatarView(a),inventory:visibleInventory(a.inventory,cat),stickers:Object.keys(a.inventory).filter(id=>a.inventory[id]>0).map(id=>cat.byId.get(id)).filter(Boolean)};}
// The next draw layer, taken from the one world-wide counter inside the committing batch itself.
const NEXT_LAYER='(SELECT coalesce(max(revision),0)+1 FROM world WHERE id=1)';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// What a paste reads of the wall: one statement, and no more rows than this whatever has been piled up near it.
// Every sticker that stands (hp>0) with its centre within `reach` of the paste. These are the ones that fight and
// the ones that shield, so none of them is ever left out, however many destroyed ones lie around or on top of them.
// Stickers that stand do not lie on one another (a paste that stays has destroyed everything it touched), so there are
// only as many as fit side by side. (Ones pasted before the rule of 9 October 2026 may: all of those are read too.)
// Of the destroyed ones, which neither fight nor refuse and can only be erased or hide another destroyed one: from
// each square the paste guards the FALLEN_PER_SQUARE freshest, and of those within reach the FALLEN_NEAR nearest to
// the paste. One that is left out is not erased by this paste and hides nothing for it: it stays on the wall longer,
// and nothing else can come of it. Play does not get there by itself: a place fought over 60 000 times held 400.
// SQUARE is regionOf of public/rules.js in SQL, word for word what the two indexes of migration 0016 are built on.
// With them the database looks only at the standing stickers of the guarded squares and at FALLEN_PER_SQUARE rows of
// each, however many lie there. A database that has not had the migration has no such indexes: the statement is then
// sent again without their names and gives the same rows from the old index, only slower (the second range on x is
// the square's own column, says nothing new and is there for that index to go by).
const FALLEN_PER_SQUARE=2000,FALLEN_NEAR=600;
const SQUARE=`min(${REGION_SPAN-1},max(0,CAST(y/${REGION_SIZE} AS INTEGER)))*${REGION_SPAN}+min(${REGION_SPAN-1},max(0,CAST(x/${REGION_SIZE} AS INTEGER)))`;
const columnOf=square=>{const c=square%REGION_SPAN;return [c?c*REGION_SIZE:-1e300,c<REGION_SPAN-1?(c+1)*REGION_SIZE:1e300];};
function sight(db,squares,at,reach=NEIGHBOUR_REACH){
 const box=[at.x-reach,at.x+reach,at.y-reach,at.y+reach];
 const read=async by=>db.prepare(`SELECT * FROM placements${by('placements_standing')} WHERE ${SQUARE} IN (${squares.map(()=>'?').join(',')}) AND hp>0 AND x BETWEEN ? AND ? AND y BETWEEN ? AND ? UNION ALL SELECT * FROM (SELECT * FROM (${squares.map(()=>`SELECT * FROM (SELECT * FROM placements${by('placements_fallen')} WHERE ${SQUARE}=? AND hp<=0 AND x>=? AND x<? ORDER BY layer DESC LIMIT ${FALLEN_PER_SQUARE})`).join(' UNION ALL ')}) WHERE x BETWEEN ? AND ? AND y BETWEEN ? AND ? ORDER BY (x-?)*(x-?)+(y-?)*(y-?) LIMIT ${FALLEN_NEAR})`).bind(...squares,...box,...squares.flatMap(square=>[square,...columnOf(square)]),...box,at.x,at.x,at.y,at.y).all();
 return read(name=>` INDEXED BY ${name}`).catch(()=>read(()=>''));
}
// How far from its centre a sticker's footprint can reach, with the hair hiddenUnder adds and a little to spare. Two
// stickers farther apart than their reaches added cannot touch, and neither can lie over any point of the other.
const reachOf=p=>Math.hypot(p.ox||0,p.oy||0)+Math.hypot(p.w??p.size,p.h??p.size)*.5001+.01;
const within=(a,b,reach)=>(a.x-b.x)**2+(a.y-b.y)**2<=reach*reach;
// A destroyed sticker stays on the wall with 0 HP: what is still seen of it is not erased. It is removed only once
// nothing of it can be seen: it lies completely under the stickers above it (hiddenUnder of public/rules.js), `cover`
// included, which is the new sticker when the paste leaves one. `fallen` are the stickers this paste destroys.
// Only stickers under the footprint of the paste are looked at, the freshest first, each against the stickers above
// it that are near enough to lie over it. ERASED_AT_ONCE at most are removed, and the weighing stops after
// HIDDEN_WORK steps. A step is one sticker looked at as a possible cover, or one cover weighed against one point;
// finding out whether a destroyed sticker is under the paste at all counts as TOUCH_WORK of them. What is not
// reached, like a cover out of reach, can only keep a sticker longer, and the next paste there starts again.
// Ordinary play does not come near the end of the count: a place fought over 60 000 times used a third of it at
// its worst, and tests/piles.test.mjs holds a run of play to what the rule's own text erases.
const ERASED_AT_ONCE=50,HIDDEN_WORK=400000,TOUCH_WORK=500;
function hiddenBelow(proposal,placed,fallen,cover){
 // The covers there can be, from the top down: the new sticker, then the wall by layer. Each is measured once.
 const all=[...cover,...placed.slice().sort((a,b)=>b.layer-a.layer)],n=all.length,first=cover.length,frames=coverFrames(all),x=new Float64Array(n),y=new Float64Array(n),r=new Float64Array(n),picked=new Int32Array(n),mine=reachOf(proposal),work={left:HIDDEN_WORK},gone=[];
 for(let i=0;i<n;i++){x[i]=all[i].x;y[i]=all[i].y;r[i]=reachOf(all[i]);picked[i]=i;}
 // above: where the stickers above this one end in the list.
 for(let i=first,above=first;i<n&&gone.length<ERASED_AT_ONCE&&work.left>0;i++){
  const d=all[i];if(i>first&&all[i-1].layer>d.layer)above=i;
  if(!(d.hp<=0||fallen.has(d.id))||!within(d,proposal,r[i]+mine))continue;
  work.left-=TOUCH_WORK;if(!overlaps(proposal,d))continue;
  let m=first;work.left-=above-first;
  for(let j=first;j<above;j++){const dx=x[j]-x[i],dy=y[j]-y[i],reach=r[j]+r[i];if(dx*dx+dy*dy<=reach*reach)picked[m++]=j;}
  if(hiddenAmong(d,frames,picked.subarray(0,m),undefined,work))gone.push(d);
 }
 return gone;
}
// An action commits only if the account, and every wall region in `guarded`, is as it was when read.
// Nothing here depends on the wall as a whole: with no guarded regions (a case opening) only the account counts.
//
// The answer stored for a request id (the table `actions`) is what the action itself did: the drop, the placement,
// the outcome, the reward. The balance and the inventory are not in it. They are added when the answer is given, the
// first time and on every repeat, as the account has them at that moment, and the statement that finds the stored
// answer reads them with it: no request more than before. So a stored answer does not grow with the account (it used
// to carry the whole inventory: 75 KB a row for a collector), a repeat that arrives after other actions does not
// bring old numbers back to the page, and every twin of a request reads the account as the one that committed left
// it, never as its own unused plan would have. A refusal and an answer that changed nothing (a shield) are not
// stored: a repeat of such a request is decided anew, and still acts once at most.
// Answers stored before this carried both inside. They are read the same way and the account's own replace them.
// The tasks of the day, the streak and the achievements (quests) come with the answer the same way, as the account
// has them at that moment: an action that finished a task says so, and no handler stores a word about them. What the
// account's row does not hold of them is read by the same statement (questFacts), and only when there is an answer
// to give. A database without the tables that statement names gets its answers as before, without them.
const REQUEST_ID=/^[a-zA-Z0-9-]{12,80}$/;
async function mutate(db,owner,body,cat,operation,guarded=[]){
 if(typeof body.requestId!=='string'||!REQUEST_ID.test(body.requestId))fail('Не удалось подтвердить действие. Повтори попытку.');
 const key=owner+':'+body.requestId,marks=guarded.map(()=>'?').join(',');
 const answered=facts=>db.prepare(`SELECT s.result,a.*${facts} FROM actions s LEFT JOIN accounts a ON a.id=s.owner WHERE s.id=? AND s.owner=? AND s.applied=1`).bind(key,owner).first();
 const stored=async()=>{const at=clock(),row=await answered(','+questFacts(at)).catch(()=>answered(''));if(!row)return null;const quests=await questsOf(db,row,cat,at,factsIn(row));return {...JSON.parse(row.result),balance:row.balance??0,inventory:visibleInventory(canonicalInventory(JSON.parse(row.inventory||'{}'),cat.byId),cat),...(quests?{quests}:{})};};
 for(let attempt=0;attempt<6;attempt++){
  if(attempt)await sleep(Math.random()*15*attempt);
  const saved=await stored();if(saved)return saved;
  // Region versions only grow, so their sum is unchanged exactly when none of them changed. Read before
  // the operation reads the stickers: whatever lands in between is then caught by the guard.
  const seen=guarded.length?(await db.prepare(`SELECT coalesce(sum(revision),0) AS total FROM regions WHERE id IN (${marks})`).bind(...guarded).first()).total:0;
  const a=await account(db,owner,cat);
  // A twin of this very request may have committed while we were reading: then what we just saw (its sticker's
  // shield, the copy it spent) is our own doing, and the answer is the stored one, not a refusal.
  let plan;try{plan=await operation(a);}catch(e){const twin=await stored();if(twin)return twin;throw e;}
  if(plan.noCommit)return await stored()||plan.result;
  const guard='EXISTS (SELECT 1 FROM actions WHERE id=? AND applied=0)';
  // Counters ride in the action's own batch, under the same guard, so a retried request counts nothing twice.
  const day=funnelDay(clock()),counters=funnelDue(a,day,...[].concat(plan.funnel),'returned_next_day').flatMap(s=>funnelMark(db,owner,s,day,guard,[key]));
  // The stored answer gets its layer in the same statement that decides the commit, so a replay returns the real one.
  const answer=plan.layerPath?`json_set(?,'${plan.layerPath}',${NEXT_LAYER})`:'?';
  // plan.require: one more condition decided by the committing statement itself (a limit shared by several accounts).
  const batch=[db.prepare(`INSERT OR IGNORE INTO actions (id,owner,result,created_at,applied) SELECT ?,?,${answer},?,0 WHERE (SELECT revision FROM accounts WHERE id=?)=?${guarded.length?` AND (SELECT coalesce(sum(revision),0) FROM regions WHERE id IN (${marks}))=?`:''}${plan.require?` AND ${plan.require.sql}`:''}`).bind(key,owner,JSON.stringify(plan.result),clock(),owner,a.revision,...(guarded.length?[...guarded,seen]:[]),...(plan.require?.binds||[])),
   // The account's record of tasks, streak and achievements is written with them, as the operation left it (counting).
   db.prepare(`UPDATE accounts SET balance=?,inventory=?${quested(a)?',quests=?':''},revision=revision+1 WHERE id=? AND ${guard}`).bind(a.balance,JSON.stringify(a.inventory),...(quested(a)?[a.quests]:[]),owner,key),
   ...plan.statements(guard,key),
   ...(plan.touched||[]).map(id=>db.prepare(`INSERT INTO regions (id,revision) SELECT ?,1 WHERE ${guard} ON CONFLICT(id) DO UPDATE SET revision=revision+1`).bind(id,key)),
   // world.revision is no longer a lock, only a counter of wall changes: it numbers the layers.
   ...(guarded.length?[db.prepare(`INSERT INTO world (id,revision) SELECT 1,1 WHERE ${guard} ON CONFLICT(id) DO UPDATE SET revision=revision+1`).bind(key)]:[])];
  await counted(db,batch,counters,[db.prepare('UPDATE actions SET applied=1 WHERE id=? AND applied=0').bind(key)]);
  const committed=await stored();
  if(committed){
   // Old rows of the log of answers and limiter rows nobody has touched for days are removed by the owner's tools on
   // their schedule (admin/sweep.js, worker/sweep.js). This occasional pass, one batch, is the spare: it is all a
   // local run without the tools has, and it works on if the schedule ever stops.
   if(Math.random()<.02)await db.batch([actionSweep(db,clock()),rateSweepOf(db,clock(),clockScale)]).catch(()=>{});
   return committed;
  }
 }
 fail(guarded.length?'Стена только что изменилась. Попробуй ещё раз.':'Не удалось подтвердить действие. Повтори попытку.',409);
}
async function handle(request,env,session,ctx){
 const u=new URL(request.url);
 if(!u.pathname.startsWith('/api/'))return env.ASSETS.fetch(request);
 try{
  const cat=await catalog(env,request);
  if(u.pathname==='/api/catalog'){
   const collection=u.searchParams.get('collection'),q=searchText((u.searchParams.get('q')||'').slice(0,100)),rarity=u.searchParams.get('rarity');
   let list=collection?cat.byCollection.get(collection)||[]:cat.available;
   if(q)list=list.filter(s=>cat.names.get(s.id).includes(q));if(rarity&&rarity!=='all')list=list.filter(s=>s.rarity===rarity);
   const page=Math.max(0,parseInt(u.searchParams.get('page'))||0),limit=48;
   return json({stickers:list.slice(page*limit,(page+1)*limit),total:list.length,page,pages:Math.ceil(list.length/limit),collections:cat.collections,catalogTotal:cat.available.length,rarities:RARITIES,worldSize:WORLD_SIZE,cheapestCase:cat.cheapest,dailyOdds:cat.dailyOdds,pay:payView(payConfig(env),!!env.GOOGLE_CLIENT_ID,starsConfig(env).on)});
  }
  const db=env.DB,google=env.GOOGLE_CLIENT_ID||'';
  if(!db)fail('Стена временно недоступна. Попробуй чуть позже.',503);
  // "Is the site alive", asked by the owner's scheduled check (admin/health.js). The answer is yes only if the catalog
  // above has loaded and the database answers a read of one row. It stands before every limit kept per address: the
  // check comes from an address it shares with every other worker on Cloudflare, and a refusal there would either be
  // taken for an outage or hide a real one. It has no player behind it: no cookie, no account, nothing written.
  if(u.pathname==='/api/alive'){if(request.method!=='GET')return json({error:'Не найдено'},404);await db.prepare('SELECT revision FROM world WHERE id=1').first();return json({ok:true,serverNow:clock()});}
  // Local preview picks the player by a header and has no addresses to tell apart: no per-address limits there.
  const client=session.preview?null:await clientKey(request,env),stateRead=u.pathname==='/api/state'&&request.method==='GET',wallRead=u.pathname==='/api/wall'&&request.method==='GET';
  // The two reads have a limit per address, counted in memory and checked before the database is asked anything.
  // A page over it keeps what it has on screen and asks again on its next refresh.
  const ceiling=wait=>{if(wait)fail('Слишком много запросов с этого адреса. Попробуй через минуту.',429,{'Retry-After':String(Math.ceil(wait/1000))});};
  if(client&&(stateRead||wallRead))ceiling(readLimit(client,Date.now()));
  // The wall by squares (wall-read.js): what has changed, the squares themselves, who pasted, the overview picture.
  // The same answer for everyone: no session, no cookie, no account, nothing written. Each request counts against
  // the same ceiling per address as the two reads above, before the database is asked anything.
  if(u.pathname.startsWith('/api/wall/')){if(client)ceiling(readLimit(client,Date.now()));return await squareRead(request,env,ctx,{cat,clock});}
  // A player's own avatar as a picture (see avatar.js): the file is written here from the colours kept for the account.
  // The pages ask for it by the account and the number of its picture, both of which the wall and the lists give
  // them. Only the picture that is shown now is kept, so any other number, an account with the cat, an account that
  // does not exist and an address that makes no sense all get the same «не найдено» after the same single read (or
  // none): nothing here tells whether an account exists. A picture never changes under its number, so a browser may
  // keep it for a year; one that the player or the owner took off is not given out any more. It has a ceiling per
  // address of its own, in memory. The answer carries no cookie, whoever asked: it is the same for everyone. It is
  // shown only by this site's own pages (Cross-Origin-Resource-Policy), so nobody can use the game to hold pictures
  // for another site. A database that has not had its migration yet has no pictures: «не найдено» as well.
  if(u.pathname==='/api/avatar'&&request.method==='GET'){
   session.cookie=null;
   if(client)ceiling(pictureLimit(client,Date.now()));
   const id=u.searchParams.get('id')||'',v=u.searchParams.get('v')||'';
   const kept=AVATAR_OWNER.test(id)&&/^[1-9]\d{0,8}$/.test(v)?await db.prepare('SELECT pixels FROM avatars WHERE account=? AND revision=?').bind(id,Number(v)).first().catch(e=>/no such table/i.test(e?.message||'')?null:Promise.reject(e)):null;
   if(!kept||!avatarPixels(kept.pixels))return json({error:'Не найдено'},404);
   return new Response(avatarBmp(kept.pixels),{headers:PICTURE_HEADERS});
  }
  // Every action is a POST that names this site as its origin, if it names any, and carries JSON: a page of another
  // site cannot send that without asking first, and nothing here answers that question with a yes.
  const ours=request.method==='POST'&&!(request.headers.get('Origin')&&request.headers.get('Origin')!==u.origin)&&JSON_TYPE.test(request.headers.get('Content-Type')||'');
  // Sign-in and sign-out have a ceiling per address too, in memory as well (see signLimit): a request over it is
  // answered here, before the database is asked or told anything. Only the site's own requests are counted, so a page
  // of another site cannot spend a visitor's.
  if(client&&ours&&google&&(u.pathname==='/api/login/google'||u.pathname==='/api/login/telegram'||u.pathname==='/api/logout'))ceiling(signLimit(client,Date.now()));
  // A browser that signed in acts as the account of its identity. The pointer is written in one place only, after a
  // verified sign-in, and always to the account that identity owns: a session can never be aimed at anyone else.
  let link=google?await db.prepare('SELECT account FROM session_links WHERE session=?').bind(session.id).first():null;
  // An empty pointer is a closed session: the browser a saved account was made in has signed out of it. Its cookie no
  // longer opens anything: whoever sends it gets a new one and goes on as a new guest. (Local preview has no cookies.)
  if(link&&!link.account){link=null;if(!session.preview)Object.assign(session,await userSession(new Request(request.url),env));}
  const self=session.id,owner=link?.account||self;
  const gated=!!env.TURNSTILE_SECRET;
  // A session that arrived without a cookie is a new visitor. Counted on the page's first state read (other calls of the
  // same page load may race it without a cookie too), off the request path; a failure is dropped. One address counts
  // once a day, however many cookie-less requests it sends: a script or a browser that drops cookies cannot inflate it.
  if(session.cookie&&stateRead){
   const day=funnelDay(clock()),mark=day+client;
   if(!visitors.has(mark)){if(visitors.size>=20000)visitors.clear();visitors.add(mark);
    const visit=firstToday(db,'visit:'+client,day).then(first=>first&&funnelBump(db,day,'visited').run()).catch(()=>{});ctx?.waitUntil(visit);}
  }
  // Without the gate an account is created by the page's state read (or by join), never by an action: a request
  // that just got its cookie has nothing to act with. Local preview keeps creating on first contact.
  const a=!gated&&(session.preview||stateRead)?await account(db,owner,cat,session.preview,client):await findAccount(db,owner,cat);
  if(stateRead){
   // mine: how many stickers of this player are on the wall, found by the owner index. Nothing here counts the whole
   // wall or every account: no page shows those numbers, and counting them on every state read cost a full pass.
   const mine=a?(await db.prepare('SELECT count(*) AS mine FROM placements WHERE owner=?').bind(owner).first()).mine:0;
   const sign=await signView(db,google,a,self,env);
   if(!a)return json({guest:true,siteKey:env.TURNSTILE_SITE_KEY||'',nick:'',balance:0,avatar:avatarView(),inventory:{},stickers:[],owner,serverNow:clock(),mine,...sign});
   return json({...accountView(a,cat),owner,serverNow:clock(),mine,...sign,...await retentionView(db,a,cat,!!google,!!sign.linked)});
  }
  if(wallRead){
   const number=(k,d)=>Number.isFinite(Number(u.searchParams.get(k)))&&u.searchParams.has(k)?Number(u.searchParams.get(k)):d;
   const x=number('x',16000),y=number('y',16000),width=Math.min(WORLD_SIZE,Math.max(100,number('width',1400))),height=Math.min(WORLD_SIZE,Math.max(100,number('height',1000)));
   // The club mark needs a column of a later migration; a database not migrated yet still shows the wall, without it.
   const read=extra=>db.prepare(`SELECT p.*,a.nick AS owner_nick${extra} FROM (SELECT * FROM placements WHERE x BETWEEN ? AND ? AND y BETWEEN ? AND ? ORDER BY layer DESC LIMIT 10000) p LEFT JOIN accounts a ON a.id=p.owner ORDER BY p.layer`).bind(x-width/2-400,x+width/2+400,y-height/2-400,y+height/2+400).all();
   // So does the owner's avatar: the number of the picture comes with the row of the account the wall read joins
   // anyway, no row more is read for it, and only a sticker whose owner shows a picture of their own carries it.
   const p=await read(',a.purchased AS owner_purchased,a.avatar AS owner_avatar').catch(()=>read(',a.purchased AS owner_purchased')).catch(()=>read(''));
   const rows=p.results.map(r=>r.owner_avatar?{...mapPlacement(r,cat),ownerAvatar:r.owner_avatar}:mapPlacement(r,cat)),ids=[...new Set(rows.map(p=>p.stickerId))];
   return json({placements:rows,stickers:ids.map(id=>cat.wallById.get(id)).filter(Boolean),serverNow:clock(),revision:(await db.prepare('SELECT revision FROM world WHERE id=1').first())?.revision||0});
  }
  // The shop (pay.js): the player's own payments and the state of the one the page waits for. Read with the account,
  // never written here; under the same ceiling per address as the other reads.
  if(request.method==='GET'&&(u.pathname==='/api/pay/status'||u.pathname==='/api/pay/list')){
   if(client)ceiling(readLimit(client,Date.now()));
   if(!a)fail(gated?'Сначала подтверди, что ты не робот. Обнови страницу, если проверка не появилась.':'Игрок не найден. Обнови страницу и попробуй ещё раз.',401);
   if(u.pathname==='/api/pay/list')return json({payments:await paymentsOf(db,owner),...payView(payConfig(env),!!google,starsConfig(env).on),starterTaken:!!a.starter});
   const inv=u.searchParams.get('inv')||'';if(!/^[1-9]\d{0,11}$/.test(inv))fail('Такой оплаты нет.',404);
   return json({payment:await paymentState(db,payConfig(env),owner,Number(inv),cat,clock(),{log:trace})});
  }
  if(request.method!=='POST')return json({error:'Не найдено'},404);
  if(!ours)fail('Недопустимый источник запроса',403);
  const body=await readBody(request);
  if(u.pathname==='/api/join'){
   if(!a&&gated)await verifyHuman(env,body.token,request);
   const b=await account(db,owner,cat,session.preview,client);
   return json({...accountView(b,cat),owner,serverNow:clock(),...await retentionView(db,b,cat,!!google,!!google&&!!await identityOf(db,b.id))});
  }
  // Both counters move on every action: per account, and per address for scripts that keep changing accounts.
  const limited=async owner=>{const wait=Math.max(await rateLimit(db,owner,clock(),clockScale),client?await rateLimit(db,'ip-act:'+client,clock(),clockScale,IP_ACTION_LIMITS):0);if(wait)fail(rateMessage(wait),429,{'Retry-After':String(Math.ceil(wait/1000))});};
  // Sign-in routes exist only with GOOGLE_CLIENT_ID; without it they are the usual 404 below. They come before the
  // account check: a new device has no account of its own yet and signs in to reach the one it already has.
  // Sign-in and sign-out come before the account check, so they are reached by cookies nobody has seen (a script can
  // send a new one every time). The address is counted first and a request over its limit stops there; the browser's
  // own counter is kept only for a session that has an account or a pointer, and those are limited in number.
  // Each of these counts is a row written, also for a request it refuses: the ceiling in memory above keeps their
  // number per address small, and a sign-out with nothing to sign out of never gets here.
  const limitedSession=async()=>{let wait=client?await rateLimit(db,'ip-act:'+client,clock(),clockScale,IP_ACTION_LIMITS):0;if(!wait&&(a||link))wait=await rateLimit(db,self,clock(),clockScale);if(wait)fail(rateMessage(wait),429,{'Retry-After':String(Math.ceil(wait/1000))});};
  // Signs this browser in to the account of an identity (provider, subject) already verified by the caller. An identity
  // seen for the first time is attached to what this browser already has, so nothing is lost; with create (Telegram:
  // the bot vouches for a person), a browser with no account yet gets a new one for it. An identity that owns another
  // account switches the browser to it; the guest account stays as it is and is not merged (merging would turn every
  // new guest into a free starter kit); if it holds anything, the player is asked first.
  const signInWith=async(provider,subject,{create=false,who}={})=>{
   const identity=()=>db.prepare('SELECT account FROM identities WHERE provider=? AND subject=?').bind(provider,subject).first();
   let guest=await findAccount(db,self,cat),found=await identity();
   if(!found){
    if(owner!==self)fail('Этот браузер уже вошёл в сохранённый аккаунт. Сначала выйди из него.',409);
    if(!guest&&create)guest=await account(db,self,cat,session.preview,client);
    if(!guest)fail(gated?'Сначала подтверди, что ты не робот. Обнови страницу, если проверка не появилась.':'Игрок не найден. Обнови страницу и попробуй ещё раз.',401);
    if(await identityOf(db,self,provider))fail(`Этот прогресс уже сохранён в другом аккаунте ${who}. Войди в него.`,409);
    const day=funnelDay(clock());
    // The step is counted only if this very row went in: of two sign-ins racing for one identity, one account gets it.
    await counted(db,[db.prepare('INSERT OR IGNORE INTO identities (provider,subject,account,linked_at) VALUES (?,?,?,?)').bind(provider,subject,self,clock())],funnelMark(db,self,'account_linked',day,'EXISTS (SELECT 1 FROM identities WHERE provider=? AND subject=? AND account=?)',[provider,subject,self]));
    found=await identity();if(!found)fail('Не удалось сохранить прогресс. Попробуй войти ещё раз.',409);
   }
   if(found.account!==owner){
    const leaving=owner===self&&guest&&!await identityOf(db,self)?await guestProgress(db,guest):null;
    if(leaving&&body?.confirm!==true)return {confirm:true,guest:leaving};
    const point=db.prepare('INSERT INTO session_links (session,account,since) VALUES (?,?,?) ON CONFLICT(session) DO UPDATE SET account=excluded.account,since=excluded.since').bind(self,found.account,clock());
    // One account keeps a limited number of signed-in browsers: a token replayed from new cookies cannot pile up pointers.
    await (found.account===self?db.prepare('DELETE FROM session_links WHERE session=?').bind(self).run():db.batch([point,db.prepare('DELETE FROM session_links WHERE account=? AND session NOT IN (SELECT session FROM session_links WHERE account=? ORDER BY since DESC,rowid DESC LIMIT ?)').bind(found.account,found.account,SESSIONS_PER_ACCOUNT)]));
   }
   const b=await findAccount(db,found.account,cat),sign=await signView(db,google,b,self,env);
   return {...accountView(b,cat),owner:b.id,serverNow:clock(),...sign,...await retentionView(db,b,cat,true,!!sign.linked)};
  };
  if(google&&u.pathname==='/api/login/google'){
   // Counted before the token is even read: checking a signature is not free.
   await limitedSession();
   // Real time and Google's own key set. The key set address can be replaced in local preview only, for tests.
   const subject=await googleSubject(body?.credential,google,{now:Date.now(),certs:env.LOCAL_PREVIEW==='true'&&env.GOOGLE_CERTS_URL||GOOGLE_CERTS}).catch(e=>e?.google==='keys'?fail('Не удалось связаться с Google. Попробуй чуть позже.',503):e?.google?fail('Google не подтвердил вход. Попробуй войти ещё раз.',401):Promise.reject(e));
   return json(await signInWith('google',subject,{who:'Google'}));
  }
  // Sign-in through the Telegram bot (telegram-login.js): the one-time link the bot gave, taken once.
  if(google&&u.pathname==='/api/login/telegram'&&starsConfig(env).on){
   await limitedSession();
   const token=body?.token,user=await takeLogin(db,token,clock());
   if(!user)fail('Ссылка для входа устарела или уже использована. Попроси у бота новую: /start.',410);
   // A sign-in that stops to ask the player, or is refused for a reason the player can fix (a browser signed in to
   // another account), gives the link back: the same page sends it again.
   let done;try{done=await signInWith(TELEGRAM_PROVIDER,user,{create:true,who:'Telegram'});}catch(e){if(e?.shown)await releaseLogin(db,token);throw e;}
   if(done.confirm)await releaseLogin(db,token);
   return json(done);
  }
  if(google&&u.pathname==='/api/logout'){
   // The saved account is untouched and one sign-in away. A browser that came in by signing in goes back to its own
   // guest account. The browser the account was made in has no other account: its session is closed (an empty pointer,
   // never one to an account) and it gets a new cookie. Without a saved account behind it there is nothing to sign out
   // of: the answer is the same yes, and nothing is counted or written for it (a script without a cookie is always that).
   const saved=!!a&&!!await identityOf(db,owner),origin=saved&&owner===self&&!session.preview;
   if(!saved&&owner===self)return json({ok:true});
   await limitedSession();
   const closed=()=>db.prepare("INSERT INTO session_links (session,account,since) VALUES (?,'',?) ON CONFLICT(session) DO UPDATE SET account='',since=excluded.since").bind(owner,clock());
   // everywhere: every browser signed in to this account is signed out, and so is the one it was made in, wherever it is.
   if(body?.everywhere===true&&saved)await db.batch([db.prepare('DELETE FROM session_links WHERE account=?').bind(owner),...(session.preview?[]:[closed()])]);
   else if(owner!==self)await db.prepare('DELETE FROM session_links WHERE session=?').bind(self).run();
   else if(origin)await closed().run();
   if(origin)Object.assign(session,await userSession(new Request(request.url),env));
   return json({ok:true});
  }
  if(!a)fail(gated?'Сначала подтверди, что ты не робот. Обнови страницу, если проверка не появилась.':'Игрок не найден. Обнови страницу и попробуй ещё раз.',401);
  // Before anything is read or spent: an action over the limit changes nothing but its own counter.
  await limited(owner);
  // An account the owner has blocked (accounts.blocked, set by the owner's tools in admin/) still reads the wall, its
  // state and the lists, but cannot act. A database not migrated yet has no such column and blocks nobody.
  if(a.blocked&&u.pathname!=='/api/leaders')fail('Этот аккаунт заблокирован за нарушение правил. Смотреть стену можно, клеить и открывать кейсы — нельзя.',403);
  // Starting a purchase (pay.js): a row and the address of the payment page. The coins come later, with Robokassa's
  // notice, never here. Prices are the server's own; the body names only the pack.
  if(u.pathname==='/api/pay/create'){
   return json(await createPayment(db,payConfig(env),a,body.pack,clock(),{signIn:!!google,identity:!!google&&!!await identityOf(db,owner),method:body.method,stars:starsConfig(env)}));
  }
  // The test cashier (pay.js, PAY_TEST=on until Robokassa is connected): the player's answer on its page.
  if(u.pathname==='/api/pay/test'){
   return json(await testPay(db,payConfig(env),owner,body,cat,clock(),{log:trace}));
  }
  if(u.pathname==='/api/nick'){
   // Not unique on purpose: a nickname is a label, the account is still the secret cookie.
   // The account version moves like on any other account write: a placement of this player decided meanwhile is
   // decided again and its stored answer carries the new nickname.
   const nick=cleanNick(body?.nick);if(!nick)fail(NICK_RULE);
   const day=funnelDay(clock());
   await counted(db,[db.prepare('UPDATE accounts SET nick=?,revision=revision+1 WHERE id=?').bind(nick,owner)],funnelDue(a,day,nick!==a.nick&&'nick_changed','returned_next_day').flatMap(s=>funnelMark(db,owner,s,day)));
   return json({nick});
  }
  if(u.pathname==='/api/report'){
   if(!cat.byId.has(body.stickerId))fail('Стикер не найден');
   if(!['wrong_collection','not_meme','duplicate','blank_image'].includes(body.reason))fail('Выбери причину жалобы');
   const id=owner+':'+body.stickerId,now=clock();
   const day=funnelDay(now),tally='reports:'+owner;
   // A new complaint is counted for the account's UTC day and refused past REPORTS_PER_DAY. Changing one's own earlier
   // complaint is not a new one: it is not counted and keeps the time it was first filed, so it cannot be kept at the
   // top of the owner's newest-first list by rewriting it. The count moves in the batch that stores the complaint, and
   // the complaint is stored only while the count is within the limit: of any number sent at once, no more than the
   // limit get in.
   const stored=()=>db.prepare('SELECT 1 AS yes FROM sticker_reports WHERE id=?').bind(id).first(),known=await stored();
   const enough=()=>fail(`Дневной предел жалоб с одного аккаунта: ${REPORTS_PER_DAY}. Остальные можно отправить завтра.`,429);
   if(!known&&await dayTaken(db,tally,day)>=REPORTS_PER_DAY)enough();
   await counted(db,[dayCount(db,tally,day,'NOT EXISTS (SELECT 1 FROM sticker_reports WHERE id=?)',[id]),
    db.prepare('INSERT INTO sticker_reports (id,sticker_id,owner,reason,created_at) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM sticker_reports WHERE id=?) OR NOT EXISTS (SELECT 1 FROM rate_limits WHERE owner=? AND minute_start=? AND minute_count>?) ON CONFLICT(id) DO UPDATE SET reason=excluded.reason').bind(id,body.stickerId,owner,body.reason,now,id,tally,Date.parse(day),REPORTS_PER_DAY)],funnelDue(a,day,'returned_next_day').flatMap(s=>funnelMark(db,owner,s,day)));
   if(!known&&!await stored())enough();
   return json({ok:true});
  }
  if(u.pathname==='/api/open'){
   const c=cat.collections.find(c=>c.id===body.collectionId);if(!c)fail('Коллекция не найдена');
   return json(await mutate(db,owner,body,cat,async a=>{
    if(a.balance<c.cost)fail('Недостаточно монет для этого кейса');
    // The guarantee: counts of paid cases of this price opened in a row without a legendary and without a mythic.
    // On the last one of the run the rarity drops for certain (the rarer first, if both are due: the legendary then
    // comes on the next case). How long the run of a legendary is depends on how many legendaries paid cases of this
    // price have already given the account (the ladder of luck.js); a legendary by luck moves the ladder like a
    // guaranteed one. The opening is drawn by the weights of the account's paid case of this number, of every price
    // together (the newcomer's luck, luck.js). Both counts are in the account's record and are written with the
    // account's version, like the coins: a repeated request and requests sent at once count each opening once.
    const pool=cat.byCollection.get(c.id),roll=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
    const {paid,runs}=luckRecord(a.pity),[dry,drier,got]=runOf(runs,c.cost),weights=paidWeights(paid+1);
    const due=['mythic','legendary'].find(r=>(r==='mythic'?drier+1>=GUARANTEE.mythic:dry+1>=legendaryWithin(got))&&pool.some(s=>s.rarity===r));
    const s=weightedPick(due?pool.filter(s=>s.rarity===due):pool,roll,weights);
    runs[c.cost]=[s.rarity==='legendary'?0:dry+1,s.rarity==='mythic'?0:drier+1,got+(s.rarity==='legendary'?1:0)];
    a.balance-=c.cost;const copies=(a.inventory[s.id]||0)+1;delete a.inventory[s.id];a.inventory[s.id]=copies;
    // fresh: the first copy this account has ever had, so the collection count goes up by one.
    const kept=cat.canon(s.id),fresh=!await isCollected(db,owner,kept);
    await counting(db,a,cat,clock(),q=>countDrop(q,s.rarity));
    // guarantee: the bar of this price after the opening. weights: what this one opening was drawn by, so that the
    // page fills its reel with the case as it really dropped; of the openings before and after it nothing is said.
    return {result:{kind:'drop',sticker:s,collectionId:c.id,fresh,guaranteed:!!due,guarantee:{cost:c.cost,...barOf(runs,c.cost)},weights},statements:(g,k)=>[collect(db,owner,[kept],clock(),g,[k]),db.prepare(`UPDATE accounts SET pity=? WHERE id=? AND ${g}`).bind(JSON.stringify({...runs,paid:paid+1}),owner,k)]};
   }));
  }
  if(u.pathname==='/api/daily'){
   // One free opening of the cheapest case per UTC day. With sign-in on, only for an account with an identity: a
   // guest is a cookie, and clearing it would give another case. Without sign-in, every account, a few per address.
   const c=cat.daily;
   if(google&&!await identityOf(db,owner))fail('Бесплатный кейс дня — для сохранённого прогресса. Войди через Google или Telegram, и он твой каждый день.',403);
   const capped=!google&&client;
   // The same commit path as a paid opening. The day is written with the account's version, so of any number of
   // simultaneous claims one commits and the rest are decided again and see today's case already taken.
   return json(await mutate(db,owner,body,cat,async a=>{
    const now=clock(),day=funnelDay(now);
    if(a.daily_day===day)fail('Бесплатный кейс на сегодня уже открыт. Следующий — завтра.',409);
    if(capped&&await dailyTaken(db,capped,day)>=DAILY_PER_ADDRESS)fail('С этого адреса сегодня уже открыли все бесплатные кейсы. Приходи завтра.',429);
    const s=weightedPick(cat.byCollection.get(c.id),()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296,DAILY_WEIGHTS);
    const copies=(a.inventory[s.id]||0)+1;delete a.inventory[s.id];a.inventory[s.id]=copies;
    const kept=cat.canon(s.id),fresh=!await isCollected(db,owner,kept);
    await counting(db,a,cat,now,q=>countDrop(q,s.rarity));
    return {funnel:'daily_claimed',require:capped?dailyRoom(capped,day):null,result:{kind:'drop',sticker:s,collectionId:c.id,fresh,free:true,daily:{collectionId:c.id,available:false,needsSignIn:false,nextAt:nextDayAt(now)}},statements:(g,k)=>[
     db.prepare(`UPDATE accounts SET daily_day=? WHERE id=? AND ${g}`).bind(day,owner,k),collect(db,owner,[kept],now,g,[k]),...(capped?[dailyCount(db,capped,day,g,[k])]:[])]};
   }));
  }
  // Local simulations only (scripts/night-sim.mjs): coins a paying bot "buys". Never reachable in production:
  // it needs the local preview session and its own switch.
  if(u.pathname==='/api/sim-grant'&&session.preview&&env.LOCAL_PREVIEW==='true'&&env.SIM_GRANT==='true'){
   return json(await purchase(db,owner,cat,Math.max(0,Math.min(1e6,Math.floor(numberField(body.coins,0)))),body?.starter===true));
  }
  // The stickers that have stood the longest. Everyone sees the list; a club member's nick carries the mark.
  if(u.pathname==='/api/leaders'){
   // A player who shows a picture of their own is listed with the account and the number of the picture, which is
   // what the page asks for it by; everyone else is listed as before, and the page draws the cat. The number is a
   // column of a later migration: a database not migrated yet still gives the lists, with the cat for everyone.
   // A player who has taken achievements (quests.js) is listed with their number, the mark by the nick; that too is
   // a column of a later migration, and a database without it gives the lists without the mark.
   const picture=(owner,avatar)=>avatar?{owner,avatar}:{},marked=quests=>{const badge=questBadge(quests);return badge?{badge}:{};};
   const longest=extra=>db.prepare(`SELECT p.id,p.sticker_id,p.owner,p.x,p.y,p.placed_at,p.shield_until,a.nick,a.purchased${extra} FROM (SELECT * FROM placements WHERE hp>0 ORDER BY placed_at LIMIT 20) p LEFT JOIN accounts a ON a.id=p.owner ORDER BY p.placed_at`).all(),rows=await longest(',a.avatar,a.quests').catch(()=>longest(',a.avatar')).catch(()=>longest(''));
   const now=clock(),day=funnelDay(now),list=(column,extra)=>db.prepare(`SELECT id,nick,purchased,${column} AS n${extra} FROM accounts WHERE score_day=? AND ${column}>0 ORDER BY ${column} DESC LIMIT 10`).bind(day).all(),top=column=>list(column,',avatar,quests').catch(()=>list(column,',avatar')).catch(()=>list(column,'')).then(r=>r.results.map(a=>({nick:a.nick||'',club:(a.purchased||0)>=CLUB_COINS,...picture(a.id,a.avatar),...marked(a.quests),n:a.n})));
   const today={killers:await top('kills_today'),pasters:await top('placed_today')};
   return json({today,leaders:rows.results.map(r=>({id:r.id,stickerId:r.sticker_id,x:r.x,y:r.y,nick:r.nick||'',club:(r.purchased||0)>=CLUB_COINS,...picture(r.owner,r.avatar),...marked(r.quests),hours:(now-r.placed_at)/3600000,shielded:r.shield_until>now})),stickers:[...new Set(rows.results.map(r=>r.sticker_id))].map(id=>cat.wallById.get(id)).filter(Boolean),serverNow:now});
  }
  // The player's own avatar (see avatar.js). A new picture: the first one is bought, AVATAR_PRICE coins once; every
  // later one is free, and so is one set after a return to the cat. {reset:true} is that return: free, and what was
  // paid stays paid. The body is one of these two and nothing else, and the colours are checked to the last character
  // before anything is read: what does not fit is refused as any wrong request, and nothing of it is kept.
  // The same commit path as every paid action: the coins go and the picture arrives in one batch, a repeat of the
  // request gets the stored answer and pays nothing, and of two requests sent at once the second is decided again
  // from the account the first one left. The stored answer is what this action did (which picture, what it cost);
  // the avatar as the account has it now is read when the answer is given, the first time and on a repeat alike.
  // New pictures are counted for the account's UTC day in the same batch and refused past AVATAR_PER_DAY; a return to
  // the cat is not counted (it can only follow a picture) and changes nothing when the cat is there already.
  if(u.pathname==='/api/avatar'){
   const reset=body.reset===true;
   if(Object.keys(body).sort().join()!==(reset?'requestId,reset':'pixels,requestId')||!reset&&!avatarPixels(body.pixels))fail('Неверный запрос');
   const tally='avatar:'+owner,nothing={kind:'avatar',set:0,paid:0};
   const done=await mutate(db,owner,body,cat,async a=>{
    // The columns come with a migration; until the database has had it, nobody has an avatar to set.
    if(!('avatar_made' in a))fail('Свои аватарки ещё не включены. Попробуй позже.',503);
    if(reset)return a.avatar?{result:nothing,statements:(g,k)=>[db.prepare(`UPDATE accounts SET avatar=0 WHERE id=? AND ${g}`).bind(owner,k),db.prepare(`DELETE FROM avatars WHERE account=? AND ${g}`).bind(owner,k)]}:{noCommit:true,result:nothing};
    const paid=a.avatar_made>0?0:AVATAR_PRICE,day=funnelDay(clock()),rev=a.avatar_made+1;
    // The price is written the way the pages write coins: thousands apart, by a space that does not break the line.
    if(a.balance<paid)fail(`Своя аватарка стоит ◎ ${String(AVATAR_PRICE).replace(/\B(?=(\d{3})+$)/g,'\u00a0')} — монет не хватает.`);
    if(await dayTaken(db,tally,day)>=AVATAR_PER_DAY)fail(`Дневной предел новых аватарок: ${AVATAR_PER_DAY}. Следующую можно поставить завтра, а вернуть кота — в любой момент.`,429);
    a.balance-=paid;
    return {result:{kind:'avatar',set:rev,paid},statements:(g,k)=>[db.prepare(`UPDATE accounts SET avatar=?,avatar_made=? WHERE id=? AND ${g}`).bind(rev,rev,owner,k),
     db.prepare(`INSERT INTO avatars (account,revision,pixels) SELECT ?,?,? WHERE ${g} ON CONFLICT(account) DO UPDATE SET revision=excluded.revision,pixels=excluded.pixels`).bind(owner,rev,body.pixels,k),dayCount(db,tally,day,g,[k])]};
   });
   return json({...done,avatar:avatarView(await db.prepare('SELECT avatar,avatar_made FROM accounts WHERE id=?').bind(owner).first())});
  }
  // The charge: every sticker that has come since the last time, at once. Commons of the cheapest case.
  if(u.pathname==='/api/charge'){
   return json(await mutate(db,owner,body,cat,async a=>{
    const now=clock(),c=chargeView(a.charge_at,now);
    if(!c.ready)fail('Бесплатный стикер ещё копится. Следующий — через несколько минут.',409);
    const pool=cat.chargePool,got=[];
    for(let i=0;i<c.ready;i++){const s=pool[Math.floor(crypto.getRandomValues(new Uint32Array(1))[0]/4294967296*pool.length)];a.inventory[s.id]=(a.inventory[s.id]||0)+1;got.push(s);}
    const left=chargeView(c.from,now);
    await counting(db,a,cat,now,countFree);
    return {result:{kind:'charge',stickers:got,charge:{ready:left.ready,max:left.max,every:left.every,nextAt:left.nextAt},serverNow:now},statements:(g,k)=>[db.prepare(`UPDATE accounts SET charge_at=? WHERE id=? AND ${g}`).bind(c.from,owner,k),collect(db,owner,[...new Set(got.map(s=>cat.canon(s.id)))],now,g,[k])]};
   }));
  }
  // Tasks of the day, the streak and achievements (quests.js): paying. The player presses «Забрать» on a finished task,
  // on the streak's prize or on an achievement, and this one action pays for any of the three. The body names what
  // is claimed and nothing else: {kind:'task',key} · {kind:'streak'} · {kind:'achievement',key,of}.
  // The same commit path as every action that moves coins: the coins arrive and the claim is marked in one batch,
  // under the account's version. A repeat of the request gets the stored answer and is paid nothing; of two different
  // requests for the same thing sent at once, the second is decided again from the account the first one left and is
  // refused. A claim for something not finished, not of today, or paid already is refused in plain words, and nothing
  // is stored for it. The stored answer is what the claim did (which thing, how many coins); how things stand now
  // comes with the answer, as with every action (see mutate). A guest without an account never gets this far, nor does
  // an account the owner has shut out. Until the database has had migration 0017 there is nothing to claim: a plain
  // «ещё не включены».
  if(u.pathname==='/api/quests/claim'){
   const kind=body.kind,shape={task:'key,kind,requestId',streak:'kind,requestId',achievement:'key,kind,of,requestId'};
   if(typeof kind!=='string'||!Object.hasOwn(shape,kind)||Object.keys(body).sort().join()!==shape[kind]||kind!=='streak'&&typeof body.key!=='string'||kind==='achievement'&&!['number','string'].includes(typeof body.of))fail('Неверный запрос');
   return json(await mutate(db,owner,body,cat,async a=>{
    if(!quested(a))fail(QUEST_WORDS.later,503);
    // An achievement and the task of the hour on the wall are measured by more than the account's own row (the
    // statement needs nothing of that row but its id); the hour by the very thing the page was shown it by.
    const now=clock(),facts=factsIn(kind==='achievement'||body.key==='hour'?await db.prepare(`SELECT ${questFacts(now)} FROM (SELECT ? AS id) a`).bind(owner).first():null);
    const done=await counting(db,a,cat,now,q=>questClaim(a,q,now,body,facts));
    if(done.refuse)fail(...done.refuse);
    a.balance+=done.coins;
    return {result:done,statements:()=>[]};
   }));
  }
  // The free opening a streak of seven days gives: any case of the second price, with the odds of the free case of the
  // day and outside the guarantee, as the case of the day is (the guarantee's counts are not touched). It waits for as
  // long as it takes, whatever becomes of the streak, and is spent in the batch that gives the sticker: of two
  // requests sent at once for the only one, the second is decided again and finds none. The answer is a drop like
  // the case of the day's, marked streak.
  if(u.pathname==='/api/quests/open'){
   const c=cat.collections.find(c=>c.id===body.collectionId);if(!c)fail('Коллекция не найдена');
   return json(await mutate(db,owner,body,cat,async a=>{
    if(!quested(a))fail(QUEST_WORDS.later,503);
    const now=clock();
    if(!(questRecord(a,funnelDay(now)).t>0))fail(QUEST_WORDS.noFree,409);
    if(c.cost!==cat.streakCost)fail(QUEST_WORDS.wrongCase(cat.streakCost),409);
    const s=weightedPick(cat.byCollection.get(c.id),()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296,DAILY_WEIGHTS);
    const copies=(a.inventory[s.id]||0)+1;delete a.inventory[s.id];a.inventory[s.id]=copies;
    const kept=cat.canon(s.id),fresh=!await isCollected(db,owner,kept);
    await counting(db,a,cat,now,q=>{q.t--;countDrop(q,s.rarity);});
    return {result:{kind:'drop',sticker:s,collectionId:c.id,fresh,free:true,streak:true},statements:(g,k)=>[collect(db,owner,[kept],now,g,[k])]};
   }));
  }
  // Extending the shield of one's own sticker while the shield is still on. The price doubles with each extension.
  if(u.pathname==='/api/extend'){
   if(typeof body.placementId!=='string')fail('Неверный запрос');
   const target=await db.prepare('SELECT * FROM placements WHERE id=?').bind(body.placementId).first();
   if(!target||target.owner!==owner)fail('Продлить можно только щит своего стикера.',403);
   const sticker=cat.wallById.get(target.sticker_id);if(!sticker)fail('Стикер не найден');
   return json(await mutate(db,owner,body,cat,async a=>{
    const now=clock(),p=await db.prepare('SELECT * FROM placements WHERE id=?').bind(target.id).first();
    // A sticker put up past the limit of shielded ones never had a shield (its shield ends the moment it was placed):
    // there is nothing to extend, which is not the same as a shield that has run out. The sentence names the shield
    // by neither client's word for it: the XP client rewrites every refusal here that has «щит» in it (in «защита»
    // too) into its own sentence about a shield that ran out, and this one must reach both clients as written.
    if(p&&p.hp>0&&!(p.shield_until>p.placed_at))fail('Продлевать нечего: этот стикер с самого начала стоит открытым.',409);
    if(!p||!(p.hp>0)||!(p.shield_until>now))fail('Щит уже закончился — продлить можно, только пока он действует.',409);
    const price=extendPrice(sticker.rarity,sticker.caseCost,p.extensions||0);
    if(a.balance<price)fail(`Продление стоит ◎ ${price} — монет не хватает.`);
    // One more shield after the 1+done already given. (A shield stored before whole milliseconds may carry a fraction.)
    const done=p.extensions||0;a.balance-=price;const until=Math.round(p.shield_until)+shieldMs(sticker,done+2)-shieldMs(sticker,done+1);
    return {result:{kind:'extend',placementId:p.id,shieldUntil:until,extensions:(p.extensions||0)+1,price,nextPrice:extendPrice(sticker.rarity,sticker.caseCost,(p.extensions||0)+1),serverNow:now},touched:[regionOf(p.x,p.y)],statements:(g,k)=>[db.prepare(`UPDATE placements SET shield_until=?,extensions=? WHERE id=? AND extensions=? AND ${g}`).bind(until,(p.extensions||0)+1,p.id,p.extensions||0,k)]};
   },[regionOf(target.x,target.y)]));
  }
  if(u.pathname==='/api/place'){
   const sticker=cat.byId.get(body.stickerId);if(!sticker)fail('Стикер не найден');
   // Local load tests only: lets stickers be stacked without waiting out shields. Never on in production.
   const shieldsOff=env.DISABLE_SHIELDS==='true'&&env.LOCAL_PREVIEW==='true';
   // Every sticker is pasted straight (the owner's decision of 10 October 2026: pasted at every angle they made a mess
   // of the wall and left white gaps between them), and neither page offers a turn any more. Only a page left open
   // since before that, or a script, still asks for one (`rotation` other than 0). It is refused in so many words and
   // never pasted straight instead: that page drew the sticker turned and said what the turned one would fight, and
   // a straight one may fight others. The refusal is made inside the action (below), after the look for a stored
   // answer: a paste such a page made in time and only asks about again (the answer was lost) gets that answer.
   // The column and the field of the answer stay, 0 for every new sticker: one pasted before may lie turned, and the
   // geometry (rules.js) and both pages read the field.
   const turned=numberField(body.rotation,0)!==0;
   const proposal={x:numberField(body.x),y:numberField(body.y),size:sticker.size,...footprintSize(sticker,sticker.size),rotation:0};
   if(!Number.isFinite(proposal.x)||!Number.isFinite(proposal.y)||corners(proposal).some(([x,y])=>x<0||y<0||x>WORLD_SIZE||y>WORLD_SIZE))fail('Наклей стикер внутри границ стены');
   // The outcome is decided from the stickers within NEIGHBOUR_REACH, so every region that box touches is guarded.
   // Each sticker written or removed bumps the region its centre is in: the new one, every one it fought, every one
   // erased. Two stickers that can overlap are within reach of each other, so each one's centre region is among the
   // other's guarded regions: of two placements racing over stickers they share, or over each other, the second to
   // commit sees a changed region and is decided again from the fresh wall.
   const guarded=regionsAround(proposal.x,proposal.y),touch=(...list)=>[...new Set(list.map(p=>regionOf(p.x,p.y)))];
   return json(await mutate(db,owner,body,cat,async a=>{
    if(turned)fail('Стикеры больше не поворачиваются. Обнови страницу и наклей ещё раз.');
    if(!(a.inventory[sticker.id]>0))fail('Этого стикера больше нет в инвентаре');
    const now=clock(),placed=(await sight(db,guarded,proposal)).results.map(r=>mapPlacement(r,cat)),mine=reachOf(proposal);
    // The fights and the refusal are decided from what can decide them: a sticker that stands or shields and is near
    // enough to touch. A destroyed one changes neither, however many of them there are.
    const outcome=placementOutcome(proposal,placed.filter(p=>(p.hp>0||p.shieldUntil>now)&&within(p,proposal,reachOf(p)+mine)),sticker,now);
    if(inClubZone(proposal)&&!((a.purchased||0)>=CLUB_COINS))fail('Это квартал клуба: клеить здесь могут только его участники. Смотреть можно всем.',403);
    if(outcome.kind==='shield')return {noCommit:true,result:{kind:'shield',target:outcome.target,serverNow:now,balance:a.balance,inventory:visibleInventory(a.inventory,cat)}};
    // The last copy takes its entry with it (see inventoryOf).
    if(--a.inventory[sticker.id]<=0&&a.collection_seeded)delete a.inventory[sticker.id];
    // The paste fights every live sticker under it in turn (placementOutcome). down: the ones it destroyed; hurt: the
    // one it was spent on and left alive, one at most; theirs: how many of the destroyed were another player's.
    const fights=outcome.fights,down=fights.filter(f=>f.hp===0).map(f=>f.target),hurt=fights.find(f=>f.hp>0),theirs=down.filter(t=>t.owner!==owner).length;
    // Coins for destroying another player's sticker, the same for any sticker, each of those one paste destroyed, up
    // to the daily cap. Never for one's own. Paid inside the action's own batch: a retried request gets the stored
    // answer and is paid once. The same statement keeps the day's scores (destroyed, placed) for the list of the day.
    const day=funnelDay(now),before=bountyToday(a,day),bounty=bountyFor(before,theirs),reward=theirs?{bounty,bountyToday:before+bounty,bountyCap:BOUNTY_DAILY_CAP}:{};
    a.balance+=bounty;
    const today=a.score_day===day,stays=outcome.kind!=='attack';
    // scored: the columns of the day's scores exist (a database not migrated yet still lets people play).
    const scored='score_day' in a,paid=(g,k)=>scored?[db.prepare(`UPDATE accounts SET bounty_day=?,bounty_earned=?,score_day=?,kills_today=?,placed_today=? WHERE id=? AND ${g}`).bind(day,before+bounty,day,(today?a.kills_today:0)+theirs,(today?a.placed_today:0)+(stays?1:0),owner,k)]:bounty?[db.prepare(`UPDATE accounts SET bounty_day=?,bounty_earned=? WHERE id=? AND ${g}`).bind(day,before+bounty,owner,k)]:[],steps=['first_sticker',bounty>0&&'first_bounty'];
    // Tasks and achievements (quests.js): the paste is counted, with the stickers of others it destroyed; destroying
    // one of theirs is a fight won, whether or not the new sticker stays (the owner's word of 11 October). And how long each sticker it destroyed had stood, when that is a day or
    // more, is written to that sticker's owner, whoever it is: one statement for all of them, only ever raising the
    // number, and none at all in an ordinary fight over fresh stickers.
    // The newer tasks: which sticker it was (aliases of one picture are one), whether it touched no live sticker, how
    // many of the destroyed stickers of others were rare or better. And «Продержи стикер на стене час»: a destroyed
    // sticker that was pasted today and had stood its hour is written into its owner's record of the day (h), so the
    // task its owner had met stays met: into this account's own record with the paste, into another's by one
    // statement of the same batch, which moves that account's revision, so an action of its own decided meanwhile is
    // decided again and writes nothing over it. Only a record of this very day is written to (the sticker is of today,
    // so its owner's record is; a record that is no JSON is left alone).
    const midnight=Date.parse(day),hourly=down.filter(t=>t.placedAt>=midnight&&now-t.placedAt>=HOUR_MS),others=[...new Set(hourly.filter(t=>t.owner!==owner).map(t=>t.owner))];
    await counting(db,a,cat,now,q=>countPaste(q,theirs,theirs>0,{id:cat.canon(sticker.id),open:outcome.kind==='place',rare:down.filter(t=>t.owner!==owner&&isRare(t.rarity)).length,hour:hourly.some(t=>t.owner===owner)}));
    const hour=(g,k)=>quested(a)&&others.length?[db.prepare(`UPDATE accounts SET quests=json_set(quests,'$.h',1),revision=revision+1 WHERE id IN (SELECT value FROM json_each(?)) AND CASE WHEN json_valid(quests) THEN json_extract(quests,'$.d') END=? AND ${g}`).bind(JSON.stringify(others),day,k)]:[];
    const old=quested(a)?down.filter(t=>now-t.placedAt>=STOOD_MIN_MS).map(t=>[t.owner,now-t.placedAt]):[],stood=(g,k)=>old.length?[db.prepare(`UPDATE accounts SET quest_stood=max(quest_stood,(SELECT max(json_extract(value,'$[1]')) FROM json_each(?) WHERE json_extract(value,'$[0]')=accounts.id)) WHERE id IN (SELECT json_extract(value,'$[0]') FROM json_each(?)) AND ${g}`).bind(JSON.stringify(old),JSON.stringify(old),k)]:[];
    // Destroyed stickers nothing of which can be seen any more are erased with the paste (hiddenBelow). `fallen`
    // are the stickers this paste destroys.
    const fallen=new Set(down.map(t=>t.id)),hiddenNow=(cover=[])=>hiddenBelow(proposal,placed,fallen,cover);
    const erase=(gone,g,k)=>gone.length?[db.prepare(`DELETE FROM placements WHERE id IN (SELECT value FROM json_each(?)) AND ${g}`).bind(JSON.stringify(gone.map(d=>d.id)),k)]:[];
    // What the fights did to the wall: one statement for all the stickers destroyed and one for the damaged one,
    // however many the paste touched.
    const wounds=(g,k)=>[...(down.length?[db.prepare(`UPDATE placements SET hp=0 WHERE id IN (SELECT value FROM json_each(?)) AND ${g}`).bind(JSON.stringify(down.map(t=>t.id)),k)]:[]),...(hurt?[db.prepare(`UPDATE placements SET hp=? WHERE id=? AND ${g}`).bind(hurt.hp,hurt.target.id,k)]:[])];
    // What the answer says of each fight, in the order they were fought. own: the sticker was the player's own.
    const told=fights.map(f=>({id:f.target.id,damage:f.damage,hp:f.hp,maxHp:f.target.maxHp,destroyed:f.hp===0,...(f.target.owner===owner?{own:true}:{})}));
    // A spent sticker leaves none of its own, but it can destroy stickers that lie under others (hit "through" a
    // destroyed sticker above them): then those are hidden already and go at once, by the same rule.
    // targetId, damage, hp, maxHp, destroyed: the last fight, the one the sticker was spent in (what an answer said
    // before there could be several fights). untouched: live stickers under the footprint it never reached.
    if(outcome.kind==='attack'){
     const gone=hiddenNow();
     return {funnel:steps,result:{kind:'attack',targetId:outcome.target.id,damage:outcome.damage,hp:outcome.hp,maxHp:outcome.target.maxHp,destroyed:outcome.hp===0,fights:told,untouched:outcome.untouched.length,removed:gone.map(d=>d.id),...reward,serverNow:now},touched:touch(...fights.map(f=>f.target),...gone),statements:(g,k)=>[...paid(g,k),...wounds(g,k),...erase(gone,g,k),...stood(g,k),...hour(g,k)]};
    }
    // Past the limit of shielded stickers the new one goes up without a shield.
    const shielded=(await db.prepare('SELECT count(*) AS n FROM placements WHERE owner=? AND shield_until>? AND hp>0').bind(owner,now).first()).n,bare=shieldsOff||shielded>=SHIELDED_LIMIT;
    const p={...proposal,id:crypto.randomUUID(),stickerId:sticker.id,rarity:sticker.rarity,owner,ownerNick:a.nick,hp:outcome.attackerHp,maxHp:sticker.hp,shieldUntil:now+(bare?0:shieldMs(sticker)),placedAt:now,layer:0};
    // Layer (higher is drawn on top) is the world counter at the moment of commit. D1 applies batches one at a
    // time and each one that changes the wall moves the counter, so no two stickers ever share a layer and the
    // order is the commit order: placements in different regions can never need a tie-break, and a sticker is
    // always above everything it was decided against, because anything newer nearby would have failed its guard.
    // The new sticker is one more cover: whatever it hides completely, together with everything above, is removed.
    const hidden=hiddenNow([p]);
    return {funnel:steps,result:{kind:outcome.kind,placement:p,damage:outcome.damage||0,fights:told,removed:hidden.map(d=>d.id),...reward,serverNow:now},layerPath:'$.placement.layer',touched:touch(p,...hidden,...down),statements:(g,k)=>[
     ...paid(g,k),...wounds(g,k),...stood(g,k),...hour(g,k),
     ...erase(hidden,g,k),
     db.prepare(`INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) SELECT ?,?,?,?,?,?,?,?,?,?,?,${NEXT_LAYER} WHERE ${g}`).bind(p.id,p.stickerId,p.owner,p.x,p.y,p.size,p.rotation,p.hp,p.maxHp,p.shieldUntil,p.placedAt,k)
    ]};
   },guarded));
  }
  return json({error:'Не найдено'},404);
 }catch(e){return errorResponse(e,u.pathname);}
}
// Nothing may leave the worker as a bare exception: the runtime would answer 500 with the error text, and the
// clients read every answer as JSON. This covers what runs outside handle()'s own try (session, static files, cookie).
export default {async fetch(request,env,ctx){
 try{
  setClock(env);setStart(env);setSignIn(env);
  // The stickers' pictures (worker/pictures.js): no player behind them and no limit per player or address, a view of
  // the wall asks for dozens at once. Only the catalog's keys are answered.
  if(new URL(request.url).pathname.startsWith(PICTURE_PATH))return await servePicture(request,env,ctx,(await catalog(env,request)).pictures);
  // The shop's two doors for Robokassa (pay.js): its notice of a payment, which credits the coins, and the way back
  // for the player. Neither has a session, a cookie or an origin of this site behind it, and neither counts anywhere.
  {const path=new URL(request.url).pathname;
   if(path==='/api/pay/result')return await payNotice(request,env,await catalog(env,request).catch(()=>null),{now:clock(),log:trace});
   if(path==='/api/pay/back')return payBack(request);
   // Telegram's updates for the bot that takes stars (stars.js): answered before any session, like Robokassa's notice.
   if(path==='/api/pay/telegram'){
    const cat=await catalog(env,request).catch(()=>null),db=env.DB;
    return await starsWebhook(request,env,{now:clock(),log:trace,site:new URL(request.url).origin,packs:PACKS,
     credit:(inv,detail)=>creditPayment(db,inv,cat,clock(),{detail,log:trace}),
     login:user=>loginLink(db,user,clock()),
     // A purchase from the bot: for the account this Telegram user is tied to, with every rule of a purchase on the site.
     buy:async(user,packId)=>{
      const id=await accountOfTelegram(db,user),a=id&&await db.prepare('SELECT * FROM accounts WHERE id=?').bind(id).first();
      if(!a)return {needLogin:true};
      if(a.blocked)return {error:'Этот аккаунт заблокирован за нарушение правил.'};
      try{return await createPayment(db,payConfig(env),a,packId,clock(),{signIn:true,identity:true,method:'stars',stars:starsConfig(env)});}
      catch(e){if(e?.shown)return {error:e.message};throw e;}
     }});
   }}
  // A file that is not there must not be remembered as missing: the week-long rule for pictures (see scripts/build.mjs)
  // would otherwise keep the 404 in a browser after the picture has been added.
  if(!new URL(request.url).pathname.startsWith('/api/')){const r=await env.ASSETS.fetch(request);if(r.status<400)return r;const h=new Headers(r.headers);h.set('Cache-Control','no-store');return new Response(r.body,{status:r.status,headers:h});}
  // The catalog and the check that the site is alive have no player behind them: no session, no cookie.
  if(['/api/catalog','/api/alive'].includes(new URL(request.url).pathname))return await handle(request,env,null,ctx);
  // Nor have the reads of the wall by squares (wall-read.js): everything under /api/wall/ is the same for everyone.
  // All that is said of who asks is whether this is a local preview, which has no addresses to count reads by.
  if(new URL(request.url).pathname.startsWith('/api/wall/'))return await handle(request,env,{preview:env.LOCAL_PREVIEW==='true'&&['localhost','127.0.0.1'].includes(new URL(request.url).hostname)},ctx);
  const session=await userSession(request,env);const response=await handle(request,env,session,ctx);
  if(session.cookie&&!foreign(request)){const headers=new Headers(response.headers);headers.set('Set-Cookie',session.cookie);return new Response(response.body,{status:response.status,headers});}return response;
 }catch(e){let where='';try{where=new URL(request.url).pathname;}catch{}return errorResponse(e,where);}
},
// The cron of the overview picture (overview.js). A run that fails is logged and the next one starts anew.
async scheduled(event,env,ctx){
 setClock(env);
 // The open payments nobody told us about (pay.js) are settled first: a lost notice must not wait for a long run of
 // the overview. Either failing is logged and the other runs; the next minute starts both anew.
 // Used and stale sign-in links of the Telegram bot: once an hour is enough.
 if(new Date(clock()).getUTCMinutes()===7)try{await sweepLogins(env.DB,clock());}catch(e){trace('tg logins',e);}
 try{await payTick(env,await catalog(env,new Request('https://assets.invalid/')).catch(()=>null),{now:clock(),log:trace});}catch(e){trace('pay',e);}
 try{await overviewTick(env,ctx);}catch(e){trace('overview',e);}
}
};
