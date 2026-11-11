// The owner's tools: a separate worker with its own address, on the same database as the game. It never calls the
// game's server for its own work and shares none of its request code: six small pure modules come along at build
// time (the size of a wall region, the limiter's statements, the funnel report, the statement that trims the log of
// answers, the writer of an avatar's picture, the reader of an account's record of tasks and streak, the Telegram Stars refund), and the catalog
// files are this worker's own copy, deployed with it. If the game is down, this still opens.
import {REGION_SIZE,REGION_SPAN} from '../public/rules.js';
import {rateLimit,addressKey,memoryLimit} from '../worker/rate-limit.js';
import {funnelReport,sameKey} from '../worker/funnel.js';
import {avatarPixels,avatarBmp} from '../worker/avatar.js';
import {questTotals} from '../worker/quests.js';
import {starsConfig,refundStars,alreadyRefunded,STARS_PROVIDER} from '../worker/stars.js';
import {healthTick,healthView,sendAlert,alertChannel,alertProblem,TEST_SUBJECT,TEST_TEXT} from './health.js';
import {sweepTick} from './sweep.js';
import {signInPage,appPage} from './page.js';

// Placeholders to tune. A key shorter than KEY_MIN counts as no key at all: everything stays closed.
export const KEY_MIN=24,SESSION_MS=12*3600000,SESSIONS_KEPT=10,BODY_MAX=4000;
// Sign-in attempts from one network address that did not open anything: [short count, short window, long count, long
// window]. The long window is an hour, not a day: the owner shares his address with others and mistypes too, and a
// lock he cannot wait out would keep him away from his own tools.
export const LOGIN_LIMITS=[5,600000,20,3600000];
// Sign-in requests from one address that this instance lets as far as that counter in one minute. Nobody but the owner
// signs in here, and five wrong keys already close the door for ten minutes: twenty a minute is far more than he sends.
export const LOGIN_CEILING=20;
const attempts=new Map();
// For tests: the minute is over for everyone.
export const forgetAttempts=()=>attempts.clear();
// Where sticker pictures may come from besides this worker's own /assets/. A catalog picture from anywhere else is not shown.
export const IMAGE_HOSTS=['https://cdn.7tv.app'];
export const LIMITS={complaints:100,complainers:50,placements:200,near:50,players:20,blocked:100,stickers:50,names:200,payments:100};
// How far around a point of the wall a sticker is looked for: the biggest sticker, turned, reaches about this far.
export const NEAR_REACH=300;

const BASE={'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin','Cross-Origin-Opener-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"};
// Scripts and styles only with this answer's own nonce: text that got into the page by mistake could not run.
const pagePolicy=nonce=>`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src 'self' ${IMAGE_HOSTS.join(' ')}; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`;
const json=(data,status=200,headers={})=>Response.json(data,{status,headers:{...BASE,...headers}});
const plain=(body,status=200,headers={})=>new Response(body,{status,headers:{...BASE,'Content-Type':'text/plain; charset=utf-8',...headers}});
const html=(render,status=200)=>{const nonce=hex(crypto.getRandomValues(new Uint8Array(16)));return new Response(render(nonce),{status,headers:{...BASE,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':pagePolicy(nonce)}});};
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status,shown:true});};
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
const digest=async text=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)));
const log=(what,e)=>{try{console.error('StickerWall admin',what,e?.message||e||'');}catch{}};

