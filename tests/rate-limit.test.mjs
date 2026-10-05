import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {RATE_BURST,RATE_BURST_MS,RATE_MINUTE,RATE_MINUTE_MS,rateLimit,rateMessage} from '../worker/rate-limit.js';

// The real migration in an in-memory SQLite, behind the two D1 calls the limiter uses.
async function database(){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec(await readFile('drizzle/0005_rate_limits.sql','utf8'));
 return {sqlite,prepare:sql=>({bind:(...values)=>({first:async()=>sqlite.prepare(sql).get(...values)??null})})};
}
const T=1_800_000_000_000;

test('the limits leave room for a fast hand and for the load test, and the minute limit is the tighter one over time',()=>{
 assert.ok(RATE_BURST/(RATE_BURST_MS/1000)>=8,'eight clicks a second must pass');
 assert.ok(RATE_BURST>=12,'scripts/load-test.mjs sends 12 at once from one player');
 assert.ok(RATE_MINUTE>=60&&RATE_MINUTE/(RATE_MINUTE_MS/1000)<RATE_BURST/(RATE_BURST_MS/1000));
});
test('a burst is cut at the limit, says how long to wait, and opens again when the window ends',async()=>{
 const db=await database();
 for(let i=0;i<RATE_BURST;i++)assert.equal(await rateLimit(db,'a',T+i),0,`action ${i+1}`);
 assert.equal(await rateLimit(db,'a',T+500),RATE_BURST_MS-500);
 assert.equal(await rateLimit(db,'a',T+RATE_BURST_MS-1),1);
 assert.equal(await rateLimit(db,'a',T+RATE_BURST_MS),0);
});
test('a hundred at once: exactly the burst limit passes, and another account is not affected',async()=>{
 const db=await database();
 const answers=await Promise.all(Array.from({length:100},()=>rateLimit(db,'flood',T)));
 assert.equal(answers.filter(w=>w===0).length,RATE_BURST);assert.ok(answers.slice(RATE_BURST).every(w=>w===RATE_BURST_MS));
 assert.equal(await rateLimit(db,'calm',T),0);
 assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM rate_limits').get().n,2);
});
test('a human pace is never limited: eight a second for two seconds, then one a second for ten minutes',async()=>{
 const db=await database();let now=T;
 for(let i=0;i<16;i++,now+=125)assert.equal(await rateLimit(db,'a',now),0);
 for(let i=0;i<600;i++,now+=1000)assert.equal(await rateLimit(db,'b',now),0);
});
test('the minute limit stops a steady script and tells the rest of the minute',async()=>{
 const db=await database();let now=T,passed=0;
 // 5 a second never trips the burst limit; the minute limit stops it after RATE_MINUTE.
 for(let i=0;i<300;i++,now+=200)if(await rateLimit(db,'a',now)===0)passed++;
 assert.equal(passed,RATE_MINUTE);
 assert.equal(await rateLimit(db,'a',T+RATE_MINUTE_MS-3000),3000);
 assert.equal(await rateLimit(db,'a',T+RATE_MINUTE_MS),0);
});
test('an accelerated clock still measures real seconds',async()=>{
 const db=await database(),scale=90;
 // 2 real seconds are 180 wall-clock seconds at x90: the burst window must cover them all.
 for(let i=0;i<RATE_BURST;i++)assert.equal(await rateLimit(db,'a',T+i*1000,scale),0);
 assert.equal(await rateLimit(db,'a',T+90_000,scale),1000);
 assert.equal(await rateLimit(db,'a',T+RATE_BURST_MS*scale,scale),0);
 // One action each real second (90 000 on the fast clock) is a human pace and is never limited.
 for(let i=0;i<300;i++)assert.equal(await rateLimit(db,'b',T+i*90_000,scale),0);
});
test('a clock that jumped back does not lock the account',async()=>{
 const db=await database();
 for(let i=0;i<=RATE_BURST;i++)await rateLimit(db,'a',T);
 assert.equal(await rateLimit(db,'a',T-86_400_000),0);
});
test('the message is Russian and names the wait in whole seconds',()=>{
 assert.equal(rateMessage(1),'Слишком много действий подряд. Подожди 1 секунду и продолжай.');
 assert.equal(rateMessage(1500),'Слишком много действий подряд. Подожди 2 секунды и продолжай.');
 assert.equal(rateMessage(5000),'Слишком много действий подряд. Подожди 5 секунд и продолжай.');
 assert.match(rateMessage(11000),/11 секунд /);assert.match(rateMessage(21000),/21 секунду /);assert.match(rateMessage(58000),/58 секунд /);
});
test('the worker checks the limit before any action and the migration has its schema mirror',async()=>{
 const worker=await readFile('worker/index.js','utf8');
 assert.ok(worker.indexOf('rateLimit(db,owner,clock(),clockScale)')>0&&worker.indexOf('rateLimit(db,owner,clock(),clockScale)')<worker.indexOf("u.pathname==='/api/report'"));
 assert.match(worker,/fail\(rateMessage\(wait\),429/);
 assert.match(await readFile('db/schema.ts','utf8'),/export const rateLimits = sqliteTable\('rate_limits'/);
});
test('simultaneous requests that reach the database out of clock order stay in one window',async()=>{
 const db=await database();let passed=0;
 // Every other request read the clock a few milliseconds before the one that got in ahead of it.
 for(let i=0;i<60;i++)if(await rateLimit(db,'jumbled',T+(i%2?0:5)+i%3)===0)passed++;
 assert.equal(passed,RATE_BURST);
 // A stored start a whole window ahead is still a restarted clock, not a flood.
 assert.equal(await rateLimit(db,'jumbled',T-RATE_MINUTE_MS),0);
});
