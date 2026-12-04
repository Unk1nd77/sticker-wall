import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {createHash,createHmac} from 'node:crypto';
import game from '../worker/index.js';
import admin from '../admin/index.js';
import {KEY_MIN,LOGIN_LIMITS,LOGIN_CEILING,SESSIONS_KEPT,BODY_MAX,IMAGE_HOSTS,LIMITS,NEAR_REACH,removePlacements,stickerBook,forgetAttempts} from '../admin/tools.js';
import {SCRIPTS,signInPage,appPage} from '../admin/page.js';
import {regionOf,regionsAround} from '../public/rules.js';
import {funnelReport} from '../worker/funnel.js';

// The owner's tools (admin/) and the game's server (worker/) on one database: the real SQL of both on a real SQLite
// with every migration applied, in D1's shape (a batch is one transaction and answers with one result per statement).
const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
const KEY='test-only-owner-key-0123456789',ORIGIN='https://tools.example';
async function wall(extra={}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
 const one=(sql,args)=>/^\s*SELECT|RETURNING/i.test(sql)?{results:db.prepare(sql).all(...args),meta:{}}:{results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}};
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return one(sql,args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){db.exec('BEGIN');try{const out=list.map(s=>one(s.sql,s.args));db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 // The tools keep a ceiling on sign-in attempts per address in memory, a minute long: every new wall starts a new minute.
 forgetAttempts();
 return {db,DB,game:{LOCAL_PREVIEW:'true',ADMIN_KEY:'the-game-has-its-own-key',ASSETS:{fetch:asset},DB},admin:{ADMIN_KEY:KEY,ASSETS:{fetch:asset},DB,MAIN_URL:'https://wall.example',...extra}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const id=()=>crypto.randomUUID();
// The game, as a local preview player.
const play=(w,player,route,body,headers={})=>game.fetch(new Request('http://127.0.0.1/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined}),w.game);
// The free kit is different for every player, one copy of each sticker. A sticker pasted without a name is one the
// player holds, whichever it is. A test about one known picture (several players pasting the same one, its name, its
// image) names it, and that picture is put into the player's hands first: no kit has it for certain.
const holds=async(w,player)=>{const {inventory}=await (await play(w,player,'api/state')).json();return Object.keys(inventory).filter(id=>inventory[id]>0);};
const hand=(w,player,stickerId)=>{const inventory=JSON.parse(w.db.prepare('SELECT inventory FROM accounts WHERE id=?').get(player).inventory);inventory[stickerId]=(inventory[stickerId]||0)+1;w.db.prepare('UPDATE accounts SET inventory=? WHERE id=?').run(JSON.stringify(inventory),player);};
const stick=async(w,player,x,y,stickerId)=>{const [own]=await holds(w,player);if(stickerId)hand(w,player,stickerId);const r=await play(w,player,'api/place',{requestId:id(),stickerId:stickerId||own,x,y});assert.equal(r.status,200,await r.clone().text());return (await r.json()).placement;};
const SAD='legacy-peepo-sad';
// The owner's tools. A body makes it a POST from the tools' own page (own origin, JSON) unless told otherwise.
const call=(w,route,{body,cookie,ip='203.0.113.9',origin=ORIGIN,type='application/json',method,headers={},base=ORIGIN,env=w.admin}={})=>admin.fetch(new Request(base+route,{method:method||(body!==undefined?'POST':'GET'),headers:{'CF-Connecting-IP':ip,...(body!==undefined&&type?{'Content-Type':type}:{}),...(body!==undefined&&origin?{Origin:origin}:{}),...(cookie?{Cookie:cookie}:{}),...headers},body:body!==undefined?(typeof body==='string'?body:JSON.stringify(body)):undefined}),env);
const signIn=async(w,ip='203.0.113.9')=>{const r=await call(w,'/login',{body:{key:KEY},ip});assert.equal(r.status,200,await r.clone().text());return r.headers.get('Set-Cookie').split(';')[0];};
const get=async(w,cookie,route)=>{const r=await call(w,route,{cookie});assert.equal(r.status,200,route+' '+await r.clone().text());return r.json();};
const post=async(w,cookie,route,body)=>{const r=await call(w,route,{cookie,body});assert.equal(r.status,200,route+' '+await r.clone().text());return r.json();};
const count=(db,table,where='1',...args)=>db.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).get(...args).n;
const world=db=>db.prepare('SELECT revision FROM world WHERE id=1').get()?.revision||0;
const regions=db=>Object.fromEntries(db.prepare('SELECT id,revision FROM regions ORDER BY id').all().map(r=>[r.id,r.revision]));
const ODD='7tv:01JC2VYF9GH650W2J6GF4X6CVY';

test('the migration adds what the tools need and nothing in it touches a player\'s data',{skip:!sqlite},async()=>{
 const {db}=await wall(),sql=await readFile('drizzle/0014_owner_tools.sql','utf8');
 assert.ok((await readdir('drizzle')).includes('0014_owner_tools.sql'));
 assert.ok(db.prepare('PRAGMA table_info(accounts)').all().some(c=>c.name==='blocked'&&c.dflt_value==='0'&&c.notnull===1));
 const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name);
 for(const t of ['site_health','site_outages','admin_sessions'])assert.ok(tables.includes(t),t);
 assert.deepEqual(db.prepare('PRAGMA table_info(site_health)').all().map(c=>c.name),['id','up','since','checked_at','detail','notified']);
 assert.deepEqual(db.prepare('PRAGMA table_info(site_outages)').all().map(c=>c.name),['started_at','ended_at','detail']);
 assert.deepEqual(db.prepare('PRAGMA table_info(admin_sessions)').all().map(c=>c.name),['id','expires_at']);
 assert.ok(!/\b(UPDATE|DELETE|DROP)\b/i.test(sql.replace(/^--.*$/gm,'')));
 const schema=await readFile('db/schema.ts','utf8');
 for(const piece of ["integer('blocked')","sqliteTable('site_health'","sqliteTable('site_outages'","sqliteTable('admin_sessions'","index('placements_sticker')"])assert.ok(schema.includes(piece),piece);
});

test('the tools are a worker of their own: same database, own address, own schedule, nothing of the game\'s server inside',async()=>{
 const strip=text=>JSON.parse(text.replace(/^\s*\/\/.*$/gm,'')),own=strip(await readFile('admin/wrangler.jsonc','utf8')),main=strip(await readFile('wrangler.jsonc','utf8'));
 assert.equal(own.name,'sticker-wall-admin');assert.notEqual(own.name,main.name);assert.equal(own.main,'index.js');
 assert.deepEqual([own.d1_databases[0].binding,own.d1_databases[0].database_name,own.d1_databases[0].database_id],[main.d1_databases[0].binding,main.d1_databases[0].database_name,main.d1_databases[0].database_id]);
 // Every request goes to the worker first: the folder with the catalog is never served as it is.
 assert.equal(own.assets.run_worker_first,true);assert.equal(own.assets.binding,'ASSETS');
 assert.ok(own.compatibility_flags.includes('global_fetch_strictly_public'));
 const {CHECK_EVERY_MIN}=await import('../admin/health.js');assert.deepEqual(own.triggers.crons,[`*/${CHECK_EVERY_MIN} * * * *`]);
 assert.match(own.vars.MAIN_URL,/^https:\/\//);
 // No secret is written in the configuration, and the local one is kept out of git.
 assert.ok(!Object.keys(own.vars).some(k=>/KEY|TOKEN|SECRET|EMAIL/.test(k)));assert.match(await readFile('.gitignore','utf8'),/^\.dev\.vars$/m);
 const scripts=JSON.parse(await readFile('package.json','utf8')).scripts;
 assert.equal(scripts['deploy:admin'],'wrangler d1 migrations apply sticker-wall --remote && wrangler deploy -c admin/wrangler.jsonc');
 assert.match(scripts['admin:dev'],/^wrangler dev -c admin\/wrangler\.jsonc/);
 // What the tools take from the game at build time: small modules, never its server. The only one that makes a request
 // is stars.js, and only to Telegram, to give stars back on the owner's refund.
 const files=(await readdir('admin')).filter(f=>f.endsWith('.js')).sort(),imports=new Set();assert.deepEqual(files,['health.js','index.js','page.js','sweep.js','tools.js']);
 for(const file of files)for(const [,from] of (await readFile('admin/'+file,'utf8')).matchAll(/^import .* from '([^']+)';$/gm))imports.add(from);
 assert.deepEqual([...imports].sort(),['../public/rules.js','../worker/avatar.js','../worker/funnel.js','../worker/quests.js','../worker/rate-limit.js','../worker/stars.js','../worker/sweep.js','./health.js','./page.js','./sweep.js','./tools.js']);
 // The newest of them, the reader of an account's tasks and streak, brings nothing along but the game's day.
 assert.deepEqual([...(await readFile('worker/quests.js','utf8')).matchAll(/^import .* from '([^']+)';$/gm)].map(m=>m[1]),['./funnel.js']);
 // The runtime refuses to start a worker whose entry module exports anything but handlers.
 assert.deepEqual(Object.keys(await import('../admin/index.js')),['default']);assert.deepEqual(Object.keys(admin).sort(),['fetch','scheduled']);
 for(const file of ['public/rules.js','worker/avatar.js','worker/funnel.js','worker/rate-limit.js','worker/sweep.js'])assert.ok(!/^import /m.test(await readFile(file,'utf8')),file+' imports nothing');
});

test('without a key, or with a short one, everything is closed',{skip:!sqlite},async()=>{
 for(const key of [undefined,'','short-key','x'.repeat(KEY_MIN-1)]){
  const w=await wall({ADMIN_KEY:key});
  for(const [route,options] of [['/',{}],['/api/complaints',{}],['/api/funnel',{}],['/login',{body:{key:key||''}}],['/login',{body:{key:'undefined'}}],['/api/remove',{body:{owner:'x'}}]]){
   const r=await call(w,route,options),text=await r.text();
   assert.equal(r.status,503,route);assert.equal(text,'Сервис не настроен.');assert.equal(r.headers.get('Set-Cookie'),null);
  }
  assert.equal(count(w.db,'admin_sessions'),0);
 }
 // The shortest key that counts opens the door.
 const w=await wall({ADMIN_KEY:'k'.repeat(KEY_MIN)});assert.equal((await call(w,'/login',{body:{key:'k'.repeat(KEY_MIN)}})).status,200);
 // No database bound: closed as well.
 assert.equal((await call(w,'/',{env:{ADMIN_KEY:KEY}})).status,503);
});

test('someone without the key sees a bare sign-in form and nothing else',{skip:!sqlite},async()=>{
 const w=await wall();await stick(w,'someone',9000,9000);
 const front=await call(w,'/'),page=await front.text();
 assert.equal(front.status,200);assert.match(page,/<input id="k" name="password" type="password"/);
 // Not a word about what is behind the form, and nothing to fetch: no address of the API, no name of the game.
 assert.ok(!/стикер|стен|жалоб|игрок|владел|sticker|wall|admin|\/api\/|resend|почт/i.test(page),page.match(/стикер|стен|жалоб|игрок|владел|sticker|wall|admin|\/api\/|resend|почт/i)?.[0]);
 assert.ok(page.length<8000);
 // Every address of the API answers the same, whether there is such a route or not; so does every way of asking.
 const answers=[];
 for(const [route,options] of [['/api/complaints',{}],['/api/complaints?order=new&after='+encodeURIComponent('[1,1,"x"]'),{}],['/api/complaints?after=junk',{}],['/api/complaints/accounts?sticker=legacy-peepo-sad',{}],['/api/complaints/accounts',{}],['/api/no-such-thing',{}],['/api/funnel?key='+KEY,{}],['/api/players?q=x',{headers:{'x-admin-key':KEY}}],['/api/health',{cookie:'__Host-sw_admin='+'a'.repeat(64)}],['/api/health',{cookie:'__Host-sw_admin='+KEY}],
  ['/api/remove',{body:{owner:'someone'}}],['/api/block',{body:{account:'someone',blocked:true}}],['/api/block',{body:{account:'someone',blocked:true,removeComplaints:true}}],['/api/complaints/dismiss',{body:{all:true}}],['/api/health/check',{body:{}}],['/api/alert-test',{body:{}}]]){
  const r=await call(w,route,options);answers.push(r.status+' '+await r.text());
 }
 assert.deepEqual([...new Set(answers)],['401 {"error":"Нужен вход"}']);
 for(const route of ['/app','/admin','/index.html','/catalog.json','/assets/stickers/peepo-6.webp','/logout','/login'])assert.equal((await call(w,route)).status,404,route);
 assert.equal((await call(w,'/logout',{body:{}})).status,404);
 // The key in an address opens nothing, and neither does any method but GET and POST.
 const bare=text=>text.replace(/nonce="[a-f0-9]+"/g,''),keyed=await call(w,'/?key='+KEY);assert.equal(bare(await keyed.text()),bare(page));
 assert.equal(keyed.headers.get('Set-Cookie'),null);
 for(const method of ['PUT','DELETE','PATCH','OPTIONS','HEAD'])assert.equal((await call(w,'/api/remove',{method})).status,404,method);
 // Nothing happened.
 assert.equal(count(w.db,'placements'),1);assert.equal(count(w.db,'accounts','blocked>0'),0);assert.equal(count(w.db,'admin_sessions'),0);
 // Search engines are told to stay away, and that file says nothing either.
 const robots=await call(w,'/robots.txt');assert.equal(await robots.text(),'User-agent: *\nDisallow: /\n');
});

test('every answer forbids caching, indexing, framing and sniffing; pages run only their own script',{skip:!sqlite},async()=>{
 const w=await wall(),cookie=await signIn(w);
 const answers=[await call(w,'/'),await call(w,'/',{cookie}),await call(w,'/api/funnel'),await call(w,'/api/funnel',{cookie}),await call(w,'/nothing'),await call(w,'/login',{body:{key:'wrong'}}),await call(w,'/api/remove',{cookie,body:{},origin:'https://evil.example'}),await call(await wall({ADMIN_KEY:''}),'/')];
 for(const r of answers){
  assert.equal(r.headers.get('Cache-Control'),'no-store');assert.match(r.headers.get('X-Robots-Tag'),/noindex/);assert.equal(r.headers.get('X-Content-Type-Options'),'nosniff');
  assert.equal(r.headers.get('X-Frame-Options'),'DENY');assert.equal(r.headers.get('Referrer-Policy'),'no-referrer');assert.match(r.headers.get('Content-Security-Policy'),/default-src 'none'.*frame-ancestors 'none'/);
  assert.match(r.headers.get('Strict-Transport-Security'),/max-age=\d{7,}/);assert.equal(r.headers.get('Access-Control-Allow-Origin'),null);
 }
 const nonces=[];
 for(const r of [await call(w,'/'),await call(w,'/',{cookie}),await call(w,'/',{cookie})]){
  const page=await r.text(),nonce=r.headers.get('Content-Security-Policy').match(/script-src 'nonce-([a-f0-9]{32})'/)[1];nonces.push(nonce);
  assert.match(r.headers.get('Content-Security-Policy'),new RegExp(`style-src 'nonce-${nonce}'; img-src 'self' ${IMAGE_HOSTS.join(' ')}; connect-src 'self'; form-action 'none'`));
  assert.ok(!/unsafe/.test(r.headers.get('Content-Security-Policy')));
  // Every script and style on the page carries that nonce; nothing is loaded from elsewhere and nothing is inline in a tag.
  assert.deepEqual([...page.matchAll(/<(script|style)\b([^>]*)>/g)].map(m=>m[2]),[` nonce="${nonce}"`,` nonce="${nonce}"`]);
  assert.ok(!/<[^>]+\s(on\w+|style|src|href)=/i.test(page));assert.match(page,/<meta name="robots" content="noindex/);
 }
 assert.equal(new Set(nonces).size,3);
});

test('a wrong key is refused, and guesses from one address run out',{skip:!sqlite},async()=>{
 const w=await wall(),tries=LOGIN_LIMITS[0];
 const wrong=await call(w,'/login',{body:{key:KEY.slice(0,-1)+'x'}});
 assert.equal(wrong.status,403);assert.deepEqual(await wrong.json(),{error:'Ключ не подходит.'});assert.equal(wrong.headers.get('Set-Cookie'),null);
 // Close is not enough, and a key has to be a string: nothing that only turns into the key when compared loosely.
 const near=[KEY+'x',KEY.slice(1),KEY.toUpperCase(),' '+KEY,'',null,true,0,{$ne:1},[KEY],{toString:'x'}];
 for(const [i,key] of near.entries())assert.equal((await call(w,'/login',{body:{key},ip:'198.51.100.'+(100+i)})).status,403,JSON.stringify(key));
 assert.match(await readFile('admin/tools.js','utf8'),/if\(!sameKey\(body\.key,env\.ADMIN_KEY\)\)return json\(\{error:'Ключ не подходит\.'\},403\);/);
 for(let i=1;i<tries;i++)assert.equal((await call(w,'/login',{body:{key:'guess-'+i}})).status,403);
 // The tries are spent: now even the right key is not looked at from this address.
 const late=await call(w,'/login',{body:{key:KEY}});
 assert.equal(late.status,429);assert.ok(Number(late.headers.get('Retry-After'))>0&&Number(late.headers.get('Retry-After'))<=LOGIN_LIMITS[1]/1000);assert.match((await late.json()).error,/Слишком много попыток входа\. Подожди \d+ минут/);
 assert.equal(late.headers.get('Set-Cookie'),null);assert.equal(count(w.db,'admin_sessions'),0);
 // Another address is not affected, and once it has signed in nothing is kept about it at all.
 assert.equal((await call(w,'/login',{body:{key:KEY},ip:'203.0.113.10'})).status,200);
 const rows=w.db.prepare("SELECT owner FROM rate_limits WHERE owner LIKE 'admin-key:%'").all();
 assert.equal(rows.length,1+near.length);for(const r of rows)assert.match(r.owner,/^admin-key:[a-f0-9]{32}$/);
 // What is kept about the others is a plain hash of the address, and on purpose nothing made with the owner's key.
 // A row made with the key would be a way to test guesses of it: whoever holds a copy of the database and knows his
 // own address makes the row's name from each guess at home, as fast as he likes, and the right guess is the one that
 // matches. These rows hold sign-in attempts for an hour at most; the game's own rows keep their secret.
 const keyed=(ip,secret)=>'admin-key:'+createHmac('sha256',secret).update('admin:'+ip).digest('hex').slice(0,32),plain=ip=>'admin-key:'+createHash('sha256').update('admin:'+ip).digest('hex').slice(0,32);
 const addresses=['203.0.113.9',...near.map((_,i)=>'198.51.100.'+(100+i))];
 assert.deepEqual(rows.map(r=>r.owner).sort(),addresses.map(plain).sort());assert.ok(!rows.some(r=>r.owner===plain('203.0.113.10')));
 // The attack itself: the rows and the addresses in hand, the right key among the guesses. No guess matches any row.
 for(const guess of [KEY,KEY.slice(0,-1)+'x',w.game.ADMIN_KEY,''])for(const ip of addresses)assert.ok(!rows.some(r=>r.owner===keyed(ip,guess||'x')),guess);
 // Tools with another key keep the very same row for the same address: nothing of the key is in it.
 const other=await wall({ADMIN_KEY:'another-owners-key-0123456789abcdef'});assert.equal((await call(other,'/login',{body:{key:'not-it'}})).status,403);
 assert.deepEqual(other.db.prepare("SELECT owner FROM rate_limits WHERE owner LIKE 'admin-key:%'").all().map(r=>r.owner),[plain('203.0.113.9')]);
 const tools=await readFile('admin/tools.js','utf8');assert.equal(tools.match(/CF-Connecting-IP/g).length,1);assert.match(tools,/addressKey\('admin:',request\.headers\.get\('CF-Connecting-IP'\)\)/);assert.ok(!/ipBlock/.test(tools));
 // The key is used to see that it is set and to compare it with what was typed, and for nothing else.
 const uses=tools.replace(/^\s*\/\/.*$/gm,'').replace("typeof env.ADMIN_KEY==='string'&&env.ADMIN_KEY.length>=KEY_MIN",'').replace('sameKey(body.key,env.ADMIN_KEY)','');
 assert.equal(tools.match(/env\.ADMIN_KEY/g).length,3);assert.ok(!/env\.ADMIN_KEY/.test(uses));
 // Many guesses at once get the same few tries, not one each.
 const burst=await wall(),answers=await Promise.all(Array.from({length:40},(_,i)=>call(burst,'/login',{body:{key:'guess-number-'+i+'-of-many-guesses'},ip:'198.51.100.7'})));
 assert.equal(answers.filter(r=>r.status===403).length,tries);assert.equal(answers.filter(r=>r.status===429).length,40-tries);
 // A body that is not what the form sends is not a way around the count.
 const odd=await wall();for(const body of ['','[]','"'+KEY+'"','{"key":','null'])assert.equal((await call(odd,'/login',{body,ip:'198.51.100.8'})).status,400,body);
 assert.equal((await call(odd,'/login',{body:{key:KEY},ip:'198.51.100.8'})).status,429);
});

test('the right key takes nothing from the tries and clears the address; a lock ends within the hour; old counters go on any attempt',{skip:!sqlite},async()=>{
 const w=await wall(),tries=LOGIN_LIMITS[0],home='198.51.100.80',rows=()=>w.db.prepare("SELECT * FROM rate_limits WHERE owner LIKE 'admin-key:%'").all();
 const right=()=>call(w,'/login',{body:{key:KEY},ip:home}),wrong=i=>call(w,'/login',{body:{key:'not-the-key-'+i},ip:home});
 // Five tries in ten minutes as before; the long window is an hour, not a day.
 assert.deepEqual(LOGIN_LIMITS,[5,600000,20,3600000]);
 // The owner signs in as often as he likes: three times the tries, from one address, and no counter is left.
 for(let i=0;i<tries*3;i++)assert.equal((await right()).status,200,`sign-in ${i+1}`);
 assert.equal(rows().length,0);
 // His own typos, then the right key: the counter is gone, and the next typos start from nothing. Twice over.
 // (Each time a minute later: one address gets LOGIN_CEILING attempts a minute as far as the counter, right or wrong.)
 for(let round=0;round<2;round++){
  forgetAttempts();
  for(let i=1;i<tries;i++)assert.equal((await wrong(i)).status,403);
  assert.equal(rows().length,1);assert.equal(rows()[0].burst_count,tries-1);
  assert.equal((await right()).status,200);assert.equal(rows().length,0);
 }
 // Somebody at the same address spends the tries. While they are spent the right key is not looked at either, opens
 // nothing and clears nothing.
 const sessions=count(w.db,'admin_sessions');
 for(let i=0;i<tries;i++)assert.equal((await wrong(i)).status,403);
 const locked=await right();assert.equal(locked.status,429);assert.equal(locked.headers.get('Set-Cookie'),null);assert.equal(count(w.db,'admin_sessions'),sessions);
 assert.ok(Number(locked.headers.get('Retry-After'))>0&&Number(locked.headers.get('Retry-After'))<=LOGIN_LIMITS[1]/1000);
 assert.equal(rows()[0].burst_count,tries+1);assert.equal((await right()).status,429);
 // Ten minutes later the owner is in, and the address is clean again.
 w.db.prepare("UPDATE rate_limits SET burst_start=burst_start-? WHERE owner LIKE 'admin-key:%'").run(LOGIN_LIMITS[1]);forgetAttempts();
 assert.equal((await right()).status,200);assert.equal(rows().length,0);
 // A flood of guesses kept up for a second minute: the lock it earns ends within the hour, where it used to last a day.
 // Of each minute's guesses LOGIN_CEILING get as far as the counter, and it is the counter that locks.
 const flood=[];for(let minute=0;minute<2;minute++){forgetAttempts();flood.push(...await Promise.all(Array.from({length:LOGIN_LIMITS[2]+10},(_,i)=>wrong(i))));}
 assert.equal(flood.filter(r=>r.status===403).length,tries);assert.equal(flood.filter(r=>r.status===429).length,flood.length-tries);assert.equal(rows()[0].minute_count,2*LOGIN_CEILING);
 w.db.prepare("UPDATE rate_limits SET burst_start=burst_start-? WHERE owner LIKE 'admin-key:%'").run(LOGIN_LIMITS[1]);forgetAttempts();
 const long=await right();assert.equal(long.status,429);
 assert.ok(Number(long.headers.get('Retry-After'))>LOGIN_LIMITS[1]/1000&&Number(long.headers.get('Retry-After'))<=LOGIN_LIMITS[3]/1000,long.headers.get('Retry-After'));assert.match((await long.json()).error,/Подожди (5\d|60) минут/);
 // Half an hour in, half an hour is left; when the hour is over the right key opens again.
 w.db.prepare("UPDATE rate_limits SET burst_start=burst_start-1800000,minute_start=minute_start-1800000 WHERE owner LIKE 'admin-key:%'").run();
 const half=Number((await right()).headers.get('Retry-After'));assert.ok(half>1700&&half<=1800,String(half));
 w.db.prepare("UPDATE rate_limits SET burst_start=burst_start-1800000,minute_start=minute_start-1800000 WHERE owner LIKE 'admin-key:%'").run();
 assert.equal((await right()).status,200);assert.equal(rows().length,0);
 // Counters whose hour is over go on a failed attempt as well, from any address; those still running stay, and so do
 // the game's own rows, however old.
 const put=w.db.prepare('INSERT INTO rate_limits (owner,burst_start,burst_count,minute_start,minute_count) VALUES (?,?,1,?,1)'),now=Date.now();
 for(const [owner,age] of [['admin-key:'+'0'.repeat(32),LOGIN_LIMITS[3]+60000],['admin-key:'+'1'.repeat(32),3*86400000],['admin-key:'+'2'.repeat(32),LOGIN_LIMITS[3]-60000],['admin-key',3*86400000],['admin-key;x',3*86400000],['some-player',3*86400000],['ip-act:abc',3*86400000],['reports:someone',3*86400000]])put.run(owner,now-age,now-age);
 assert.equal((await call(w,'/login',{body:{key:'one-more-wrong-guess'},ip:'198.51.100.81'})).status,403);
 const left=w.db.prepare('SELECT owner FROM rate_limits ORDER BY owner').all().map(r=>r.owner);
 assert.equal(left.filter(o=>/^admin-key:[a-f0-9]{32}$/.test(o)).length,2);assert.ok(left.includes('admin-key:'+'2'.repeat(32))&&!left.includes('admin-key:'+'0'.repeat(32))&&!left.includes('admin-key:'+'1'.repeat(32)));
 assert.deepEqual(left.filter(o=>!/^admin-key:[a-f0-9]{32}$/.test(o)),['admin-key','admin-key;x','ip-act:abc','reports:someone','some-player']);
 // A body the form would never send is a failed attempt too.
 put.run('admin-key:'+'3'.repeat(32),now-2*LOGIN_LIMITS[3],now-2*LOGIN_LIMITS[3]);
 assert.equal((await call(w,'/login',{body:'{"key":',ip:'198.51.100.82'})).status,400);assert.ok(!w.db.prepare('SELECT 1 AS yes FROM rate_limits WHERE owner=?').get('admin-key:'+'3'.repeat(32)));
});

test('signing in gives a cookie only this address can use; the database keeps a hash; signing out ends it',{skip:!sqlite},async()=>{
 const w=await wall(),r=await call(w,'/login',{body:{key:KEY}}),set=r.headers.get('Set-Cookie');
 assert.match(set,/^__Host-sw_admin=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=43200; Secure$/);
 const cookie=set.split(';')[0],token=cookie.split('=')[1];
 assert.deepEqual(await r.json(),{ok:true});
 // Neither the token nor the key is anywhere in the database.
 const stored=w.db.prepare('SELECT id,expires_at FROM admin_sessions').all();assert.equal(stored.length,1);assert.notEqual(stored[0].id,token);assert.match(stored[0].id,/^[a-f0-9]{64}$/);
 assert.ok(stored[0].expires_at>Date.now()+43000000&&stored[0].expires_at<=Date.now()+43200000);
 for(const t of w.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all())for(const row of w.db.prepare(`SELECT * FROM ${t.name}`).all())assert.ok(!JSON.stringify(row).includes(KEY)&&!JSON.stringify(row).includes(token),t.name);
 const page=await (await call(w,'/',{cookie})).text();assert.match(page,/<title>Инструменты владельца<\/title>/);assert.match(page,/id="tab-complaints"/);
 assert.equal((await call(w,'/api/funnel',{cookie})).status,200);
 // A cookie someone made up, a cookie under the name without the prefix, a session whose time is over.
 assert.equal((await call(w,'/api/funnel',{cookie:'__Host-sw_admin='+stored[0].id})).status,401);
 assert.equal((await call(w,'/api/funnel',{cookie:'sw_admin='+token})).status,401);
 w.db.prepare('UPDATE admin_sessions SET expires_at=?').run(Date.now()-1);assert.equal((await call(w,'/api/funnel',{cookie})).status,401);assert.match(await (await call(w,'/',{cookie})).text(),/type="password"/);
 w.db.prepare('UPDATE admin_sessions SET expires_at=?').run(Date.now()+60000);assert.equal((await call(w,'/api/funnel',{cookie})).status,200);
 // Signing out removes the session itself: the old cookie opens nothing afterwards.
 const out=await call(w,'/logout',{cookie,body:{}});assert.equal(out.status,200);assert.match(out.headers.get('Set-Cookie'),/^__Host-sw_admin=; .*Max-Age=0/);
 assert.equal(count(w.db,'admin_sessions'),0);assert.equal((await call(w,'/api/funnel',{cookie})).status,401);
 // Old sessions do not pile up, and neither do counters of sign-in attempts long past; the game's own counters are not touched.
 const old=w.db.prepare('INSERT INTO rate_limits (owner,burst_start,burst_count,minute_start,minute_count) VALUES (?,?,1,?,1)'),longAgo=Date.now()-3*86400000;
 for(const owner of ['admin-key:'+'0'.repeat(32),'admin-key','admin-key;x','some-player','ip-act:abc'])old.run(owner,longAgo,longAgo);
 for(let i=0;i<SESSIONS_KEPT+3;i++)await signIn(w,'203.0.113.'+(20+i));
 assert.equal(count(w.db,'admin_sessions'),SESSIONS_KEPT);
 assert.deepEqual(w.db.prepare('SELECT owner FROM rate_limits WHERE minute_start=? ORDER BY owner').all(longAgo).map(r=>r.owner),['admin-key','admin-key;x','ip-act:abc','some-player']);
 // A local run over plain http has no Secure cookies; anywhere else plain http is not served at all.
 const local=await call(w,'/login',{body:{key:KEY},base:'http://localhost:4190',origin:'http://localhost:4190'});
 assert.match(local.headers.get('Set-Cookie'),/^sw_admin=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=43200$/);
 assert.equal((await call(w,'/api/funnel',{cookie:local.headers.get('Set-Cookie').split(';')[0],base:'http://localhost:4190'})).status,200);
 const plain=await call(w,'/?key=x',{base:'http://tools.example'});assert.equal(plain.status,308);assert.equal(plain.headers.get('Location'),'https://tools.example/');
 assert.equal((await call(w,'/login',{body:{key:KEY},base:'http://tools.example',origin:'http://tools.example'})).status,400);
});

test('nothing changes except by a POST from the tools\' own page',{skip:!sqlite},async()=>{
 const w=await wall(),cookie=await signIn(w);await stick(w,'victim',9000,9000);
 const body={owner:'victim'},refused=async(options,status=403)=>{const r=await call(w,'/api/remove',{cookie,body,...options});assert.equal(r.status,status,JSON.stringify(options));assert.equal(count(w.db,'placements'),1);};
 // Another site, the game's own address (the same "site" for the cookie), no origin at all, a form's content type.
 await refused({origin:'https://evil.example'});await refused({origin:'https://wall.example'});await refused({origin:'null'});await refused({origin:''});
 await refused({type:'text/plain'});await refused({type:'application/x-www-form-urlencoded'});await refused({type:''});
 await refused({body:'{"owner":"victim","pad":"'+'x'.repeat(BODY_MAX)+'"}'},413);await refused({body:'owner=victim'},400);
 // A GET never changes anything, whatever it carries.
 for(const route of ['/api/remove?owner=victim','/api/block?account=victim&blocked=true','/api/complaints/dismiss?all=true','/logout']){const r=await call(w,route,{cookie});assert.equal(r.status,404,route);}
 assert.equal(count(w.db,'placements'),1);assert.equal(count(w.db,'accounts','blocked>0'),0);assert.equal(count(w.db,'admin_sessions'),1);
 // What is asked for has to make sense: one thing to remove, an id of the right shape.
 for(const bad of [{},{owner:'victim',stickerId:'legacy-peepo-sad'},{placementId:'1 OR 1=1'},{owner:"x' OR '1'='1"},{stickerId:'%'},{owner:['victim']},{id:'victim'}]){const r=await call(w,'/api/remove',{cookie,body:bad});assert.equal(r.status,400,JSON.stringify(bad));}
 assert.equal(count(w.db,'placements'),1);
 assert.deepEqual(await post(w,cookie,'/api/remove',body),{removed:1});assert.equal(count(w.db,'placements'),0);
});

test('complaints come grouped by sticker, with its picture and name, and can be closed',{skip:!sqlite},async()=>{
 const w=await wall(),cookie=await signIn(w);
 assert.deepEqual((({stickers,totalStickers,totalComplaints})=>({stickers,totalStickers,totalComplaints}))(await get(w,cookie,'/api/complaints')),{stickers:[],totalStickers:0,totalComplaints:0});
 for(const [player,stickerId,reason] of [['p1','legacy-peepo-sad','duplicate'],['p2','legacy-peepo-sad','not_meme'],['p3','legacy-peepo-sad','duplicate'],['p1',ODD,'blank_image'],['p1','legacy-doge-wow','wrong_collection'],['p2','legacy-doge-wow','wrong_collection']]){
  await play(w,player,'api/state');assert.equal((await play(w,player,'api/report',{stickerId,reason})).status,200);
 }
 // The same player changing their mind is still one complaint.
 await play(w,'p3','api/report',{stickerId:'legacy-peepo-sad',reason:'blank_image'});
 await stick(w,'p1',9000,9000,SAD);await stick(w,'p2',12000,9000,SAD);
 const list=await get(w,cookie,'/api/complaints');
 assert.equal(list.totalStickers,3);assert.equal(list.totalComplaints,6);
 assert.deepEqual(list.stickers.map(s=>[s.stickerId,s.count,s.onWall]),[['legacy-peepo-sad',3,2],['legacy-doge-wow',2,0],[ODD,1,0]]);
 const [sad,wow,odd]=list.stickers;
 assert.deepEqual(sad.reasons,{duplicate:1,not_meme:1,blank_image:1});assert.deepEqual(wow.reasons,{wrong_collection:2});
 assert.equal(sad.latest,w.db.prepare("SELECT max(created_at) AS t FROM sticker_reports WHERE sticker_id='legacy-peepo-sad'").get().t);
 assert.equal(sad.image,'/assets/stickers/peepo-6.webp');assert.equal(sad.rarity,'common');assert.ok(sad.name&&sad.name!==sad.stickerId);
 assert.match(odd.image,/^https:\/\/cdn\.7tv\.app\//);
 // A name that looks like markup arrives as the text it is, in JSON.
 assert.match(odd.name,/^Chad<br>\?<br>\?<em>/);
 // Closing one sticker's complaints: only those the owner saw. One filed since stays in the queue.
 w.db.prepare("INSERT INTO sticker_reports (id,sticker_id,owner,reason,created_at) VALUES ('late:legacy-peepo-sad','legacy-peepo-sad','late','not_meme',?)").run(sad.latest+5);
 assert.deepEqual(await post(w,cookie,'/api/complaints/dismiss',{stickerId:'legacy-peepo-sad',before:sad.latest}),{dismissed:3});
 assert.deepEqual((await get(w,cookie,'/api/complaints')).stickers.map(s=>[s.stickerId,s.count]),[['legacy-doge-wow',2],['legacy-peepo-sad',1],[ODD,1]]);
 // Closing complaints removes nothing from the wall.
 assert.equal(count(w.db,'placements'),2);
 for(const bad of [{},{stickerId:''},{stickerId:'a b'},{all:'yes'}])assert.equal((await call(w,'/api/complaints/dismiss',{cookie,body:bad})).status,400,JSON.stringify(bad));
 // The moment "up to which" is a number (or a text that reads as one). Anything else in its place is a wrong request,
 // not a database that did not answer: turning such a value into a number can throw.
 for(const before of [{toString:1},{toString:null,valueOf:null},[{toString:1}],[5],{},true]){
  const r=await call(w,'/api/complaints/dismiss',{cookie,body:{stickerId:'legacy-peepo-sad',before}});assert.equal(r.status,400,JSON.stringify(before));assert.deepEqual(await r.json(),{error:'Запрос не разобран'});
 }
 assert.equal(count(w.db,'sticker_reports'),4);
 assert.deepEqual(await post(w,cookie,'/api/complaints/dismiss',{all:true,before:list.now+60000}),{dismissed:4});
 assert.equal(count(w.db,'sticker_reports'),0);
 // The list has an upper bound however many stickers are complained about.
 const insert=w.db.prepare('INSERT INTO sticker_reports (id,sticker_id,owner,reason,created_at) VALUES (?,?,?,?,?)');
 for(let i=0;i<LIMITS.complaints+30;i++)insert.run('flood:'+i,'made-up-'+i,'flood','duplicate',i);
 const flood=await get(w,cookie,'/api/complaints');assert.equal(flood.stickers.length,LIMITS.complaints);assert.equal(flood.totalStickers,LIMITS.complaints+30);
 // A sticker the catalog does not know is shown by its id, without a picture.
 assert.deepEqual([flood.stickers[0].name,flood.stickers[0].image],[flood.stickers[0].stickerId,'']);
});

test('the complaints list has a second order, newest first: a flood on other stickers cannot bury a fresh complaint',{skip:!sqlite},async()=>{
 const w=await wall(),cookie=await signIn(w),insert=w.db.prepare('INSERT INTO sticker_reports (id,sticker_id,owner,reason,created_at) VALUES (?,?,?,?,?)'),more=LIMITS.complaints+10;
 // What the review did: four accounts complain about the same hundred and ten harmless stickers. Then three players
 // complain about a really bad one, and one more about another.
 for(let i=0;i<more;i++)for(let a=0;a<4;a++)insert.run(`flood${a}:fine-${i}`,'fine-'+i,'flood'+a,'blank_image',1000+i);
 for(let a=0;a<3;a++)insert.run(`honest${a}:legacy-peepo-sad`,'legacy-peepo-sad','honest'+a,'not_meme',5000+a);
 insert.run('solo:legacy-doge-wow','legacy-doge-wow','solo','duplicate',6000);
 // By the number of complaints, the default: the flood fills the whole list and the bad sticker is not in it.
 const byCount=await get(w,cookie,'/api/complaints');
 assert.equal(byCount.order,'count');assert.equal(byCount.stickers.length,LIMITS.complaints);assert.equal(byCount.totalStickers,more+2);assert.equal(byCount.totalComplaints,more*4+4);
 assert.ok(byCount.stickers.every(s=>s.count===4&&s.stickerId.startsWith('fine-')));
 // Newest first: it is at the top, with everything the default order tells about a sticker.
 const byNew=await get(w,cookie,'/api/complaints?order=new');
 assert.equal(byNew.order,'new');assert.equal(byNew.stickers.length,LIMITS.complaints);assert.equal(byNew.totalStickers,more+2);assert.equal(byNew.totalComplaints,more*4+4);
 assert.deepEqual(byNew.stickers.slice(0,4).map(s=>[s.stickerId,s.count,s.latest]),[['legacy-doge-wow',1,6000],['legacy-peepo-sad',3,5002],['fine-'+(more-1),4,1000+more-1],['fine-'+(more-2),4,1000+more-2]]);
 assert.deepEqual(byNew.stickers[1].reasons,{not_meme:3});assert.equal(byNew.stickers[1].image,'/assets/stickers/peepo-6.webp');assert.equal(byNew.stickers[1].onWall,0);
 // Complained about at the same moment: the one with more complaints first.
 insert.run('tie:fine-0','fine-0','tie','duplicate',6000);
 assert.deepEqual((await get(w,cookie,'/api/complaints?order=new')).stickers.slice(0,2).map(s=>[s.stickerId,s.count]),[['fine-0',5],['legacy-doge-wow',1]]);
 // Anything else in the parameter is the default order: the request never writes the statement.
 for(const junk of ['','count','NEW','new ','latest DESC','new;DROP TABLE sticker_reports','1']){const d=await get(w,cookie,'/api/complaints?order='+encodeURIComponent(junk));assert.equal(d.order,'count',junk);assert.equal(d.stickers[0].stickerId,'fine-0');}
 assert.equal(count(w.db,'sticker_reports'),more*4+5);
 assert.match(await readFile('admin/tools.js','utf8'),/const order=u\.searchParams\.get\('order'\)==='new'\?'new':'count';/);
 // Through the game itself: rewriting an old complaint does not make it new, so nobody can hold the top of this order.
 const fresh=await wall(),owner=await signIn(fresh),pause=()=>new Promise(r=>setTimeout(r,5));
 for(const [player,stickerId] of [['early','legacy-peepo-sad'],['later','legacy-doge-wow']]){await play(fresh,player,'api/state');assert.equal((await play(fresh,player,'api/report',{stickerId,reason:'duplicate'})).status,200);await pause();}
 const newest=async()=>(await get(fresh,owner,'/api/complaints?order=new')).stickers.map(s=>[s.stickerId,s.reasons]);
 assert.deepEqual(await newest(),[['legacy-doge-wow',{duplicate:1}],['legacy-peepo-sad',{duplicate:1}]]);
 assert.equal((await play(fresh,'early','api/report',{stickerId:'legacy-peepo-sad',reason:'not_meme'})).status,200);
 assert.deepEqual(await newest(),[['legacy-doge-wow',{duplicate:1}],['legacy-peepo-sad',{not_meme:1}]]);
});

test('removing a catalog sticker from the wall bumps every region that loses one, and the world counter once',{skip:!sqlite},async()=>{
 const w=await wall(),cookie=await signIn(w);
 // Three of the complained-about sticker (two of them in one region), and two others that must stay.
 const a=await stick(w,'ann',9100,9100,SAD),b=await stick(w,'ann',9700,9600,SAD),c=await stick(w,'bob',20500,3500,SAD),keep1=await stick(w,'bob',9400,9400+400,'legacy-peepo-smile'),keep2=await stick(w,'cat',27000,27000,'legacy-peepo-tired');
 assert.equal(regionOf(a.x,a.y),regionOf(b.x,b.y));assert.equal(regionOf(a.x,a.y),regionOf(keep1.x,keep1.y));
 const before={world:world(w.db),regions:regions(w.db)},seen=await (await play(w,'dan','api/wall?x=9400&y=9400')).json();
 assert.equal(before.world,5);assert.equal(seen.revision,5);assert.equal(seen.placements.length,3);
 assert.deepEqual(await post(w,cookie,'/api/remove',{stickerId:'legacy-peepo-sad'}),{removed:3});
 assert.deepEqual(w.db.prepare('SELECT id FROM placements ORDER BY layer').all().map(r=>r.id),[keep1.id,keep2.id]);
 // Each region that lost a sticker moved by exactly one (also the one that lost two); the others did not move.
 const after=regions(w.db),lost=[regionOf(a.x,a.y),regionOf(c.x,c.y)];
 for(const region of Object.keys(before.regions).map(Number))assert.equal(after[region],before.regions[region]+(lost.includes(region)?1:0),'region '+region);
 assert.deepEqual(Object.keys(after),Object.keys(before.regions));
 assert.equal(world(w.db),before.world+1);
 // Every open page reads the wall anew and gets it without them, exactly as after a sticker the game removed.
 const now=await (await play(w,'dan','api/wall?x=9400&y=9400')).json();
 assert.deepEqual(now.placements.map(p=>p.id),[keep1.id]);assert.equal(now.revision,before.world+1);
 // The next sticker gets a layer above everything, never one already used.
 const next=await stick(w,'dan',9100,9100);assert.equal(next.layer,before.world+2);assert.equal(world(w.db),before.world+2);
 // Removing what is not there changes nothing at all.
 const still={world:world(w.db),regions:regions(w.db)};
 assert.deepEqual(await post(w,cookie,'/api/remove',{stickerId:'legacy-peepo-sad-not-on-the-wall'}),{removed:0});assert.deepEqual(await post(w,cookie,'/api/remove',{placementId:id()}),{removed:0});
 assert.deepEqual({world:world(w.db),regions:regions(w.db)},still);
 // One particular sticker by its id; then everything of one player.
 assert.deepEqual(await post(w,cookie,'/api/remove',{placementId:keep2.id}),{removed:1});
 assert.equal(regions(w.db)[regionOf(27000,27000)],still.regions[regionOf(27000,27000)]+1);assert.equal(world(w.db),still.world+1);
 await stick(w,'bob',3000,3000,'legacy-peepo-smile');
 assert.deepEqual(await post(w,cookie,'/api/remove',{owner:'bob'}),{removed:2});
 assert.deepEqual(w.db.prepare('SELECT owner FROM placements').all().map(r=>r.owner),['dan']);
});

test('the regions bumped are the game\'s own regions, to the very edges of the wall',{skip:!sqlite},async()=>{
 const w=await wall(),points=[[0,0],[.5,999.9],[999.999,1000],[1000,999.999],[1000.0001,1000.0001],[15999.99,16000],[16000,15999.99],[31000,31999.9],[31999.999,0.001],[32000,32000],[12345.678,23456.789],[500,31500],[31500,500]];
 for(let i=0;i<200;i++)points.push([Math.random()*32000,Math.random()*32000]);
 const insert=w.db.prepare("INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) VALUES (?,'legacy-peepo-sad','edge',?,?,92,0,30,30,0,0,?)");
 points.forEach(([x,y],i)=>insert.run('edge-'+i,x,y,i+1));
 assert.equal(await removePlacements(w.DB,'owner','edge'),points.length);
 const expected={};for(const [x,y] of points)expected[regionOf(x,y)]=1;
 assert.deepEqual(regions(w.db),expected);assert.equal(world(w.db),1);
});

test('a sticker being placed against one that is removed meanwhile is decided again from the wall as it now is',{skip:!sqlite},async()=>{
 const w=await wall();await play(w,'attacker','api/state');hand(w,'attacker','legacy-peepo-smile');
 const target=await stick(w,'owner-of-it',9000,9000,SAD);w.db.prepare('UPDATE placements SET shield_until=0 WHERE id=?').run(target.id);
 // The owner's removal lands after the game has read the wall and decided, just before it commits.
 const batch=w.DB.batch;let removed=null;
 w.DB.batch=async list=>{if(removed===null&&list.some(s=>/INSERT OR IGNORE INTO actions/.test(s.sql))){removed=0;removed=await removePlacements({prepare:w.DB.prepare,batch},'sticker_id','legacy-peepo-sad');}return batch(list);};
 const r=await play(w,'attacker','api/place',{requestId:id(),stickerId:'legacy-peepo-smile',x:9010,y:9010}),answer=await r.json();
 assert.equal(removed,1);assert.equal(r.status,200);
 // Decided against the old wall it would have been an attack: a copy spent, coins paid for a sticker that is gone, nothing placed.
 assert.equal(answer.kind,'place',JSON.stringify(answer));assert.equal(answer.bounty,undefined);assert.equal(answer.balance,500);
 assert.deepEqual(w.db.prepare('SELECT id,owner,hp FROM placements').all().map(p=>({...p})),[{id:answer.placement.id,owner:'attacker',hp:30}]);
 // The guard that caught it is the region version the removal moved.
 assert.ok(regionsAround(9010,9010).includes(regionOf(target.x,target.y)));
});

test('finding a sticker on the wall: by place, by name, by player, by its id — and from there its owner',{skip:!sqlite},async()=>{
 const w=await wall(),cookie=await signIn(w);
 await play(w,'ann','api/state');await play(w,'ann','api/nick',{nick:'Аня_Стена'});await play(w,'bob','api/state');await play(w,'bob','api/nick',{nick:'bob_the_2nd'});
 const a=await stick(w,'ann',9000,9000,SAD),b=await stick(w,'bob',9000+NEAR_REACH-10,9000,'legacy-peepo-smile'),far=await stick(w,'bob',9000+NEAR_REACH+200,9000,'legacy-peepo-tired');
 // What the game shows under the pointer is X, Y and the nickname. The place leads to the sticker and its owner.
 const near=await get(w,cookie,'/api/placements?x=9004&y=8997');
 assert.deepEqual(near.placements.map(p=>p.id),[a.id,b.id]);
 assert.deepEqual((({id,stickerId,owner,ownerNick,ownerBlocked,x,y,hp,maxHp,image})=>({id,stickerId,owner,ownerNick,ownerBlocked,x,y,hp,maxHp,image}))(near.placements[0]),{id:a.id,stickerId:'legacy-peepo-sad',owner:'ann',ownerNick:'Аня_Стена',ownerBlocked:false,x:9000,y:9000,hp:30,maxHp:30,image:'/assets/stickers/peepo-6.webp'});
 assert.deepEqual((await get(w,cookie,'/api/placements?x=100&y=100')).placements,[]);
 for(const bad of ['x=1','x=a&y=b','y=5','x=1e9&y=1',''])assert.equal((await call(w,'/api/placements?'+bad,{cookie})).status,400,bad);
 // By the id of the sticker on the wall, by catalog sticker, by player.
 assert.deepEqual((await get(w,cookie,'/api/placements?id='+far.id)).placements.map(p=>[p.id,p.owner]),[[far.id,'bob']]);
 assert.deepEqual((await get(w,cookie,'/api/placements?id='+id())).placements,[]);
 const bySticker=await get(w,cookie,'/api/placements?sticker=legacy-peepo-sad');assert.equal(bySticker.total,1);assert.equal(bySticker.sticker.image,'/assets/stickers/peepo-6.webp');assert.deepEqual(bySticker.placements.map(p=>p.id),[a.id]);
 const byOwner=await get(w,cookie,'/api/placements?owner=bob');assert.equal(byOwner.total,2);assert.equal(byOwner.player.nick,'bob_the_2nd');assert.deepEqual(byOwner.placements.map(p=>p.id).sort(),[b.id,far.id].sort());
 // By a piece of the sticker's name: only stickers that are on the wall now.
 const book=await stickerBook(w.admin),name=book.get('legacy-peepo-smile').name;
 const named=await get(w,cookie,'/api/stickers?name='+encodeURIComponent(name.slice(0,Math.max(2,name.length-1)).toUpperCase()));
 assert.ok(named.stickers.some(s=>s.stickerId==='legacy-peepo-smile'&&s.onWall===1));assert.ok(named.stickers.every(s=>s.onWall>0));assert.ok(named.stickers.length<=LIMITS.stickers);
 assert.deepEqual((await get(w,cookie,'/api/stickers?name=legacy-peepo-tired')).stickers.map(s=>[s.stickerId,s.onWall]),[['legacy-peepo-tired',1]]);
 assert.equal((await call(w,'/api/stickers?name=a',{cookie})).status,400);
 // Players: by a piece of the nickname in any usual spelling, by the whole id, by its first characters. Never by a wildcard.
 const found=async q=>(await get(w,cookie,'/api/players?q='+encodeURIComponent(q))).players.map(p=>p.id);
 assert.deepEqual(await found('Аня_Стена'),['ann']);assert.deepEqual(await found('аня_'),['ann']);assert.deepEqual(await found('BOB_THE'),['bob']);assert.deepEqual(await found('bob'),['bob']);assert.deepEqual(await found('ann'),['ann']);
 for(const wild of ['%%','__','%_%','a%b',"' OR 1=1 --"])assert.deepEqual(await found(wild),[],wild);
 assert.equal((await call(w,'/api/players?q=a',{cookie})).status,400);
 const long='f'.repeat(40)+'0'.repeat(24);w.db.prepare("INSERT INTO accounts (id,balance,inventory,nick) VALUES (?,7,'{}','Долгий')").run(long);
 assert.deepEqual(await found(long.slice(0,12)),[long]);assert.deepEqual(await found(long.slice(0,7)),[]);
 const ann=(await get(w,cookie,'/api/players?q=ann')).players[0];
 assert.deepEqual(ann,{id:'ann',nick:'Аня_Стена',balance:500,blocked:0,since:new Date().toISOString().slice(0,10),onWall:1,streak:0,questCoins:0});
 // Lists stay short however many match.
 const add=w.db.prepare("INSERT INTO accounts (id,balance,inventory,nick) VALUES (?,0,'{}',?)");for(let i=0;i<LIMITS.players+15;i++)add.run('crowd-'+i,'Толпа_'+i);
 assert.equal((await found('Толпа')).length,LIMITS.players);
 const many=w.db.prepare("INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) VALUES (?,'legacy-cat-stare','crowd-0',?,5000,92,0,30,30,0,?,?)");
 for(let i=0;i<LIMITS.placements+25;i++)many.run('many-'+i,5000+i,i,1000+i);
 const crowded=await get(w,cookie,'/api/placements?sticker=legacy-cat-stare');assert.equal(crowded.placements.length,LIMITS.placements);assert.equal(crowded.total,LIMITS.placements+25);
 assert.equal((await get(w,cookie,'/api/placements?x=5100&y=5000')).placements.length,LIMITS.near);
});

test('blocking a player: the game refuses every action with a plain message, reading still works, unblocking restores',{skip:!sqlite},async()=>{
 const w=await wall(),cookie=await signIn(w),me='troublemaker';
 await play(w,me,'api/state');await play(w,me,'api/nick',{nick:'Вредина'});
 const mine=await stick(w,me,9000,9000),other=await stick(w,me,20000,20000,'legacy-peepo-smile');await stick(w,'bystander',25000,25000);
 const cases=(await (await play(w,me,'api/catalog')).json()).collections.sort((x,y)=>x.cost-y.cost),[spare]=await holds(w,me);
 const blocked=await post(w,cookie,'/api/block',{account:me,blocked:true});
 assert.equal(blocked.removed,0);assert.equal(blocked.player.id,me);assert.ok(blocked.player.blocked>Date.now()-5000);assert.equal(blocked.player.onWall,2);
 const before={account:{...w.db.prepare('SELECT balance,inventory,nick,charge_at,daily_day,revision FROM accounts WHERE id=?').get(me)},placements:count(w.db,'placements'),reports:count(w.db,'sticker_reports')};
 for(const [route,body] of [['api/place',{requestId:id(),stickerId:spare,x:5000,y:5000}],['api/open',{requestId:id(),collectionId:cases[0].id}],['api/charge',{requestId:id()}],['api/daily',{requestId:id()}],['api/extend',{requestId:id(),placementId:mine.id}],['api/nick',{nick:'Невинный'}],['api/report',{stickerId:'legacy-peepo-sad',reason:'duplicate'}]]){
  const r=await play(w,me,route,body);assert.equal(r.status,403,route);
  assert.deepEqual(await r.json(),{error:'Этот аккаунт заблокирован за нарушение правил. Смотреть стену можно, клеить и открывать кейсы — нельзя.'},route);
 }
 assert.deepEqual({account:{...w.db.prepare('SELECT balance,inventory,nick,charge_at,daily_day,revision FROM accounts WHERE id=?').get(me)},placements:count(w.db,'placements'),reports:count(w.db,'sticker_reports')},before);
 // Looking is still allowed: the wall, the player's own state, the lists, the catalog.
 const state=await play(w,me,'api/state');assert.equal(state.status,200);assert.equal((await state.json()).nick,'Вредина');
 assert.equal((await (await play(w,me,'api/wall?x=9000&y=9000')).json()).placements.length,1);
 assert.equal((await play(w,me,'api/leaders',{})).status,200);assert.equal((await play(w,me,'api/catalog')).status,200);
 // Everyone else plays on.
 assert.equal((await play(w,'bystander','api/nick',{nick:'Мимо_шёл'})).status,200);
 // The tools show who is blocked; blocking again keeps the first date.
 assert.deepEqual((await get(w,cookie,'/api/players?blocked=1')).players.map(p=>[p.id,p.blocked]),[[me,blocked.player.blocked]]);
 assert.equal((await get(w,cookie,'/api/placements?owner='+me)).placements.every(p=>p.ownerBlocked),true);
 await new Promise(r=>setTimeout(r,3));assert.equal((await post(w,cookie,'/api/block',{account:me,blocked:true})).player.blocked,blocked.player.blocked);
 // Unblocked, the player acts again.
 assert.equal((await post(w,cookie,'/api/block',{account:me,blocked:false})).player.blocked,0);
 assert.equal((await play(w,me,'api/nick',{nick:'Исправился'})).status,200);assert.equal((await play(w,me,'api/charge',{requestId:id()})).status,200);
 assert.deepEqual((await get(w,cookie,'/api/players?blocked=1')).players,[]);
 // Blocked and swept in one step: the stickers go the way any removal does, and only this player's.
 const marks={world:world(w.db),regions:regions(w.db)},swept=await post(w,cookie,'/api/block',{account:me,blocked:true,removeStickers:true});
 assert.equal(swept.removed,2);assert.equal(swept.player.onWall,0);assert.ok(swept.player.blocked>0);
 assert.deepEqual(w.db.prepare('SELECT owner FROM placements').all().map(r=>r.owner),['bystander']);
 assert.equal(world(w.db),marks.world+1);for(const p of [mine,other])assert.equal(regions(w.db)[regionOf(p.x,p.y)],marks.regions[regionOf(p.x,p.y)]+1);
 assert.equal(regions(w.db)[regionOf(25000,25000)],marks.regions[regionOf(25000,25000)]);
 // Unblocking never sweeps, and a player who is not there is not found.
 assert.equal((await post(w,cookie,'/api/block',{account:'bystander',blocked:false,removeStickers:true})).removed,0);assert.equal(count(w.db,'placements'),1);
 for(const bad of [{account:'nobody-like-this',blocked:true},{account:me},{account:me,blocked:'true'},{account:'',blocked:true},{blocked:true}])assert.equal((await call(w,'/api/block',{cookie,body:bad})).status,400,JSON.stringify(bad));
});

test('the game\'s server has one check for a blocked account, and a database without the column blocks nobody',{skip:!sqlite},async()=>{
 const source=await readFile('worker/index.js','utf8');
 // Two checks since 11 November 2026: the site's actions, and a purchase started from the Telegram bot (no session).
 assert.equal(source.match(/blocked/g).length,4);assert.match(source,/if\(a\.blocked\)return \{error:'Этот аккаунт заблокирован/);
 assert.match(source,/await limited\(owner\);\n(?:\s*\/\/[^\n]*\n)*\s*if\(a\.blocked&&u\.pathname!=='\/api\/leaders'\)fail\('Этот аккаунт заблокирован[^']+',403\);/);
 const w=await wall();await play(w,'early','api/state');
 w.db.exec('DROP INDEX accounts_blocked');w.db.exec('ALTER TABLE accounts DROP COLUMN blocked');
 await stick(w,'early',9000,9000);assert.equal((await play(w,'early','api/nick',{nick:'Ранний'})).status,200);
});

test('the step counters are the game\'s own: the same report over the same database, and the game has no door to it',{skip:!sqlite},async()=>{
 const w=await wall(),cookie=await signIn(w);
 await play(w,'one','api/state');await play(w,'two','api/state');await stick(w,'one',9000,9000);await play(w,'two','api/nick',{nick:'Второй'});
 w.db.prepare("INSERT INTO funnel (day,step,count) VALUES ('2000-01-01','visited',99)").run();
 // What the game's counters hold, read by the function both workers share and put through JSON as an answer would be.
 const theirs=JSON.parse(JSON.stringify(await funnelReport(w.DB,Date.now()))),ours=await get(w,cookie,'/api/funnel');
 assert.deepEqual(ours,theirs);
 for(const key of [w.game.ADMIN_KEY,KEY])assert.equal((await play(w,'one','api/funnel',null,{'x-admin-key':key})).status,404);
 assert.deepEqual(Object.fromEntries(ours.rows.map(r=>[r.step,r.count])),{visited:2,verified:2,first_sticker:1,nick_changed:1});assert.equal(ours.days,30);
});

test('sticker pictures kept with the game are handed out by the tools themselves, and only to the owner',{skip:!sqlite},async()=>{
 const w=await wall(),cookie=await signIn(w);
 const picture=await call(w,'/assets/stickers/peepo-6.webp',{cookie});
 assert.equal(picture.status,200);assert.deepEqual(Buffer.from(await picture.arrayBuffer()),await readFile('public/assets/stickers/peepo-6.webp'));assert.equal(picture.headers.get('X-Content-Type-Options'),'nosniff');
 assert.equal((await call(w,'/assets/stickers/peepo-6.webp')).status,404);
 // Nothing else of the folder is served, signed in or not: not the catalog, not the game's own pages and scripts.
 for(const route of ['/catalog.json','/index.html','/app.js','/rules.js','/assets/stickers/','/assets/../catalog.json','/assets/%2e%2e/catalog.json','/assets/stickers/nothing-here.webp','/privacy.html'])assert.equal((await call(w,route,{cookie})).status,404,route);
 // Every picture the catalog names is either such a file or on a host the page is allowed to load from.
 const book=await stickerBook(w.admin),lists=await Promise.all(['catalog.json','retired-catalog.json'].map(f=>readFile('public/'+f,'utf8').then(JSON.parse)));
 assert.equal(book.size,new Set(lists.flat().map(s=>s.id)).size);
 for(const [sticker,s] of book)assert.ok(/^\/assets\/[\w\-./]+\.(webp|png|gif|jpe?g|avif)$/i.test(s.image)||IMAGE_HOSTS.some(h=>s.image.startsWith(h+'/')),sticker+' '+s.image);
});

test('the pages hold no data and their script never writes markup',async()=>{
 for(const script of SCRIPTS){
  new Function(script);
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|setAttribute\('on|\.html\(|srcdoc|javascript:/.test(script));
  assert.ok(!script.includes('</'));
 }
 const [,app]=SCRIPTS;
 // Every element is made by one helper that puts text in as text; the only attributes it is given are written in the script.
 assert.match(app,/if\(k==='class'\)n\.className=v;else if\(k==='text'\)n\.textContent=v;/);
 assert.ok(!/setAttribute\((?!k,String\(v\)\)|'aria-selected'|'aria-pressed')/.test(app),app.match(/setAttribute\([^)]*\)/g).join(' '));
 // The key is typed into a password field and sent in the body of a POST; the form can submit nowhere by itself.
 const sign=signInPage('n');assert.match(sign,/<form id="f" method="post"/);assert.match(SCRIPTS[0],/fetch\('\/login',\{method:'POST',headers:\{'Content-Type':'application\/json'\},body:JSON\.stringify\(\{key:key\.value\}\)/);
 assert.ok(!/localStorage|sessionStorage|document\.cookie|location\.(href|search)/.test(SCRIPTS.join('')));
 // Removing and blocking ask first.
 for(const piece of ["if(!await ask(question,'Убрать со стены'))return;","if(blocked){\n  const yes=await ask(","if(!yes)return;removeComplaints=yes.option;"])assert.ok(app.includes(piece),piece);
 assert.ok(appPage('n').includes('<dialog id="confirm">'));
});

// ---- After the re-check of the security fixes: what it left to do.

test('a flood of sign-in attempts from one address gets as far as the database a bounded number of times a minute; the counter there stays the lock',{skip:!sqlite},async()=>{
 const w=await wall(),ip='198.51.100.90',tries=LOGIN_LIMITS[0],flood=500;
 // Twenty a minute: more than the owner ever sends, and no more row writes than that from an address that floods.
 assert.ok(LOGIN_CEILING>=2*tries&&LOGIN_CEILING<=60);
 const sqls=[],prepare=w.DB.prepare;w.DB.prepare=sql=>{sqls.push(sql);return prepare(sql);};
 const codes={};let last;for(let i=0;i<flood;i++){last=await call(w,'/login',{body:{key:'guess-number-'+i},ip});codes[last.status]=(codes[last.status]||0)+1;}
 assert.deepEqual(codes,{403:tries,429:flood-tries});
 // What the flood cost: the counter moved once for each attempt the ceiling let through (and the sweep ran for the
 // few that were tried). It used to be one row written for every request, refused or not.
 const counter="INSERT INTO rate_limits",moved=sqls.filter(sql=>sql.startsWith(counter)).length;
 assert.equal(moved,LOGIN_CEILING);assert.equal(sqls.length,LOGIN_CEILING+tries);assert.deepEqual([...new Set(sqls.filter(sql=>!sql.startsWith(counter)))],["DELETE FROM rate_limits WHERE owner>='admin-key:' AND owner<'admin-key;' AND minute_start<?"]);
 assert.deepEqual(w.db.prepare("SELECT burst_count,minute_count FROM rate_limits WHERE owner LIKE 'admin-key:%'").all().map(r=>({...r})),[{burst_count:LOGIN_CEILING,minute_count:LOGIN_CEILING}]);
 // The refusal from memory reads like the lock's own, with a wait inside the minute and the usual headers.
 assert.deepEqual(await last.json(),{error:'Слишком много попыток входа. Подожди 1 минуту и попробуй снова.'});
 assert.ok(Number(last.headers.get('Retry-After'))>=1&&Number(last.headers.get('Retry-After'))<=60);assert.equal(last.headers.get('Set-Cookie'),null);assert.equal(last.headers.get('Cache-Control'),'no-store');assert.equal(last.headers.get('X-Content-Type-Options'),'nosniff');
 // Past the ceiling the database is asked nothing, whatever is sent: the right key is not looked at either.
 sqls.length=0;
 for(const body of [{key:KEY},{key:'x'},'{"key":','[]'])assert.equal((await call(w,'/login',{body,ip})).status,429);
 assert.deepEqual(sqls,[]);assert.equal(count(w.db,'admin_sessions'),0);
 // The rest of an IPv6 /64 is one address; another address signs in as ever.
 for(let i=0;i<LOGIN_CEILING;i++)await call(w,'/login',{body:{key:'guess-'+i},ip:'2001:db8:4:4::'+(i+1).toString(16)});
 assert.deepEqual(await (await call(w,'/login',{body:{key:KEY},ip:'2001:db8:4:4:ffff::9'})).json(),{error:'Слишком много попыток входа. Подожди 1 минуту и попробуй снова.'});
 assert.equal((await call(w,'/login',{body:{key:KEY},ip:'2001:db8:4:5::1'})).status,200);assert.equal((await call(w,'/login',{body:{key:KEY},ip:'198.51.100.91'})).status,200);
 // A request that is not the form's own (another origin, not JSON) never gets to the sign-in and is not counted.
 w.DB.prepare=prepare;
 for(let i=0;i<LOGIN_CEILING+10;i++){assert.equal((await call(w,'/login',{body:{key:KEY},ip:'198.51.100.92',origin:'https://evil.example'})).status,403);assert.equal((await call(w,'/login',{body:{key:KEY},ip:'198.51.100.92',type:'text/plain'})).status,403);}
 assert.equal((await call(w,'/login',{body:{key:KEY},ip:'198.51.100.92'})).status,200);
 // A minute later the memory is clean, and the lock in the database is not: it is the one that holds, for its own time
 // (this attempt is the twenty-first the counter has seen within the hour).
 forgetAttempts();const locked=await call(w,'/login',{body:{key:KEY},ip});
 assert.equal(locked.status,429);assert.ok(Number(locked.headers.get('Retry-After'))>LOGIN_LIMITS[1]/1000&&Number(locked.headers.get('Retry-After'))<=LOGIN_LIMITS[3]/1000,locked.headers.get('Retry-After'));assert.match((await locked.json()).error,/Подожди (5\d|60) минут/);
 // The owner himself, at a clean address, as often as a person can: the right key never spends the tries, only the minute's ceiling.
 for(let i=0;i<LOGIN_CEILING;i++)assert.equal((await call(w,'/login',{body:{key:KEY},ip:'198.51.100.93'})).status,200,`sign-in ${i+1}`);
 assert.equal((await call(w,'/login',{body:{key:KEY},ip:'198.51.100.93'})).status,429);forgetAttempts();assert.equal((await call(w,'/login',{body:{key:KEY},ip:'198.51.100.93'})).status,200);
});

test('the complaints list comes a page at a time, in both orders: every sticker once and none skipped, whatever is filed or closed meanwhile',{skip:!sqlite},async()=>{
 const w=await wall(),cookie=await signIn(w),insert=w.db.prepare('INSERT INTO sticker_reports (id,sticker_id,owner,reason,created_at) VALUES (?,?,?,?,?)');
 // A flood as the review made it, bigger: 260 harmless stickers with two to four complaints each from a handful of
 // accounts, many of them equal in count and in time. And the two real ones, older and with fewer complaints: in
 // either order they are on the third page, where the owner could not get before.
 const stickers=[];
 for(let i=0;i<260;i++){const id='fine-'+String(i).padStart(3,'0'),n=2+i%3,latest=1000+Math.floor(i/4);stickers.push({id,n,latest});for(let a=0;a<n;a++)insert.run(`flood${a}:${id}`,id,'flood'+a,'blank_image',a?latest-1-a:latest);}
 for(let a=0;a<2;a++)insert.run(`honest${a}:legacy-peepo-sad`,'legacy-peepo-sad','honest'+a,'not_meme',500+a);insert.run('solo:legacy-doge-wow','legacy-doge-wow','solo','duplicate',400);
 stickers.push({id:'legacy-peepo-sad',n:2,latest:501},{id:'legacy-doge-wow',n:1,latest:400});
 const byId=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0,expected={count:[...stickers].sort((a,b)=>b.n-a.n||b.latest-a.latest||byId(a,b)),new:[...stickers].sort((a,b)=>b.latest-a.latest||b.n-a.n||byId(a,b))};
 assert.ok(stickers.some((a,i)=>stickers.some((b,j)=>i!==j&&a.n===b.n&&a.latest===b.latest)),'some stickers are equal in everything but the id');
 assert.notDeepEqual(expected.count.map(s=>s.id),expected.new.map(s=>s.id));
 const page=(order,after)=>get(w,cookie,'/api/complaints?'+new URLSearchParams({...(order==='new'?{order}:{}),...(after?{after}:{})}));
 for(const order of ['count','new']){
  const pages=[];let after='';do{pages.push(await page(order,after));after=pages.at(-1).next;}while(after&&pages.length<10);
  // Three pages, none longer than the limit, the last one saying it is the last.
  assert.deepEqual(pages.map(d=>d.stickers.length),[LIMITS.complaints,LIMITS.complaints,62],order);assert.deepEqual(pages.map(d=>!!d.next),[true,true,false]);
  for(const d of pages)assert.deepEqual([d.order,d.limit,d.totalStickers,d.totalComplaints],[order,LIMITS.complaints,262,count(w.db,'sticker_reports')]);
  // Together they are the one long list in its order: every sticker once, with everything the first page tells about it.
  const all=pages.flatMap(d=>d.stickers);
  assert.deepEqual(all.map(s=>[s.stickerId,s.count,s.latest]),expected[order].map(s=>[s.id,s.n,s.latest]),order);
  assert.ok(!pages[0].stickers.some(s=>s.stickerId.startsWith('legacy-'))&&!pages[1].stickers.some(s=>s.stickerId.startsWith('legacy-')));
  const sad=pages[2].stickers.find(s=>s.stickerId==='legacy-peepo-sad');assert.deepEqual([sad.count,sad.reasons,sad.image,sad.onWall],[2,{not_meme:2},'/assets/stickers/peepo-6.webp',0]);
 }
 // The owner has the first page on screen. Meanwhile the flood goes on: new stickers that belong at the very top, one
 // more complaint on a sticker of the first page; and he closes the complaints of another one there.
 for(const order of ['count','new']){
  const first=await page(order),seen=first.stickers.map(s=>s.stickerId),rest=expected[order].slice(LIMITS.complaints).map(s=>s.id);
  for(let i=0;i<7;i++)for(let a=0;a<6;a++)insert.run(`late${a}:${order}-top-${i}`,`${order}-top-${i}`,'late'+a,'duplicate',9000+i);
  insert.run(`more-${order}:${seen[10]}`,seen[10],'more','duplicate',9500);
  assert.equal((await post(w,cookie,'/api/complaints/dismiss',{stickerId:seen[20],before:first.now+1})).dismissed>0,true);
  // The next page begins exactly where the first one ended: nothing of it is shown again, nothing after it is skipped.
  const second=await page(order,first.next);
  assert.deepEqual(second.stickers.map(s=>s.stickerId),rest.slice(0,LIMITS.complaints),order);
  const third=await page(order,second.next);assert.deepEqual(third.stickers.map(s=>s.stickerId),rest.slice(LIMITS.complaints));assert.equal(third.next,'');
  // (The other order starts from the same queue, less the sticker whose complaints were closed.)
  w.db.prepare("DELETE FROM sticker_reports WHERE sticker_id LIKE ? OR id LIKE 'more-%'").run(order+'-top-%');
  expected.count=expected.count.filter(s=>s.id!==seen[20]);expected.new=expected.new.filter(s=>s.id!==seen[20]);
 }
 // The mark of a page is three plain values and is bound like any other: junk is refused in words, and a mark written
 // to look like a statement is only a sticker's id that sorts somewhere.
 const rows=count(w.db,'sticker_reports');
 for(const junk of ['x','[]','{}','null','[4,1000]','[4,1000,"a","b"]','["4",1000,"a"]','[4,"1000","a"]','[4,1000,7]','[4,1000,""]','[0,1000,"a"]','[4.5,1000,"a"]','[1e400,1000,"a"]','[4,1e400,"a"]','[4,1000,"'+'a'.repeat(201)+'"]','[4,1000,"a"]'+' '.repeat(400),'[4,1000,"a"];DROP TABLE sticker_reports','4,1000,a']){
  const r=await call(w,'/api/complaints?after='+encodeURIComponent(junk),{cookie});assert.equal(r.status,400,junk);assert.deepEqual(await r.json(),{error:'Не получилось продолжить список. Нажми «Обновить».'});
 }
 for(const order of ['count','new']){
  const sly=await page(order,JSON.stringify([3,1040,"x' OR '1'='1"]));assert.ok(sly.stickers.length>0&&sly.stickers.length<=LIMITS.complaints);
  assert.ok(sly.stickers.every(s=>order==='new'?s.latest<1040||(s.latest===1040&&s.count<3):s.count<3||(s.count===3&&s.latest<1040)),order);
 }
 assert.equal(count(w.db,'sticker_reports'),rows);
 // No mark, or an empty one, is the first page; a mark past the end is an empty page that says it is the last.
 assert.deepEqual((await get(w,cookie,'/api/complaints?after=')).stickers.slice(0,3).map(s=>s.stickerId),expected.count.slice(0,3).map(s=>s.id));
 const end=await page('count',JSON.stringify([1,0,'zzz']));assert.deepEqual([end.stickers,end.next,end.totalStickers],[[],'',expected.count.length]);
 // The statement is written here whole: only the order chosen between two, never a piece of the request.
 const source=await readFile('admin/tools.js','utf8');assert.match(source,/const after=pageMark\(u\.searchParams\.get\('after'\)\),\[first,second\]=order==='new'\?\['max\(created_at\)','count\(\*\)'\]:\['count\(\*\)','max\(created_at\)'\]/);
 assert.match(source,/\.bind\(\.\.\.mark,LIMITS\.complaints\+1\)/);
});

test('who complained about a sticker: the latest accounts with nick, reason and date, fifty at most, and how many complaints each has filed',{skip:!sqlite},async()=>{
 const w=await wall(),cookie=await signIn(w),insert=w.db.prepare('INSERT INTO sticker_reports (id,sticker_id,owner,reason,created_at) VALUES (?,?,?,?,?)'),pause=()=>new Promise(r=>setTimeout(r,3));
 // Through the game: two honest players and one that files complaints by the dozen, all on one sticker among others.
 for(const [player,nick] of [['ann','Аня_Стена'],['bob','Боб_2'],['spam','Спамер_1']]){await play(w,player,'api/state');assert.equal((await play(w,player,'api/nick',{nick})).status,200);}
 for(const [player,reason] of [['ann','not_meme'],['spam','blank_image'],['bob','duplicate']]){assert.equal((await play(w,player,'api/report',{stickerId:'legacy-peepo-sad',reason})).status,200);await pause();}
 for(let i=0;i<24;i++)insert.run('spam:fine-'+i,'fine-'+i,'spam','blank_image',2000+i);
 assert.equal((await play(w,'bob','api/report',{stickerId:'legacy-doge-wow',reason:'duplicate'})).status,200);
 const filedAt=player=>w.db.prepare("SELECT created_at AS t FROM sticker_reports WHERE id=?").get(player+':legacy-peepo-sad').t;
 const who=await get(w,cookie,'/api/complaints/accounts?sticker=legacy-peepo-sad');
 // The newest complaint first. The flooding account stands out by its count, and its id is there to block it by.
 assert.deepEqual(who.accounts,[{account:'bob',nick:'Боб_2',known:true,blocked:0,reason:'duplicate',at:filedAt('bob'),filed:2},{account:'spam',nick:'Спамер_1',known:true,blocked:0,reason:'blank_image',at:filedAt('spam'),filed:25},{account:'ann',nick:'Аня_Стена',known:true,blocked:0,reason:'not_meme',at:filedAt('ann'),filed:1}]);
 assert.deepEqual([who.total,who.limit,who.sticker.stickerId,who.sticker.image],[3,LIMITS.complainers,'legacy-peepo-sad','/assets/stickers/peepo-6.webp']);assert.equal(LIMITS.complainers,50);
 // An account already blocked is shown as such; a complaint whose account is not there any more is still listed.
 const blocked=(await post(w,cookie,'/api/block',{account:'bob',blocked:true})).player.blocked;insert.run('ghost:legacy-peepo-sad','legacy-peepo-sad','ghost','wrong_collection',filedAt('bob')+60000);
 const again=await get(w,cookie,'/api/complaints/accounts?sticker=legacy-peepo-sad');
 assert.deepEqual(again.accounts.slice(0,2),[{account:'ghost',nick:'',known:false,blocked:0,reason:'wrong_collection',at:filedAt('bob')+60000,filed:1},{account:'bob',nick:'Боб_2',known:true,blocked,reason:'duplicate',at:filedAt('bob'),filed:2}]);assert.equal(again.total,4);
 // A nickname or a reason written like markup arrives as the text it is.
 w.db.prepare("INSERT INTO accounts (id,balance,inventory,nick) VALUES ('sly',0,'{}','<img src=x onerror=alert(1)>')").run();insert.run('sly:'+ODD,ODD,'sly','<b>because</b>'+'x'.repeat(80),5);
 const odd=await get(w,cookie,'/api/complaints/accounts?sticker='+encodeURIComponent(ODD));assert.deepEqual(odd.accounts.map(a=>[a.account,a.nick,a.reason]),[['sly','<img src=x onerror=alert(1)>',('<b>because</b>'+'x'.repeat(80)).slice(0,40)]]);assert.match(odd.sticker.name,/^Chad<br>/);
 // Fifty at most, the newest ones, with the whole number said.
 for(let i=0;i<LIMITS.complainers+20;i++)insert.run(`crowd-${i}:legacy-cat-stare`,'legacy-cat-stare','crowd-'+i,'duplicate',3000+i);
 const crowd=await get(w,cookie,'/api/complaints/accounts?sticker=legacy-cat-stare');
 assert.equal(crowd.accounts.length,LIMITS.complainers);assert.equal(crowd.total,LIMITS.complainers+20);assert.deepEqual(crowd.accounts.slice(0,2).map(a=>[a.account,a.at,a.filed,a.known]),[[`crowd-${LIMITS.complainers+19}`,3000+LIMITS.complainers+19,1,false],[`crowd-${LIMITS.complainers+18}`,3000+LIMITS.complainers+18,1,false]]);
 // A sticker nobody complained about is an empty list; an id that is not one is refused; it is a GET for the owner alone.
 assert.deepEqual((({accounts,total})=>({accounts,total}))(await get(w,cookie,'/api/complaints/accounts?sticker=legacy-peepo-tired')),{accounts:[],total:0});
 for(const bad of ['','?sticker=','?sticker=a%20b','?sticker=%25','?sticker='+encodeURIComponent("x' OR '1'='1"),'?id=legacy-peepo-sad'])assert.equal((await call(w,'/api/complaints/accounts'+bad,{cookie})).status,400,bad);
 assert.equal((await call(w,'/api/complaints/accounts?sticker=legacy-peepo-sad',{cookie,body:{}})).status,404);assert.equal((await call(w,'/api/complaints/accounts?sticker=legacy-peepo-sad')).status,401);
});

test('blocking an account can close the complaints it filed, in the same transaction as the block; everybody else\'s stay',{skip:!sqlite},async()=>{
 const w=await wall(),cookie=await signIn(w),insert=w.db.prepare('INSERT INTO sticker_reports (id,sticker_id,owner,reason,created_at) VALUES (?,?,?,?,?)');
 for(const player of ['ann','spam','spam2','spammer'])await play(w,player,'api/state');
 const flood=n=>{for(let i=0;i<n;i++)for(const owner of ['spam','spam2'])insert.run(`${owner}:fine-${i}`,'fine-'+i,owner,'blank_image',1000+i);};
 flood(40);for(const owner of ['ann','spam','spammer'])insert.run(owner+':legacy-peepo-sad','legacy-peepo-sad',owner,'not_meme',5000);
 await stick(w,'spam',9000,9000);await stick(w,'spam2',12000,9000);await stick(w,'ann',15000,9000);
 const left=()=>Object.fromEntries(w.db.prepare('SELECT owner,count(*) AS n FROM sticker_reports GROUP BY owner').all().map(r=>[r.owner,r.n]));
 assert.deepEqual(left(),{ann:1,spam:41,spam2:40,spammer:1});
 // Not asked for, or asked in any way but a plain yes: the block is a block and the complaints stay.
 for(const extra of [{},{removeComplaints:false},{removeComplaints:'true'},{removeComplaints:1},{removeComplaints:null}]){
  const d=await post(w,cookie,'/api/block',{account:'spam',blocked:true,...extra});assert.equal(d.complaints,0,JSON.stringify(extra));assert.ok(d.player.blocked>0);assert.equal((await post(w,cookie,'/api/block',{account:'spam',blocked:false})).player.blocked,0);
 }
 assert.deepEqual(left(),{ann:1,spam:41,spam2:40,spammer:1});
 // Unblocking never closes anything, whatever it says.
 assert.equal((await post(w,cookie,'/api/block',{account:'spam',blocked:false,removeComplaints:true})).complaints,0);assert.equal(left().spam,41);
 // Asked for: the block and the account's complaints go in one batch, which the database applies whole or not at all.
 const batches=[],batch=w.DB.batch;w.DB.batch=list=>{batches.push(list.map(s=>s.sql));return batch(list);};
 const done=await post(w,cookie,'/api/block',{account:'spam',blocked:true,removeComplaints:true});
 assert.equal(done.complaints,41);assert.equal(done.removed,0);assert.ok(done.player.blocked>0);assert.equal(done.player.onWall,1);
 assert.equal(batches.length,1);assert.deepEqual(batches[0].map(sql=>sql.split(' ').slice(0,4).join(' ')),['UPDATE accounts SET blocked=CASE','SELECT count(*) AS n','DELETE FROM sticker_reports WHERE','UPDATE accounts SET avatar=0','DELETE FROM avatars WHERE']);
 // Only that account's: not a neighbour's on the same sticker, not those of an account whose name begins the same.
 assert.deepEqual(left(),{ann:1,spam2:40,spammer:1});assert.equal(count(w.db,'placements'),3);
 // The owner's list shows it at once: the flooded stickers are down to one complaint each.
 const list=await get(w,cookie,'/api/complaints');assert.equal(list.totalComplaints,42);assert.ok(list.stickers.filter(s=>s.stickerId.startsWith('fine-')).every(s=>s.count===1));
 // Together with taking the stickers off the wall: all three in one batch, each number said for what it counts.
 batches.length=0;const both=await post(w,cookie,'/api/block',{account:'spam2',blocked:true,removeStickers:true,removeComplaints:true});
 assert.deepEqual([both.complaints,both.removed,both.player.onWall],[40,1,0]);assert.equal(batches.length,1);assert.equal(batches[0].length,9);assert.deepEqual(batches[0].slice(-2).map(sql=>sql.split(' ').slice(0,4).join(' ')),['UPDATE accounts SET avatar=0','DELETE FROM avatars WHERE'],'The avatar goes last, so the counts before it keep their places');
 assert.deepEqual(left(),{ann:1,spammer:1});assert.deepEqual(w.db.prepare('SELECT owner FROM placements ORDER BY owner').all().map(r=>r.owner),['ann','spam']);
 // Blocked again with the box ticked: nothing left to close, the first date kept.
 const once=await post(w,cookie,'/api/block',{account:'spam2',blocked:true,removeComplaints:true});assert.deepEqual([once.complaints,once.player.blocked],[0,both.player.blocked]);
 // If the complaints cannot be closed, the account is not left blocked with them still in the queue: nothing happens.
 w.DB.batch=batch;w.db.exec('ALTER TABLE sticker_reports RENAME TO sticker_reports_gone');
 assert.equal((await call(w,'/api/block',{cookie,body:{account:'spammer',blocked:true,removeComplaints:true}})).status,503);
 w.db.exec('ALTER TABLE sticker_reports_gone RENAME TO sticker_reports');assert.equal(w.db.prepare("SELECT blocked FROM accounts WHERE id='spammer'").get().blocked,0);assert.equal(left().spammer,1);
 // A blocked account cannot file new ones (the game refuses it), so the queue stays clean.
 assert.equal((await play(w,'spam','api/report',{stickerId:'legacy-peepo-sad',reason:'duplicate'})).status,403);
});