const configured=env=>typeof env.ADMIN_KEY==='string'&&env.ADMIN_KEY.length>=KEY_MIN;
// A cookie that only this exact address can set and receive (the game lives on a sibling address of the same site).
const cookieName=secure=>secure?'__Host-sw_admin':'sw_admin';
const cookie=(secure,value,age)=>`${cookieName(secure)}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure?'; Secure':''}`;
// The session is a random token; the database keeps only its hash, so reading the table opens nothing.
async function sessionOf(request,env,now,secure){
 const token=(request.headers.get('Cookie')||'').match(new RegExp('(?:^|;\\s*)'+cookieName(secure)+'=([a-f0-9]{64})(?:;|$)'))?.[1];if(!token)return null;
 const id=await digest(token);
 return (await env.DB.prepare('SELECT id FROM admin_sessions WHERE id=? AND expires_at>?').bind(id,now).first())?id:null;
}
// Never more than BODY_MAX bytes are read, whatever the request says about its length.
async function readBody(request){
 if(Number(request.headers.get('Content-Length')||0)>BODY_MAX)fail('Слишком большой запрос',413);
 const reader=request.body?.getReader(),decoder=new TextDecoder();let raw='',size=0;
 if(reader)for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>BODY_MAX){await reader.cancel().catch(()=>{});fail('Слишком большой запрос',413);}raw+=decoder.decode(value,{stream:true});}
 let body;try{body=JSON.parse(raw+decoder.decode());}catch{}
 if(!body||typeof body!=='object'||Array.isArray(body))fail('Запрос не разобран');
 return body;
}
const wholeMinutes=ms=>{const n=Math.max(1,Math.ceil(ms/60000));return `${n} ${n%10===1&&n%100!==11?'минуту':n%10>=2&&n%10<=4&&(n%100<10||n%100>=20)?'минуты':'минут'}`;};
async function signIn(request,env,now,secure){
 // What is kept about the address is a plain hash of it and, unlike the game's rows, on purpose not a key made with a
 // secret. The only secret this worker has is the owner's key, and a row made with it would let whoever holds a copy
 // of the database and knows his own address try guesses of that key at home, as fast as he likes and past every count
 // here. A plain hash can be turned back into an address by trying them all; these rows hold nothing but sign-in
 // attempts, go with the right key and are swept below once their hour is over.
 const address=await addressKey('admin:',request.headers.get('CF-Connecting-IP')),counter='admin-key:'+address;
 const refused=wait=>json({error:`Слишком много попыток входа. Подожди ${wholeMinutes(wait)} и попробуй снова.`},429,{'Retry-After':String(Math.ceil(wait/1000))});
 // The counter below is a row written on every attempt, a refused one too, and the database takes a limited number of
 // row writes a day. So the ceiling the game keeps in memory for its own sign-in stands in front of it here as well:
 // past LOGIN_CEILING attempts a minute from one address nothing is asked of the database. The counter stays the lock.
 const busy=memoryLimit(attempts,address,now,LOGIN_CEILING);if(busy)return refused(busy);
 // Every attempt is counted before the key is looked at, by one statement: any number of guesses sent at once share
 // the same few tries, and while the tries are spent even the right key is not looked at.
 const wait=await rateLimit(env.DB,counter,now,1,LOGIN_LIMITS);
 if(wait)return refused(wait);
 // Counters of attempts whose long window is over hold nothing any more. They go on every attempt that gets this far,
 // right or wrong (the game sweeps the same table, but only while people play).
 await env.DB.prepare("DELETE FROM rate_limits WHERE owner>='admin-key:' AND owner<'admin-key;' AND minute_start<?").bind(now-LOGIN_LIMITS[3]).run().catch(e=>log('sign-in sweep',e));
 const body=await readBody(request);
 if(!sameKey(body.key,env.ADMIN_KEY))return json({error:'Ключ не подходит.'},403);
 const token=hex(crypto.getRandomValues(new Uint8Array(32)));
 // The right key takes nothing from the tries: this address's counter is removed with the sign-in itself.
 await env.DB.batch([env.DB.prepare('INSERT INTO admin_sessions (id,expires_at) VALUES (?,?)').bind(await digest(token),now+SESSION_MS),
  env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at<=? OR id NOT IN (SELECT id FROM admin_sessions ORDER BY expires_at DESC LIMIT ?)').bind(now,SESSIONS_KEPT),
  env.DB.prepare('DELETE FROM rate_limits WHERE owner=?').bind(counter)]);
 return json({ok:true},200,{'Set-Cookie':cookie(secure,token,SESSION_MS/1000)});
}

// Names and pictures of stickers, from the catalog files deployed with this worker. Read once per instance and only
// when a list needs them. If they cannot be read, lists show the sticker's id instead: nothing else depends on them.
let bookPromise;
const pictureOf=url=>typeof url!=='string'?'':/^\/assets\/[\w\-./]+$/.test(url)&&!url.includes('..')?url:IMAGE_HOSTS.some(h=>url.startsWith(h+'/'))?url:'';
export function stickerBook(env,origin='https://assets.invalid'){
 if(!bookPromise)bookPromise=Promise.all(['retired-catalog.json','catalog.json'].map(file=>env.ASSETS.fetch(new Request(origin+'/'+file)).then(r=>{if(!r.ok)throw Error(file+' '+r.status);return r.json();}))).then(lists=>{
  const book=new Map();for(const s of lists.flat())if(s&&typeof s.id==='string')book.set(s.id,{name:String(s.name??s.id).slice(0,120),image:pictureOf(s.url),rarity:String(s.rarity||'')});
  return book;
 }).catch(e=>{bookPromise=null;log('catalog',e);return new Map();});
 return bookPromise;
}
const describe=(book,id)=>{const s=book.get(id);return {stickerId:id,name:s?.name||id,image:s?.image||'',rarity:s?.rarity||''};};

