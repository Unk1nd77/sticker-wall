// Funnel: plain daily counters of how many players reached each step. A step with a bit is remembered on the
// account (accounts.funnel), so a player is counted for it once in a lifetime. visited has no account yet.
export const FUNNEL_STEPS={visited:0,verified:1,first_sticker:2,nick_changed:4,returned_next_day:8,
 // Future steps, bits reserved and nothing counts them yet: call funnelMark(db,id,'account_linked',day) in the
 // batch that links a real account, and funnelMark(db,id,'purchased',day) in the batch that records a payment.
 account_linked:16,purchased:32,
 // Retention: the first free daily case ever, and the first coins earned for destroying another player's sticker.
 daily_claimed:64,first_bounty:128};
export const FUNNEL_DAYS=30;
export const funnelDay=ms=>new Date(ms).toISOString().slice(0,10);
// One counter up, when cond holds.
export const funnelBump=(db,day,step,cond='1',binds=[])=>db.prepare(`INSERT INTO funnel (day,step,count) SELECT ?,?,1 WHERE ${cond} ON CONFLICT(day,step) DO UPDATE SET count=count+1`).bind(day,step,...binds);
// Counter up and bit set, both only while the bit is still clear. Must run in one batch: the pair is what makes it once per player.
export function funnelMark(db,id,step,day,cond='1',binds=[]){
 const bit=FUNNEL_STEPS[step];if(!bit)throw Error('Unknown funnel step '+step);
 return [funnelBump(db,day,step,`EXISTS (SELECT 1 FROM accounts WHERE id=? AND funnel&?=0) AND ${cond}`,[id,bit,...binds]),
  db.prepare(`UPDATE accounts SET funnel=funnel|? WHERE id=? AND funnel&?=0 AND ${cond}`).bind(bit,id,bit,...binds)];
}
// Steps from the list this account has not been counted for yet. a.created_day is empty for accounts older than the funnel.
export const funnelDue=(a,day,...steps)=>steps.filter(s=>s&&!(a.funnel&FUNNEL_STEPS[s])&&(s!=='returned_next_day'||(!!a.created_day&&day>a.created_day)));
// Runs core statements with the counters between core and tail; if that fails, runs the action without them.
export const counted=(db,core,marks,tail=[])=>marks.length?db.batch([...core,...marks,...tail]).catch(()=>db.batch([...core,...tail])):db.batch([...core,...tail]);
export const funnelSince=now=>funnelDay(now-(FUNNEL_DAYS-1)*86400000);
export async function funnelReport(db,now){
 const since=funnelSince(now),rows=await db.prepare('SELECT day,step,count FROM funnel WHERE day>=? ORDER BY day,step').bind(since).all();
 return {since,today:funnelDay(now),days:FUNNEL_DAYS,steps:Object.keys(FUNNEL_STEPS),rows:rows.results};
}
// Compares without stopping at the first different character.
export function sameKey(given,expected){
 if(typeof given!=='string'||typeof expected!=='string'||!expected)return false;
 let diff=given.length^expected.length;for(let i=0;i<expected.length;i++)diff|=(given.charCodeAt(i)||0)^expected.charCodeAt(i);
 return diff===0;
}
