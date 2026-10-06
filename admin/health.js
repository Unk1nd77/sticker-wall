// "Is the main site alive": asked on a schedule (the cron trigger in admin/wrangler.jsonc), remembered in site_health and
// site_outages, and announced to the owner once per change of state, never on every tick.
export const CHECK_EVERY_MIN=2,RETRY_MS=5000,TIMEOUT_MS=10000,OUTAGES_KEPT=200,OUTAGES_SHOWN=10;
// The address of the main site comes from the MAIN_URL var. Without one there is nothing to check.
export const siteOrigin=env=>{try{const u=new URL(env.MAIN_URL);return ['https:','http:'].includes(u.protocol)?u.origin:'';}catch{return '';}};
// One question that only a working server with a working database and catalog can answer: a corner of the wall.
// The corner is nearly empty, so the answer is small. Asked like any visitor would, from the public address.
export async function probe(origin,fetcher=fetch){
 try{
  const r=await fetcher(origin+'/api/wall?x=0&y=0&width=100&height=100',{headers:{'Cache-Control':'no-cache'},redirect:'manual',signal:AbortSignal.timeout(TIMEOUT_MS)});
  // 429 is the game's own ceiling on reads from one address, and this check shares its address with every other
  // worker on Cloudflare: the server is there and answering, so it is not an outage.
  if(r.status===429){await r.body?.cancel().catch(()=>{});return {up:true,detail:''};}
  if(r.status!==200){await r.body?.cancel().catch(()=>{});return {up:false,detail:`Сервер ответил ошибкой ${r.status}`};}
  const d=await r.json().catch(()=>null);
  return d&&Array.isArray(d.placements)&&typeof d.serverNow==='number'?{up:true,detail:''}:{up:false,detail:'Сервер ответил, но это не стена'};
 }catch(e){return {up:false,detail:['TimeoutError','AbortError'].includes(e?.name)?`Сервер не ответил за ${TIMEOUT_MS/1000} секунд`:'Не удалось соединиться с сервером'};}
}
// The one place that knows where an alert goes. Today: an e-mail through Resend (secrets RESEND_API_KEY and ALERT_EMAIL,
// the address the alert goes to). Without them nothing is sent and nothing fails. Another channel replaces the four
// names below and nothing else.
// Without a domain of one's own Resend sends only from this address, and only to the address its account is
// registered on, so ALERT_EMAIL has to be that one. With a verified domain the sender is set in the ALERT_FROM var.
export const ALERT_SENDER='StickerWall <onboarding@resend.dev>';
export const alertChannel=env=>env.RESEND_API_KEY&&env.ALERT_EMAIL?'email':'';
// Returns true when the message was handed over, false when there is no channel; throws when the channel refused it.
export async function sendAlert(env,subject,text,fetcher=fetch){
 if(!alertChannel(env))return false;
 // The key travels in a header, and nothing of the request or of the answer's text goes into the error: only the
 // status and whether Resend says the refusal is about the key. (Resend turns away requests without a User-Agent.)
 const r=await fetcher('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','User-Agent':'sticker-wall-admin/1.0'},body:JSON.stringify({from:env.ALERT_FROM||ALERT_SENDER,to:[env.ALERT_EMAIL],subject,text}),signal:AbortSignal.timeout(TIMEOUT_MS)}).catch(()=>null);
 if(r?.ok){await r.body?.cancel().catch(()=>{});return true;}
 const refusal=r?await r.json().catch(()=>null):null;
 throw Object.assign(Error('The alert was not delivered'),{status:r?.status||0,reason:/api_key/.test(String(refusal?.name||''))?'key':''});
}
// Why an alert did not go out, in words for the owner's page: from those two things alone.
export const alertProblem=(env,e)=>!alertChannel(env)?'Оповещения не подключены: не заданы RESEND_API_KEY и ALERT_EMAIL.'
 :!e?.status?'Не удалось связаться с почтовым сервисом Resend. Попробуй ещё раз чуть позже.'
 :e.status===401||e.reason==='key'?'Resend не принял ключ. Проверь RESEND_API_KEY.'
 :e.status===429?'Resend не принял письмо: исчерпан лимит писем. Попробуй позже.'
 :e.status===403?'Resend не принял письмо. Без своего домена он шлёт письма только на тот адрес, на который заведён аккаунт Resend: ALERT_EMAIL должен быть им.'
 :e.status===422||e.status===400?'Resend не принял письмо: проверь адрес в ALERT_EMAIL (и ALERT_FROM, если он задан).'
 :`Resend не принял письмо (ответ ${e.status}). Попробуй ещё раз чуть позже.`;
