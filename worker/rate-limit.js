// Per-account limit on actions (every POST of an existing account: place, open, report).
// Clicking as fast as a hand can is 5-8 actions a second for a moment, so 20 in 2 s is never reached by a
// person, and 120 a minute is two a second kept up for a whole minute. A script gets no more than that.
export const RATE_BURST=20,RATE_BURST_MS=2000,RATE_MINUTE=120,RATE_MINUTE_MS=60000;
// One row per account, two fixed windows in it. The single statement counts the request and returns the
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
export async function rateLimit(db,owner,now,scale=1){
 const burst=RATE_BURST_MS*scale,minute=RATE_MINUTE_MS*scale,row=await db.prepare(RATE_SQL).bind(owner,now,now,burst,burst,minute,minute).first();
 const wait=Math.max(row.burst_count>RATE_BURST?row.burst_start+burst-now:0,row.minute_count>RATE_MINUTE?row.minute_start+minute-now:0);
 return Math.ceil(wait/scale);
}
const seconds=n=>`${n} ${n%10===1&&n%100!==11?'секунду':n%10>=2&&n%10<=4&&(n%100<10||n%100>=20)?'секунды':'секунд'}`;
export const rateMessage=waitMs=>`Слишком много действий подряд. Подожди ${seconds(Math.max(1,Math.ceil(waitMs/1000)))} и продолжай.`;
