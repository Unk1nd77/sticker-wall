import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {FUNNEL_STEPS,funnelDay,funnelBump,funnelMark,funnelDue,counted,funnelReport,funnelSince,sameKey} from '../worker/funnel.js';
import {funnelTable} from '../scripts/funnel.mjs';

// A D1 look-alike over node:sqlite with every migration applied: batch is one transaction, as in D1.
async function database(){
 const {DatabaseSync}=await import('node:sqlite'),sql=new DatabaseSync(':memory:');
 for(const f of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())sql.exec(await readFile('drizzle/'+f,'utf8'));
 const prepare=(text,binds=[])=>({bind:(...b)=>prepare(text,b),run:async()=>sql.prepare(text).run(...binds),all:async()=>({results:sql.prepare(text).all(...binds).map(r=>({...r}))}),first:async()=>sql.prepare(text).get(...binds)||null,text,binds});
 const db={prepare,sql,batch:async list=>{sql.exec('BEGIN');try{for(const s of list)sql.prepare(s.text).run(...s.binds);sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}}};
 db.add=id=>sql.prepare("INSERT INTO accounts (id,balance,inventory,nick,created_day) VALUES (?,0,'{}','n','2026-10-01')").run(id);
 db.counts=()=>Object.fromEntries(sql.prepare('SELECT day,step,count FROM funnel ORDER BY day,step').all().map(r=>[r.day+' '+r.step,r.count]));
 return db;
}

test('the day is the UTC calendar day of the given clock',()=>{
 assert.equal(funnelDay(Date.UTC(2026,9,4,23,59,59)),'2026-10-04');
 assert.equal(funnelDay(Date.UTC(2026,9,5,0,0,0)),'2026-10-05');
 assert.equal(funnelSince(Date.UTC(2026,9,30,12)),'2026-10-01');
});

test('step bits are distinct powers of two and the future steps are reserved',()=>{
 const bits=Object.values(FUNNEL_STEPS).filter(Boolean);
 assert.equal(new Set(bits).size,bits.length);for(const b of bits)assert.equal(b&(b-1),0);
 assert.deepEqual(Object.keys(FUNNEL_STEPS),['visited','verified','first_sticker','nick_changed','returned_next_day','account_linked','purchased','daily_claimed','first_bounty']);
});

test('a step is counted once per player, however often it is repeated',async()=>{
 const db=await database();db.add('p1');db.add('p2');
 for(let i=0;i<3;i++)await db.batch(funnelMark(db,'p1','first_sticker','2026-10-01'));
 await db.batch(funnelMark(db,'p2','first_sticker','2026-10-01'));
 await db.batch(funnelMark(db,'p2','first_sticker','2026-10-02'));
 await db.batch(funnelMark(db,'p1','nick_changed','2026-10-02'));
 await db.batch(funnelMark(db,'nobody','nick_changed','2026-10-02'));
 assert.deepEqual(db.counts(),{'2026-10-01 first_sticker':2,'2026-10-02 nick_changed':1});
 assert.equal(db.sql.prepare("SELECT funnel FROM accounts WHERE id='p1'").get().funnel,FUNNEL_STEPS.first_sticker|FUNNEL_STEPS.nick_changed);
 assert.throws(()=>funnelMark(db,'p1','visited','2026-10-01'));assert.throws(()=>funnelMark(db,'p1','nope','2026-10-01'));
});

test('a guard that does not hold counts nothing and leaves the step open',async()=>{
 const db=await database();db.add('p1');
 await db.batch(funnelMark(db,'p1','first_sticker','2026-10-01','EXISTS (SELECT 1 FROM actions WHERE id=? AND applied=0)',['p1:x']));
 assert.deepEqual(db.counts(),{});
 db.sql.prepare("INSERT INTO actions (id,owner,result,applied,created_at) VALUES ('p1:x','p1','{}',0,0)").run();
 await db.batch(funnelMark(db,'p1','first_sticker','2026-10-01','EXISTS (SELECT 1 FROM actions WHERE id=? AND applied=0)',['p1:x']));
 assert.deepEqual(db.counts(),{'2026-10-01 first_sticker':1});
});

test('which steps are due: not counted yet, and a return only on a later day than creation',()=>{
 const a={funnel:FUNNEL_STEPS.verified,created_day:'2026-10-01'};
 assert.deepEqual(funnelDue(a,'2026-10-01','first_sticker','returned_next_day'),['first_sticker']);
 assert.deepEqual(funnelDue(a,'2026-10-02',undefined,false,'verified','returned_next_day'),['returned_next_day']);
 assert.deepEqual(funnelDue({funnel:15,created_day:'2026-10-01'},'2026-10-09','first_sticker','nick_changed','returned_next_day'),[]);
 assert.deepEqual(funnelDue({funnel:0,created_day:''},'2026-10-09','returned_next_day'),[]);
});

