// Coins bought with money, through Robokassa (the owner's choice of 2 November 2026, docs/payments-research.md).
//
// How a purchase goes. The page asks POST /api/pay/create {pack}: a row goes into `payments` (migration 0019) with the
// next number (inv_id, the InvId Robokassa knows the payment by), the price from the list below, never from the body,
// and the answer is the address of Robokassa's own payment page, signed with password №1. The player pays there (a
// card or СБП; this site never sees card data) and is sent back to /api/pay/back, which only shows the page the number
// of the payment: nothing is credited on the way back. Robokassa tells the server itself, at /api/pay/result (its
// ResultURL), signed with password №2: that notice, and only that, credits the coins — once, whatever the number of
// notices (creditPayment). A notice that never arrived is not lost: every minute the schedule asks Robokassa about the
// payments that have waited too long (payTick), and the page asks the same for the payment it waits for.
//
// Secrets, typed by the owner (wrangler secret put <name> --name sticker-wall): ROBOKASSA_LOGIN (the shop's
// identifier), ROBOKASSA_PASSWORD1, ROBOKASSA_PASSWORD2. Without all three nothing here is on: the page says purchases
// are not switched on yet, /api/pay/create answers 503, the notice address answers 404. ROBOKASSA_TEST=1 adds
// IsTest=1 to the payment page: then the two passwords must be the TEST passwords of the shop. In the shop's settings
// the hash algorithm must be SHA256 and the Result URL https://memesticker.win/api/pay/result (POST), the Success and
// Fail URLs https://memesticker.win/api/pay/back. ROBOKASSA_IPS (optional, comma-separated): when set, a notice from
// any other address is refused before anything is read; the signature is the real check either way.
//
// The test cashier (the owner's word of 5 November 2026: «как в Бурмалде»). Until Robokassa is connected, PAY_TEST=on
// (wrangler.jsonc) switches the shop on with a cashier of the game's own: the player goes through the same window,
// the same row in `payments` (provider 'test'), and is sent to /testpay (public/testpay.html) instead of Robokassa's page. There he
// picks a card, СБП or a wallet, presses «Оплатить», and the server credits the coins with the same creditPayment.
// No money moves and nothing the player types there leaves the page: the page only says which way was chosen and
// whether it was paid or refused (POST /api/pay/test). The moment Robokassa's three secrets are typed, the real
// cashier takes over and the test one is shut (its door answers 404). Before launch: PAY_TEST off, test rows wiped.
import {STARTER_COINS,weightedPick} from '../public/rules.js';
import {funnelDay,funnelMark,sameKey} from './funnel.js';
import {collect} from './retention.js';
import {STARS_PROVIDER,STARS_CURRENCY,starsConfig,starsInvoiceLink} from './stars.js';

// The price list. PLACEHOLDER PRICES, to be agreed with the owner before the shop is switched on: the game's rate is
// 1 $ = 1 000 coins (rules.js), the starter pack is 2 $ (STARTER_COINS and one legendary, once per account). rub is
// the price in rubles as a whole number; stars the price in Telegram Stars (stars.js; placeholders too, offered to the
// owner on 11 November 2026); coins what the pack pays. A bigger pack pays a little more per ruble.
export const PACKS=[
 {id:'starter',title:'Стартовый набор',coins:STARTER_COINS,rub:199,stars:150,starter:true,note:'2 000 монет и один легендарный стикер. Один раз на аккаунт.'},
 {id:'coins-1000',title:'Горсть монет',coins:1000,rub:99,stars:75},
 {id:'coins-3000',title:'Мешок монет',coins:3000,rub:279,stars:200},
 {id:'coins-10000',title:'Сундук монет',coins:10000,rub:849,stars:600},
];
export const packOf=id=>PACKS.find(p=>p.id===id)||null;
// With sign-in on, a purchase is for a saved account only: a guest is a cookie, and a cookie lost would be money lost,
// with no way for the owner to find the payer.
export const PAY_NEEDS_SIGN_IN=true;
// Payments one account may start in an hour: a page that keeps pressing «Купить» makes rows, not money.
export const PAYMENTS_PER_HOUR=12;
// A payment that has waited this long without a notice is asked about at Robokassa, for this long after it was made,
// RECONCILE_BATCH of them per run of the schedule, oldest first.
export const RECONCILE_AFTER_MS=3*60000,RECONCILE_UNTIL_MS=3*86400000,RECONCILE_BATCH=10;
// The page asks about its own waiting payment this often at most, whatever it does; the schedule asks on its own.
export const ASK_EVERY_MS=20000;
export const PROVIDER='robokassa',TEST_PROVIDER='test';
// The test cashier's page, and the ways of paying it plays: a card, СБП (a QR), a wallet.
export const TEST_PAGE='/testpay';
export const TEST_METHODS=['card','sbp','wallet'];
export const PAY_PAGE='https://auth.robokassa.ru/Merchant/Index.aspx';
export const STATE_URL='https://auth.robokassa.ru/Merchant/WebService/Service.asmx/OpStateExt';
// Robokassa's codes of a payment's state (OpStateExt): 100 is paid; 10 is cancelled; the rest is on its way.
export const STATE_PAID=100,STATE_CANCELLED=10;
// The notice's body is small: a dozen fields. Anything bigger is not Robokassa.
const NOTICE_MAX=8000;

