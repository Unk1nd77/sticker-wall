import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {createHash,createHmac} from 'node:crypto';
import worker from '../worker/index.js';
import {RATE_BURST,IP_ACTION_LIMITS,IP_ACCOUNT_LIMITS,ipBlock,firstToday,rateLimit,addressKey,readLimit,memoryLimit,signLimit,forgetSigns,READ_LIMIT,READ_WINDOW_MS,READ_KEYS,SIGN_LIMIT,REPORTS_PER_DAY} from '../worker/rate-limit.js';
import {forgetWall} from '../worker/wall-read.js';

// The production shape: no local preview, players are cookies, addresses come in CF-Connecting-IP. The worker's
// real SQL on a real SQLite with every migration applied.
const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
async function wall(extra={}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return db.prepare(sql).run(...args);}});
 // A batch answers with one result per statement, as D1's does: the reads of the wall by squares go by them.
 const DB={prepare:sql=>statement(sql),async batch(list){db.exec('BEGIN');try{const out=list.map(s=>/^\s*SELECT/i.test(s.sql)?{results:db.prepare(s.sql).all(...s.args)}:(db.prepare(s.sql).run(...s.args),{results:[]}));db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const pending=[];
 // A new wall is a new minute for the sign-in ceiling the server keeps in memory, and nothing is remembered of the
 // wall before it.
 forgetSigns();forgetWall();
 return {db,pending,ctx:{waitUntil:p=>pending.push(p)},env:{ASSETS:{fetch:asset},DB,...extra}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
// cookie: undefined sends none, otherwise the session token. A body goes as the pages send it: JSON, said to be JSON.
const ask=(w,ip,route,body,cookie,headers={})=>worker.fetch(new Request('https://wall.example/'+route,{method:body?'POST':'GET',headers:{'CF-Connecting-IP':ip,...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:'sw_session='+cookie}:{}),...headers},body:body?JSON.stringify(body):undefined}),w.env,w.ctx);
const issued=r=>r.headers.get('Set-Cookie')?.match(/sw_session=([a-f0-9]{64})/)?.[1];
const count=(db,table,where='1')=>db.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).get().n;
const visited=db=>db.prepare("SELECT coalesce(sum(count),0) AS n FROM funnel WHERE step='visited'").get().n;
// The free kit is different for every player, one copy of each sticker: what a state answer holds. A placement that
// has to pass names one of those; one refused before the inventory is looked at names any sticker of the catalog.
const held=state=>Object.keys(state.inventory).filter(id=>state.inventory[id]>0);
const place=(stickerId='legacy-peepo-sad')=>({requestId:crypto.randomUUID(),stickerId,x:16000+Math.random()*4000,y:16000+Math.random()*4000});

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
 const placed=await ask(w,'198.51.100.2','api/place',place(held(state)[0]),cookie);assert.equal(placed.status,200);assert.equal((await placed.json()).kind,'place');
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
 const cookie=issued(answers[0]),back=await ask(w,'198.51.100.3','api/state',null,cookie);assert.equal(back.status,200);assert.equal((await ask(w,'198.51.100.3','api/place',place(held(await back.json())[0]),cookie)).status,200);
 assert.equal((await ask(w,'198.51.100.4','api/state')).status,200);
 // IPv6: the rest of a /64 is the same client.
 const v6=[];for(let i=0;i<limit+3;i++)v6.push((await ask(w,'2001:db8:5:6::'+(i+1).toString(16),'api/state')).status);
 assert.equal(v6.filter(s=>s===200).length,limit);
});

