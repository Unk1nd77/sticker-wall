// Housekeeping of the shared database, on the same schedule as the site check (every CHECK_EVERY_MIN minutes, see
// admin/wrangler.jsonc). Two tables only ever grow while people play and hold nothing worth keeping for long: the
// game's log of answers (worker/sweep.js: a row is of use for seconds and is kept a day) and the limiter's rows
// (worker/rate-limit.js: kept two days). The game used to remove old rows itself, now and then after an action; a
// quiet database, or one too full to take an action, was then never cleaned at all. Here they go whether anybody
// plays or not. The game still runs its own small pass; this one is enough alone.
import {actionSweep,swept,SWEEP_ROWS} from '../worker/sweep.js';
import {rateSweepOf} from '../worker/rate-limit.js';
// One tick removes at most ACTION_ROUNDS statements of SWEEP_ROWS rows from the log of answers, and one statement of
// limiter rows (2000 at most, written in the statement): a few thousand rows a tick, so a tick is always short and a
// backlog of any size is worked off over the next ticks instead of in one long statement. A second round is run only
// when the first one came back full. 4000 rows a tick is 2.8 million a day, far more than the game writes.
export const ACTION_ROUNDS=2;
// Returns what it did: rows removed from each table, and the names of the passes that failed. It never throws: a
// table that is not there yet (a database waiting for its migrations) or a statement the database refused is one
// pass lost and one line in the log; the other pass still runs, and so does the next tick.
export async function sweepTick(env,{now=()=>Date.now(),log=()=>{}}={}){
 const db=env?.DB,done={actions:0,limits:0,failed:[]};
 if(!db)return done;
 try{
  for(let round=0;round<ACTION_ROUNDS;round++){const n=swept(await actionSweep(db,now()).run());done.actions+=n;if(n<SWEEP_ROWS)break;}
 }catch(e){done.failed.push('actions');log('sweep of the log of answers',e);}
 try{done.limits=swept(await rateSweepOf(db,now()).run());}
 catch(e){done.failed.push('limits');log('sweep of the limiter rows',e);}
 return done;
}