const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status,shown:true});};
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
export const sha256=async text=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)));
// The price as the provider is told it and as it is kept: two decimals, a dot.
export const amountText=rub=>Number(rub).toFixed(2);
// What the provider sent back as a sum («299.000000» in production, «299.00» in tests) as the kept form, or null.
export const amountOf=text=>{const n=Number(text);return typeof text==='string'&&text.trim()&&Number.isFinite(n)&&n>0?n.toFixed(2):null;};

export function payConfig(env){
 const login=typeof env?.ROBOKASSA_LOGIN==='string'?env.ROBOKASSA_LOGIN.trim():'',pass1=env?.ROBOKASSA_PASSWORD1||'',pass2=env?.ROBOKASSA_PASSWORD2||'';
 const local=env?.LOCAL_PREVIEW==='true',robokassa=!!(login&&pass1&&pass2),mode=String(env?.PAY_TEST||''),testShop=!robokassa&&['on','paused'].includes(mode);
 // kind: 'robokassa' (the real cashier), 'test' (the game's own, no money) or null (the shop is off). PAY_TEST=paused
 // (the owner's word of 11 November 2026) keeps the test cashier in the window but takes nothing: its button is there,
 // switched off, and its doors refuse.
 const paused=testShop&&mode==='paused';
 return {on:robokassa||testShop&&!paused,kind:robokassa?'robokassa':testShop?'test':null,paused,login,pass1,pass2,test:testShop||['1','true'].includes(String(env?.ROBOKASSA_TEST||'')),
  // The two addresses of Robokassa can be replaced in local preview only, for tests.
  page:local&&env.ROBOKASSA_PAGE_URL||PAY_PAGE,state:local&&env.ROBOKASSA_STATE_URL||STATE_URL,
  ips:String(env?.ROBOKASSA_IPS||'').split(',').map(s=>s.trim()).filter(Boolean)};
}
// What a page is told of the shop: whether it is on, whether it needs a saved account, and the list.
// on: a cashier in rubles (Robokassa or the test one) is on; stars: Telegram Stars are on. Either may be on alone.
export const payView=(cfg,signIn,stars=false)=>({on:cfg.on,kind:cfg.kind,...(cfg.paused?{paused:true}:{}),test:cfg.on&&cfg.test,stars:!!stars,needsSignIn:!!signIn&&PAY_NEEDS_SIGN_IN,packs:PACKS.map(p=>({id:p.id,title:p.title,coins:p.coins,rub:p.rub,stars:p.stars,...(p.starter?{starter:true}:{}),...(p.note?{note:p.note}:{})}))});

// Robokassa's signatures (the shop's algorithm set to SHA256): the payment page is signed with password №1, the
// notice with password №2, the question about a payment's state with password №2 as well. The sum goes in exactly as
// it is sent or was received: the same text, not a number.
export const pageSignature=(cfg,amount,invId)=>sha256(`${cfg.login}:${amount}:${invId}:${cfg.pass1}`);
export const noticeSignature=(cfg,amount,invId)=>sha256(`${amount}:${invId}:${cfg.pass2}`);
export const stateSignature=(cfg,invId)=>sha256(`${cfg.login}:${invId}:${cfg.pass2}`);
// The address of the payment page for one payment.
export async function payUrl(cfg,{invId,amount,description}){
 const u=new URL(cfg.page);
 u.search=String(new URLSearchParams({MerchantLogin:cfg.login,OutSum:amount,InvId:String(invId),Description:String(description).slice(0,100),SignatureValue:await pageSignature(cfg,amount,invId),Culture:'ru',Encoding:'utf-8',...(cfg.test?{IsTest:'1'}:{})}));
 return u.href;
}

