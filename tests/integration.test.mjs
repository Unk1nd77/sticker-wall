import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import worker from '../worker/index.js';
import {RATE_BURST} from '../worker/rate-limit.js';
import {funnelDay,funnelReport} from '../worker/funnel.js';

// Nicknames and funnel counters on top of region versions and the action limit: the worker's real SQL on a real
// SQLite with every migration applied, D1's shape (each call yields, a batch is one transaction).
const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
const ask=(env,player,route,body,headers={})=>worker.fetch(new Request('http://127.0.0.1/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined}),env);
async function wall(extra={}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
 const pause=()=>new Promise(r=>setTimeout(r,Math.random()*3));
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){await pause();return db.prepare(sql).get(...args)??null;},async all(){await pause();return {results:db.prepare(sql).all(...args)};},async run(){await pause();return db.prepare(sql).run(...args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){await pause();db.exec('BEGIN');try{for(const s of list)db.prepare(s.sql).run(...s.args);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
 return {db,env:{LOCAL_PREVIEW:'true',ADMIN_KEY:'owner-key-for-tests',ASSETS:{fetch:asset},DB,...extra}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const id=()=>crypto.randomUUID();
const funnel=db=>Object.fromEntries(db.prepare('SELECT step,sum(count) AS n FROM funnel GROUP BY step').all().map(r=>[r.step,r.n]));
// The free kit is different for every player, one copy of each sticker: what this player holds, read from its state.
const held=state=>Object.keys(state.inventory).filter(id=>state.inventory[id]>0);

test('migrations 0004-0007 are all present and the account row carries both chains\' columns',{skip:!sqlite},async()=>{
 const files=(await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort();
 assert.deepEqual(files.slice(4,8).map(f=>f.slice(0,4)),['0004','0005','0006','0007']);
 const {db}=await wall(),tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name);
 for(const t of ['regions','rate_limits','funnel'])assert.ok(tables.includes(t),t);
 const columns=db.prepare('PRAGMA table_info(accounts)').all().map(c=>c.name);
 for(const c of ['revision','nick','funnel','created_day'])assert.ok(columns.includes(c),c);
 const schema=await readFile('db/schema.ts','utf8');
 for(const piece of ["text('nick')","integer('funnel')","text('created_day')","sqliteTable('regions'","sqliteTable('rate_limits'","sqliteTable('funnel'"])assert.ok(schema.includes(piece),piece);
});

test('one player end to end: nickname, case, sticker, and the funnel counts each step once',{skip:!sqlite},async()=>{
 const {db,env}=await wall(),me='player-one';
 const state=await (await ask(env,me,'api/state')).json();
 assert.match(state.nick,/^[А-Яа-яЁё]+_\d{4}$/);assert.ok(!('funnel' in state)&&!('created_day' in state));
 assert.equal(db.prepare('SELECT created_day FROM accounts WHERE id=?').get(me).created_day,funnelDay(Date.now()));
 assert.deepEqual(funnel(db),{visited:1,verified:1});
 const [first,second]=held(state);
 // A bad nickname is refused, a good one is saved and moves the account version.
 const bad=await ask(env,me,'api/nick',{nick:'<b>'});assert.equal(bad.status,400);assert.match((await bad.json()).error,/[а-я]/);
 const before=db.prepare('SELECT revision FROM accounts WHERE id=?').get(me).revision;
 const renamed=await ask(env,me,'api/nick',{nick:'Стенолаз_7'});assert.equal(renamed.status,200);assert.equal((await renamed.json()).nick,'Стенолаз_7');
 assert.equal(db.prepare('SELECT revision FROM accounts WHERE id=?').get(me).revision,before+1);
 await ask(env,me,'api/nick',{nick:'Стенолаз_8'});assert.equal(funnel(db).nick_changed,1);
 const cases=(await (await ask(env,me,'api/catalog')).json()).collections.sort((a,b)=>a.cost-b.cost);
 const drop=await (await ask(env,me,'api/open',{requestId:id(),collectionId:cases[0].id})).json();assert.equal(drop.kind,'drop');assert.equal(drop.balance,500-cases[0].cost);
 assert.equal(funnel(db).first_sticker,undefined);
 // The same placement sent eight times at once is applied once, answers the same, and counts once.
 const requestId=id(),twins=await Promise.all(Array.from({length:8},()=>ask(env,me,'api/place',{requestId,stickerId:first,x:9000,y:9000}).then(r=>r.json())));
 for(const t of twins){assert.equal(t.kind,'place',JSON.stringify(t));assert.equal(t.placement.id,twins[0].placement.id);assert.equal(t.placement.layer,1);assert.equal(t.placement.ownerNick,'Стенолаз_8');}
 assert.equal(db.prepare('SELECT count(*) AS n FROM placements').get().n,1);
 await ask(env,me,'api/place',{requestId:id(),stickerId:second,x:20000,y:20000});
 assert.deepEqual(funnel(db),{visited:1,verified:1,nick_changed:1,first_sticker:1});
 assert.equal(db.prepare('SELECT funnel FROM accounts WHERE id=?').get(me).funnel,1|2|4);
 // Hover data: the wall carries the owner's current nickname; another player sees it too.
 const seen=await (await ask(env,'someone-else','api/wall?x=9000&y=9000')).json();
 assert.equal(seen.placements.length,1);assert.equal(seen.placements[0].ownerNick,'Стенолаз_8');assert.equal(seen.placements[0].owner,me);
 // A day later any action counts the return, once.
 db.prepare("UPDATE accounts SET created_day='2020-01-01' WHERE id=?").run(me);
 await ask(env,me,'api/open',{requestId:id(),collectionId:cases[0].id});await ask(env,me,'api/open',{requestId:id(),collectionId:cases[0].id});
 assert.equal(funnel(db).returned_next_day,1);
 // The owner reads the counters in the owner's tools (admin/). The game has no route for them, whatever key comes along.
 assert.equal((await ask(env,me,'api/funnel')).status,404);assert.equal((await ask(env,me,'api/funnel',null,{'x-admin-key':env.ADMIN_KEY})).status,404);
 const report=await funnelReport(env.DB,Date.now());
 assert.deepEqual(Object.fromEntries(report.rows.map(r=>[r.step,r.count])),{visited:2,verified:2,nick_changed:1,first_sticker:1,returned_next_day:1});
});

test('the action limit covers /api/nick: a flood is refused with 429 and changes nothing',{skip:!sqlite},async()=>{
 const {db,env}=await wall(),me='renamer',[stickerId]=held(await (await ask(env,me,'api/state')).json());
 const answers=await Promise.all(Array.from({length:RATE_BURST+15},(_,i)=>ask(env,me,'api/nick',{nick:'Имя_'+(1000+i)})));
 const ok=answers.filter(r=>r.status===200).length,refused=answers.filter(r=>r.status===429);
 assert.equal(ok,RATE_BURST);assert.equal(refused.length,15);
 assert.ok(refused[0].headers.get('Retry-After'));assert.match((await refused[0].json()).error,/Слишком много действий/);
 assert.equal(db.prepare('SELECT revision FROM accounts WHERE id=?').get(me).revision,RATE_BURST);
 assert.equal(funnel(db).nick_changed,1);
 // The same flood refuses the next placement before it spends anything.
 const place=await ask(env,me,'api/place',{requestId:id(),stickerId,x:5000,y:5000});
 assert.equal(place.status,429);assert.equal(db.prepare('SELECT count(*) AS n FROM placements').get().n,0);assert.equal(funnel(db).first_sticker,undefined);
});

test('a rename racing the same player\'s placements loses nothing: every sticker lands once, the nickname is saved',{skip:!sqlite},async()=>{
 const {db,env}=await wall(),me='racer';const start=await (await ask(env,me,'api/state')).json(),[one,two]=held(start);
 const [a,b,c]=await Promise.all([ask(env,me,'api/place',{requestId:id(),stickerId:one,x:3000,y:3000}),ask(env,me,'api/nick',{nick:'Гонщик_1'}),ask(env,me,'api/place',{requestId:id(),stickerId:two,x:15000,y:15000})]);
 for(const r of [a,b,c])assert.equal(r.status,200,await r.clone().text());
 const end=await (await ask(env,me,'api/state')).json();
 assert.equal(end.nick,'Гонщик_1');assert.deepEqual([start.inventory[one],start.inventory[two]],[1,1]);assert.ok(!(one in end.inventory)&&!(two in end.inventory));assert.equal(Object.keys(end.inventory).length,Object.keys(start.inventory).length-2);
 assert.equal(db.prepare('SELECT count(*) AS n FROM placements WHERE owner=?').get(me).n,2);
 assert.deepEqual(funnel(db),{visited:1,verified:1,nick_changed:1,first_sticker:1});
 for(const p of (await (await ask(env,me,'api/wall?x=3000&y=3000')).json()).placements)assert.equal(p.ownerNick,'Гонщик_1');
});

test('a broken funnel table never reaches the player: the action commits without its counters',{skip:!sqlite},async()=>{
 const {db,env}=await wall(),me='uncounted',[stickerId]=held(await (await ask(env,me,'api/state')).json());db.exec('DROP TABLE funnel');
 const placed=await ask(env,me,'api/place',{requestId:id(),stickerId,x:7000,y:7000});
 assert.equal(placed.status,200);assert.equal((await placed.json()).kind,'place');
 assert.equal((await ask(env,me,'api/nick',{nick:'Без_счёта'})).status,200);
 assert.equal((await ask(env,'newcomer','api/state')).status,200);
 assert.equal(db.prepare('SELECT count(*) AS n FROM placements').get().n,1);assert.equal(db.prepare('SELECT revision FROM regions').get().revision,1);
});
