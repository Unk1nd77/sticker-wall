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
// What is kept about a network address: never the address itself, only a key made from it. With a secret the key is an
// HMAC of the address: without the secret nobody can get the address back by trying every address there is (all of
// IPv4 through a plain hash takes minutes). Without a secret (local runs, tests) it is the plain hash. label keeps the
// keys of different uses apart. A changed secret changes every key: the counters kept per address start again once.
export async function addressKey(label,ip,secret){
 const text=new TextEncoder().encode(label+ipBlock(ip));
 const bytes=secret?await crypto.subtle.sign('HMAC',await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']),text):await crypto.subtle.digest('SHA-256',text);
 return Array.from(new Uint8Array(bytes).slice(0,16),x=>x.toString(16).padStart(2,'0')).join('');
}
// Reads of the wall and of the state, the two requests a page repeats, are limited per address in the memory of this
// instance only: a database write on every refresh of the wall would cost more than the flood it stops. A page reads
// the wall about nine times a minute (more while the player drags it) and its state now and then, so 1200 a minute is
// dozens of players behind one address at once. Each instance counts for itself: the real ceiling can be higher,
// never lower. Placeholders to tune: the count, and how many addresses one instance remembers.
export const READ_LIMIT=1200,READ_WINDOW_MS=60000,READ_KEYS=10000;
const reads=new Map();
// Counts one request of a key in a map of its own kind. Returns 0 when it may go on, otherwise the milliseconds until
// this key's window ends. A key is put in when its window begins, so the map keeps them oldest first: windows that are
// over are dropped from the front, and when READ_KEYS keys are remembered the oldest one gives its place to a new one.
export function memoryLimit(counts,key,now,limit){
 let entry=counts.get(key);
 if(!entry||now-entry.start>=READ_WINDOW_MS||now<entry.start){
  counts.delete(key);
  for(const [old,seen] of counts){if(now-seen.start<READ_WINDOW_MS&&now>=seen.start&&counts.size<READ_KEYS)break;counts.delete(old);}
  counts.set(key,entry={start:now,count:0});
 }
 return ++entry.count>limit?entry.start+READ_WINDOW_MS-now:0;
}
// Counts one read.
export const readLimit=(key,now,counts=reads)=>memoryLimit(counts,key,now,READ_LIMIT);
// Sign-in and sign-out are the two actions a request reaches without an account, with any cookie it made up, and the
// database's counter of the address is written on every one of them, a refused one too. On the free plan the database
// takes a limited number of row writes a day, and a script could spend them in minutes. So the same ceiling in memory
// stands in front of that counter: past SIGN_LIMIT such requests a minute from one address nothing is asked of the
// database at all. A person signs in or out a few times an hour; 60 a minute is a school or an office behind one
// address all doing it at once. The counter in the database stays the limit that all instances share.
export const SIGN_LIMIT=60;
const signs=new Map();
export const signLimit=(key,now,counts=signs)=>memoryLimit(counts,key,now,SIGN_LIMIT);
// For tests: the minute is over for everyone.
export const forgetSigns=()=>signs.clear();
// A player's avatar is a picture the pages ask for wherever a nick is shown (GET /api/avatar), each one a row read from
// the database. A browser keeps a picture it has got, so a page asks once for each: the forty nicks of the leaders'
// lists at most, and one more for a sticker pointed at. The same ceiling as for the reads above, counted apart from
// them: pictures take nothing from what an address may read of the wall, and a flood of them stops here.
export const PICTURE_LIMIT=1200;
const pictures=new Map();
export const pictureLimit=(key,now,counts=pictures)=>memoryLimit(counts,key,now,PICTURE_LIMIT);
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
// A count per key and UTC day ('YYYY-MM-DD') in the same table: one row per key, the day's start as its window.
// dayCount is a statement for a batch: the count moves only when cond holds, together with what it counts.
export const dayTaken=async(db,key,day)=>(await db.prepare('SELECT minute_count AS n FROM rate_limits WHERE owner=? AND minute_start=?').bind(key,Date.parse(day)).first())?.n||0;
export const dayCount=(db,key,day,cond='1',binds=[])=>db.prepare(`INSERT INTO rate_limits (owner,burst_start,burst_count,minute_start,minute_count) SELECT ?,?,1,?,1 WHERE ${cond} ON CONFLICT(owner) DO UPDATE SET minute_count=CASE WHEN minute_start=excluded.minute_start THEN minute_count+1 ELSE 1 END,minute_start=excluded.minute_start,burst_start=excluded.burst_start`).bind(key,Date.parse(day),Date.parse(day),...binds);
// Complaints one account may file in a UTC day. Someone looking through the catalog files a few; a script filing them
// on every sticker in sight would push the really bad ones out of the owner's list.
export const REPORTS_PER_DAY=30;
// Rows are never reused by another key, so ones nobody has touched for longer than the longest window (a day) are
// dropped a few at a time; a key that comes back simply starts a new row. Placeholder to tune: how long a row is kept.
// Who runs it: the owner's tools on their schedule (admin/sweep.js), and the game now and then after an action, in one
// batch with the same pass over the log of answers (see worker/sweep.js). rateSweepOf is the statement, for that batch.
export const RATE_KEEP_MS=2*86400000;
export const rateSweepOf=(db,now,scale=1)=>db.prepare('DELETE FROM rate_limits WHERE owner IN (SELECT owner FROM rate_limits WHERE minute_start<? LIMIT 2000)').bind(now-RATE_KEEP_MS*scale);
export const rateSweep=(db,now,scale=1)=>rateSweepOf(db,now,scale).run();
const seconds=n=>`${n} ${n%10===1&&n%100!==11?'секунду':n%10>=2&&n%10<=4&&(n%100<10||n%100>=20)?'секунды':'секунд'}`;
export const rateMessage=waitMs=>`Слишком много действий подряд. Подожди ${seconds(Math.max(1,Math.ceil(waitMs/1000)))} и продолжай.`;