// A row of the price list as the page sees it: a payment of this account, its state, what it pays.
export const paymentView=p=>({invId:p.inv_id,pack:p.pack,coins:p.coins,amount:p.amount,currency:p.currency,status:p.status,...(p.provider===TEST_PROVIDER?{test:true}:{}),createdAt:p.created_at,paidAt:p.paid_at||0});

// Starts a payment: the row, and the address to send the player to. identity: the account has a saved identity;
// signIn: sign-in is on at all. The number comes from the row itself (AUTOINCREMENT), so no two payments ever share one.
// method: 'stars' pays in Telegram Stars (stars: their config, stars.js), anything else with the cashier in rubles.
export async function createPayment(db,cfg,a,packId,now,{signIn,identity,method,stars,fetcher}){
 const inStars=method==='stars';
 if(inStars?!stars?.on:!cfg.on)fail(inStars?'Оплата звёздами пока не включена.':cfg.paused?'Тестовая касса приостановлена.':'Покупка монет пока не включена.',503);
 const pack=packOf(typeof packId==='string'?packId:'');if(!pack)fail('Такого набора нет.');
 if(signIn&&PAY_NEEDS_SIGN_IN&&!identity)fail('Покупка — для сохранённого прогресса: войди через Google или Telegram, чтобы монеты остались за тобой на любом устройстве.',403);
 if(pack.starter&&a.starter)fail('Стартовый набор уже куплен.',409);
 const recent=(await db.prepare('SELECT count(*) AS n FROM payments WHERE account=? AND created_at>?').bind(a.id,now-3600000).first()).n;
 if(recent>=PAYMENTS_PER_HOUR)fail('Слишком много попыток оплаты за час. Попробуй позже.',429);
 if(inStars){
  const row=await db.prepare('INSERT INTO payments (account,pack,coins,amount,currency,provider,status,created_at) VALUES (?,?,?,?,?,?,?,?) RETURNING inv_id').bind(a.id,pack.id,pack.coins,String(pack.stars),STARS_CURRENCY,STARS_PROVIDER,'pending',now).first();
  const invId=row.inv_id;let url;
  // No invoice, no payment: the row is closed at once, so it never waits for stars nobody can pay.
  try{url=await starsInvoiceLink(stars,{invId,stars:pack.stars,title:pack.title,coins:pack.coins},fetcher);}
  catch(e){await db.prepare("UPDATE payments SET status='failed',detail=? WHERE inv_id=? AND status='pending'").bind(JSON.stringify({invoice:'not issued'}),invId).run();throw Object.assign(Error('Telegram не выдал счёт. Попробуй ещё раз.'),{status:503,shown:true,cause:e});}
  return {invId,pack:pack.id,coins:pack.coins,amount:String(pack.stars),currency:STARS_CURRENCY,url};
 }
 const amount=amountText(pack.rub);
 const testShop=cfg.kind==='test';
 const row=await db.prepare('INSERT INTO payments (account,pack,coins,amount,currency,provider,status,created_at) VALUES (?,?,?,?,?,?,?,?) RETURNING inv_id').bind(a.id,pack.id,pack.coins,amount,'RUB',testShop?TEST_PROVIDER:PROVIDER,'pending',now).first();
 const invId=row.inv_id;
 return {invId,pack:pack.id,coins:pack.coins,amount,currency:'RUB',...(testShop?{test:true}:{}),url:testShop?`${TEST_PAGE}?inv=${invId}`:await payUrl(cfg,{invId,amount,description:`СтикерСтена: ${pack.title}, ${pack.coins} монет`})};
}