export const DOWN_SUBJECT='СтикерСтена не отвечает',UP_SUBJECT='СтикерСтена снова работает',TEST_SUBJECT='СтикерСтена: проверка оповещений',TEST_TEXT='Проверка: оповещения СтикерСтены работают.';
const minutes=ms=>{const m=Math.max(1,Math.round(ms/60000));return m<120?`${m} мин.`:`${Math.round(m/60)} ч.`;};
const link=env=>{try{return ' '+new URL(env.ADMIN_URL).origin;}catch{return '';}};
const downText=(env,detail,more='')=>`СтикерСтена не отвечает. ${detail||'Причина неизвестна'}.${more}${link(env)}`;
const upText=(env,downMs)=>`СтикерСтена снова работает.${downMs>0?` Не отвечала ${minutes(downMs)}`:''}${link(env)}`;
// What this instance said while the database could not be reached (1: works, 0: down); null while the database remembers.
let spoken=null;
// One check. Writes what it saw, and sends an alert only if this very call is the one that moved the state.
export async function healthTick(env,{fetcher=fetch,sleep=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>Date.now()}={}){
 const origin=siteOrigin(env);if(!origin)return null;
 let seen=await probe(origin,fetcher);
 // One failed answer is not an outage: the site is called down only when a second try, a few seconds later, fails too.
 if(!seen.up){await sleep(RETRY_MS);seen=await probe(origin,fetcher);}
 const at=now(),up=seen.up?1:0,db=env.DB;
 try{
  await db.batch([
   db.prepare("INSERT OR IGNORE INTO site_health (id,up,since,checked_at,detail,notified) VALUES (1,1,?,0,'',1)").bind(at),
   // An outage is opened or closed only when the state really changes; these read the state before the next line moves it.
   ...(up?[db.prepare('UPDATE site_outages SET ended_at=? WHERE ended_at=0 AND EXISTS (SELECT 1 FROM site_health WHERE id=1 AND up=0)').bind(at)]
    :[db.prepare('INSERT OR IGNORE INTO site_outages (started_at,ended_at,detail) SELECT ?,0,? WHERE EXISTS (SELECT 1 FROM site_health WHERE id=1 AND up=1)').bind(at,seen.detail),
      db.prepare('DELETE FROM site_outages WHERE started_at NOT IN (SELECT started_at FROM site_outages ORDER BY started_at DESC LIMIT ?)').bind(OUTAGES_KEPT)]),
   db.prepare('UPDATE site_health SET up=?,since=? WHERE id=1 AND up<>?').bind(up,at,up),
   db.prepare('UPDATE site_health SET checked_at=?,detail=? WHERE id=1').bind(at,seen.detail)]);
  // The database is back after this instance had to speak from memory: what the owner has heard is what was said then.
  if(spoken!==null){
   const said=spoken;spoken=null;
   await db.prepare('UPDATE site_health SET notified=up WHERE id=1').run();
   if(said===0&&up===1)await sendAlert(env,UP_SUBJECT,upText(env,0),fetcher).catch(()=>{});
  }
  // Of any number of checks that see the same change, one takes the announcement: the statement that finds it not yet
  // made and marks it made. If the message then does not go out, the mark is put back and the next check tries again.
  const due=await db.prepare('UPDATE site_health SET notified=up WHERE id=1 AND notified<>up RETURNING up,since,detail').first();
  if(due){
   const last=due.up?await db.prepare('SELECT started_at,ended_at FROM site_outages WHERE ended_at>0 ORDER BY started_at DESC LIMIT 1').first():null;
   await sendAlert(env,due.up?UP_SUBJECT:DOWN_SUBJECT,due.up?upText(env,last?last.ended_at-last.started_at:0):downText(env,due.detail),fetcher).catch(()=>db.prepare('UPDATE site_health SET notified=? WHERE id=1 AND up=? AND notified=?').bind(1-due.up,due.up,due.up).run());
  }
  return {up:!!up,detail:seen.detail,stored:true,announced:!!due};
 }catch(e){
  // No database: the state cannot be remembered, and a site without its database is down as well. The owner still has
  // to hear about it. This instance remembers what it said last; a new instance may say it once more.
  const said=spoken;
  if(up!==(said??1)){spoken=up;await sendAlert(env,up?UP_SUBJECT:DOWN_SUBJECT,up?upText(env,0):downText(env,seen.detail,' База данных недоступна, состояние не записано.'),fetcher).catch(()=>{spoken=said;});}
  return {up:!!up,detail:seen.detail,stored:false,announced:spoken!==said};
 }
}
// For tests: forget what was said from memory.
export const forgetSpoken=()=>{spoken=null;};
// What the owner's page shows: the state, since when, when it was last checked, the last few outages.
export async function healthView(env,now){
 const db=env.DB,[state,outages]=await Promise.all([db.prepare('SELECT up,since,checked_at,detail FROM site_health WHERE id=1').first(),db.prepare('SELECT started_at,ended_at,detail FROM site_outages ORDER BY started_at DESC LIMIT ?').bind(OUTAGES_SHOWN).all()]);
 const checked=!!state&&state.checked_at>0;
 return {site:siteOrigin(env),every:CHECK_EVERY_MIN,alerts:alertChannel(env),now,checked,up:checked?!!state.up:null,since:checked?state.since:0,checkedAt:checked?state.checked_at:0,detail:checked?state.detail:'',
  // The schedule itself has stopped if the last check is several intervals old.
  stale:checked&&now-state.checked_at>3*CHECK_EVERY_MIN*60000,outages:outages.results.map(o=>({from:o.started_at,to:o.ended_at,detail:o.detail}))};
}
