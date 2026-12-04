// Coins bought with Telegram Stars (the owner's word of 11 November 2026: «делаем пока звёзды»). No provider, no
// contract: a bot of the game issues an invoice in stars (currency XTR) and Telegram tells the server when it is paid.
//
// How a purchase goes. POST /api/pay/create {pack, method:'stars'} makes the row in `payments` as for any purchase,
// with provider 'stars', currency 'XTR' and the amount in stars, then asks the bot for an invoice link whose payload
// is the row's number. The player opens the link in Telegram and pays there. Telegram asks first (pre_checkout_query:
// is the order still open, at this price?) and then reports the payment (successful_payment): both come to
// /api/pay/telegram, before any session, cookie or origin check, and only with the secret given to setWebhook. The
// payment credits the coins with the same creditPayment as every other way, once. The page that waits asks
// /api/pay/status as for any payment.
//
// Secrets, typed by the owner (wrangler secret put <name> --name sticker-wall): TELEGRAM_BOT_TOKEN (from @BotFather)
// and TELEGRAM_WEBHOOK_SECRET (16–256 letters, digits, _ and -, made up by the owner). Without both, stars are off:
// the window does not offer them and the webhook answers 404. The webhook itself is set once by the owner:
// https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://memesticker.win/api/pay/telegram&secret_token=<SECRET>
// &allowed_updates=["pre_checkout_query","message"]. A refund (the owner's tools, admin/tools.js) gives the stars back
// through refundStarPayment: the owner's worker needs TELEGRAM_BOT_TOKEN as well.
import {sameKey} from './funnel.js';

export const STARS_PROVIDER='stars',STARS_CURRENCY='XTR';
// An invoice is paid within this time or not at all: an old link is refused before the stars are taken.
export const STARS_INVOICE_LIFE_MS=3600000;
const TELEGRAM='https://api.telegram.org';
// An update is a few kilobytes; anything bigger is not Telegram.
const UPDATE_MAX=65536;
// What the bot says to a message: what it is for, and where a payer turns for help (Telegram asks every bot that
// takes stars to answer /paysupport).
const ABOUT='Это бот игры СтикерСтена: вход на сайт через Telegram и монеты за звёзды.';
const SUPPORT='Вопрос по оплате звёздами: напиши здесь номер заказа (он есть в окне «Купить монеты» на сайте) и что случилось. Если монеты не пришли, звёзды вернём.';

export function starsConfig(env){
 const token=typeof env?.TELEGRAM_BOT_TOKEN==='string'?env.TELEGRAM_BOT_TOKEN.trim():'',secret=typeof env?.TELEGRAM_WEBHOOK_SECRET==='string'?env.TELEGRAM_WEBHOOK_SECRET:'';
 return {on:/^\d{4,}:[A-Za-z0-9_-]{20,}$/.test(token)&&/^[A-Za-z0-9_-]{16,256}$/.test(secret),token,secret,
  // Telegram's address can be replaced in local preview only, for tests.
  api:env?.LOCAL_PREVIEW==='true'&&env.TELEGRAM_API_URL||TELEGRAM};
}

