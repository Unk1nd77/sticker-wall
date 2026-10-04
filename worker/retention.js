import {funnelDay} from './funnel.js';
// Retention: reasons to come back. Every number here is a placeholder to tune, none of them is settled balance.
// Coins per HP the killing blow removed; the least a kill pays; the most an account earns this way in a UTC day.
// The rate must stay below what an HP costs in the cheapest case (about 0.27 coins), or two accounts of one person
// could trade kills at a profit: the blow burns exactly the HP it is paid for in the attacker's own sticker. This is
// why the pay goes by the HP removed and not by the victim's full strength: a sticker left with 1 HP costs 1 HP to finish.
export const BOUNTY_PER_HP=.05,BOUNTY_MIN=1,BOUNTY_DAILY_CAP=300;
// Free daily cases one network address may open in a UTC day while there is no sign-in to tie a case to a person.
export const DAILY_PER_ADDRESS=5;
export const nextDayAt=ms=>Date.parse(funnelDay(ms))+86400000;
export const bountyToday=(a,day)=>a.bounty_day===day?a.bounty_earned:0;
// What a killing blow that removed `hp` pays an account that already earned `earned` today.
export const bountyFor=(hp,earned)=>Math.max(0,Math.min(Math.max(BOUNTY_MIN,Math.round(hp*BOUNTY_PER_HP)),BOUNTY_DAILY_CAP-earned));
// Records stickers as obtained; ones already recorded stay as they are. One statement whatever the number of ids.
export const collect=(db,account,ids,now,cond='1',binds=[])=>db.prepare(`INSERT OR IGNORE INTO collected (account,sticker_id,first_at) SELECT ?,value,? FROM json_each(?) WHERE ${cond}`).bind(account,now,JSON.stringify(ids),...binds);
// The per-address count of free cases lives in the limiter's table: one row per address, the day's start and a count.
const dailyKey=client=>'ip-daily:'+client;
export const dailyTaken=async(db,client,day)=>(await db.prepare('SELECT minute_count AS n FROM rate_limits WHERE owner=? AND minute_start=?').bind(dailyKey(client),Date.parse(day)).first())?.n||0;
// A condition for the committing statement itself: simultaneous claims from one address cannot all see room.
export const dailyRoom=(client,day)=>({sql:'NOT EXISTS (SELECT 1 FROM rate_limits WHERE owner=? AND minute_start=? AND minute_count>=?)',binds:[dailyKey(client),Date.parse(day),DAILY_PER_ADDRESS]});
export const dailyCount=(db,client,day,cond='1',binds=[])=>db.prepare(`INSERT INTO rate_limits (owner,burst_start,burst_count,minute_start,minute_count) SELECT ?,?,1,?,1 WHERE ${cond} ON CONFLICT(owner) DO UPDATE SET minute_count=CASE WHEN minute_start=excluded.minute_start THEN minute_count+1 ELSE 1 END,minute_start=excluded.minute_start,burst_start=excluded.burst_start`).bind(dailyKey(client),Date.parse(day),Date.parse(day),...binds);