test('changing accounts does not lift the action limit: an address gets its own burst and no more',{skip:!sqlite},async()=>{
 const w=await wall(),burst=IP_ACTION_LIMITS[0],each=RATE_BURST-2,players=Math.ceil(burst/each)+1;
 assert.ok(players<=IP_ACCOUNT_LIMITS[0]);
 const cookies=[];for(let i=0;i<players;i++)cookies.push(issued(await ask(w,'198.51.100.5','api/state')));
 const neighbour=await ask(w,'198.51.100.6','api/state'),other=issued(neighbour),[theirs]=held(await neighbour.json());
 // Every account stays under its own limit; together they are over the address limit.
 const answers=await Promise.all(cookies.flatMap(c=>Array.from({length:each},()=>ask(w,'198.51.100.5','api/nick',{nick:'Толпа'},c))));
 assert.ok(answers.length>burst);
 assert.equal(answers.filter(r=>r.status===200).length,burst);assert.equal(answers.filter(r=>r.status===429).length,answers.length-burst);
 assert.equal(count(w.db,'accounts',"nick='Толпа'"),players-1,'the last account never got through');
 assert.equal((await ask(w,'198.51.100.6','api/place',place(theirs),other)).status,200);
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

// ---- Before launch: what a security review found, each with the way it was shown.

test('a link followed from another site keeps the player\'s cookie, and a request another site made never gets a new one',{skip:!sqlite},async()=>{
 const w=await wall(),ip='198.51.100.20',first=await ask(w,ip,'api/state'),cookie=issued(first),me=(await first.json()).owner;
 // Lax, not Strict: the browser sends it with a link clicked on another site. Still not readable by scripts, https only.
 assert.match(first.headers.get('Set-Cookie'),/^sw_session=[a-f0-9]{64}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000$/);
 const link={'Sec-Fetch-Site':'cross-site','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document','Sec-Fetch-User':'?1'};
 for(const route of ['api/wall?x=16000&y=16000','api/state','api/anything-at-all','api/wall/rev']){const r=await ask(w,ip,route,null,cookie,link);assert.equal(r.headers.get('Set-Cookie'),null,route);}
 assert.equal((await (await ask(w,ip,'api/state',null,cookie,link)).json()).owner,me);
 // The same requests without the cookie: a browser still holding one issued as Strict, or a picture, a frame, a form
 // on somebody's page. The answer offers no cookie, so there is nothing for the browser to put in place of its own.
 for(const route of ['api/wall?x=16000&y=16000','api/state','api/anything-at-all','api/wall/rev']){const r=await ask(w,ip,route,null,undefined,link);assert.equal(r.headers.get('Set-Cookie'),null,route);}
 for(const headers of [{...link,Origin:'https://evil.example'},{Origin:'https://evil.example'},{Origin:'null'}]){
  const r=await ask(w,ip,'api/logout',{},undefined,headers);assert.equal(r.status,403);assert.equal(r.headers.get('Set-Cookie'),null,JSON.stringify(headers));
 }
 // The site's own page, and an address typed by hand, get their cookie as before; so does a client that says nothing.
 for(const headers of [{'Sec-Fetch-Site':'same-origin'},{'Sec-Fetch-Site':'none'},{},{Origin:'https://wall.example'}])assert.ok(issued(await ask(w,ip,'api/wall',null,undefined,headers)),JSON.stringify(headers));
 // The reads of the wall by squares have no player behind them: they offer no cookie to anyone, the site's own page included.
 for(const route of ['api/wall/rev','api/wall/sq?q=0.0','api/wall/who?o=nobody','api/wall/ov/1/0','api/wall/nothing'])for(const headers of [{'Sec-Fetch-Site':'same-origin'},{}]){const r=await ask(w,ip,route,null,undefined,headers);assert.equal(r.headers.get('Set-Cookie'),null,route);}
 assert.equal((await (await ask(w,ip,'api/state',null,cookie)).json()).owner,me);
});

test('every action is a POST with JSON from the site\'s own pages; another origin or a form\'s content type changes nothing',{skip:!sqlite},async()=>{
 const w=await wall({GOOGLE_CLIENT_ID:'client.apps.googleusercontent.com'}),ip='198.51.100.21',cookie=issued(await ask(w,ip,'api/state'));
 // Every address the server knows, read from its own source: one added later is checked here without anyone remembering to.
 const source=await readFile('worker/index.js','utf8'),routes=[...new Set([...source.matchAll(/u\.pathname==='\/(api\/[\w\/-]+)'/g)].map(m=>m[1]))];
 // (The reads of the wall by squares are answered in worker/wall-read.js; a POST to one of them finds nothing.)
 const reads=['api/catalog','api/alive','api/state','api/wall','api/wall/rev','api/wall/sq','api/wall/who','api/pay/status','api/pay/list'],actions=routes.filter(r=>!reads.includes(r));
 for(const read of reads.filter(r=>r.startsWith('api/wall/')))assert.equal((await worker.fetch(new Request('https://wall.example/'+read,{method:'POST',headers:{'CF-Connecting-IP':ip,'Content-Type':'application/json',Origin:'https://wall.example',Cookie:'sw_session='+cookie},body:'{}'}),w.env,w.ctx)).status,404,read);
 for(const known of ['api/join','api/nick','api/report','api/open','api/daily','api/charge','api/extend','api/place','api/leaders','api/login/google','api/logout','api/sim-grant'])assert.ok(actions.includes(known),known);
 const body={requestId:crypto.randomUUID(),nick:'Чужой',stickerId:'legacy-peepo-sad',reason:'duplicate',collectionId:'pepe-1',x:16000,y:16000,placementId:'x',coins:5,token:'t',credential:'a.b.c',everywhere:true};
 const snapshot=()=>JSON.stringify(['accounts','placements','sticker_reports','actions','rate_limits','session_links','identities','collected'].map(t=>w.db.prepare(`SELECT * FROM ${t}`).all())),before=snapshot();
 const send=(route,headers,method='POST')=>worker.fetch(new Request('https://wall.example/'+route,{method,headers:{'CF-Connecting-IP':ip,Cookie:'sw_session='+cookie,...headers},body:method==='POST'?JSON.stringify(body):undefined}),w.env,w.ctx);
 for(const route of actions){
  // Another site, with the cookie (as if the browser had sent it) and the right content type: stopped by the origin.
  for(const origin of ['https://evil.example','https://wall.example.evil.example','http://wall.example','null']){const r=await send(route,{'Content-Type':'application/json',Origin:origin});assert.equal(r.status,403,route+' '+origin);assert.deepEqual(await r.json(),{error:'Недопустимый источник запроса'});}
  // What a form on another page can send without asking: no JSON content type. Stopped whatever origin it names.
  for(const type of ['text/plain','text/plain;charset=UTF-8','application/x-www-form-urlencoded','multipart/form-data; boundary=x','application/jsonp','text/json',''])for(const origin of [{},{Origin:'https://wall.example'}]){
   const r=await send(route,{...(type?{'Content-Type':type}:{}),...origin});assert.equal(r.status,403,route+' '+type);
  }
  // A GET to an action is not an action.
  const got=await send(route+'?nick=Чужой&stickerId=legacy-peepo-sad',{},'GET');assert.equal(got.status,404,route);
 }
 assert.equal(snapshot(),before);
 // The pages' own way still works, with and without a charset.
 for(const type of ['application/json','application/json; charset=utf-8','Application/JSON'])assert.equal((await send('api/nick',{'Content-Type':type,Origin:'https://wall.example'})).status,200,type);
 assert.equal(w.db.prepare('SELECT nick FROM accounts').get().nick,'Чужой');
 // The same call in both clients; since the time limit on every request it also carries the signal that ends it.
 for(const file of ['public/app.js','public/xp.js'])assert.match(await readFile(file,'utf8'),/fetch\('\/api\/'\+path,\{\.\.\.\(body\?\{method:'POST',headers:\{'Content-Type':'application\/json'\},body:JSON\.stringify\(body\)\}:\{\}\),signal:stop\.signal\}\)/,file);
 assert.match(await readFile('scripts/night-sim.mjs','utf8'),/\.\.\.\(body\?\{'Content-Type':'application\/json'\}:\{\}\)/);
});

test('every answer of the API says it is JSON and must not be taken for anything else',{skip:!sqlite},async()=>{
 const w=await wall(),ip='198.51.100.22',cookie=issued(await ask(w,ip,'api/state'));
 const answers=[await ask(w,ip,'api/catalog'),await ask(w,ip,'api/state'),await ask(w,ip,'api/state',null,cookie),await ask(w,ip,'api/wall'),await ask(w,ip,'api/nothing'),await ask(w,ip,'api/nick',{nick:'x'},cookie),
  await ask(w,ip,'api/nick',{nick:'Сосед'},cookie),await ask(w,ip,'api/place',place()),await ask(w,ip,'api/nick',{nick:'Сосед'},cookie,{Origin:'https://evil.example'}),
  await worker.fetch(new Request('https://wall.example/api/nick',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':ip},body:'{"nick":'}),w.env,w.ctx),
  await ask(w,ip,'api/wall/rev'),await ask(w,ip,'api/wall/sq?q=0.0'),await ask(w,ip,'api/wall/who?o=nobody'),await ask(w,ip,'api/wall/sq?q=wrong'),await ask(w,ip,'api/wall/nothing')];
 assert.deepEqual(answers.map(r=>r.status),[200,200,200,200,404,400,200,401,403,400,200,200,200,400,404]);
 for(const r of answers){assert.equal(r.headers.get('X-Content-Type-Options'),'nosniff',String(r.status));assert.match(r.headers.get('Content-Type'),/^application\/json/);assert.equal(r.headers.get('Cache-Control'),'no-store');
  // Whether the wall may be shown inside another site's page is the owner's decision: nothing here decides it.
  assert.equal(r.headers.get('X-Frame-Options'),null);assert.equal(r.headers.get('Content-Security-Policy'),null);}
});

test('the state counts only the player\'s own stickers: nothing in it reads the whole wall or every account',{skip:!sqlite},async()=>{
 const w=await wall(),ip='198.51.100.23',first=await ask(w,ip,'api/state'),cookie=issued(first),fresh=await first.json();
 assert.equal(fresh.mine,0);assert.ok(!('total' in fresh)&&!('participants' in fresh));
 const second=await ask(w,'198.51.100.24','api/state'),other=issued(second),[one,two]=held(fresh),[theirs]=held(await second.json());
 for(const [c,stickerId] of [[cookie,one],[cookie,two],[other,theirs]])assert.equal((await ask(w,ip,'api/place',place(stickerId),c)).status,200);
 const sqls=[],prepare=w.env.DB.prepare;w.env.DB.prepare=sql=>{sqls.push(sql);return prepare(sql);};
 const mine=await (await ask(w,ip,'api/state',null,cookie)).json();assert.equal(mine.mine,2);assert.ok(!('total' in mine)&&!('participants' in mine));
 const guest=await (await ask(w,ip,'api/state',null,token())).json();assert.equal(guest.mine,0);
 w.env.DB.prepare=prepare;
 // Every statement of a state read that touches the wall or the accounts names one owner or one account.
 const wide=sqls.filter(s=>/\b(FROM|JOIN) (placements|accounts)\b(?! WHERE (owner|id)=\?)/.test(s));assert.deepEqual(wide,[]);
 assert.ok(sqls.some(s=>s==='SELECT count(*) AS mine FROM placements WHERE owner=?'));
 assert.match(w.db.prepare('EXPLAIN QUERY PLAN SELECT count(*) AS mine FROM placements WHERE owner=?').all('x').map(r=>r.detail).join(' '),/SEARCH placements USING (COVERING )?INDEX/);
 // Nobody read the two numbers that are gone: neither page, nor the bots, nor the owner's tools.
 for(const file of ['public/app.js','public/xp.js','scripts/night-sim.mjs','scripts/load-test.mjs','admin/tools.js','admin/page.js','admin/health.js'])assert.ok(!/participants/.test(await readFile(file,'utf8')),file);
});

test('reads from one address have a ceiling kept in memory: counted without the database, and gone a minute later',()=>{
 const T=1_800_000_000_000,counts=new Map();
 // A page reads the wall about nine times a minute; the ceiling leaves room for dozens of them behind one address.
 assert.ok(READ_LIMIT>=600&&READ_LIMIT/9>=60);assert.equal(READ_WINDOW_MS,60000);
 for(let i=0;i<READ_LIMIT;i++)assert.equal(readLimit('a',T+i,counts),0,`read ${i+1}`);
 assert.equal(readLimit('a',T+20000,counts),40000);assert.equal(readLimit('a',T+READ_WINDOW_MS-1,counts),1);
 // A neighbour is not affected; the window ends and the address reads again; a clock that jumped back locks nobody.
 assert.equal(readLimit('b',T+20000,counts),0);
 assert.equal(readLimit('a',T+READ_WINDOW_MS,counts),0);
 for(let i=0;i<READ_LIMIT+5;i++)readLimit('c',T+70000,counts);assert.ok(readLimit('c',T+70000,counts)>0);assert.equal(readLimit('c',T-86_400_000,counts),0);
 // Memory is bounded however many addresses come: finished windows go first, and at the cap the oldest one of all.
 const many=new Map();for(let i=0;i<READ_KEYS*3;i++){readLimit('k'+i,T+i,many);assert.ok(many.size<=READ_KEYS);}
 assert.equal(many.size,READ_KEYS);assert.ok(!many.has('k0')&&many.has('k'+(READ_KEYS*3-1)));
 const idle=new Map();for(let i=0;i<500;i++)readLimit('k'+i,T+i,idle);readLimit('late',T+READ_WINDOW_MS+499,idle);assert.deepEqual([...idle.keys()],['late']);
 // An address pushed out by the crowd simply starts a new count: the limit is a soft one.
 assert.equal(readLimit('k0',T+READ_KEYS*3,many),0);
});

test('a flood of wall and state reads from one address is refused before the database is asked, and nobody else notices',{skip:!sqlite},async()=>{
 const w=await wall({TURNSTILE_SECRET:'secret',TURNSTILE_SITE_KEY:'site'}),ip='198.51.100.25',quiet='api/wall?x=100&y=100&width=100&height=100';
 let statements=0;const prepare=w.env.DB.prepare;w.env.DB.prepare=sql=>{statements++;return prepare(sql);};
 const codes=[];for(let i=0;i<READ_LIMIT;i++)codes.push((await ask(w,ip,i%10?quiet:'api/state')).status);
 assert.ok(codes.every(c=>c===200));
 const used=statements;assert.ok(used>=READ_LIMIT);
 for(const route of [quiet,'api/state','api/wall','api/state']){
  const r=await ask(w,ip,route);assert.equal(r.status,429,route);assert.equal(r.headers.get('X-Content-Type-Options'),'nosniff');
  const wait=Number(r.headers.get('Retry-After'));assert.ok(wait>=1&&wait<=READ_WINDOW_MS/1000);assert.deepEqual(await r.json(),{error:'Слишком много запросов с этого адреса. Попробуй через минуту.'});
 }
 assert.equal(statements,used,'a refused read costs no statement');assert.equal(count(w.db,'rate_limits',"owner NOT LIKE 'visit:%'"),0);
 // The rest of an IPv6 /64 is the same address; another address, the catalog and the pages' other requests are not touched.
 assert.equal((await ask(w,'198.51.100.26',quiet)).status,200);assert.equal((await ask(w,ip,'api/catalog')).status,200);assert.equal((await ask(w,ip,'api/place',place())).status,401);
 for(let i=0;i<READ_LIMIT;i++)await ask(w,'2001:db8:7:7::'+(i%500+1).toString(16),quiet);
 assert.equal((await ask(w,'2001:db8:7:7:ffff::1',quiet)).status,429);assert.equal((await ask(w,'2001:db8:7:8::1',quiet)).status,200);
 w.env.DB.prepare=prepare;
 // Local preview picks the player by a header and has no addresses: bots and the load test read as much as they like.
 const local=await wall({LOCAL_PREVIEW:'true'});
 for(let i=0;i<READ_LIMIT+20;i++){const r=await worker.fetch(new Request('http://127.0.0.1/'+(i%10?quiet:'api/state'),{headers:{'x-preview-user':'reader'}}),local.env,local.ctx);if(r.status!==200)assert.fail('local read '+i+' answered '+r.status);}
});

test('both pages take a refused read quietly: the wall keeps what it shows and asks again on the next refresh',async()=>{
 const app=await readFile('public/app.js','utf8'),xp=await readFile('public/xp.js','utf8');
 // The background refresh of the wall: a failure of any kind goes to the small status line, never to a toast or a dialog.
 // (A failure of a read that a later read has already outrun changes nothing; reads on their way are counted.)
 assert.match(app,/async function loadWall\(\)\{const serial=\+\+wallSerial;wallLoading\+\+;try\{[\s\S]*?\}catch\(e\)\{if\(serial<wallGood\)return;\$\('#connectionState'\)\.textContent='Нет соединения';\$\('#connectionState'\)\.style\.color='#ce6161';\$\('#connectionState'\)\.hidden=false;\}finally\{wallLoading--;\}\}/);
 assert.match(xp,/async function loadWall\(\)\{\n const serial=\+\+wallSerial;wallLoading\+\+;\n try\{[\s\S]*?\n \}catch\{if\(serial>=wallGood\)\$\('#connectionState'\)\.textContent='Нет соединения';\}\n finally\{wallLoading--;\}\n\}/);
 // It runs on a timer whatever the last answer was, and a good answer puts the status line back.
 // (Not on top of a read that is still on its way: with a time limit of 10 seconds a read can outlast the 7 of the timer.)
 assert.match(app,/setInterval\(\(\)=>\{if\(activeTab==='wall'&&!document\.hidden&&!gesture&&!busy&&!wallLoading\)\{sync\(\);showTarget\(\);\}\},7000\)/);assert.match(app,/\$\('#connectionState'\)\.hidden=true;/);
 // The main page's timer is the poll of the squares now (sync), with the old read behind it where the server has no squares or no pictures; a failure of either goes to the same line.
 assert.match(app,/async function sync\(ask=true\)\{\n const serial=\+\+wallSerial;wallLoading\+\+;\n try\{[\s\S]*?\n \}catch\(e\)\{if\(serial<wallGood\)return;\$\('#connectionState'\)\.textContent='Нет соединения';\$\('#connectionState'\)\.style\.color='#ce6161';\$\('#connectionState'\)\.hidden=false;\}\n finally\{wallLoading--;drawSoon\(\);\}\n\}/);assert.ok(!/toast\(/.test(app.slice(app.indexOf('async function sync(ask=true){'),app.indexOf('function queueWall()'))));
 assert.match(xp,/setInterval\(\(\)=>\{if\(!document\.hidden&&!wins\.get\('wall'\)\.hidden&&!gesture&&!busy&&!wallLoading\)loadWall\(\);\},7000\)/);assert.match(xp,/\$\('#connectionState'\)\.textContent='Стена онлайн';/);
 // Every repeated state read drops its failure.
 const repeated=src=>[...src.matchAll(/(refreshState\(\)|api\('state'\)\.then\(acceptAccount\))(\.catch\(\(\)=>\{\}\))?/g)];
 for(const [name,src] of [['app',app],['xp',xp]]){const calls=repeated(src).filter(m=>!/async function refreshState/.test(src.slice(m.index-15,m.index+14)));assert.ok(calls.length>=3,name);for(const m of calls)assert.ok(m[2]||/await refreshState\(\)\.catch/.test(src.slice(m.index-6,m.index+40)),name+': '+src.slice(m.index-40,m.index+60));}
});

test('a request body is read only as far as its limit, whatever the request says about its length',{skip:!sqlite},async()=>{
 const w=await wall(),ip='198.51.100.27',cookie=issued(await ask(w,ip,'api/state')),nick=()=>w.db.prepare('SELECT nick FROM accounts').get().nick,was=nick();
 // A body that arrives in pieces and names no length: pulled counts the pieces the server asked for.
 const pieces=(list)=>{let pulled=0;return {pulled:()=>pulled,body:new ReadableStream({pull(c){if(pulled>=list.length){c.close();return;}c.enqueue(list[pulled++]);}})};};
 const send=(stream,headers={})=>worker.fetch(new Request('https://wall.example/api/nick',{method:'POST',duplex:'half',headers:{'CF-Connecting-IP':ip,'Content-Type':'application/json',Cookie:'sw_session='+cookie,...headers},body:stream.body}),w.env,w.ctx);
 const spaces=n=>new Uint8Array(n).fill(0x20),flood=pieces(Array.from({length:5000},()=>spaces(4096)));   // 20 MB
 const refused=await send(flood);assert.equal(refused.status,413);assert.deepEqual(await refused.json(),{error:'Слишком большой запрос'});
 assert.ok(flood.pulled()<=6,'stopped after '+flood.pulled()+' pieces of 5000');assert.equal(nick(),was);
 // One piece bigger than the whole limit: the first is the last.
 const lump=pieces(Array.from({length:64},()=>spaces(1<<20)));assert.equal((await send(lump)).status,413);assert.ok(lump.pulled()<=2,String(lump.pulled()));
 // A length honestly named is refused before the body is touched; a length that lies low is not believed.
 const told=pieces(Array.from({length:5000},()=>spaces(4096)));assert.equal((await send(told,{'Content-Length':String(5000*4096)})).status,413);assert.ok(told.pulled()<=1);
 const liar=pieces(Array.from({length:5000},()=>spaces(4096)));assert.equal((await send(liar,{'Content-Length':'20'})).status,413);assert.ok(liar.pulled()<=6);
 // A body of ordinary size still arrives whole when it comes in pieces, letters cut in half included.
 const bytes=new TextEncoder().encode(JSON.stringify({nick:'Кусочек_1'})),small=pieces(Array.from(bytes,b=>Uint8Array.of(b)));
 assert.equal((await send(small)).status,200);assert.equal(nick(),'Кусочек_1');
 // The limit itself: 16 000 bytes pass, one more does not.
 const padded=n=>{const json='{"nick":"Ровно_16000","pad":""}',fill=n-new TextEncoder().encode(json).length;return new TextEncoder().encode(json.replace('""}','"'+'x'.repeat(fill)+'"}'));};
 assert.equal(padded(16000).length,16000);assert.equal((await send(pieces([padded(16000)]))).status,200);assert.equal(nick(),'Ровно_16000');
 assert.equal((await send(pieces([padded(16001)]))).status,413);assert.equal((await send(pieces([padded(8000),padded(8001)]))).status,413);
});

test('complaints from one account stop at the daily limit; changing one\'s own complaint is not a new one',{skip:!sqlite},async()=>{
 const w=await wall(),ip='198.51.100.28',first=await ask(w,ip,'api/state'),cookie=issued(first),me=(await first.json()).owner,other=issued(await ask(w,'198.51.100.29','api/state'));
 const catalog=JSON.parse(await readFile('public/catalog.json','utf8')).filter(s=>!s.visualIdentity).map(s=>s.id);
 // The action limit counts real seconds; a patient script simply waits, and so does this test by forgetting those counters.
 const rested=()=>w.db.exec("DELETE FROM rate_limits WHERE owner NOT LIKE 'reports:%'");
 const report=(i,reason='duplicate',c=cookie,from=ip)=>ask(w,from,'api/report',{stickerId:catalog[i],reason},c);
 assert.equal(REPORTS_PER_DAY,30);
 for(let i=0;i<REPORTS_PER_DAY;i++){if(i%15===0)rested();assert.equal((await report(i)).status,200,`complaint ${i+1}`);}
 rested();const late=await report(REPORTS_PER_DAY);
 assert.equal(late.status,429);assert.deepEqual(await late.json(),{error:'Дневной предел жалоб с одного аккаунта: 30. Остальные можно отправить завтра.'});
 assert.equal((await report(REPORTS_PER_DAY+1,'not_meme')).status,429);assert.equal(count(w.db,'sticker_reports'),REPORTS_PER_DAY);
 // One row per account and sticker, as before: a changed mind rewrites it, past the limit too, and counts for nothing.
 // It stays as old as it was: rewriting complaints does not bring them to the top of the owner's newest-first list.
 const filed=w.db.prepare('SELECT created_at AS t FROM sticker_reports WHERE sticker_id=?').get(catalog[3]).t;w.db.prepare('UPDATE sticker_reports SET created_at=? WHERE sticker_id=?').run(filed-5000,catalog[3]);
 assert.equal((await report(3,'blank_image')).status,200);assert.equal((await report(3,'not_meme')).status,200);
 assert.equal(count(w.db,'sticker_reports'),REPORTS_PER_DAY);assert.deepEqual({...w.db.prepare('SELECT reason,created_at AS t FROM sticker_reports WHERE sticker_id=?').get(catalog[3])},{reason:'not_meme',t:filed-5000});
 assert.equal(w.db.prepare("SELECT minute_count AS n FROM rate_limits WHERE owner='reports:'||?").get(me).n,REPORTS_PER_DAY);
 // The limit is per account: a neighbour files theirs, on the very same stickers too.
 assert.equal((await report(0,'duplicate',other,'198.51.100.29')).status,200);assert.equal((await report(REPORTS_PER_DAY,'duplicate',other,'198.51.100.29')).status,200);
 // A bad request is refused as before and counts for nothing.
 rested();assert.equal((await ask(w,ip,'api/report',{stickerId:'no-such-sticker',reason:'duplicate'},cookie)).status,400);assert.equal((await ask(w,ip,'api/report',{stickerId:catalog[0],reason:'because'},cookie)).status,400);
 // The next UTC day the account complains again.
 w.db.prepare("UPDATE rate_limits SET minute_start=minute_start-86400000 WHERE owner LIKE 'reports:%'").run();
 assert.equal((await report(REPORTS_PER_DAY)).status,200);assert.equal(w.db.prepare("SELECT minute_count AS n FROM rate_limits WHERE owner='reports:'||?").get(me).n,1);
});

test('complaints sent all at once cannot get past the daily limit together',{skip:!sqlite},async()=>{
 const w=await wall(),ip='198.51.100.30',cookie=issued(await ask(w,ip,'api/state')),catalog=JSON.parse(await readFile('public/catalog.json','utf8')).filter(s=>!s.visualIdentity).map(s=>s.id);
 const report=i=>ask(w,ip,'api/report',{stickerId:catalog[i],reason:'duplicate'},cookie),left=5;
 for(let i=0;i<REPORTS_PER_DAY-left;i++){if(i%15===0)w.db.exec("DELETE FROM rate_limits WHERE owner NOT LIKE 'reports:%'");assert.equal((await report(i)).status,200);}
 w.db.exec("DELETE FROM rate_limits WHERE owner NOT LIKE 'reports:%'");
 // Fewer than the action limit lets through at once, more than the complaints left for today. Each request is held at
 // its early look at today's count until all of them have looked, so every one of them sees room for itself.
 const burst=RATE_BURST-4;assert.ok(burst>left+2);
 let looked=0,open;const all=new Promise(r=>{open=r;}),prepare=w.env.DB.prepare;setTimeout(open,3000).unref();
 w.env.DB.prepare=sql=>{const made=prepare(sql);return /^SELECT minute_count AS n FROM rate_limits/.test(sql)?{bind:(...args)=>({first:async()=>{const seen=await made.bind(...args).first();if(++looked===burst)open();await all;return seen;}})}:made;};
 const answers=await Promise.all(Array.from({length:burst},(_,i)=>report(REPORTS_PER_DAY-left+i)));
 w.env.DB.prepare=prepare;assert.equal(looked,burst,'every request looked before any of them was stored');
 assert.deepEqual(answers.map(r=>r.status).sort(),[...Array(left).fill(200),...Array(burst-left).fill(429)]);
 for(const r of answers)if(r.status===429)assert.match((await r.json()).error,/^Дневной предел жалоб/);
 assert.equal(count(w.db,'sticker_reports'),REPORTS_PER_DAY);
 // The ones that got in are the ones that were told so.
 assert.equal((await report(REPORTS_PER_DAY+burst)).status,429);
});

test('what is kept about an address cannot be turned back into it: with the site\'s secret the key is an HMAC',{skip:!sqlite},async()=>{
 const ip='203.0.113.77',plain=createHash('sha256').update('ip:'+ip).digest('hex').slice(0,32),keyed=secret=>createHmac('sha256',secret).update('ip:'+ip).digest('hex').slice(0,32);
 // Without a secret (local runs, these tests) the key is the plain hash it always was: anyone can make it from an address.
 assert.equal(await addressKey('ip:',ip),plain);assert.equal(await addressKey('ip:',ip,''),plain);
 // With one it is made with the secret, the same every time, different for another secret, another address, another use.
 assert.equal(await addressKey('ip:',ip,'secret-one'),keyed('secret-one'));assert.notEqual(keyed('secret-one'),plain);assert.notEqual(await addressKey('ip:',ip,'secret-two'),keyed('secret-one'));
 assert.notEqual(await addressKey('ip:','203.0.113.78','secret-one'),keyed('secret-one'));assert.notEqual(await addressKey('admin:',ip,'secret-one'),keyed('secret-one'));
 assert.equal(await addressKey('ip:','2001:db8:1:2:aaaa::1','secret-one'),await addressKey('ip:','2001:0db8:0001:0002::9','secret-one'));
 // The server as production runs it (the human check on): every row it keeps for an address carries the keyed form.
 globalThis.fetch=async()=>Response.json({success:true});
 for(const [secret,expected] of [['secret-one',keyed('secret-one')],[undefined,plain]]){
  const w=await wall(secret?{TURNSTILE_SECRET:secret,TURNSTILE_SITE_KEY:'site'}:{}),cookie=issued(await ask(w,ip,'api/state'));
  if(secret)assert.equal((await ask(w,ip,'api/join',{token:'t'},cookie)).status,200);
  assert.equal((await ask(w,ip,'api/nick',{nick:'Адрес'},cookie)).status,200);assert.equal((await ask(w,ip,'api/daily',{requestId:crypto.randomUUID()},cookie)).status,200);
  await Promise.all(w.pending);
  const rows=w.db.prepare("SELECT owner FROM rate_limits WHERE owner LIKE 'ip-%' OR owner LIKE 'visit:%' ORDER BY owner").all().map(r=>r.owner);
  assert.deepEqual(rows,['ip-act:','ip-daily:','ip-new:','visit:'].map(p=>p+expected),String(secret));
  if(secret)for(const t of w.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all())for(const row of w.db.prepare(`SELECT * FROM ${t.name}`).all())assert.ok(!JSON.stringify(row).includes(plain)&&!JSON.stringify(row).includes(ip),t.name);
 }
 // One place makes the key: the server has no hashing of addresses of its own left.
 const source=await readFile('worker/index.js','utf8');
 assert.match(source,/const clientKey=\(request,env\)=>addressKey\('ip:',request\.headers\.get\('CF-Connecting-IP'\),env\.TURNSTILE_SECRET\);/);
 assert.equal(source.match(/CF-Connecting-IP/g).length,2);assert.equal(source.match(/clientKey\(/g).length,1);assert.ok(!/ipBlock/.test(source));
});

// ---- After the re-check of those fixes: what it left to do.

test('the site says it is alive from its catalog and one row of the database: no player, no cookie, nothing written, and before every limit',{skip:!sqlite},async()=>{
 const w=await wall({TURNSTILE_SECRET:'secret',TURNSTILE_SITE_KEY:'site',GOOGLE_CLIENT_ID:'client.apps.googleusercontent.com'}),ip='198.51.100.31',quiet='api/wall?x=100&y=100&width=100&height=100';
 const sqls=[],prepare=w.env.DB.prepare;w.env.DB.prepare=sql=>{sqls.push(sql);return prepare(sql);};
 const started=Date.now(),first=await ask(w,ip,'api/alive'),said=await first.json();
 assert.equal(first.status,200);assert.deepEqual(Object.keys(said),['ok','serverNow']);assert.equal(said.ok,true);assert.ok(said.serverNow>=started&&said.serverNow<=Date.now());
 // The usual headers of an answer. No cookie is offered, whoever asks: with one or without, the site's own page or not.
 const asked=[first,await ask(w,ip,'api/alive',null,token()),await ask(w,ip,'api/alive',null,undefined,{'Sec-Fetch-Site':'same-origin'}),await ask(w,ip,'api/alive?x=1',null,undefined,{'Sec-Fetch-Site':'cross-site',Origin:'https://evil.example'})];
 for(const r of asked){assert.equal(r.status,200);assert.equal(r.headers.get('Set-Cookie'),null);assert.equal(r.headers.get('Cache-Control'),'no-store');assert.equal(r.headers.get('X-Content-Type-Options'),'nosniff');assert.match(r.headers.get('Content-Type'),/^application\/json/);}
 // Each answer cost one read of one row by its key. Nothing was written, nobody was created or counted.
 assert.deepEqual(sqls,Array(asked.length).fill('SELECT revision FROM world WHERE id=1'));
 assert.match(w.db.prepare('EXPLAIN QUERY PLAN SELECT revision FROM world WHERE id=1').all().map(r=>r.detail).join(' '),/SEARCH world USING INTEGER PRIMARY KEY/);
 await Promise.all(w.pending);assert.equal(w.pending.length,0);
 for(const table of ['accounts','rate_limits','funnel','session_links','actions','world'])assert.equal(count(w.db,table),0,table);
 // It is a GET and nothing else.
 sqls.length=0;
 for(const r of [await ask(w,ip,'api/alive',{}),await ask(w,ip,'api/alive',{},token(),{Origin:'https://wall.example'}),await worker.fetch(new Request('https://wall.example/api/alive',{method:'DELETE',headers:{'CF-Connecting-IP':ip}}),w.env,w.ctx)]){
  assert.equal(r.status,404);assert.deepEqual(await r.json(),{error:'Не найдено'});assert.equal(r.headers.get('Set-Cookie'),null);
 }
 assert.deepEqual(sqls,[]);w.env.DB.prepare=prepare;
 // The address has read the wall as often as it may this minute. The answer is still yes: the owner's check comes from
 // an address it shares with every other worker on Cloudflare, and must not be told "too many requests".
 for(let i=0;i<READ_LIMIT;i++)await ask(w,ip,quiet);
 assert.equal((await ask(w,ip,quiet)).status,429);assert.equal((await ask(w,ip,'api/state')).status,429);
 for(let i=0;i<5;i++)assert.deepEqual(Object.keys(await (await ask(w,ip,'api/alive')).json()),['ok','serverNow']);
 // Asking it often takes nothing from what the address may read either.
 for(let i=0;i<READ_LIMIT+50;i++)if((await ask(w,'198.51.100.32','api/alive')).status!==200)assert.fail('answer '+i);
 assert.equal((await ask(w,'198.51.100.32',quiet)).status,200);
 // The database does not answer: the usual error for it, also from the address whose reads are spent. Never a yes,
 // and never the refusal of the read ceiling that used to stand in front.
 const DB=w.env.DB,gone={prepare(){throw new Error('D1_ERROR: database is unavailable');},batch:async()=>{throw new Error('D1_ERROR: database is unavailable');}};
 for(const from of [ip,'198.51.100.33']){
  w.env.DB=gone;const down=await ask(w,from,'api/alive');
  assert.equal(down.status,503);assert.deepEqual(await down.json(),{error:'Не удалось сохранить действие. Проверь соединение и повтори.'});assert.equal(down.headers.get('Set-Cookie'),null);assert.equal(down.headers.get('X-Content-Type-Options'),'nosniff');
  w.env.DB=undefined;const unbound=await ask(w,from,'api/alive');assert.equal(unbound.status,503);assert.deepEqual(await unbound.json(),{error:'Стена временно недоступна. Попробуй чуть позже.'});
 }
 // A database that answers but has not got its tables is not alive either.
 w.env.DB=DB;w.db.exec('ALTER TABLE world RENAME TO world_gone');assert.equal((await ask(w,ip,'api/alive')).status,503);
 w.db.exec('ALTER TABLE world_gone RENAME TO world');assert.equal((await ask(w,ip,'api/alive')).status,200);
 // The catalog does not load (a new instance of the server: this one has read its catalog long ago): not alive.
 const {default:fresh}=await import('../worker/index.js?alive'),alive=env=>fresh.fetch(new Request('https://wall.example/api/alive',{headers:{'CF-Connecting-IP':ip}}),env,w.ctx);
 const broken=await alive({...w.env,ASSETS:{fetch:async()=>new Response('',{status:404})}});
 assert.equal(broken.status,503);assert.deepEqual(await broken.json(),{error:'Не удалось сохранить действие. Проверь соединение и повтори.'});
 assert.equal((await alive(w.env)).status,200);
 // Local preview answers the same.
 const local=await wall({LOCAL_PREVIEW:'true'}),there=await worker.fetch(new Request('http://127.0.0.1/api/alive',{headers:{'x-preview-user':'someone'}}),local.env,local.ctx);
 assert.equal(there.status,200);assert.equal((await there.json()).ok,true);assert.equal(count(local.db,'accounts'),0);
});

test('sign-in and sign-out have a ceiling in memory of their own, far below the one for reads',()=>{
 const T=1_800_000_000_000,counts=new Map();
 // Many players may share one address, so not below sixty a minute; a person sends a handful of these an hour.
 assert.ok(SIGN_LIMIT>=60&&SIGN_LIMIT<=READ_LIMIT/10);
 for(let i=0;i<SIGN_LIMIT;i++)assert.equal(signLimit('a',T+i,counts),0,`request ${i+1}`);
 assert.equal(signLimit('a',T+20000,counts),40000);assert.equal(signLimit('a',T+READ_WINDOW_MS-1,counts),1);
 // A neighbour is not affected, the window ends, a clock that jumped back locks nobody: the reads' own mechanism.
 assert.equal(signLimit('b',T+20000,counts),0);assert.equal(signLimit('a',T+READ_WINDOW_MS,counts),0);
 for(let i=0;i<SIGN_LIMIT+5;i++)signLimit('c',T+70000,counts);assert.ok(signLimit('c',T+70000,counts)>0);assert.equal(signLimit('c',T-86_400_000,counts),0);
 const many=new Map();for(let i=0;i<READ_KEYS+500;i++){signLimit('k'+i,T+i,many);assert.ok(many.size<=READ_KEYS);}
 // The two are counted apart: reading the wall takes nothing from signing in, and the other way round.
 const key='apart-'+T;for(let i=0;i<SIGN_LIMIT;i++)assert.equal(signLimit(key,T),0);assert.ok(signLimit(key,T)>0);assert.equal(readLimit(key,T),0);
 for(let i=0;i<READ_LIMIT+1;i++)readLimit(key+'-reader',T);assert.ok(readLimit(key+'-reader',T)>0);assert.equal(signLimit(key+'-reader',T),0);
 // What tests use to let a minute pass.
 forgetSigns();assert.equal(signLimit(key,T),0);
 // One mechanism for every such ceiling: the limit is whatever its user names.
 const few=new Map();assert.deepEqual([1,2,3,4].map(()=>memoryLimit(few,'x',T,3)),[0,0,0,READ_WINDOW_MS]);
});
