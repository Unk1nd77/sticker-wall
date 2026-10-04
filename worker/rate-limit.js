// Per-account limit on actions (every POST of an existing account: place, open, report).
// Clicking as fast as a hand can is 5-8 actions a second for a moment, so 20 in 2 s is never reached by a
// person, and 120 a minute is two a second kept up for a whole minute. A script gets no more than that.
export const RATE_BURST=20,RATE_BURST_MS=2000,RATE_MINUTE=120,RATE_MINUTE_MS=60000;
// Limits as [short count, short window, long count, long window]. An account is a free random cookie, so a script
// could take a new one for every request: the same two windows are therefore also kept per network address.
// Actions from one address: five players at full speed, far above a home or an office behind one address.
// New accounts from one address: a classroom joining at once passes, a script minting accounts does not.
export const ACCOUNT_LIMITS=[RATE_BURST,RATE_BURST_MS,RATE_MINUTE,RATE_MINUTE_MS],IP_ACTION_LIMITS=[100,2000,600,60000],IP_ACCOUNT_LIMITS=[20,600000,100,86400000];
// The address a limit is kept for: IPv4 as it is, IPv6 by its /64 (one subscriber owns the whole /64).
export function ipBlock(ip){
 ip=String(ip||'').trim().toLowerCase();if(!ip.includes(':'))return ip;
 if(ip.includes('.'))return ip.slice(ip.lastIndexOf(':')+1);
 const [head,tail]=ip.split('::'),h=head?head.split(':'):[],t=tail?tail.split(':'):[];
 const groups=tail===undefined?h:[...h,...Array(Math.max(0,8-h.length-t.length)).fill('0'),...t];
 return groups.slice(0,4).map(g=>g.replace(/^0+(?=.)/,'')).join(':')+'::/64';
}
// One row per key (an account, or an address with a prefix), two fixed windows in it. The single statement counts the request and returns the
// counters, so simultaneous requests cannot all read the same "still under the limit" value. A request over
// the limit is counted too: flooding does not get through sooner. A window start a whole window or more in the future
// (the clock was restarted from another anchor) counts as an expired window. A start slightly in the future is a
// simultaneous request that read the clock later and reached the database sooner: same window, or a flood would keep resetting it.
// `excluded` carries the new request's time. Plain ? only: numbered parameters are not portable across SQLite drivers.
const within=start=>`abs(excluded.${start}-${start})<?`,BURST=within('burst_start'),MINUTE=within('minute_start');
export const RATE_SQL=`INSERT INTO rate_limits (owner,burst_start,burst_count,minute_start,minute_count) VALUES (?,?,1,?,1)
 ON CONFLICT(owner) DO UPDATE SET burst_count=CASE WHEN ${BURST} THEN burst_count+1 ELSE 1 END,burst_start=CASE WHEN ${BURST} THEN burst_start ELSE excluded.burst_start END,
 minute_count=CASE WHEN ${MINUTE} THEN minute_count+1 ELSE 1 END,minute_start=CASE WHEN ${MINUTE} THEN minute_start ELSE excluded.minute_start END
 RETURNING burst_start,burst_count,minute_start,minute_count`;
// The limit protects the server, so it is measured in real seconds. `now` is the wall clock, which local
// experiments run `scale` times faster: the windows are stretched by the same factor and the wait is shrunk back.
// Returns 0 when the action may go on, otherwise the real milliseconds to wait.
export async function rateLimit(db,owner,now,scale=1,limits=ACCOUNT_LIMITS){
 const burst=limits[1]*scale,minute=limits[3]*scale,row=await db.prepare(RATE_SQL).bind(owner,now,now,burst,burst,minute,minute).first();
 const wait=Math.max(row.burst_count>limits[0]?row.burst_start+burst-now:0,row.minute_count>limits[2]?row.minute_start+minute-now:0);
 return Math.ceil(wait/scale);
}
// True for the first call with this key on this UTC day ('YYYY-MM-DD'), false for every later one. The same single
// statement as the limiter, with the day's start as the time: simultaneous calls cannot all be the first.
export async function firstToday(db,key,day){
 const start=Date.parse(day),row=await db.prepare(RATE_SQL).bind(key,start,start,86400000,86400000,86400000,86400000).first();
 return row.minute_count===1;
}
// Rows are never reused by another key, so ones nobody has touched for longer than the longest window (a day) are
// dropped a few at a time; a key that comes back simply starts a new row. Placeholder to tune: how long a row is kept.
export const RATE_KEEP_MS=2*86400000;
export const rateSweep=(db,now,scale=1)=>db.prepare('DELETE FROM rate_limits WHERE owner IN (SELECT owner FROM rate_limits WHERE minute_start<? LIMIT 2000)').bind(now-RATE_KEEP_MS*scale).run();
const seconds=n=>`${n} ${n%10===1&&n%100!==11?'секунду':n%10>=2&&n%10<=4&&(n%100<10||n%100>=20)?'секунды':'секунд'}`;
export const rateMessage=waitMs=>`Слишком много действий подряд. Подожди ${seconds(Math.max(1,Math.ceil(waitMs/1000)))} и продолжай.`;
