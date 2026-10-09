import {funnelDay} from './funnel.js';
// Retention: reasons to come back and to stay. Every number here is a placeholder to tune, none of them is settled balance.
// Coins for destroying another player's sticker: the same for any sticker, up to a small daily cap. The cap is what
// keeps two accounts of one person from feeding each other: past it a kill pays nothing, and a month of it buys
// about ten of the cheapest cases, which is the free income the economy is counted on (docs/economy.md).
export const BOUNTY_PER_KILL=10,BOUNTY_DAILY_CAP=50;
// The charge: one free common sticker every CHARGE_MS, up to CHARGE_MAX waiting, whether the player is here or not.
export const CHARGE_MS=600000,CHARGE_MAX=6;
// ready: stickers waiting; nextAt: when the next one arrives (0 when full); from: the charge_at left after taking them.
export const chargeView=(chargeAt,now)=>{const since=Math.max(0,now-(chargeAt||0)),ready=Math.min(CHARGE_MAX,Math.floor(since/CHARGE_MS)),full=since>=CHARGE_MS*CHARGE_MAX;return {ready,max:CHARGE_MAX,every:CHARGE_MS,nextAt:full?0:now+CHARGE_MS-since%CHARGE_MS,from:full?now:(chargeAt||0)+ready*CHARGE_MS};};
// Free daily cases one network address may open in a UTC day while there is no sign-in to tie a case to a person.
export const DAILY_PER_ADDRESS=5;
export const nextDayAt=ms=>Date.parse(funnelDay(ms))+86400000;
export const bountyToday=(a,day)=>a.bounty_day===day?a.bounty_earned:0;
// What destroying a sticker pays an account that already earned `earned` today. kills: how many one paste destroyed;
// each is paid in its turn, so together they get what is left of the day's cap and never more.
export const bountyFor=(earned,kills=1)=>Math.max(0,Math.min(BOUNTY_PER_KILL*kills,BOUNTY_DAILY_CAP-earned));
// Records stickers as obtained; ones already recorded stay as they are. One statement whatever the number of ids.
export const collect=(db,account,ids,now,cond='1',binds=[])=>db.prepare(`INSERT OR IGNORE INTO collected (account,sticker_id,first_at) SELECT ?,value,? FROM json_each(?) WHERE ${cond}`).bind(account,now,JSON.stringify(ids),...binds);
// The per-address count of free cases lives in the limiter's table: one row per address, the day's start and a count.
const dailyKey=client=>'ip-daily:'+client;
export const dailyTaken=async(db,client,day)=>(await db.prepare('SELECT minute_count AS n FROM rate_limits WHERE owner=? AND minute_start=?').bind(dailyKey(client),Date.parse(day)).first())?.n||0;
// A condition for the committing statement itself: simultaneous claims from one address cannot all see room.
export const dailyRoom=(client,day)=>({sql:'NOT EXISTS (SELECT 1 FROM rate_limits WHERE owner=? AND minute_start=? AND minute_count>=?)',binds:[dailyKey(client),Date.parse(day),DAILY_PER_ADDRESS]});
export const dailyCount=(db,client,day,cond='1',binds=[])=>db.prepare(`INSERT INTO rate_limits (owner,burst_start,burst_count,minute_start,minute_count) SELECT ?,?,1,?,1 WHERE ${cond} ON CONFLICT(owner) DO UPDATE SET minute_count=CASE WHEN minute_start=excluded.minute_start THEN minute_count+1 ELSE 1 END,minute_start=excluded.minute_start,burst_start=excluded.burst_start`).bind(dailyKey(client),Date.parse(day),Date.parse(day),...binds);