// Taking stickers off the wall the way the game does it. The game's server decides every placement from the stickers
// around it and commits only if none of the wall regions it looked at has changed since (regions.revision); a sticker
// that goes away bumps the region its centre is in, and every change of the wall moves world.revision, the counter the
// draw layers are numbered from. So here, in one transaction: each region that loses a sticker is bumped, the world
// counter moves once, the rows are deleted. A placement being decided against one of these stickers at that moment
// fails its check and is decided again from the wall as it now is. Open pages read the wall anew every few seconds
// and redraw from what they get, so the stickers are gone on their next refresh. Nothing is bumped if nothing matches.
const REGION_SQL=`(min(${REGION_SPAN-1},max(0,CAST(y/${REGION_SIZE} AS INTEGER)))*${REGION_SPAN}+min(${REGION_SPAN-1},max(0,CAST(x/${REGION_SIZE} AS INTEGER))))`;
// column is one of three names written here, never anything from a request. The first statement counts what goes.
const REMOVABLE={placementId:'id',stickerId:'sticker_id',owner:'owner'};
export const removal=(db,column,value)=>[
 db.prepare(`SELECT count(*) AS n FROM placements WHERE ${column}=?`).bind(value),
 db.prepare(`INSERT INTO regions (id,revision) SELECT DISTINCT ${REGION_SQL},1 FROM placements WHERE ${column}=? ON CONFLICT(id) DO UPDATE SET revision=revision+1`).bind(value),
 db.prepare(`INSERT INTO world (id,revision) SELECT 1,1 WHERE EXISTS (SELECT 1 FROM placements WHERE ${column}=?) ON CONFLICT(id) DO UPDATE SET revision=revision+1`).bind(value),
 db.prepare(`DELETE FROM placements WHERE ${column}=?`).bind(value)];
export const removePlacements=async(db,column,value)=>(await db.batch(removal(db,column,value)))[0].results[0].n;

// A payment (the game's shop, worker/pay.js), as the page shows it: the row with the player's nick; what the provider
// said of it is read as JSON and given as an object, or left out when it is none.
const PAY_STATUSES=['pending','paid','failed','refunded'];
const paymentRow=p=>{let detail=null;try{detail=p.detail?JSON.parse(p.detail):null;}catch{}return {invId:p.inv_id,account:p.account,nick:p.nick||'',blocked:p.blocked||0,pack:p.pack,coins:p.coins,amount:p.amount,currency:p.currency,provider:p.provider,status:p.status,createdAt:p.created_at,paidAt:p.paid_at||0,...(detail&&typeof detail==='object'?{detail}:{})};};
const ACCOUNT_ID=/^[\w.:@-]{1,80}$/,STICKER_ID=/^[\w:.-]{1,120}$/,PLACEMENT_ID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const likeText=s=>'%'+s.replace(/[\\%_]/g,'\\$&')+'%';
const PLACED='SELECT p.id,p.sticker_id,p.owner,p.x,p.y,p.hp,p.max_hp,p.shield_until,p.placed_at,a.nick AS owner_nick,a.blocked AS owner_blocked FROM placements p LEFT JOIN accounts a ON a.id=p.owner';
const placedView=(p,book)=>({id:p.id,...describe(book,p.sticker_id),owner:p.owner,ownerNick:p.owner_nick||'',ownerBlocked:!!p.owner_blocked,x:Math.round(p.x),y:Math.round(p.y),hp:p.hp,maxHp:p.max_hp,shieldUntil:p.shield_until,placedAt:p.placed_at});
// avatar: the number of the picture the player shows now; a player with the cat everyone starts with has none.
// avatarBought: the price of an avatar is paid (it stays paid when the picture is taken off).
// streak: the days in a row the player is on now (tasks of the day, worker/quests.js); questCoins: the coins the
// tasks, the streak and the achievements have paid the account in all.
const PLAYER='SELECT a.id,a.nick,a.balance,a.blocked,a.created_day,a.avatar,a.avatar_made,a.quests,(SELECT count(*) FROM placements p WHERE p.owner=a.id) AS on_wall FROM accounts a';
const playerView=a=>{const quests=questTotals(a.quests,Date.now());return {id:a.id,nick:a.nick||'',balance:a.balance,blocked:a.blocked||0,since:a.created_day||'',onWall:a.on_wall,streak:quests.streak,questCoins:quests.coins,...(a.avatar?{avatar:a.avatar}:{}),...(a.avatar_made>0?{avatarBought:true}:{})};};
// Where a page of the complaints list ended: the count, the latest complaint and the id of its last sticker, as the
// page got them from here and sends them back. Read as three plain values of the right kind, or refused.
function pageMark(raw){
 if(raw===null||raw==='')return null;
 let m;try{m=raw.length<=400?JSON.parse(raw):null;}catch{}
 if(!Array.isArray(m)||m.length!==3||!Number.isSafeInteger(m[0])||m[0]<1||typeof m[1]!=='number'||!Number.isFinite(m[1])||typeof m[2]!=='string'||!m[2]||m[2].length>200)fail('Не получилось продолжить список. Нажми «Обновить».');
 return {n:m[0],latest:m[1],id:m[2]};
}

