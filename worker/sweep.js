// The log of answers (the table `actions`) only exists to make a repeated request safe: a request sent again with the
// same id gets the answer stored for it instead of acting twice. A repeat comes within seconds, so a day is far more
// than it needs, and a row older than ACTION_LOG_HOURS is of no use to anyone.
// Who removes them: the owner's tools, on their schedule (admin/sweep.js) — every two minutes, whether anybody plays
// or not. The game also runs one small pass now and then after an action (worker/index.js), which is all a local run
// without the tools has. Both use the statement below, SWEEP_ROWS rows at most at a time, found by the index on
// created_at: a pass with nothing to remove reads nothing.
export const ACTION_LOG_HOURS=24,SWEEP_ROWS=2000;
export const actionSweep=(db,now,rows=SWEEP_ROWS)=>db.prepare('DELETE FROM actions WHERE id IN (SELECT id FROM actions WHERE created_at<? LIMIT ?)').bind(now-ACTION_LOG_HOURS*3600000,rows);
// How many rows a statement that was run has removed: D1 says it in meta.changes, SQLite's own driver in changes.
// Not known (0) is read by the callers as "nothing more to do".
export const swept=done=>Number(done?.meta?.changes??done?.changes)||0;
