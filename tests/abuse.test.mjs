import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import worker from '../worker/index.js';
import {RATE_BURST,IP_ACTION_LIMITS,IP_ACCOUNT_LIMITS,ipBlock,firstToday,rateLimit} from '../worker/rate-limit.js';

// The production shape: no local preview, players are cookies, addresses come in CF-Connecting-IP. The worker's
// real SQL on a real SQLite with every migration applied.
const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
async function wall(extra={}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return db.prepare(sql).run(...args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){db.exec('BEGIN');try{for(const s of list)db.prepare(s.sql).run(...s.args);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
 const pending=[];
 return {db,pending,ctx:{waitUntil:p=>pending.push(p)},env:{ASSETS:{fetch:asset},DB,...extra}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
// cookie: undefined sends none, otherwise the session token.
const ask=(w,ip,route,body,cookie)=>worker.fetch(new Request('https://wall.example/'+route,{method:body?'POST':'GET',headers:{'CF-Connecting-IP':ip,...(cookie?{Cookie:'sw_session='+cookie}:{})},body:body?JSON.stringify(body):undefined}),w.env,w.ctx);
const issued=r=>r.headers.get('Set-Cookie')?.match(/sw_session=([a-f0-9]{64})/)?.[1];
const count=(db,table,where='1')=>db.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).get().n;
const visited=db=>db.prepare("SELECT coalesce(sum(count),0) AS n FROM funnel WHERE step='visited'").get().n;
const place=()=>({requestId:crypto.randomUUID(),stickerId:'legacy-peepo-sad',x:16000+Math.random()*4000,y:16000+Math.random()*4000});

test('an address is IPv4 as it is and IPv6 by its /64',()=>{
 assert.equal(ipBlock('203.0.113.7'),'203.0.113.7');assert.equal(ipBlock(null),'');
 assert.equal(ipBlock('2001:db8:1:2:aaaa:bbbb:cccc:dddd'),ipBlock('2001:0DB8:0001:0002::1'));
 assert.notEqual(ipBlock('2001:db8:1:2::1'),ipBlock('2001:db8:1:3::1'));
 assert.equal(ipBlock('2001:db8::1'),'2001:db8:0:0::/64');assert.equal(ipBlock('::ffff:203.0.113.7'),'203.0.113.7');
});

test('a request that brings no cookie cannot act and leaves no account behind',{skip:!sqlite},async()=>{
 const w=await wall();
 for(const [route,body] of [['api/place',place()],['api/open',{requestId:crypto.randomUUID(),collectionId:'x'}],['api/report',{stickerId:'legacy-peepo-sad',reason:'duplicate'}],['api/nick',{nick:'Скрипт'}]]){
  const r=await ask(w,'198.51.100.1',route,body);assert.equal(r.status,401,route);assert.match((await r.json()).error,/Обнови страницу/);
 }
 // The same with a made-up cookie: no state read, no account.
 assert.equal((await ask(w,'198.51.100.1','api/place',place(),token())).status,401);
 assert.equal((await ask(w,'198.51.100.1','api/wall',null,token())).status,200);
 assert.equal(count(w.db,'accounts'),0);assert.equal(count(w.db,'placements'),0);assert.equal(count(w.db,'rate_limits'),0);assert.equal(count(w.db,'funnel'),0);
});

test('the ordinary way still works: the state read gives the cookie and the account, then actions pass',{skip:!sqlite},async()=>{
 const w=await wall(),first=await ask(w,'198.51.100.2','api/state'),cookie=issued(first),state=await first.json();
 assert.ok(cookie);assert.equal(state.balance,500);assert.ok(state.nick);
 const placed=await ask(w,'198.51.100.2','api/place',place(),cookie);assert.equal(placed.status,200);assert.equal((await placed.json()).kind,'place');
 assert.equal((await ask(w,'198.51.100.2','api/nick',{nick:'Сосед'},cookie)).status,200);
 // Join without the gate creates the account too, as before.
 const joined=await ask(w,'198.51.100.2','api/join',{});assert.equal(joined.status,200);assert.ok(issued(joined));
 assert.equal(count(w.db,'accounts'),2);assert.equal(count(w.db,'placements'),1);
});

test('one address cannot mint accounts without end; another address is not affected',{skip:!sqlite},async()=>{
 const w=await wall(),limit=IP_ACCOUNT_LIMITS[0],answers=[];
 for(let i=0;i<limit+15;i++)answers.push(await ask(w,'198.51.100.3','api/state',null,i%2?token():undefined));
 assert.equal(answers.filter(r=>r.status===200).length,limit);
 const refused=answers[limit];assert.equal(refused.status,429);assert.ok(Number(refused.headers.get('Retry-After'))>0);assert.match((await refused.json()).error,/[а-я]/);
 assert.equal((await ask(w,'198.51.100.3','api/join',{})).status,429);
 assert.equal(count(w.db,'accounts'),limit);
 // The wall can still be looked at, a player of that address who already has an account plays on, and so does a neighbour.
 assert.equal((await ask(w,'198.51.100.3','api/wall')).status,200);
 const cookie=issued(answers[0]);assert.equal((await ask(w,'198.51.100.3','api/state',null,cookie)).status,200);assert.equal((await ask(w,'198.51.100.3','api/place',place(),cookie)).status,200);
 assert.equal((await ask(w,'198.51.100.4','api/state')).status,200);
 // IPv6: the rest of a /64 is the same client.
 const v6=[];for(let i=0;i<limit+3;i++)v6.push((await ask(w,'2001:db8:5:6::'+(i+1).toString(16),'api/state')).status);
 assert.equal(v6.filter(s=>s===200).length,limit);
});

test('changing accounts does not lift the action limit: an address gets its own burst and no more',{skip:!sqlite},async()=>{
 const w=await wall(),burst=IP_ACTION_LIMITS[0],each=RATE_BURST-2,players=Math.ceil(burst/each)+1;
 assert.ok(players<=IP_ACCOUNT_LIMITS[0]);
 const cookies=[];for(let i=0;i<players;i++)cookies.push(issued(await ask(w,'198.51.100.5','api/state')));
 const other=issued(await ask(w,'198.51.100.6','api/state'));
 // Every account stays under its own limit; together they are over the address limit.
 const answers=await Promise.all(cookies.flatMap(c=>Array.from({length:each},()=>ask(w,'198.51.100.5','api/nick',{nick:'Толпа'},c))));
 assert.ok(answers.length>burst);
 assert.equal(answers.filter(r=>r.status===200).length,burst);assert.equal(answers.filter(r=>r.status===429).length,answers.length-burst);
 assert.equal(count(w.db,'accounts',"nick='Толпа'"),players-1,'the last account never got through');
 assert.equal((await ask(w,'198.51.100.6','api/place',place(),other)).status,200);
});

for(const gate of [false,true])test(`cookie-less state reads from one address count as one visitor a day (${gate?'gated':'open'})`,{skip:!sqlite},async()=>{
 const w=await wall(gate?{TURNSTILE_SECRET:'secret',TURNSTILE_SITE_KEY:'site'}:{});
 for(let i=0;i<40;i++)assert.ok([200,429].includes((await ask(w,'198.51.100.'+(gate?7:8),'api/state')).status));
 await Promise.all(w.pending);assert.equal(visited(w.db),1);
 // A returning browser (it has the cookie) is not a new visitor; a second address is.
 const second=await ask(w,'198.51.100.'+(gate?9:10),'api/state');await ask(w,'198.51.100.'+(gate?9:10),'api/state',null,issued(second));
 await Promise.all(w.pending);assert.equal(visited(w.db),2);
 if(gate)assert.equal(count(w.db,'accounts'),0);
});

test('the first call of a day is told apart in the database itself, also when many arrive at once',{skip:!sqlite},async()=>{
 const w=await wall(),db=w.env.DB;
 const answers=await Promise.all(Array.from({length:50},()=>firstToday(db,'visit:a','2026-10-04')));
 assert.equal(answers.filter(Boolean).length,1);
 assert.equal(await firstToday(db,'visit:b','2026-10-04'),true);assert.equal(await firstToday(db,'visit:a','2026-10-04'),false);
 assert.equal(await firstToday(db,'visit:a','2026-10-05'),true);assert.equal(await firstToday(db,'visit:a','2026-10-05'),false);
 // Keys of the account limiter and of the visitor mark never meet.
 assert.equal(await rateLimit(db,'a',Date.parse('2026-10-05')),0);assert.equal(count(w.db,'rate_limits'),3);
});

test('the nickname control is never hidden by a narrow header',async()=>{
 const html=await readFile('public/index.html','utf8');
 assert.match(html,/<div class="mini-profile">(?:(?!<\/div>)[\s\S])*id="nickButton"(?:(?!<\/div>)[\s\S])*id="nickForm"/);
 for(const file of ['public/home.css','public/wallfirst.css']){
  const css=(await readFile(file,'utf8')).replace(/\/\*[\s\S]*?\*\//g,'');
  for(const [,selectors,body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))if(/display\s*:\s*none/.test(body))
   for(const s of selectors.split(','))assert.ok(!/\.(mini-profile|nick-button)(?![\w-])[^\s>+~]*$/.test(s.trim()),`${file} hides ${s.trim()}`);
 }
 // The header grid has a column for it at every width where the search is still shown or gone.
 const wallfirst=await readFile('public/wallfirst.css','utf8');
 assert.match(wallfirst,/@media\(max-width:1350px\)\{\.topbar\{grid-template-columns:auto minmax\(max-content,1fr\) minmax\(0,190px\) auto auto\}/);
 assert.match(wallfirst,/@media\(max-width:1080px\)\{\.topbar\{grid-template-columns:auto 1fr auto auto\}/);
 // On a phone the wordmark gives way, or the header would be wider than the screen.
 assert.match(wallfirst,/@media\(max-width:480px\)\{\.topbar \.brand-name\{display:none\}\}/);
});