async function api(request,env,u,now,post){
 const db=env.DB,route=u.pathname.slice(5),q=name=>(u.searchParams.get(name)||'').trim().slice(0,120);
 if(!post){
  // Complaints players filed on catalog stickers, by sticker: the most complained about first, or (order=new) the
  // ones complained about most recently first, so a flood of complaints on other stickers cannot bury a fresh one.
  // The order is one of the two written here, never anything from the request.
  // The list comes a page at a time, LIMITS.complaints stickers each. The next page begins right after the last
  // sticker of this one in the order of the list (the sticker's id settles equal ones), so complaints filed or closed
  // meanwhile neither show a sticker twice nor skip one. The values of that mark are bound like any others.
  if(route==='complaints'){
   const order=u.searchParams.get('order')==='new'?'new':'count';
   const after=pageMark(u.searchParams.get('after')),[first,second]=order==='new'?['max(created_at)','count(*)']:['count(*)','max(created_at)'],mark=after?(order==='new'?[after.latest,after.latest,after.n,after.n,after.id]:[after.n,after.n,after.latest,after.latest,after.id]):[];
   const found=(await db.prepare(`SELECT sticker_id AS id,count(*) AS n,max(created_at) AS latest FROM sticker_reports GROUP BY sticker_id${after?` HAVING ${first}<? OR (${first}=? AND (${second}<? OR (${second}=? AND sticker_id>?)))`:''} ORDER BY ${first} DESC,${second} DESC,sticker_id LIMIT ?`).bind(...mark,LIMITS.complaints+1).all()).results;
   // One sticker more than a page was asked for: if it came, there is a next page, and it begins after this one's last.
   const top=found.slice(0,LIMITS.complaints),last=top.at(-1),next=found.length>LIMITS.complaints?JSON.stringify([last.n,last.latest,last.id]):'',ids=JSON.stringify(top.map(r=>r.id));
   const [reasons,wall,total,book]=await Promise.all([
    db.prepare('SELECT sticker_id AS id,reason,count(*) AS n FROM sticker_reports WHERE sticker_id IN (SELECT value FROM json_each(?)) GROUP BY sticker_id,reason').bind(ids).all(),
    db.prepare('SELECT sticker_id AS id,count(*) AS n FROM placements WHERE sticker_id IN (SELECT value FROM json_each(?)) GROUP BY sticker_id').bind(ids).all(),
    db.prepare('SELECT count(DISTINCT sticker_id) AS stickers,count(*) AS complaints FROM sticker_reports').first(),stickerBook(env,u.origin)]);
   const onWall=new Map(wall.results.map(r=>[r.id,r.n]));
   return json({stickers:top.map(r=>({...describe(book,r.id),count:r.n,latest:r.latest,onWall:onWall.get(r.id)||0,reasons:Object.fromEntries(reasons.results.filter(x=>x.id===r.id).map(x=>[String(x.reason).slice(0,40),x.n]))})),totalStickers:total.stickers,totalComplaints:total.complaints,limit:LIMITS.complaints,order,next,now});
  }
  // Who complained about one sticker: its latest complaints, each with the account that filed it. filed is how many
  // complaints of that account are in the queue now: one that files them by the dozen stands out and can be blocked.
  if(route==='complaints/accounts'){
   const id=q('sticker');if(!STICKER_ID.test(id))fail('Стикер не найден.');
   const rows=(await db.prepare('SELECT r.owner,r.reason,r.created_at,a.id AS known,a.nick,a.blocked,a.avatar FROM sticker_reports r LEFT JOIN accounts a ON a.id=r.owner WHERE r.sticker_id=? ORDER BY r.created_at DESC,r.id LIMIT ?').bind(id,LIMITS.complainers).all()).results;
   const [filed,total,book]=await Promise.all([
    db.prepare('SELECT owner,count(*) AS n FROM sticker_reports WHERE owner IN (SELECT value FROM json_each(?)) GROUP BY owner').bind(JSON.stringify(rows.map(r=>r.owner))).all(),
    db.prepare('SELECT count(*) AS n FROM sticker_reports WHERE sticker_id=?').bind(id).first(),stickerBook(env,u.origin)]);
   const all=new Map(filed.results.map(r=>[r.owner,r.n]));
   return json({sticker:describe(book,id),accounts:rows.map(r=>({account:r.owner,nick:r.nick||'',known:!!r.known,blocked:r.blocked||0,...(r.avatar?{avatar:r.avatar}:{}),reason:String(r.reason).slice(0,40),at:r.created_at,filed:all.get(r.owner)||0})),total:total.n,limit:LIMITS.complainers});
  }
  // Catalog stickers by a piece of their name (or the exact id), with how many of each are on the wall now.
  if(route==='stickers'){
   const name=q('name').toLowerCase();if(name.length<2)fail('Напиши хотя бы две буквы названия.');
   const book=await stickerBook(env,u.origin),found=[];
   for(const [id,s] of book){if(id.toLowerCase()===name||s.name.toLowerCase().includes(name))found.push(id);if(found.length>LIMITS.names)break;}
   const wall=(await db.prepare('SELECT sticker_id AS id,count(*) AS n FROM placements WHERE sticker_id IN (SELECT value FROM json_each(?)) GROUP BY sticker_id ORDER BY n DESC LIMIT ?').bind(JSON.stringify(found.slice(0,LIMITS.names)),LIMITS.stickers).all()).results;
   return json({stickers:wall.map(r=>({...describe(book,r.id),onWall:r.n})),known:found.length,more:found.length>LIMITS.names});
  }
  // Stickers on the wall: one by its id, all of one catalog sticker, all of one player, or the ones around a point.
  if(route==='placements'){
   const book=stickerBook(env,u.origin),list=async(where,binds,order,limit)=>(await db.prepare(`${PLACED} WHERE ${where} ORDER BY ${order} LIMIT ?`).bind(...binds,limit).all()).results,count=async(column,value)=>(await db.prepare(`SELECT count(*) AS n FROM placements WHERE ${column}=?`).bind(value).first()).n;
   const answer=async(rows,extra={})=>{const [found,names]=await Promise.all([rows,book]);return json({placements:found.map(p=>placedView(p,names)),...extra});};
   if(u.searchParams.has('id')){if(!PLACEMENT_ID.test(q('id')))fail('Такого стикера на стене нет.');return answer(list('p.id=?',[q('id')],'p.placed_at',1),{by:'id'});}
   if(u.searchParams.has('sticker')){
    const id=q('sticker');if(!STICKER_ID.test(id))fail('Стикер не найден.');
    return answer(list('p.sticker_id=?',[id],'p.placed_at DESC',LIMITS.placements),{by:'sticker',sticker:describe(await book,id),total:await count('sticker_id',id),limit:LIMITS.placements});
   }
   if(u.searchParams.has('owner')){
    const id=q('owner');if(!ACCOUNT_ID.test(id))fail('Игрок не найден.');
    const a=await db.prepare('SELECT id,nick,blocked FROM accounts WHERE id=?').bind(id).first();
    return answer(list('p.owner=?',[id],'p.placed_at DESC',LIMITS.placements),{by:'owner',player:{id,nick:a?.nick||'',blocked:a?.blocked||0},total:await count('owner',id),limit:LIMITS.placements});
   }
   const x=Number(q('x')),y=Number(q('y'));if(!u.searchParams.has('x')||!u.searchParams.has('y')||!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>1e6||Math.abs(y)>1e6)fail('Укажи место на стене: два числа, X и Y.');
   // The nearest first; the game shows X and Y under the pointer, so the sticker pointed at is at the top or close to it.
   return answer(list('p.x BETWEEN ? AND ? AND p.y BETWEEN ? AND ?',[x-NEAR_REACH,x+NEAR_REACH,y-NEAR_REACH,y+NEAR_REACH,x,x,y,y],'(p.x-?)*(p.x-?)+(p.y-?)*(p.y-?)',LIMITS.near),{by:'place',x,y,reach:NEAR_REACH});
  }
  // Players by nickname (a piece of it) or by account id (whole, or its first characters); or everyone blocked.
  if(route==='players'){
   if(u.searchParams.get('blocked')==='1')return json({players:(await db.prepare(`${PLAYER} WHERE a.blocked>0 ORDER BY a.blocked DESC LIMIT ?`).bind(LIMITS.blocked).all()).results.map(playerView),by:'blocked'});
   const text=q('q');if(text.length<2)fail('Напиши ник или номер игрока: хотя бы два символа.');
   // Nicknames are not unique and SQLite folds case for Latin letters only, so the usual spellings are tried.
   const spellings=[...new Set([text,text[0].toUpperCase()+text.slice(1),text.toLowerCase(),text[0].toUpperCase()+text.slice(1).toLowerCase()])];
   const rows=await db.prepare(`${PLAYER} WHERE a.id=? OR (length(?)>=8 AND substr(a.id,1,length(?))=?) OR ${spellings.map(()=>"a.nick LIKE ? ESCAPE '\\'").join(' OR ')} ORDER BY (a.id=?) DESC,(a.nick=?) DESC,on_wall DESC LIMIT ?`).bind(text,text,text,text,...spellings.map(likeText),text,text,LIMITS.players).all();
   return json({players:rows.results.map(playerView),by:'search',limit:LIMITS.players});
  }
  // A player's own avatar, for the owner to look at: the picture the account shows now, written from the same row and
  // by the same code as the game writes it (worker/avatar.js). Like everything here, only for the signed-in owner.
  if(route==='avatar'){
   const id=q('id'),v=q('v');
   const kept=ACCOUNT_ID.test(id)&&/^[1-9]\d{0,8}$/.test(v)?await db.prepare('SELECT pixels FROM avatars WHERE account=? AND revision=?').bind(id,Number(v)).first():null;
   if(!kept||!avatarPixels(kept.pixels))return json({error:'Не найдено'},404);
   return new Response(avatarBmp(kept.pixels),{headers:{...BASE,'Content-Type':'image/bmp'}});
  }
  // Payments of the shop (worker/pay.js): the newest first, all of them or those of one state or one player, with the
  // sums by state, in all and for today (UTC). The state is one of the four written here, never anything from the request.
  if(route==='payments'){
   const status=PAY_STATUSES.includes(q('status'))?q('status'):'',account=q('account');
   if(account&&!ACCOUNT_ID.test(account))fail('Игрок не найден.');
   const where=[status&&'p.status=?',account&&'p.account=?'].filter(Boolean).join(' AND ')||'1',binds=[status,account].filter(Boolean);
   const start=Date.parse(new Date(now).toISOString().slice(0,10));
   const [rows,totals]=await Promise.all([
    db.prepare(`SELECT p.*,a.nick,a.blocked FROM payments p LEFT JOIN accounts a ON a.id=p.account WHERE ${where} ORDER BY p.created_at DESC,p.inv_id DESC LIMIT ?`).bind(...binds,LIMITS.payments).all(),
    db.prepare("SELECT status,count(*) AS n,coalesce(sum(CASE WHEN currency='RUB' THEN CAST(amount AS REAL) END),0) AS rub,coalesce(sum(CASE WHEN currency='XTR' THEN CAST(amount AS INTEGER) END),0) AS stars,coalesce(sum(coins),0) AS coins,sum(CASE WHEN paid_at>=? THEN 1 ELSE 0 END) AS n_today,coalesce(sum(CASE WHEN paid_at>=? AND currency='RUB' THEN CAST(amount AS REAL) ELSE 0 END),0) AS rub_today,coalesce(sum(CASE WHEN paid_at>=? AND currency='XTR' THEN CAST(amount AS INTEGER) ELSE 0 END),0) AS stars_today FROM payments GROUP BY status").bind(start,start,start).all()]);
   return json({payments:rows.results.map(paymentRow),totals:totals.results,status,account,limit:LIMITS.payments,now});
  }
  // The step counters the game keeps (worker/funnel.js): this is the only place they are shown.
  if(route==='funnel')return json(await funnelReport(db,now));
  if(route==='health')return json(await healthView(env,now));
  return json({error:'Не найдено'},404);
 }
 const body=await readBody(request);
 // Complaints of one sticker (or all of them) are closed up to the moment the owner saw: ones filed since stay.
 if(route==='complaints/dismiss'){
  // The moment comes as a number (or a text that reads as one); an object or an array in its place is a wrong request.
  if(body.before!==undefined&&body.before!==null&&!['number','string'].includes(typeof body.before))fail('Запрос не разобран');
  const before=Number.isFinite(Number(body.before))&&Number(body.before)>0?Number(body.before):now,all=body.all===true;
  if(!all&&(body.all!==undefined||typeof body.stickerId!=='string'||!STICKER_ID.test(body.stickerId)))fail('Стикер не найден.');
  const where=all?'created_at<=?':'sticker_id=? AND created_at<=?',binds=all?[before]:[body.stickerId,before];
  const done=await db.batch([db.prepare(`SELECT count(*) AS n FROM sticker_reports WHERE ${where}`).bind(...binds),db.prepare(`DELETE FROM sticker_reports WHERE ${where}`).bind(...binds)]);
  return json({dismissed:done[0].results[0].n});
 }
 if(route==='remove'){
  const given=Object.keys(REMOVABLE).filter(k=>body[k]!==undefined);if(given.length!==1)fail('Не понятно, что убрать.');
  const value=body[given[0]];if(typeof value!=='string'||!{placementId:PLACEMENT_ID,stickerId:STICKER_ID,owner:ACCOUNT_ID}[given[0]].test(value))fail('Не понятно, что убрать.');
  return json({removed:await removePlacements(db,REMOVABLE[given[0]],value)});
 }
 // Blocking is one flag on the account, read by the game's server before every action. Taking the player's stickers
 // off the wall in the same step is the same transaction: there is no moment with one done and the other not.
 // So is closing the complaints the account filed (removeComplaints): one that flooded the queue leaves it at once.
 // And so is taking off the avatar: a player blocked for a picture must not go on showing it next to their nick in
 // the leaders and on stickers left up. The two statements come last, so the counts above keep their places.
 if(route==='block'){
  const id=body.account;if(typeof id!=='string'||!ACCOUNT_ID.test(id)||typeof body.blocked!=='boolean')fail('Игрок не найден.');
  if(!await db.prepare('SELECT 1 AS yes FROM accounts WHERE id=?').bind(id).first())fail('Игрок не найден.');
  const sweep=body.blocked&&body.removeStickers===true,quiet=body.blocked&&body.removeComplaints===true;
  const done=await db.batch([db.prepare('UPDATE accounts SET blocked=CASE WHEN ?=0 THEN 0 WHEN blocked>0 THEN blocked ELSE ? END WHERE id=?').bind(body.blocked?1:0,now,id),
   ...(quiet?[db.prepare('SELECT count(*) AS n FROM sticker_reports WHERE owner=?').bind(id),db.prepare('DELETE FROM sticker_reports WHERE owner=?').bind(id)]:[]),...(sweep?removal(db,'owner',id):[]),
   ...(body.blocked?[db.prepare('UPDATE accounts SET avatar=0 WHERE id=?').bind(id),db.prepare('DELETE FROM avatars WHERE account=?').bind(id)]:[])]);
  return json({player:playerView(await db.prepare(`${PLAYER} WHERE a.id=?`).bind(id).first()),removed:sweep?done[quiet?3:1].results[0].n:0,complaints:quiet?done[1].results[0].n:0});
 }
 // Taking a player's avatar off: the account shows the cat again and the picture is deleted, in one transaction, so
 // the game stops giving it out at once (it gives out only the picture an account shows now) and open pages draw the
 // cat on their next read of the wall. What the player paid stays paid: they can set another picture for free. To
 // stop that as well, block the account: the game refuses every action of a blocked one.
 // reset: there was a picture to take off.
 if(route==='avatar/reset'){
  const id=body.account;if(typeof id!=='string'||!ACCOUNT_ID.test(id))fail('Игрок не найден.');
  if(!await db.prepare('SELECT 1 AS yes FROM accounts WHERE id=?').bind(id).first())fail('Игрок не найден.');
  const done=await db.batch([db.prepare('SELECT avatar FROM accounts WHERE id=?').bind(id),db.prepare('UPDATE accounts SET avatar=0 WHERE id=?').bind(id),db.prepare('DELETE FROM avatars WHERE account=?').bind(id)]);
  return json({player:playerView(await db.prepare(`${PLAYER} WHERE a.id=?`).bind(id).first()),reset:done[0].results[0].avatar>0});
 }
 // A refund, marked: the money itself goes back in the provider's own cabinet, by the owner's hand; stars go back
 // through Telegram from here (refundStarPayment, which needs TELEGRAM_BOT_TOKEN on this worker too), before anything
 // is marked: stars Telegram did not give back are not marked as given back. Here the payment is
 // closed as refunded and its coins are taken off the player (never below zero; the purchase no longer counts for the
 // club), in one transaction, under the mark this very call writes: a second press changes nothing. The account's
 // version moves, so an action of the player decided meanwhile is decided again.
 if(route==='payments/refund'){
  const inv=body.invId;if(!Number.isInteger(inv)||inv<1)fail('Платёж не найден.');
  const p=await db.prepare('SELECT * FROM payments WHERE inv_id=?').bind(inv).first();if(!p)fail('Платёж не найден.');
  if(p.status!=='paid')fail('Возврат отмечается только у зачисленного платежа.',409);
  if(p.provider===STARS_PROVIDER){
   const cfg=starsConfig({...env,TELEGRAM_WEBHOOK_SECRET:'x'.repeat(16)});if(!cfg.on)fail('Чтобы вернуть звёзды, введи токен бота и для панели: wrangler secret put TELEGRAM_BOT_TOKEN -c admin/wrangler.jsonc.',503);
   let detail={};try{detail=JSON.parse(p.detail||'{}')||{};}catch{}
   try{await refundStars(cfg,detail);}catch(e){if(!alreadyRefunded(e))fail('Telegram не вернул звёзды: '+String(e.message).replace(/bot\S+/g,'bot…').slice(0,200),502);}
  }
  const token=crypto.randomUUID();
  await db.batch([db.prepare("UPDATE payments SET status='refunded',token=?,detail=json_set(CASE WHEN json_valid(detail) AND json_type(detail)='object' THEN detail ELSE '{}' END,'$.refundedAt',?) WHERE inv_id=? AND status='paid'").bind(token,now,inv),
   db.prepare('UPDATE accounts SET balance=max(0,balance-?),purchased=max(0,purchased-?),revision=revision+1 WHERE id=? AND EXISTS (SELECT 1 FROM payments WHERE inv_id=? AND token=?)').bind(p.coins,p.coins,p.account,inv,token)]);
  const after=await db.prepare('SELECT p.*,a.nick,a.blocked FROM payments p LEFT JOIN accounts a ON a.id=p.account WHERE p.inv_id=?').bind(inv).first();
  if(after.token!==token)fail('Платёж уже изменился. Обнови список.',409);
  return json({payment:paymentRow(after)});
 }
 if(route==='health/check'){await healthTick(env);return json(await healthView(env,Date.now()));}
 // A trial alert goes the same way as a real one. If it does not go, the page is told why in words.
 if(route==='alert-test'){
  if(!alertChannel(env))return json({sent:false,error:alertProblem(env)});
  return json(await sendAlert(env,TEST_SUBJECT,TEST_TEXT).then(()=>({sent:true}),e=>({sent:false,error:alertProblem(env,e)})));
 }
 return json({error:'Не найдено'},404);
}

