// Sign-in through the Telegram bot (the owner's word of 11 November 2026: an account tied to Telegram counts as saved,
// the same as one tied to Google). The bot is the one that takes stars (stars.js).
//
// How it goes. The player writes to the bot (or presses «Войти через Telegram» on the site, which opens the bot with
// /start login). The bot answers with a button to https://<site>/tg?t=<secret>: a link that works once and for
// LOGIN_LIFE_MS. The page there (public/tg.html) asks POST /api/login/telegram {token}; the server takes the link
// (once: of two pages sending it together, one gets it) and signs the browser in to the account of that Telegram user,
// exactly as a Google sign-in does: a Telegram user seen for the first time is attached to what the browser already has,
// or gets a new account when the browser has none; one seen before switches the browser to the account it owns.
// Only the SHA-256 of the secret is kept, and only the Telegram user's number: no name, no photo.
export const LOGIN_LIFE_MS=10*60000;
// Links one Telegram user may ask for in an hour: a bot pressed over and over makes rows, nothing else.
export const LOGINS_PER_HOUR=10;
// Rows older than this are swept by the schedule.
export const LOGIN_KEEP_MS=86400000;
export const TELEGRAM_PROVIDER='telegram';

const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
const digest=async text=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)));
// The secret of a link: 32 random bytes as hex.
export const LOGIN_TOKEN=/^[a-f0-9]{64}$/;
const userOf=id=>Number.isSafeInteger(Number(id))&&Number(id)>0?String(Number(id)):null;

// A new link for a Telegram user: the secret to put into it, or null when the user has asked for too many this hour.
export async function loginLink(db,telegramUser,now){
 const user=userOf(telegramUser);if(!user)return null;
 const recent=(await db.prepare('SELECT count(*) AS n FROM telegram_logins WHERE user=? AND created_at>?').bind(user,now-3600000).first()).n;
 if(recent>=LOGINS_PER_HOUR)return null;
 const secret=hex(crypto.getRandomValues(new Uint8Array(32)));
 await db.prepare('INSERT INTO telegram_logins (token,user,created_at) VALUES (?,?,?)').bind(await digest(secret),user,now).run();
 return secret;
}
// Takes a link: the Telegram user it was given to, once, while it is fresh; null otherwise (unknown, used, too old).
export async function takeLogin(db,secret,now){
 if(typeof secret!=='string'||!LOGIN_TOKEN.test(secret))return null;
 const token=await digest(secret);
 const r=await db.prepare('UPDATE telegram_logins SET used_at=? WHERE token=? AND used_at=0 AND created_at>?').bind(now,token,now-LOGIN_LIFE_MS).run();
 if(!(r?.meta?.changes>0))return null;
 return (await db.prepare('SELECT user FROM telegram_logins WHERE token=?').bind(token).first())?.user||null;
}
// Gives a taken link back (the sign-in stopped to ask the player, or was refused for a reason the player can fix).
export async function releaseLogin(db,secret){
 if(typeof secret!=='string'||!LOGIN_TOKEN.test(secret))return;
 await db.prepare('UPDATE telegram_logins SET used_at=0 WHERE token=?').bind(await digest(secret)).run();
}
// The schedule's sweep of old links.
export const sweepLogins=(db,now)=>db.prepare('DELETE FROM telegram_logins WHERE created_at<?').bind(now-LOGIN_KEEP_MS).run();
// The account a Telegram user is tied to, or null.
export async function accountOfTelegram(db,telegramUser){
 const user=userOf(telegramUser);if(!user)return null;
 return (await db.prepare("SELECT account FROM identities WHERE provider='telegram' AND subject=?").bind(user).first())?.account||null;
}