// The test cashier's answer for one payment of this account (POST /api/pay/test {inv, outcome, method}): 'paid'
// credits it exactly as Robokassa's notice would, 'declined' (the bank said no) and 'cancelled' (the player gave up)
// close it as failed. Only an open test payment of the player himself; anything else changes nothing. Answers the
// payment as it is now and the address of the way back, the same as Robokassa sends the player to.
export async function testPay(db,cfg,owner,body,cat,now,{log}={}){
 if(cfg.kind!=='test')fail('Тестовая касса выключена.',404);
 if(cfg.paused)fail('Тестовая касса приостановлена.',503);
 const inv=String(body?.inv??'');if(!/^[1-9]\d{0,11}$/.test(inv))fail('Такой оплаты нет.',404);
 const outcome=body?.outcome,method=TEST_METHODS.includes(body?.method)?body.method:'card';
 if(!['paid','declined','cancelled'].includes(outcome))fail('Непонятный ответ кассы.');
 const invId=Number(inv),p=await db.prepare('SELECT * FROM payments WHERE inv_id=? AND account=?').bind(invId,owner).first();
 if(!p||p.provider!==TEST_PROVIDER)fail('Такой оплаты нет.',404);
 if(p.status==='pending'){
  if(outcome==='paid')await creditPayment(db,invId,cat,now,{detail:{test:true,method},log});
  else await db.prepare("UPDATE payments SET status='failed',detail=? WHERE inv_id=? AND status='pending'").bind(JSON.stringify({test:true,method,outcome}),invId).run();
 }
 return {payment:paymentView(await db.prepare('SELECT * FROM payments WHERE inv_id=?').bind(invId).first()),back:`/api/pay/back?InvId=${invId}`};
}

// Credits a payment to its account, once. The account's balance and purchased grow, the account's version moves (so
// an action of the player decided meanwhile is decided again and writes nothing over it); a starter pack also puts
// one legendary of the case of the day into the inventory and marks the starter taken. Everything in one batch, every
// statement under the same two conditions: the payment is still open and the account is as it was read. The batch
// that gets through writes its own token into the row; a second notice of the same payment, even one arriving at
// the same moment, finds the row closed and credits nothing. Returns 'credited', 'already' (closed before this call)
// or 'gone' (no such row). detail: what the provider said, kept with the row.
export async function creditPayment(db,invId,cat,now,{detail={},log}={}){
 const token=crypto.randomUUID(),day=funnelDay(now);
 for(let attempt=0;attempt<6;attempt++){
  const p=await db.prepare('SELECT * FROM payments WHERE inv_id=?').bind(invId).first();if(!p)return 'gone';
  if(p.status==='paid')return p.token===token?'credited':'already';
  if(p.status==='refunded')return 'already';
  const a=await db.prepare('SELECT id,balance,inventory,revision,purchased,starter FROM accounts WHERE id=?').bind(p.account).first();
  if(!a){log?.('pay credit','no account for payment '+invId);return 'gone';}
  const pack=packOf(p.pack),starter=!!pack?.starter&&!a.starter;
  let inventory=null,gift=null;
  if(starter){
   // A gift that fails to be drawn (an empty case) must not stop the coins: then the pack pays its coins alone.
   const pool=(cat?.byCollection?.get(cat.daily?.id)||[]).filter(s=>s.rarity==='legendary');
   if(pool.length){gift=weightedPick(pool,()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296);let held={};try{held=JSON.parse(a.inventory||'{}')||{};}catch{}inventory={...held,[gift.id]:(held[gift.id]||0)+1};}
  }
  const open="status IN ('pending','failed')",same='(SELECT revision FROM accounts WHERE id=?)=?',mine='EXISTS (SELECT 1 FROM payments WHERE inv_id=? AND token=?)';
  const batch=[
   db.prepare(`UPDATE payments SET status='paid',paid_at=?,token=?,detail=? WHERE inv_id=? AND ${open} AND ${same}`).bind(now,token,JSON.stringify(detail).slice(0,2000),invId,a.id,a.revision),
   db.prepare(`UPDATE accounts SET balance=balance+?,purchased=purchased+?${inventory?',inventory=?':''}${starter?',starter=1':''},revision=revision+1 WHERE id=? AND revision=? AND ${mine}`).bind(p.coins,p.coins,...(inventory?[JSON.stringify(inventory)]:[]),a.id,a.revision,invId,token),
   ...(gift?[collect(db,a.id,[cat.canon?cat.canon(gift.id):gift.id],now,mine,[invId,token])]:[]),
   ...funnelMark(db,a.id,'purchased',day,mine,[invId,token])];
  // The counters of the funnel must not stop the credit: without them if they fail.
  await db.batch(batch).catch(()=>db.batch(batch.slice(0,gift?3:2)));
  const after=await db.prepare('SELECT status,token FROM payments WHERE inv_id=?').bind(invId).first();
  if(after?.status==='paid')return after.token===token?'credited':'already';
 }
 log?.('pay credit','could not credit payment '+invId);
 fail('Не удалось зачислить оплату. Повтори попытку.',409);
}

