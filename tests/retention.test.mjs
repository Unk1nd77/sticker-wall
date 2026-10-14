import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import worker from '../worker/index.js';
import {RARITIES} from '../public/rules.js';
import {funnelDay,FUNNEL_STEPS} from '../worker/funnel.js';
import {BOUNTY_PER_KILL,BOUNTY_DAILY_CAP,CHARGE_MS,CHARGE_MAX,chargeView,DAILY_PER_ADDRESS,bountyFor,bountyToday,nextDayAt} from '../worker/retention.js';

// Retention: the free daily case, coins for destroying another player's sticker, collection progress.
// The worker's real code and SQL on SQLite with every migration applied, D1's shape (each call yields, a batch is one transaction).
const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
async function wall(extra={}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
 const pause=()=>new Promise(r=>setTimeout(r,Math.random()*3));
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){await pause();return db.prepare(sql).get(...args)??null;},async all(){await pause();return {results:db.prepare(sql).all(...args)};},async run(){await pause();return db.prepare(sql).run(...args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){await pause();db.exec('BEGIN');try{for(const s of list)db.prepare(s.sql).run(...s.args);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
 return {db,ctx:{waitUntil(){}},env:{LOCAL_PREVIEW:'true',DISABLE_SHIELDS:'true',ASSETS:{fetch:asset},DB,...extra}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const id=()=>crypto.randomUUID();
// Local preview: the player is picked by a header.
const ask=(w,player,route,body)=>worker.fetch(new Request('http://127.0.0.1/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),w.env,w.ctx);
const get=async(w,player,route,body)=>{const r=await ask(w,player,route,body);return {status:r.status,...await r.json()};};
// A real browser: a cookie and a network address.
const visit=(w,cookie,ip,route,body)=>worker.fetch(new Request('https://wall.example/'+route,{method:body?'POST':'GET',headers:{'CF-Connecting-IP':ip,...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:'sw_session='+cookie}:{})},body:body?JSON.stringify(body):undefined}),w.env,w.ctx);
const browser=async(w,ip)=>{const r=await visit(w,null,ip,'api/state');return {ip,cookie:r.headers.get('Set-Cookie').match(/sw_session=([a-f0-9]{64})/)[1],state:await r.json()};};
const funnel=db=>Object.fromEntries(db.prepare('SELECT step,sum(count) AS n FROM funnel GROUP BY step').all().map(r=>[r.step,r.n]));
const copies=inventory=>Object.values(inventory).reduce((sum,n)=>sum+n,0),total=counts=>Object.values(counts).reduce((sum,n)=>sum+n,0);
const row=(db,player)=>db.prepare('SELECT * FROM accounts WHERE id=?').get(player);
const catalog=JSON.parse(await readFile('public/catalog.json','utf8')),cases=JSON.parse(await readFile('public/collections.json','utf8'));
const cheapest=[...cases].sort((a,b)=>a.cost-b.cost)[0],kitHp=RARITIES.common.hp;
// The free kit is different for every player, one copy of each sticker: what a state holds, and of that the stickers
// from the cases of the lowest price (the kit has three). SAD is a common of such a case known by name, wide and with
// nothing cut off its footprint: a test that needs that shape, or several copies in one hand, gives it to the player.
const held=state=>Object.keys(state.inventory).filter(id=>state.inventory[id]>0),SAD='legacy-peepo-sad';
const lowest=state=>held(state).filter(id=>cases.find(c=>c.id===catalog.find(s=>s.id===id).collectionId).cost===cheapest.cost);
// Strength is set by rarity, whatever the catalog file stores.
const rare={...catalog.find(s=>s.rarity==='rare'&&!s.caseExcluded&&!s.visualIdentity),hp:RARITIES.rare.hp};
const give=(db,player,sticker,n=1)=>{const inventory=JSON.parse(row(db,player).inventory);inventory[sticker]=(inventory[sticker]||0)+n;db.prepare('UPDATE accounts SET inventory=? WHERE id=?').run(JSON.stringify(inventory),player);};
// The clock a day (or more) ahead: the worker reads these in local preview.
const later=(w,days=1)=>{w.env.TIME_SCALE='2';w.env.TIME_ANCHOR=String(Date.now()-days*86400000);};

test('the numbers: a kill pays the same for any sticker, never past the daily cap; the charge fills in an hour',()=>{
 assert.equal(bountyFor(0),BOUNTY_PER_KILL);assert.equal(bountyFor(BOUNTY_DAILY_CAP-3),3);assert.equal(bountyFor(BOUNTY_DAILY_CAP),0);assert.equal(bountyFor(BOUNTY_DAILY_CAP+50),0);
 assert.equal(bountyToday({bounty_day:'2026-10-03',bounty_earned:40},'2026-10-04'),0);assert.equal(bountyToday({bounty_day:'2026-10-04',bounty_earned:40},'2026-10-04'),40);
 assert.equal(nextDayAt(Date.UTC(2026,9,4,23,59,59)),Date.UTC(2026,9,5));assert.equal(nextDayAt(Date.UTC(2026,9,5)),Date.UTC(2026,9,6));
 // A month of the cap buys about ten of the cheapest cases: the free income the economy is counted on.
 assert.ok(BOUNTY_DAILY_CAP*30/cheapest.cost<=11);
 const now=1e12;
 assert.deepEqual(chargeView(now,now),{ready:0,max:CHARGE_MAX,every:CHARGE_MS,nextAt:now+CHARGE_MS,from:now});
 assert.equal(chargeView(now-CHARGE_MS*2.5,now).ready,2);assert.equal(chargeView(now-CHARGE_MS*2.5,now).nextAt,now+CHARGE_MS/2);assert.equal(chargeView(now-CHARGE_MS*2.5,now).from,now-CHARGE_MS/2);
 // Full: nothing more comes, and taking them starts the count from now, not from the past.
 assert.deepEqual(chargeView(0,now),{ready:CHARGE_MAX,max:CHARGE_MAX,every:CHARGE_MS,nextAt:0,from:now});
});


test('migration 0009 and the schema mirror carry the retention columns and the collection record',{skip:!sqlite},async()=>{
 const {db}=await wall(),columns=db.prepare('PRAGMA table_info(accounts)').all().map(c=>c.name);
 for(const c of ['daily_day','bounty_day','bounty_earned','collection_seeded'])assert.ok(columns.includes(c),c);
 assert.deepEqual(db.prepare('PRAGMA table_info(collected)').all().map(c=>c.name),['account','sticker_id','first_at']);
 const schema=await readFile('db/schema.ts','utf8');
 for(const piece of ["text('daily_day')","text('bounty_day')","integer('bounty_earned')","integer('collection_seeded')","sqliteTable('collected'"])assert.ok(schema.includes(piece),piece);
 assert.equal(FUNNEL_STEPS.daily_claimed,64);assert.equal(FUNNEL_STEPS.first_bounty,128);
});

test('the daily case: the cheapest one, free, one sticker, once a UTC day, and again the next day',{skip:!sqlite},async()=>{
 const w=await wall(),me='daily-one',before=await get(w,me,'api/state');
 assert.deepEqual(before.daily,{collectionId:cheapest.id,available:true,needsSignIn:false,nextAt:0});
 const requestId=id(),drop=await get(w,me,'api/daily',{requestId});
 assert.equal(drop.status,200);assert.equal(drop.kind,'drop');assert.equal(drop.free,true);assert.equal(drop.collectionId,cheapest.id);assert.equal(drop.sticker.collectionId,cheapest.id);
 assert.equal(drop.balance,before.balance);assert.equal(copies(drop.inventory),copies(before.inventory)+1);
 assert.deepEqual(drop.daily,{collectionId:cheapest.id,available:false,needsSignIn:false,nextAt:nextDayAt(Date.now())});
 // The same request again is the same answer, not a second case.
 const replay=await get(w,me,'api/daily',{requestId});assert.equal(replay.sticker.id,drop.sticker.id);
 const second=await get(w,me,'api/daily',{requestId:id()});assert.equal(second.status,409);assert.match(second.error,/уже открыт/);
 const after=await get(w,me,'api/state');
 assert.equal(copies(after.inventory),copies(before.inventory)+1);assert.equal(after.balance,before.balance);assert.equal(after.daily.available,false);assert.equal(after.daily.nextAt,nextDayAt(Date.now()));
 assert.equal(row(w.db,me).daily_day,funnelDay(Date.now()));assert.equal(funnel(w.db).daily_claimed,1);
 // A paid opening is untouched by it.
 const paid=await get(w,me,'api/open',{requestId:id(),collectionId:cheapest.id});assert.equal(paid.balance,before.balance-cheapest.cost);assert.ok(!('free' in paid));
 // The next day it is there again; the step is counted once in a lifetime.
 later(w);const tomorrow=await get(w,me,'api/state');assert.equal(tomorrow.daily.available,true);assert.equal(tomorrow.daily.nextAt,0);
 const again=await get(w,me,'api/daily',{requestId:id()});assert.equal(again.status,200);assert.equal(copies(again.inventory),copies(before.inventory)+3);
 assert.equal((await get(w,me,'api/daily',{requestId:id()})).status,409);assert.equal(funnel(w.db).daily_claimed,1);
 // The same commit path: a request without an id is refused, and so is a GET.
 later(w,2);assert.equal((await get(w,me,'api/daily',{})).status,400);assert.equal((await ask(w,me,'api/daily')).status,404);
});

test('twenty simultaneous claims by one player give exactly one sticker',{skip:!sqlite},async()=>{
 const w=await wall(),me='daily-racer',before=await get(w,me,'api/state');
 const answers=await Promise.all(Array.from({length:20},()=>get(w,me,'api/daily',{requestId:id()})));
 assert.equal(answers.filter(a=>a.status===200).length,1,JSON.stringify(answers.map(a=>a.status)));
 for(const a of answers.filter(a=>a.status!==200)){assert.equal(a.status,409);assert.match(a.error,/уже открыт/);}
 const after=await get(w,me,'api/state');assert.equal(copies(after.inventory),copies(before.inventory)+1);
 assert.equal(w.db.prepare("SELECT count(*) AS n FROM actions WHERE owner=? AND applied=1").get(me).n,1);assert.equal(funnel(w.db).daily_claimed,1);
});

test('with sign-in on, the daily case is for linked accounts only and a guest is told so',{skip:!sqlite},async()=>{
 const w=await wall({GOOGLE_CLIENT_ID:'test-client.apps.googleusercontent.com'}),guest='daily-guest',saved='daily-saved';
 const g=await get(w,guest,'api/state');assert.deepEqual(g.daily,{collectionId:cheapest.id,available:false,needsSignIn:true,nextAt:0});
 const refused=await get(w,guest,'api/daily',{requestId:id()});assert.equal(refused.status,403);assert.match(refused.error,/Google/);
 assert.equal(copies((await get(w,guest,'api/state')).inventory),copies(g.inventory));assert.equal(row(w.db,guest).daily_day,'');
 await get(w,saved,'api/state');w.db.prepare("INSERT INTO identities (provider,subject,account,linked_at) VALUES ('google','sub-daily',?,0)").run(saved);
 const s=await get(w,saved,'api/state');assert.deepEqual(s.daily,{collectionId:cheapest.id,available:true,needsSignIn:false,nextAt:0});
 assert.equal((await get(w,saved,'api/daily',{requestId:id()})).status,200);assert.equal((await get(w,saved,'api/daily',{requestId:id()})).status,409);
});

test('without sign-in one address gets a few daily cases a day, however many guests it makes',{skip:!sqlite},async()=>{
 const w=await wall({LOCAL_PREVIEW:''}),ip='198.51.100.7',guests=[];
 for(let i=0;i<DAILY_PER_ADDRESS+4;i++)guests.push(await browser(w,ip));
 // All at once: the committing statement itself decides, so no more than the limit get through.
 const answers=await Promise.all(guests.map(b=>visit(w,b.cookie,ip,'api/daily',{requestId:id()}).then(async r=>({status:r.status,...await r.json()}))));
 assert.equal(answers.filter(a=>a.status===200).length,DAILY_PER_ADDRESS,JSON.stringify(answers.map(a=>a.status)));
 for(const a of answers.filter(a=>a.status!==200)){assert.equal(a.status,429);assert.match(a.error,/адреса/);}
 assert.equal(w.db.prepare("SELECT count(*) AS n FROM accounts WHERE daily_day<>''").get().n,DAILY_PER_ADDRESS);
 // Another address is not affected, and a new day starts the count again.
 const other=await browser(w,'198.51.100.99');assert.equal((await visit(w,other.cookie,other.ip,'api/daily',{requestId:id()})).status,200);
 w.db.prepare("UPDATE rate_limits SET minute_start=minute_start-86400000 WHERE owner LIKE 'ip-daily:%'").run();
 const late=guests.find((b,i)=>answers[i].status===429);assert.equal((await visit(w,late.cookie,ip,'api/daily',{requestId:id()})).status,200);
 assert.equal(w.db.prepare("SELECT minute_count AS n FROM rate_limits WHERE owner LIKE 'ip-daily:%' ORDER BY minute_start DESC").get().n,1);
});

test('destroying another player\'s sticker pays; one\'s own does not; a replay pays once; the daily cap holds',{skip:!sqlite},async()=>{
 const w=await wall(),victim='bounty-victim',hunter='bounty-hunter',pay=bountyFor(0);
 const [prey,next]=held(await get(w,victim,'api/state')),start=(await get(w,hunter,'api/state')).balance;
 assert.deepEqual((await get(w,hunter,'api/state')).bounty,{today:0,cap:BOUNTY_DAILY_CAP,perKill:BOUNTY_PER_KILL});give(w.db,hunter,SAD,5);
 const at=(x,y,stickerId=SAD)=>({requestId:id(),stickerId,x,y});
 // An equal sticker takes the last HP: both burn, the attacker is paid.
 assert.equal((await get(w,victim,'api/place',at(5000,5000,prey))).kind,'place');
 const hit=at(5000,5000),kill=await get(w,hunter,'api/place',hit);
 assert.equal(kill.kind,'attack');assert.equal(kill.destroyed,true);assert.equal(kill.bounty,pay);assert.equal(kill.bountyToday,pay);assert.equal(kill.bountyCap,BOUNTY_DAILY_CAP);assert.equal(kill.balance,start+pay);
 // The very same request again: the stored answer, and no second payment.
 const replay=await get(w,hunter,'api/place',hit);assert.equal(replay.bounty,pay);assert.equal(replay.balance,start+pay);
 assert.equal(row(w.db,hunter).balance,start+pay);assert.equal(row(w.db,hunter).bounty_earned,pay);assert.equal(row(w.db,hunter).bounty_day,funnelDay(Date.now()));
 // A hit that leaves HP pays nothing.
 give(w.db,victim,rare.id);assert.equal((await get(w,victim,'api/place',at(9000,9000,rare.id))).kind,'place');
 const chip=await get(w,hunter,'api/place',at(9000,9000));assert.equal(chip.kind,'attack');assert.equal(chip.destroyed,false);assert.ok(!('bounty' in chip));assert.equal(chip.balance,start+pay);
 // Conquering pays too: a full-strength sticker falls, so the blow removed all of its HP.
 give(w.db,hunter,rare.id);assert.equal((await get(w,victim,'api/place',at(13000,13000,next))).kind,'place');
 const won=await get(w,hunter,'api/place',at(13000,13000,rare.id));assert.equal(won.kind,'conquer');assert.equal(won.bounty,pay);assert.equal(won.balance,start+2*pay);
 // One's own sticker: destroyed just the same, nothing earned.
 assert.equal((await get(w,hunter,'api/place',at(17000,17000))).kind,'place');
 const own=await get(w,hunter,'api/place',at(17000,17000));assert.equal(own.destroyed,true);assert.ok(!('bounty' in own));assert.equal(own.balance,start+2*pay);
 assert.equal(row(w.db,hunter).bounty_earned,2*pay);assert.equal((await get(w,hunter,'api/state')).bounty.today,2*pay);
 // The cap: the last coins under it are paid, then nothing until the next day.
 w.db.prepare('UPDATE accounts SET bounty_earned=?,inventory=? WHERE id=?').run(BOUNTY_DAILY_CAP-1,JSON.stringify({[rare.id]:9}),hunter);
 w.db.prepare('UPDATE accounts SET inventory=? WHERE id=?').run(JSON.stringify({[rare.id]:9}),victim);
 const full=bountyFor(0);assert.ok(full>1);
 const duel=async(x)=>{assert.equal((await get(w,victim,'api/place',at(x,25000,rare.id))).kind,'place');return get(w,hunter,'api/place',at(x,25000,rare.id));};
 const balance=row(w.db,hunter).balance,last=await duel(3000);assert.equal(last.bounty,1);assert.equal(last.bountyToday,BOUNTY_DAILY_CAP);assert.equal(last.balance,balance+1);
 const over=await duel(6000);assert.equal(over.destroyed,true);assert.equal(over.bounty,0);assert.equal(over.bountyToday,BOUNTY_DAILY_CAP);assert.equal(over.balance,balance+1);
 assert.equal(row(w.db,hunter).bounty_earned,BOUNTY_DAILY_CAP);
 later(w);const fresh=await duel(9000);assert.equal(fresh.bounty,full);assert.equal(fresh.bountyToday,full);assert.equal(row(w.db,hunter).bounty_earned,full);
 // Each step once per player.
 assert.equal(funnel(w.db).first_bounty,1);assert.equal(row(w.db,hunter).funnel&FUNNEL_STEPS.first_bounty,FUNNEL_STEPS.first_bounty);assert.equal(row(w.db,victim).funnel&FUNNEL_STEPS.first_bounty,0);
});

test('any destroyed sticker pays the same, and the day\'s scores count what was destroyed and placed',{skip:!sqlite},async()=>{
 const w=await wall(),mule='remnant-mule',hunter='remnant-hunter',at=(x,y,stickerId)=>({requestId:id(),stickerId,x,y});
 await get(w,mule,'api/state');const fresh=await get(w,hunter,'api/state'),start=fresh.balance,[one,two]=held(fresh);give(w.db,mule,rare.id,3);give(w.db,hunter,rare.id,2);
 // A rare worn down to one HP and a full-strength rare pay alike.
 const worn=await get(w,mule,'api/place',at(5000,5000,rare.id));w.db.prepare('UPDATE placements SET hp=1 WHERE id=?').run(worn.placement.id);
 const kill=await get(w,hunter,'api/place',at(5000,5000,one));assert.equal(kill.kind,'conquer');assert.equal(kill.bounty,BOUNTY_PER_KILL);
 assert.equal((await get(w,mule,'api/place',at(13000,13000,rare.id))).kind,'place');
 const full=await get(w,hunter,'api/place',at(13000,13000,rare.id));assert.equal(full.destroyed,true);assert.equal(full.bounty,BOUNTY_PER_KILL);
 assert.equal(row(w.db,hunter).balance,start+BOUNTY_PER_KILL*2);
 // The hunter destroyed two and has one sticker standing; the mule placed two and destroyed none.
 const h=row(w.db,hunter),m=row(w.db,mule);assert.deepEqual([h.kills_today,h.placed_today,m.kills_today,m.placed_today],[2,1,0,2]);
 const top=await get(w,mule,'api/leaders',{});assert.equal(top.today.killers.length,1);assert.equal(top.today.killers[0].n,2);assert.deepEqual(top.today.pasters.map(p=>p.n),[2,1]);
 // A new day starts the scores again.
 later(w);await get(w,hunter,'api/place',at(20000,20000,two));assert.deepEqual([row(w.db,hunter).kills_today,row(w.db,hunter).placed_today],[0,1]);
});

test('the charge: a free common every ten minutes, six at most, taken all at once',{skip:!sqlite},async()=>{
 const w=await wall(),me='charge-one',before=await get(w,me,'api/state');
 // A new account starts full.
 assert.equal(before.charge.ready,CHARGE_MAX);assert.equal(before.charge.nextAt,0);
 const requestId=id(),got=await get(w,me,'api/charge',{requestId});
 assert.equal(got.kind,'charge');assert.equal(got.stickers.length,CHARGE_MAX);const lowest=new Set(cases.filter(c=>c.cost===cheapest.cost).map(c=>c.id));assert.ok(lowest.size>1);assert.ok(got.stickers.every(s=>s.rarity==='common'&&lowest.has(s.collectionId)));
 // Any case of the lowest price can give it, not only the first: forty-eight more draws never all come from one case.
 const seen=new Set(got.stickers.map(s=>s.collectionId));for(let i=0;i<8;i++)for(const s of (await get(w,'charge-more-'+i,'api/charge',{requestId:id()})).stickers){assert.ok(s.rarity==='common'&&lowest.has(s.collectionId));seen.add(s.collectionId);}
 assert.ok(seen.size>1);
 assert.equal(copies(got.inventory),copies(before.inventory)+CHARGE_MAX);assert.equal(got.balance,before.balance);assert.equal(got.charge.ready,0);
 // The same request again is the same answer; a new one has nothing to take yet.
 assert.deepEqual((await get(w,me,'api/charge',{requestId})).stickers.map(s=>s.id),got.stickers.map(s=>s.id));
 assert.equal((await get(w,me,'api/charge',{requestId:id()})).status,409);assert.equal(copies((await get(w,me,'api/state')).inventory),copies(before.inventory)+CHARGE_MAX);
 // Twenty-five minutes later: two, and the five minutes towards the third are kept.
 w.db.prepare('UPDATE accounts SET charge_at=charge_at-? WHERE id=?').run(CHARGE_MS*2.5,me);
 const state=await get(w,me,'api/state');assert.equal(state.charge.ready,2);
 const two=await get(w,me,'api/charge',{requestId:id()});assert.equal(two.stickers.length,2);assert.ok(two.charge.nextAt-two.serverNow<=CHARGE_MS/2+50&&two.charge.nextAt-two.serverNow>CHARGE_MS/2-5000);
});

test('a database still waiting for the newest migrations keeps the wall and the state answering',{skip:!sqlite},async()=>{
 // Migrations 0000-0007 only: the worker was published before the database was migrated.
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')&&f<'0008').sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return db.prepare(sql).run(...args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){db.exec('BEGIN');try{for(const s of list)db.prepare(s.sql).run(...s.args);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
 const w={db,ctx:{waitUntil(){}},env:{LOCAL_PREVIEW:'true',DISABLE_SHIELDS:'true',ASSETS:{fetch:asset},DB}},me='before-migration',log=console.error;
 db.prepare("INSERT INTO accounts (id,balance,inventory,nick,created_day) VALUES (?,700,?,'Старик_2000','2026-01-01')").run(me,JSON.stringify({[SAD]:2}));db.prepare('INSERT INTO world (id,revision) VALUES (1,0)').run();
 console.error=()=>{};
 try{
  const state=await get(w,me,'api/state');assert.equal(state.status,200);assert.equal(state.balance,700);assert.equal(state.inventory[SAD],2);assert.deepEqual(state.collected,{});
  assert.equal((await get(w,me,'api/wall?x=5000&y=5000')).status,200);
  // Playing goes on: a sticker is placed and seen on the wall.
  const put=await get(w,me,'api/place',{requestId:id(),stickerId:SAD,x:5000,y:5000});assert.equal(put.status,200);assert.equal(put.kind,'place');
  assert.equal((await get(w,me,'api/wall?x=5000&y=5000')).placements.length,1);
  // Once the migrations arrive the account is seeded on its next read, as if nothing had happened.
  for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')&&f>='0008').sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
  const after=await get(w,me,'api/state');assert.equal(after.status,200);assert.equal(total(after.collected),1);assert.equal(row(db,me).collection_seeded,1);
 }finally{console.error=log;}
 // Publishing is one command that migrates first; the bare deploy is not what the README tells anyone to run.
 const pkg=JSON.parse(await readFile('package.json','utf8')),readme=await readFile('README.md','utf8');
 assert.match(pkg.scripts.deploy,/(^|&& )wrangler d1 migrations apply sticker-wall --remote && node scripts\/deploy-worker\.mjs( |$)/);assert.match(readme,/Публикация: `npm run deploy`/);assert.ok(!/Публикация: `npx wrangler deploy`/.test(readme));
});

test('eight copies of one killing request pay once',{skip:!sqlite},async()=>{
 const w=await wall(),victim='twin-victim',hunter='twin-hunter';
 const [theirs]=held(await get(w,victim,'api/state')),fresh=await get(w,hunter,'api/state'),start=fresh.balance,[mine]=held(fresh);
 assert.equal((await get(w,victim,'api/place',{requestId:id(),stickerId:theirs,x:7000,y:7000})).kind,'place');
 const requestId=id(),twins=await Promise.all(Array.from({length:8},()=>get(w,hunter,'api/place',{requestId,stickerId:mine,x:7000,y:7000})));
 for(const t of twins){assert.equal(t.kind,'attack',JSON.stringify(t));assert.equal(t.bounty,bountyFor(0));}
 assert.equal(row(w.db,hunter).balance,start+bountyFor(0));assert.equal(row(w.db,hunter).bounty_earned,bountyFor(0));
});

test('collection progress: counted once per sticker ever obtained, kept after the last copy is used',{skip:!sqlite},async()=>{
 const w=await wall(),me='collector',first=await get(w,me,'api/state');
 // The free kit is recorded with the account.
 const kit=held(first),expected={};for(const s of kit){const c=catalog.find(x=>x.id===s).collectionId;expected[c]=(expected[c]||0)+1;}
 assert.deepEqual(first.collected,expected);assert.equal(w.db.prepare('SELECT count(*) AS n FROM collected WHERE account=?').get(me).n,kit.length);assert.equal(row(w.db,me).collection_seeded,1);
 // A new sticker moves the count, a duplicate does not: the server says which it was.
 let counts=first.collected,seen=0;
 for(let i=0;i<12;i++){
  const drop=await get(w,me,'api/open',{requestId:id(),collectionId:cheapest.id}),next=(await get(w,me,'api/state')).collected;
  if(drop.fresh){seen++;assert.ok(next[cheapest.id]>(counts[cheapest.id]||0),'a new sticker counts');}else{assert.deepEqual(next,counts,'a duplicate does not');}
  counts=next;
 }
 assert.ok(seen>0);
 const total1=total((await get(w,me,'api/state')).collected);assert.equal(w.db.prepare('SELECT count(*) AS n FROM collected WHERE account=?').get(me).n>=kit.length+seen,true);
 // Using every copy keeps the record (the kit gave one; the cases above may have added to it).
 const [gone]=kit,had=(await get(w,me,'api/state')).inventory[gone];assert.ok(had>=1);
 for(let i=0;i<had;i++)assert.equal((await get(w,me,'api/place',{requestId:id(),stickerId:gone,x:4000+i*2000,y:4000})).kind,'place');
 const used=await get(w,me,'api/state');assert.ok(!(gone in used.inventory));assert.equal(total(used.collected),total1);
 // The daily case records its sticker as well.
 const daily=await get(w,me,'api/daily',{requestId:id()}),after=await get(w,me,'api/state');
 assert.equal(total(after.collected)>total1,daily.fresh);assert.ok(w.db.prepare('SELECT 1 AS yes FROM collected WHERE account=? AND sticker_id=?').get(me,daily.sticker.visualIdentity||daily.sticker.id));
});

test('a duplicate drop is not counted again',{skip:!sqlite},async()=>{
 const w=await wall(),me='duplicate-collector';await get(w,me,'api/state');
 // Every sticker of the cheapest case is already recorded: whatever drops is a duplicate.
 const pool=catalog.filter(s=>s.collectionId===cheapest.id&&!s.caseExcluded);
 for(const s of pool)w.db.prepare('INSERT OR IGNORE INTO collected (account,sticker_id,first_at) VALUES (?,?,0)').run(me,s.visualIdentity&&catalog.some(x=>x.id===s.visualIdentity)?s.visualIdentity:s.id);
 const before=await get(w,me,'api/state'),rows=w.db.prepare('SELECT count(*) AS n FROM collected WHERE account=?').get(me).n;
 assert.equal(before.collected[cheapest.id],pool.length);
 const drop=await get(w,me,'api/open',{requestId:id(),collectionId:cheapest.id});assert.equal(drop.fresh,false);
 assert.deepEqual((await get(w,me,'api/state')).collected,before.collected);assert.equal(w.db.prepare('SELECT count(*) AS n FROM collected WHERE account=?').get(me).n,rows);
});

test('an account older than the collection record gets its starting count the first time it is read',{skip:!sqlite},async()=>{
 const w=await wall(),me='old-timer',[a,b,c]=catalog.filter(s=>s.collectionId===cheapest.id&&!s.caseExcluded&&!s.visualIdentity),other=catalog.find(s=>s.collectionId!==cheapest.id&&!s.caseExcluded&&!s.visualIdentity);
 // As the migration leaves it: two stickers in hand, one used up (its entry stays at zero), one more only on the wall.
 w.db.prepare("INSERT INTO accounts (id,balance,inventory,nick,created_day) VALUES (?,500,?,'Старик_1000','2026-01-01')").run(me,JSON.stringify({[a.id]:2,[other.id]:1,[b.id]:0,'gone-from-catalog':4}));
 w.db.prepare('INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) VALUES (?,?,?,100,100,92,0,10,10,0,1,1)').run('old-p1',c.id,me);
 w.db.prepare('INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) VALUES (?,?,?,900,900,92,0,10,10,0,1,2)').run('old-p2',c.id,me);
 assert.equal(row(w.db,me).collection_seeded,0);
 const state=await get(w,me,'api/state');
 assert.deepEqual(state.collected,{[cheapest.id]:3,[other.collectionId]:1});assert.equal(row(w.db,me).collection_seeded,1);
 assert.deepEqual(w.db.prepare('SELECT sticker_id FROM collected WHERE account=? ORDER BY sticker_id').all(me).map(r=>r.sticker_id),[a.id,b.id,c.id,other.id].sort());
 // Read again, and act: nothing is added twice, and the balance was not touched.
 assert.deepEqual((await get(w,me,'api/state')).collected,state.collected);assert.equal(state.balance,500);
 // An action is the first read just as well.
 const late='old-actor';w.db.prepare("INSERT INTO accounts (id,balance,inventory,nick,created_day) VALUES (?,5000,?,'Старик_1001','2026-01-01')").run(late,JSON.stringify({[a.id]:1}));
 const drop=await get(w,late,'api/open',{requestId:id(),collectionId:cheapest.id});assert.equal(drop.status,200);
 assert.equal((await get(w,late,'api/state')).collected[cheapest.id],drop.fresh?2:1);assert.equal(row(w.db,late).collection_seeded,1);
});

test('the guarantee: past its first legendaries a price gives one on the 150th case without, a mythic on the 1000th without; counted per price',{skip:!sqlite},async()=>{
 const {GUARANTEE,DAILY_WEIGHTS,weightedPick}=await import('../public/rules.js');
 const w=await wall(),me='guarantee-one',dearer=cases.find(c=>c.cost>cheapest.cost);await get(w,me,'api/state');
 const set=runs=>w.db.prepare('UPDATE accounts SET balance=100000,pity=? WHERE id=?').run(JSON.stringify(runs),me);
 const open=c=>get(w,me,'api/open',{requestId:id(),collectionId:c.id});
 // The first legendaries of a price come sooner (tests/luck.test.mjs has the ladder); this account has had three of
 // the cheapest price and is on the long run. One short of both: the rarer one comes first, and only its own count
 // starts again.
 set({[cheapest.cost]:[GUARANTEE.legendary-1,GUARANTEE.mythic-1,3],paid:500});
 const first=await open(cheapest);assert.equal(first.sticker.rarity,'mythic');assert.equal(first.guaranteed,true);
 assert.deepEqual(JSON.parse(row(w.db,me).pity)[cheapest.cost],[GUARANTEE.legendary,0,3]);
 const second=await open(cheapest);assert.equal(second.sticker.rarity,'legendary');assert.deepEqual(second.guarantee,{cost:cheapest.cost,opened:0,needed:GUARANTEE.legendary});
 assert.deepEqual(JSON.parse(row(w.db,me).pity)[cheapest.cost],[0,1,4]);
 // Another price has its own count; the free daily case moves none.
 const other=await open(dearer);assert.equal(other.guaranteed,false);assert.equal(JSON.parse(row(w.db,me).pity)[dearer.cost].length,3);assert.equal(JSON.parse(row(w.db,me).pity).paid,503);
 const before=row(w.db,me).pity;assert.equal((await get(w,me,'api/daily',{requestId:id()})).status,200);assert.equal(row(w.db,me).pity,before);
 // The daily case draws the two top rarities eight times more rarely.
 assert.equal(DAILY_WEIGHTS.legendary*8,1.8);assert.equal(DAILY_WEIGHTS.mythic*8,.2);assert.equal(Object.values(DAILY_WEIGHTS).reduce((a,b)=>a+b),100);
 const pool=['common','rare','epic','legendary','mythic'].map(rarity=>({rarity}));
 assert.equal(weightedPick(pool,()=>.9985).rarity,'mythic');assert.equal(weightedPick(pool,()=>.9985,DAILY_WEIGHTS).rarity,'legendary');
});

test('extending a shield: only one\'s own, only while it is on, each time twice the price',{skip:!sqlite},async()=>{
 const {extendPrice,shieldHoursFor}=await import('../public/rules.js');
 const w=await wall({DISABLE_SHIELDS:''}),me='extend-one',other='extend-two',[cheap]=lowest(await get(w,me,'api/state'));await get(w,other,'api/state');
 const placed=(await get(w,me,'api/place',{requestId:id(),stickerId:cheap,x:5000,y:5000})).placement,first=extendPrice('common',cheapest.cost,0),second=extendPrice('common',cheapest.cost,1);assert.ok(second>=first*2-1&&second<=first*2+1);
 assert.equal(first,Math.round(cheapest.cost/.7*.1));assert.equal(extendPrice('common',cheapest.cost,3),Math.round(cheapest.cost/.7*.1*8));
 assert.equal((await get(w,other,'api/extend',{requestId:id(),placementId:placed.id})).status,403);
 const before=row(w.db,me).balance,once=await get(w,me,'api/extend',{requestId:id(),placementId:placed.id});
 assert.equal(once.kind,'extend');assert.equal(once.price,first);assert.equal(once.balance,before-first);assert.equal(once.nextPrice,second);
 assert.equal(once.shieldUntil,placed.shieldUntil+shieldHoursFor('common',cheapest.cost,cheapest.cost)*3600000);
 const twice=await get(w,me,'api/extend',{requestId:id(),placementId:placed.id});assert.equal(twice.price,second);assert.equal(row(w.db,me).balance,before-first-second);
 assert.equal(w.db.prepare('SELECT extensions FROM placements WHERE id=?').get(placed.id).extensions,2);
 // Not enough coins, and a shield that has run out: nothing is charged.
 w.db.prepare('UPDATE accounts SET balance=1 WHERE id=?').run(me);assert.match((await get(w,me,'api/extend',{requestId:id(),placementId:placed.id})).error,/не хватает/);
 w.db.prepare('UPDATE accounts SET balance=9999 WHERE id=?').run(me);w.db.prepare('UPDATE placements SET shield_until=1 WHERE id=?').run(placed.id);
 assert.equal((await get(w,me,'api/extend',{requestId:id(),placementId:placed.id})).status,409);assert.equal(row(w.db,me).balance,9999);
});

test('the club: coins bought open it at 100 $, its quarter is closed to everyone else, the starter pack is sold once',{skip:!sqlite},async()=>{
 const {CLUB_COINS,CLUB_ZONE,STARTER_COINS}=await import('../public/rules.js');
 const w=await wall({SIM_GRANT:'true'}),me='club-one',guest='club-guest';const start=(await get(w,me,'api/state')).balance,[theirs]=held(await get(w,guest,'api/state'));
 // The strip below needs a sticker known to reach more than 20 px to its right.
 give(w.db,me,SAD,3);
 const spot={x:(CLUB_ZONE.x0+CLUB_ZONE.x1)/2,y:(CLUB_ZONE.y0+CLUB_ZONE.y1)/2};
 // The starter pack: its coins and a legendary, once.
 const pack=await get(w,me,'api/sim-grant',{starter:true});assert.equal(pack.balance,start+STARTER_COINS);assert.equal(pack.sticker.rarity,'legendary');assert.equal(pack.inventory[pack.sticker.id],1);assert.equal(pack.club,false);
 assert.equal((await get(w,me,'api/sim-grant',{starter:true})).status,409);
 let state=await get(w,me,'api/state');assert.equal(state.starterTaken,true);assert.equal(state.club,false);assert.equal(state.purchased,STARTER_COINS);
 // Outside the club the quarter is closed and nothing is spent; a strip of a sticker reaching in counts too.
 const refused=await get(w,me,'api/place',{requestId:id(),stickerId:SAD,...spot});assert.equal(refused.status,403);assert.match(refused.error,/клуба/);
 assert.equal((await get(w,me,'api/place',{requestId:id(),stickerId:SAD,x:CLUB_ZONE.x0-20,y:spot.y})).status,403);
 assert.equal((await get(w,me,'api/state')).inventory[SAD],3);
 // The rest of the 100 $ opens it: the member pastes there, the mark shows on the wall and in the list of the longest-standing.
 const paid=await get(w,me,'api/sim-grant',{coins:CLUB_COINS-STARTER_COINS});assert.equal(paid.club,true);
 state=await get(w,me,'api/state');assert.equal(state.club,true);
 assert.equal((await get(w,me,'api/place',{requestId:id(),stickerId:SAD,...spot})).kind,'place');
 assert.equal((await get(w,guest,'api/place',{requestId:id(),stickerId:theirs,x:spot.x+300,y:spot.y})).status,403);
 assert.equal((await get(w,guest,'api/place',{requestId:id(),stickerId:theirs,x:3000,y:3000})).kind,'place');
 const seen=await get(w,guest,`api/wall?x=${spot.x}&y=${spot.y}`);assert.equal(seen.placements[0].ownerClub,true);
 const top=await get(w,guest,'api/leaders',{});assert.equal(top.leaders.length,2);assert.equal(top.leaders[0].club,true);assert.equal(top.leaders[1].club,false);assert.ok(top.leaders[0].hours>=top.leaders[1].hours);
 // Without the switch the route does not exist, and it never exists outside local preview.
 const closed=await wall();await get(closed,me,'api/state');assert.equal((await get(closed,me,'api/sim-grant',{coins:5})).status,404);
});

test('the border of the club quarter: a sticker reaching over it is refused, one just outside is placed; a turned one is refused as turned, a member\'s too',{skip:!sqlite},async()=>{
 const {CLUB_COINS,CLUB_ZONE:Z,corners,footprintSize}=await import('../public/rules.js');
 const w=await wall({SIM_GRANT:'true'}),guest='border-guest',member='border-member';await get(w,guest,'api/state');await get(w,member,'api/state');
 const mythic=catalog.find(s=>s.rarity==='mythic'&&!s.caseExcluded),common=catalog.find(s=>s.id==='7tv:01GAFPT5TR00093AHD0CWB4A5B'),sad=catalog.find(s=>s.id===SAD);
 assert.equal(mythic.id,'7tv:01EZPG1FN80001SNAW00ADK2DY');assert.ok(!mythic.visualIdentity&&!common.visualIdentity&&!common.caseExcluded);
 for(const player of [guest,member]){give(w.db,player,SAD,200);give(w.db,player,mythic.id,20);give(w.db,player,common.id,20);}
 // rotation: what a page from before 10 October 2026 sent with a turned sticker. Nothing sends it any more.
 const put=(player,sticker,x,y,rotation)=>get(w,player,'api/place',{requestId:id(),stickerId:sticker.id,x,y,...(rotation===undefined?{}:{rotation})});
 const held=player=>copies((JSON.parse(row(w.db,player).inventory)));
 // The places the review found while stickers could be turned: over a corner of the quarter, every corner of the
 // sticker outside, a third of it inside (mechanics.test.mjs holds the rule itself to them, and to every turn).
 // Stickers are not turned any more: a paste that asks for such a turn is refused as every turned paste is, before the
 // quarter is looked at; the same sticker straight at the same place is in the quarter, and is refused as that.
 const astride=[[sad,14510,11010,135],[common,14510,11010,-45],[mythic,14530,11030,135]],before=held(guest);
 for(const [s,x,y,rotation] of astride){
  const p={x,y,size:s.size,...footprintSize(s,s.size),rotation};assert.ok(corners(p).every(([cx,cy])=>!(cx>Z.x0&&cx<Z.x1&&cy>Z.y0&&cy<Z.y1)),'no corner inside');
  const turned=await put(guest,s,x,y,rotation);assert.equal(turned.status,400,`${s.id} ${x} ${y} ${rotation}`);assert.match(turned.error,/больше не поворачиваются/);
  const refused=await put(guest,s,x,y);assert.equal(refused.status,403,`${s.id} ${x} ${y}`);assert.match(refused.error,/квартал клуба/);
 }
 assert.equal(held(guest),before);assert.equal(w.db.prepare('SELECT count(*) AS n FROM placements').get().n,0);assert.equal(w.db.prepare('SELECT count(*) AS n FROM actions').get().n,0);
 // Just outside each side, at several places along it: placed. The same sticker two pixels further, over the border:
 // refused. (The wall is cleared after each, so the stickers do not meet each other, and so is the count of actions per second.)
 for(const s of [sad,common,mythic])for(const along of [60,700,1500,2940]){
  const c=corners({x:0,y:0,size:s.size,...footprintSize(s,s.size),rotation:0}),xs=c.map(q=>q[0]),ys=c.map(q=>q[1]);
  for(const [x,y,dx,dy] of [[Z.x0-Math.max(...xs)-1,Z.y0+along,2,0],[Z.x1-Math.min(...xs)+1,Z.y0+along,-2,0],[Z.x0+along,Z.y0-Math.max(...ys)-1,0,2],[Z.x0+along,Z.y1-Math.min(...ys)+1,0,-2]]){
   const placed=await put(guest,s,x,y);assert.equal(placed.status,200,`${s.id} ${x} ${y}: ${placed.error}`);assert.equal(placed.kind,'place');assert.equal(placed.placement.rotation,0);
   const over=await put(guest,s,x+dx,y+dy);assert.equal(over.status,403,`${s.id} ${x+dx} ${y+dy} over the border`);
   w.db.exec('DELETE FROM placements;DELETE FROM rate_limits');
  }
 }
 // A member pastes where the guest could not, straight; turned, a member is refused like anyone. And anyone still
 // pastes far from the quarter.
 assert.equal((await get(w,member,'api/sim-grant',{coins:CLUB_COINS})).club,true);
 for(const [s,x,y,rotation] of astride.slice(0,2)){
  const turned=await put(member,s,x,y,rotation);assert.equal(turned.status,400);assert.match(turned.error,/больше не поворачиваются/);
  const placed=await put(member,s,x,y);assert.equal(placed.status,200,placed.error);
 }
 assert.equal((await put(guest,sad,3000,3000)).kind,'place');
});