// One call to the Bot API. Throws on anything but {ok:true}; the token never reaches a message.
export async function telegram(cfg,method,body,fetcher=fetch){
 let r,data=null;
 try{r=await fetcher(`${cfg.api}/bot${cfg.token}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});data=await r.json().catch(()=>null);}
 catch{throw Error(`Telegram ${method}: no answer`);}
 if(!r.ok||data?.ok!==true)throw Object.assign(Error(`Telegram ${method}: ${r.status} ${String(data?.description||'').slice(0,200)}`),{telegram:data});
 return data.result;
}

// The invoice link for one payment: its number is the payload, the price one line in stars.
export async function starsInvoiceLink(cfg,{invId,stars,title,coins},fetcher){
 const url=await telegram(cfg,'createInvoiceLink',{title:String(title).slice(0,32),description:`${coins.toLocaleString('ru-RU')} монет на счёт в СтикерСтене. Заказ № ${invId}.`.slice(0,255),payload:String(invId),currency:STARS_CURRENCY,prices:[{label:`${coins} монет`,amount:stars}]},fetcher);
 if(typeof url!=='string'||!/^https:\/\/t\.me\//.test(url))throw Error('Telegram createInvoiceLink: unexpected link');
 return url;
}

// Gives the stars of a paid payment back (the owner's refund). detail: what the payment's row keeps of Telegram.
export async function refundStars(cfg,detail,fetcher){
 const user=Number(detail?.user),charge=String(detail?.charge||'');
 if(!Number.isSafeInteger(user)||user<=0||!charge)throw Error('У платежа нет данных Telegram для возврата.');
 return telegram(cfg,'refundStarPayment',{user_id:user,telegram_payment_charge_id:charge},fetcher);
}

// The body, read up to `max` bytes: null when it is longer (a body sent in chunks has no Content-Length to trust).
async function readLimited(request,max){
 const reader=request.body?.getReader();if(!reader)return '';
 const decoder=new TextDecoder();let text='',size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel().catch(()=>{});return null;}text+=decoder.decode(value,{stream:true});}
 return text+decoder.decode();
}
// Telegram's answer to a refund of a charge it has refunded before: the stars are back already.
export const alreadyRefunded=e=>/CHARGE_ALREADY_REFUNDED/i.test(String(e?.telegram?.description||e?.message||''));
const reply=body=>new Response(JSON.stringify(body),{headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const plain=(text,status)=>new Response(text,{status,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
const invOf=payload=>/^[1-9]\d{0,11}$/.test(String(payload??''))?Number(payload):null;
// Whether a payment's row is the one Telegram names, at the price it names.
const matches=(p,currency,total)=>!!p&&p.provider===STARS_PROVIDER&&currency===STARS_CURRENCY&&Number.isInteger(total)&&p.amount===String(total);

// The bot's own @name, asked of Telegram once per instance (getMe): the site's «Войти через Telegram» button and the
// bot's pack buttons are links to it. A failed ask is tried again after a minute; null meanwhile.
let bot={name:null,at:-Infinity};
export const forgetBot=()=>{bot={name:null,at:-Infinity};};
export async function botName(cfg,fetcher){
 if(!cfg.on)return null;if(bot.name)return bot.name;
 if(Date.now()-bot.at<60000)return null;bot.at=Date.now();
 try{const me=await telegram(cfg,'getMe',{},fetcher);if(typeof me?.username==='string'&&/^[A-Za-z0-9_]{5,64}$/.test(me.username))bot.name=me.username;}catch{}
 return bot.name;
}
const button=(text,url)=>({text,url});
const keyboard=rows=>({reply_markup:{inline_keyboard:rows}});

// What the bot says to a message that is not a payment. /paysupport: where to ask. /start buy-<pack>: an invoice for
// that pack, paid to the account this Telegram user is tied to (buy). Anything else: a one-time link that signs the
// site in to this user's account (login), and the packs as buttons.
async function talk(message,{site,packs=[],login,buy,cfg,fetcher}){
 const chat=message.chat?.id,user=message.from?.id,text=typeof message.text==='string'?message.text.trim():'';
 if(!chat||message.chat?.type&&message.chat.type!=='private')return {ok:true};
 if(/^\/(paysupport|support)\b/.test(text))return {method:'sendMessage',chat_id:chat,text:SUPPORT};
 const signIn=async()=>{const secret=user?await login?.(user):null;return secret?[[button('Войти на сайт',`${site}/tg?t=${secret}`)]]:[];};
 const wanted=text.match(/^\/start\s+buy-([a-z0-9-]{1,40})$/);
 if(wanted&&buy){
  const got=await buy(user,wanted[1]);
  if(got?.url){const pack=packs.find(p=>p.id===got.pack);return {method:'sendMessage',chat_id:chat,text:`Заказ № ${got.invId}: ${pack?.title||'монеты'}, ${Number(got.coins).toLocaleString('ru-RU')} монет за ${got.amount} ⭐. Монеты придут на твой аккаунт на сайте сразу после оплаты.`,...keyboard([[button(`Оплатить ${got.amount} ⭐`,got.url)]])};}
  if(got?.needLogin)return {method:'sendMessage',chat_id:chat,text:'Сначала войди на сайт через этого бота: так монеты придут на твой аккаунт. Нажми «Войти на сайт», потом снова выбери набор.',...keyboard(await signIn())};
  return {method:'sendMessage',chat_id:chat,text:got?.error||'Не получилось начать покупку. Попробуй ещё раз.'};
 }
 const name=await botName(cfg,fetcher);
 const shop=name?packs.map(p=>[button(`${p.title}: ${p.coins.toLocaleString('ru-RU')} монет — ${p.stars} ⭐`,`https://t.me/${name}?start=buy-${p.id}`)]):[];
 const rows=await signIn();
 return {method:'sendMessage',chat_id:chat,text:`${ABOUT}\n\n«Войти на сайт» откроет СтикерСтену уже в твоём аккаунте (ссылка одноразовая, работает 10 минут). Купить монеты можно и прямо здесь:`,...keyboard([...rows,...shop])};
}

// Telegram → the server (the bot's webhook). credit(invId, detail) credits a payment once (pay.js creditPayment);
// login(user) makes a one-time sign-in link (telegram-login.js); buy(user, pack) starts a purchase for the account the
// user is tied to; site: the site's address for the links; packs: the price list.
// Answers 404 while stars are off, 403 without the secret; a refusal that Telegram should retry answers 500.
export async function starsWebhook(request,env,{now=Date.now(),credit,log,fetcher,login,buy,site='',packs}={}){
 const cfg=starsConfig(env),db=env.DB;
 if(!cfg.on||!db)return plain('stars are off',404);
 if(request.method!=='POST')return plain('POST only',405);
 if(!sameKey(request.headers.get('X-Telegram-Bot-Api-Secret-Token')||'',cfg.secret))return plain('forbidden',403);
 if(Number(request.headers.get('Content-Length')||0)>UPDATE_MAX)return plain('too big',413);
 const raw=await readLimited(request,UPDATE_MAX);if(raw===null)return plain('too big',413);
 let update;try{update=JSON.parse(raw);}catch{return plain('bad update',400);}

 // Before the stars are taken: is this order still open, at this price, and not too old? The answer rides on the
 // reply itself, no extra request to Telegram.
 const query=update?.pre_checkout_query;
 if(query&&typeof query==='object'){
  const inv=invOf(query.invoice_payload),p=inv&&await db.prepare('SELECT * FROM payments WHERE inv_id=?').bind(inv).first();
  const ok=matches(p,query.currency,query.total_amount)&&p.status==='pending'&&now-p.created_at<STARS_INVOICE_LIFE_MS;
  return reply({method:'answerPreCheckoutQuery',pre_checkout_query_id:String(query.id??''),ok,...(ok?{}:{error_message:'Счёт устарел или уже оплачен. Начни покупку заново на сайте.'})});
 }

 const message=update?.message;
 const paid=message?.successful_payment;
 if(paid&&typeof paid==='object'){
  const inv=invOf(paid.invoice_payload),p=inv&&await db.prepare('SELECT * FROM payments WHERE inv_id=?').bind(inv).first();
  const detail={charge:String(paid.telegram_payment_charge_id||'').slice(0,200),user:Number(message.from?.id)||0,stars:paid.total_amount};
  // Stars taken for a row that is not this one: nothing is credited, the owner sees it in the log and refunds by hand.
  if(!matches(p,paid.currency,paid.total_amount)||!detail.charge){log?.('stars',`paid stars do not match a payment: payload ${String(paid.invoice_payload).slice(0,40)}, ${paid.total_amount} ${paid.currency}, charge ${detail.charge}`);return reply({ok:true});}
  let done;try{done=await credit(inv,detail);}catch(e){log?.('stars credit',e);return plain('retry',500);}
  // The same invoice paid a second time (two devices, a double tap): its coins were credited once already, so these
  // stars are given back at once. Telegram sending the same payment again (same charge) is not a second payment.
  if(done==='already'){
   let kept={};try{kept=JSON.parse((await db.prepare('SELECT detail FROM payments WHERE inv_id=?').bind(inv).first())?.detail||'{}')||{};}catch{}
   if(kept.charge!==detail.charge){
    let back=true;try{await refundStars(cfg,detail,fetcher);}catch(e){back=false;}
    log?.('stars',`order ${inv} paid twice: charge ${detail.charge} of user ${detail.user}, ${detail.stars} stars ${back?'refunded':'NOT refunded, refund by hand'}`);
    return reply({method:'sendMessage',chat_id:message.chat?.id,text:back?`Заказ № ${inv} уже был оплачен, монеты пришли один раз. Звёзды за повторную оплату вернули.`:`Заказ № ${inv} уже был оплачен. Звёзды за повторную оплату вернём вручную: напиши /paysupport.`});
   }
  }
  return reply({method:'sendMessage',chat_id:message.chat?.id,text:`Оплата прошла: ${p.coins.toLocaleString('ru-RU')} монет уже на счету в игре. Заказ № ${inv}.`});
 }

 if(message&&typeof message==='object'&&typeof message.text==='string'){
  try{return reply(await talk(message,{site,packs,login,buy,cfg,fetcher}));}catch(e){log?.('bot',e);return reply({ok:true});}
 }
 return reply({ok:true});
}