// The notice's fields, from the body of a POST (a form, as Robokassa sends it; JSON is taken too) or from the address.
async function noticeFields(request){
 const params=new URLSearchParams(new URL(request.url).search);
 if(request.method==='POST'){
  if(Number(request.headers.get('Content-Length')||0)>NOTICE_MAX)fail('Слишком большой запрос',413);
  const reader=request.body?.getReader(),decoder=new TextDecoder();let raw='',size=0;
  if(reader)for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>NOTICE_MAX){await reader.cancel().catch(()=>{});fail('Слишком большой запрос',413);}raw+=decoder.decode(value,{stream:true});}
  raw+=decoder.decode();
  if(/^application\/json/i.test(request.headers.get('Content-Type')||'')){let body;try{body=JSON.parse(raw);}catch{}if(body&&typeof body==='object')for(const [k,v] of Object.entries(body))if(['string','number'].includes(typeof v))params.set(k,String(v));}
  else for(const [k,v] of new URLSearchParams(raw))params.set(k,v);
 }
 const get=name=>{for(const [k,v] of params)if(k.toLowerCase()===name.toLowerCase())return v;return null;};
 return {outSum:get('OutSum'),invId:get('InvId'),signature:get('SignatureValue'),method:get('PaymentMethod'),currency:get('IncCurrLabel'),fee:get('Fee')};
}
const plain=(text,status=200)=>new Response(text,{status,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});

// Robokassa's notice of a payment (its ResultURL). Answered before any session, cookie, origin check or limit of the
// game: it comes from Robokassa's servers, with no cookie and no Origin. The answer Robokassa waits for is the text
// OK<InvId>; anything else makes it send the notice again later, which is right for every refusal below.
export async function payNotice(request,env,cat,{now=Date.now(),log}={}){
 const cfg=payConfig(env),db=env.DB;
 if(cfg.kind!=='robokassa'||!db)return plain('payments are off',404);
 if(cfg.ips.length&&!cfg.ips.includes(request.headers.get('CF-Connecting-IP')||''))return plain('forbidden',403);
 try{
  const f=await noticeFields(request);
  if(!/^[1-9]\d{0,11}$/.test(f.invId||''))return plain('bad invoice',400);
  const invId=Number(f.invId),p=await db.prepare('SELECT * FROM payments WHERE inv_id=?').bind(invId).first();
  if(!p)return plain('unknown invoice',404);
  // Only Robokassa's own payments: a test or stars order left open is not Robokassa's to credit.
  if(p.provider!==PROVIDER)return plain('not a robokassa invoice',409);
  const expected=await noticeSignature(cfg,f.outSum||'',invId);
  if(!sameKey(String(f.signature||'').toLowerCase(),expected))return plain('bad signature',403);
  if(amountOf(f.outSum)!==p.amount){log?.('pay notice',`payment ${invId}: sum ${f.outSum} is not ${p.amount}`);return plain('wrong sum',409);}
  if(p.status==='paid'||p.status==='refunded')return plain('OK'+invId);
  await creditPayment(db,invId,cat,now,{detail:{method:f.method||'',currency:f.currency||'',fee:f.fee||''},log});
  return plain('OK'+invId);
 }catch(e){log?.('pay notice',e);return plain(e?.shown?e.message:'error',e?.shown&&e.status<500?e.status:503);}
}

// Where Robokassa sends the player after the payment page (its Success and Fail URLs, GET or POST): to the game, which
// opens the window of purchases on the payment named. Nothing is read or written here, the number is only passed on;
// a number that is none opens the window on nothing.
export function payBack(request){
 const u=new URL(request.url),inv=u.searchParams.get('InvId')||u.searchParams.get('invId')||'';
 const home=new URL('/',u);if(/^[1-9]\d{0,11}$/.test(inv))home.searchParams.set('pay',inv);else home.searchParams.set('pay','');
 return new Response(null,{status:303,headers:{Location:home.href,'Cache-Control':'no-store'}});
}

