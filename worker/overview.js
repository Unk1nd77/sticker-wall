// The overview picture of the wall: what a page shows far out, where real stickers would be too many to send (the
// design of 11 October 2026). It is drawn by the game's own cron, kept in the database and given out under addresses
// that carry its version. None of that is written yet. This file is its place and its three doors, which the rest of
// the server already uses: until the drawing is here the cron does nothing, the poll says there is no overview
// (null) and the pages go on reading far views the old way, and no picture's address exists.
// overviewTick(env): one run of the cron (the worker's `scheduled`).
export async function overviewTick(env){}
// overviewTile(request, env, ctx, snapshot): the answer to GET /api/wall/ov/…; snapshot is the one wall-read.js keeps
// (its ov is the list the poll gives out).
export async function overviewTile(request,env,ctx,snapshot){return new Response('{"error":"Не найдено"}',{status:404,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
// overviewList(rows, now): the overview list of the poll, made from the rows of overview_tiles; null for no overview.
export function overviewList(rows,now){return null;}