test('a broken counter never breaks the action it rides with',async()=>{
 const db=await database();db.add('p1');db.sql.exec('DROP TABLE funnel');
 await counted(db,[db.prepare("UPDATE accounts SET nick='new' WHERE id=?").bind('p1')],funnelMark(db,'p1','nick_changed','2026-10-01'),[db.prepare("UPDATE accounts SET balance=7 WHERE id=?").bind('p1')]);
 assert.deepEqual({...db.sql.prepare("SELECT nick,balance,funnel FROM accounts WHERE id='p1'").get()},{nick:'new',balance:7,funnel:0});
 await assert.rejects(counted(db,[db.prepare('UPDATE nowhere SET x=1')],[]));
});

test('the report covers the last 30 days and the migration marks older accounts as already counted',async()=>{
 const db=await database(),now=Date.UTC(2026,9,30,12);
 await db.batch([funnelBump(db,'2026-09-30','visited'),funnelBump(db,'2026-10-01','visited'),funnelBump(db,'2026-10-30','visited'),funnelBump(db,'2026-10-30','visited')]);
 const report=await funnelReport(db,now);
 assert.deepEqual(report.rows,[{day:'2026-10-01',step:'visited',count:1},{day:'2026-10-30',step:'visited',count:2}]);
 assert.equal(report.since,'2026-10-01');assert.equal(report.today,'2026-10-30');
 const migration=await readFile('drizzle/0007_funnel.sql','utf8');
 assert.match(migration,/CREATE TABLE funnel \(day text NOT NULL, step text NOT NULL, count integer NOT NULL DEFAULT 0, PRIMARY KEY \(day, step\)\)/);
 assert.match(migration,/UPDATE accounts SET funnel=15;/);
 assert.deepEqual(db.sql.prepare('PRAGMA table_info(funnel)').all().map(c=>c.name),['day','step','count']);
});

test('the admin key must match exactly and an unset key matches nothing',()=>{
 assert.ok(sameKey('secret','secret'));
 for(const [g,e] of [['secre','secret'],['secret1','secret'],['Secret','secret'],['','secret'],[null,'secret'],['',''],[null,undefined],['undefined',undefined]])assert.equal(sameKey(g,e),false,JSON.stringify([g,e]));
});

test('the worker counts in the action batch and hides the funnel route behind the key',async()=>{
 const worker=await readFile('worker/index.js','utf8');
 assert.match(worker,/pathname==='\/api\/funnel'&&request\.method==='GET'&&env\.DB&&sameKey\(request\.headers\.get\('x-admin-key'\),env\.ADMIN_KEY\)/);
 assert.match(worker,/await counted\(db,batch,counters,\[db\.prepare\('UPDATE actions SET applied=1/);
 assert.match(worker,/funnelMark\(db,owner,s,day,guard,\[key\]\)/);
 assert.match(worker,/steps=\['first_sticker',bounty>0&&'first_bounty'\]/);assert.equal(worker.match(/funnel:steps/g).length,2);assert.match(worker,/funnel:'daily_claimed'/);
 assert.ok(!/funnel|created_day/.test(worker.match(/function accountView[^\n]*/)[0]));
 assert.match(await readFile('db/schema.ts','utf8'),/sqliteTable\('funnel',\{day:text\('day'\)\.notNull\(\),step:text\('step'\)\.notNull\(\),count:integer\('count'\)/);
});

test('the script prints days, totals and the share of visitors per step',()=>{
 const out=funnelTable({steps:Object.keys(FUNNEL_STEPS),rows:[{day:'2026-10-02',step:'visited',count:1},{day:'2026-10-01',step:'visited',count:3},{day:'2026-10-01',step:'verified',count:2}]}).split('\n');
 assert.match(out[0],/^day\s+visited\s+verified\s+first_sticker\s+nick_changed\s+returned_next_day\s+daily_claimed\s+first_bounty$/);
 assert.match(out[2],/^2026-10-01\s+3\s+2\s+0\s+0\s+0\s+0\s+0$/);assert.match(out[3],/^2026-10-02\s+1\s+0/);
 assert.match(out.at(-2),/^total\s+4\s+2\s+0/);assert.match(out.at(-1),/^of visited\s+100\.0%\s+50\.0%\s+0\.0%/);
});