// Asks Robokassa what became of a payment (OpStateExt). Answers 'paid', 'cancelled', 'waiting' (on its way), 'none'
// (Robokassa knows no such payment: the player never reached the payment page) or 'unknown' (no answer, or one that
// could not be read), with the sum Robokassa names when it does.
export async function askProvider(cfg,invId,fetcher=fetch){
 const u=new URL(cfg.state);u.search=String(new URLSearchParams({MerchantLogin:cfg.login,InvoiceID:String(invId),Signature:await stateSignature(cfg,invId)}));
 let text='';try{const r=await fetcher(u.href,{headers:{Accept:'application/xml, text/xml'}});if(r.ok)text=await r.text();}catch{}
 const code=tag=>{const m=text.match(new RegExp(`<${tag}>\\s*<Code>\\s*(\\d+)\\s*<\\/Code>`,'i'));return m?Number(m[1]):null;};
 const result=code('Result'),state=code('State'),sum=text.match(/<OutSum>\s*([\d.,]+)\s*<\/OutSum>/i)?.[1]?.replace(',','.')||null;
 if(result===null)return {state:'unknown',sum};
 if(result===3)return {state:'none',sum};
 if(result!==0)return {state:'unknown',sum,code:result};
 if(state===STATE_PAID)return {state:'paid',sum};
 if(state===STATE_CANCELLED)return {state:'cancelled',sum};
 return {state:'waiting',sum,code:state};
}
// Settles one open payment by Robokassa's word: credited when paid (the sum is checked when Robokassa names one),
// closed when cancelled, left alone otherwise. Returns what was done.
export async function settle(db,cfg,p,cat,now,{fetcher,log}={}){
 const said=await askProvider(cfg,p.inv_id,fetcher);
 if(said.state==='paid'){
  if(said.sum&&amountOf(said.sum)!==p.amount){log?.('pay settle',`payment ${p.inv_id}: sum ${said.sum} is not ${p.amount}`);return 'mismatch';}
  return await creditPayment(db,p.inv_id,cat,now,{detail:{by:'state'},log});
 }
 if(said.state==='cancelled'){await db.prepare("UPDATE payments SET status='failed',detail=? WHERE inv_id=? AND status='pending'").bind(JSON.stringify({by:'state',state:STATE_CANCELLED}),p.inv_id).run();return 'failed';}
 return said.state;
}
// The schedule's run: the open payments that have waited longer than RECONCILE_AFTER_MS, the oldest first, asked
// about one by one. Says what it did, for the tests.
export async function payTick(env,cat,{now=Date.now(),fetcher,log}={}){
 const cfg=payConfig(env),db=env.DB;if(cfg.kind!=='robokassa'||!db)return {ran:false};
 // Only Robokassa's own payments are asked about: a test one left open is not Robokassa's to know.
 const rows=(await db.prepare("SELECT * FROM payments WHERE status='pending' AND provider=? AND created_at<? AND created_at>? ORDER BY created_at LIMIT ?").bind(PROVIDER,now-RECONCILE_AFTER_MS,now-RECONCILE_UNTIL_MS,RECONCILE_BATCH).all()).results;
 const done={};
 for(const p of rows){try{done[p.inv_id]=await settle(db,cfg,p,cat,now,{fetcher,log});}catch(e){log?.('pay tick',e);done[p.inv_id]='error';}}
 return {ran:true,asked:rows.length,done};
}
// When the page last asked about a payment, by number, kept by this instance: a page that asks every few seconds
// gets the row as it is, and Robokassa is asked at most once in ASK_EVERY_MS.
const asked=new Map();
export const forgetAsked=()=>asked.clear();
// The state of one payment of this account, for the page that waits for it. An open payment old enough is asked
// about at Robokassa first, so a player whose notice was lost does not wait for the schedule.
export async function paymentState(db,cfg,owner,invId,cat,now,{fetcher,log}={}){
 const p=await db.prepare('SELECT * FROM payments WHERE inv_id=? AND account=?').bind(invId,owner).first();
 if(!p)fail('Такой оплаты нет.',404);
 if(p.status==='pending'&&cfg.kind==='robokassa'&&p.provider===PROVIDER&&now-p.created_at>=RECONCILE_AFTER_MS&&!(asked.has(invId)&&now-asked.get(invId)<ASK_EVERY_MS)){
  asked.set(invId,now);if(asked.size>5000)asked.clear();
  await settle(db,cfg,p,cat,now,{fetcher,log}).catch(e=>log?.('pay state',e));
  return paymentView(await db.prepare('SELECT * FROM payments WHERE inv_id=?').bind(invId).first());
 }
 return paymentView(p);
}
// The payments of one account, newest first, for the window of purchases.
export async function paymentsOf(db,owner,limit=20){
 return (await db.prepare('SELECT * FROM payments WHERE account=? ORDER BY created_at DESC,inv_id DESC LIMIT ?').bind(owner,limit).all()).results.map(paymentView);
}
