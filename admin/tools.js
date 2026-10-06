// The owner's tools: a separate worker with its own address, on the same database as the game. It never calls the
// game's server for its own work and shares none of its request code: three small pure modules come along at build
// time (the size of a wall region, the limiter's statement, the funnel report), and the catalog files are this
// worker's own copy, deployed with it. If the game is down, this still opens.
import {REGION_SIZE,REGION_SPAN} from '../public/rules.js';
import {rateLimit,addressKey} from '../worker/rate-limit.js';
import {funnelReport,sameKey} from '../worker/funnel.js';
import {healthTick,healthView,sendAlert,alertChannel,alertProblem,TEST_SUBJECT,TEST_TEXT} from './health.js';
import {signInPage,appPage} from './page.js';

// Placeholders to tune. A key shorter than KEY_MIN counts as no key at all: everything stays closed.
export const KEY_MIN=24,SESSION_MS=12*3600000,SESSIONS_KEPT=10,BODY_MAX=4000;
// Sign-in attempts from one network address that did not open anything: [short count, short window, long count, long
// window]. The long window is an hour, not a day: the owner shares his address with others and mistypes too, and a
// lock he cannot wait out would keep him away from his own tools.
export const LOGIN_LIMITS=[5,600000,20,3600000];
// Where sticker pictures may come from besides this worker's own /assets/. A catalog picture from anywhere else is not shown.
export const IMAGE_HOSTS=['https://cdn.7tv.app'];
export const LIMITS={complaints:100,placements:200,near:50,players:20,blocked:100,stickers:50,names:200};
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
 // Every attempt is counted before the key is looked at, by one statement: any number of guesses sent at once share
 // the same few tries, and while the tries are spent even the right key is not looked at. What is kept about the
 // address is a key made from it with ADMIN_KEY (see addressKey), never the address.
 const counter='admin-key:'+await addressKey('admin:',request.headers.get('CF-Connecting-IP'),env.ADMIN_KEY),wait=await rateLimit(env.DB,counter,now,1,LOGIN_LIMITS);
 if(wait)return json({error:`Слишком много попыток входа. Подожди ${wholeMinutes(wait)} и попробуй снова.`},429,{'Retry-After':String(Math.ceil(wait/1000))});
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

const ACCOUNT_ID=/^[\w.:@-]{1,80}$/,STICKER_ID=/^[\w:.-]{1,120}$/,PLACEMENT_ID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const likeText=s=>'%'+s.replace(/[\\%_]/g,'\\$&')+'%';
const PLACED='SELECT p.id,p.sticker_id,p.owner,p.x,p.y,p.hp,p.max_hp,p.shield_until,p.placed_at,a.nick AS owner_nick,a.blocked AS owner_blocked FROM placements p LEFT JOIN accounts a ON a.id=p.owner';
const placedView=(p,book)=>({id:p.id,...describe(book,p.sticker_id),owner:p.owner,ownerNick:p.owner_nick||'',ownerBlocked:!!p.owner_blocked,x:Math.round(p.x),y:Math.round(p.y),hp:p.hp,maxHp:p.max_hp,shieldUntil:p.shield_until,placedAt:p.placed_at});
const PLAYER='SELECT a.id,a.nick,a.balance,a.blocked,a.created_day,(SELECT count(*) FROM placements p WHERE p.owner=a.id) AS on_wall FROM accounts a';
const playerView=a=>({id:a.id,nick:a.nick||'',balance:a.balance,blocked:a.blocked||0,since:a.created_day||'',onWall:a.on_wall});

async function api(request,env,u,now,post){
 const db=env.DB,route=u.pathname.slice(5),q=name=>(u.searchParams.get(name)||'').trim().slice(0,120);
 if(!post){
  // Complaints players filed on catalog stickers, by sticker: the most complained about first, or (order=new) the
  // ones complained about most recently first, so a flood of complaints on other stickers cannot bury a fresh one.
  // The order is one of the two written here, never anything from the request.
  if(route==='complaints'){
   const order=u.searchParams.get('order')==='new'?'new':'count';
   const top=(await db.prepare(`SELECT sticker_id AS id,count(*) AS n,max(created_at) AS latest FROM sticker_reports GROUP BY sticker_id ORDER BY ${order==='new'?'latest DESC,n DESC':'n DESC,latest DESC'} LIMIT ?`).bind(LIMITS.complaints).all()).results,ids=JSON.stringify(top.map(r=>r.id));
   const [reasons,wall,total,book]=await Promise.all([
    db.prepare('SELECT sticker_id AS id,reason,count(*) AS n FROM sticker_reports WHERE sticker_id IN (SELECT value FROM json_each(?)) GROUP BY sticker_id,reason').bind(ids).all(),
    db.prepare('SELECT sticker_id AS id,count(*) AS n FROM placements WHERE sticker_id IN (SELECT value FROM json_each(?)) GROUP BY sticker_id').bind(ids).all(),
    db.prepare('SELECT count(DISTINCT sticker_id) AS stickers,count(*) AS complaints FROM sticker_reports').first(),stickerBook(env,u.origin)]);
   const onWall=new Map(wall.results.map(r=>[r.id,r.n]));
   return json({stickers:top.map(r=>({...describe(book,r.id),count:r.n,latest:r.latest,onWall:onWall.get(r.id)||0,reasons:Object.fromEntries(reasons.results.filter(x=>x.id===r.id).map(x=>[String(x.reason).slice(0,40),x.n]))})),totalStickers:total.stickers,totalComplaints:total.complaints,limit:LIMITS.complaints,order,now});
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
  // The step counters the game keeps (worker/funnel.js): this is the only place they are shown.
  if(route==='funnel')return json(await funnelReport(db,now));
  if(route==='health')return json(await healthView(env,now));
  return json({error:'Не найдено'},404);
 }
 const body=await readBody(request);
 // Complaints of one sticker (or all of them) are closed up to the moment the owner saw: ones filed since stay.
 if(route==='complaints/dismiss'){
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
 if(route==='block'){
  const id=body.account;if(typeof id!=='string'||!ACCOUNT_ID.test(id)||typeof body.blocked!=='boolean')fail('Игрок не найден.');
  if(!await db.prepare('SELECT 1 AS yes FROM accounts WHERE id=?').bind(id).first())fail('Игрок не найден.');
  const sweep=body.blocked&&body.removeStickers===true;
  const done=await db.batch([db.prepare('UPDATE accounts SET blocked=CASE WHEN ?=0 THEN 0 WHEN blocked>0 THEN blocked ELSE ? END WHERE id=?').bind(body.blocked?1:0,now,id),...(sweep?removal(db,'owner',id):[])]);
  return json({player:playerView(await db.prepare(`${PLAYER} WHERE a.id=?`).bind(id).first()),removed:sweep?done[1].results[0].n:0});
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
 async scheduled(event,env,ctx){ctx.waitUntil(healthTick(env).catch(e=>log('health check',e)));}
};