async function handle(request,env){
 const u=new URL(request.url),secure=u.protocol==='https:',now=Date.now();
 if(u.pathname==='/robots.txt')return plain('User-agent: *\nDisallow: /\n');
 // Closed until the owner has set a key long enough not to be guessed and the database is bound.
 if(!configured(env)||!env.DB){log('is closed: ADMIN_KEY is missing or shorter than '+KEY_MIN+' characters, or there is no database');return plain('Сервис не настроен.',503);}
 // The key and the cookie travel only over https. Plain http is for a local run alone.
 if(!secure&&!['localhost','127.0.0.1'].includes(u.hostname))return request.method==='GET'?new Response(null,{status:308,headers:{...BASE,Location:'https://'+u.host+u.pathname}}):plain('Только по https.',400);
 if(request.method!=='GET'&&request.method!=='POST')return plain('Не найдено',404);
 const post=request.method==='POST';
 // The browser sends the cookie on its own, also with requests another page makes, and the game's address counts as
 // the same site. So every POST must name this exact address as its origin and carry JSON, which a page of another
 // origin cannot send without asking first — and nothing here ever answers that question with a yes.
 if(post&&(request.headers.get('Origin')!==u.origin||!/^application\/json\s*(;|$)/i.test(request.headers.get('Content-Type')||'')))return json({error:'Недопустимый источник запроса'},403);
 try{
  if(post&&u.pathname==='/login')return await signIn(request,env,now,secure);
  const session=await sessionOf(request,env,now,secure);
  // Without a session nothing below exists: every /api/ address answers the same, whether there is such a route or not.
  if(!session)return u.pathname.startsWith('/api/')?json({error:'Нужен вход'},401):!post&&u.pathname==='/'?html(signInPage):plain('Не найдено',404);
  try{
   if(!post&&u.pathname==='/')return html(appPage);
   if(post&&u.pathname==='/logout'){await env.DB.prepare('DELETE FROM admin_sessions WHERE id=?').bind(session).run();return json({ok:true},200,{'Set-Cookie':cookie(secure,'',0)});}
   // Pictures of stickers whose files live with the game: this worker has its own copy of them.
   if(!post&&/^\/assets\/[\w\-./]+\.(?:webp|png|gif|jpe?g|avif)$/i.test(u.pathname)&&!u.pathname.includes('..')){
    const file=await env.ASSETS.fetch(new Request(u.origin+u.pathname));if(!file.ok)return plain('Не найдено',404);
    return new Response(file.body,{headers:{...BASE,'Content-Type':file.headers.get('Content-Type')||'application/octet-stream','Cache-Control':'private, max-age=86400'}});
   }
   if(u.pathname.startsWith('/api/'))return await api(request,env,u,now,post);
   return plain('Не найдено',404);
  }catch(e){
   if(e?.shown)return json({error:e.message},e.status);
   log(u.pathname,e);
   // Told only to the owner, who is signed in: a database that has not had its migrations yet.
   return json({error:/no such (table|column)/i.test(e?.message||'')?'База ещё не обновлена. Нужно выкатить заново: npm run deploy:admin.':'Не получилось: база не ответила. Попробуй ещё раз чуть позже.'},503);
  }
 }catch(e){
  if(e?.shown)return json({error:e.message},e.status);
  log('before sign-in',e);return json({error:'Сервис временно недоступен. Попробуй чуть позже.'},503);
 }
}
// Nothing leaves as a bare exception: the runtime would answer with the error text.
export const worker={
 async fetch(request,env){
  let response;try{response=await handle(request,env);}catch(e){log('fetch',e);response=plain('Сервис временно недоступен.',503);}
  if(request.url.startsWith('https:'))response.headers.set('Strict-Transport-Security','max-age=31536000');
  return response;
 },
 // The site check goes first and alone. The housekeeping (sweep.js) starts only when the check is over, its state
 // written and its alert sent or given up: no statement of it can delay the check or the alert, and whatever happens
 // to one of the two, the other still runs.
 async scheduled(event,env,ctx){ctx.waitUntil(healthTick(env).catch(e=>log('health check',e)).then(()=>sweepTick(env,{log})).catch(e=>log('sweep',e)));}
};
