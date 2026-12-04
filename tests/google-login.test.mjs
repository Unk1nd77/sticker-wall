import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import worker from '../worker/index.js';
import {googleSubject,GOOGLE_CERTS,KEYS_REFRESH_MS} from '../worker/google.js';
import {RATE_BURST,RATE_KEEP_MS,IP_ACTION_LIMITS,SIGN_LIMIT,rateSweep,forgetSigns} from '../worker/rate-limit.js';

// Google is replaced by a key pair made here: its public half is served as the key set at Google's address,
// its private half signs the tokens. The worker runs its real code and SQL on SQLite with every migration applied.
const CLIENT='test-client.apps.googleusercontent.com',b64=x=>Buffer.from(x).toString('base64url');
const pair=async kid=>{const k=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);return {kid,key:k.privateKey,jwk:{...await crypto.subtle.exportKey('jwk',k.publicKey),kid,use:'sig',alg:'RS256'}};};
const google=await pair('key-1'),stranger=await pair('key-9');
let served=[google.jwk],reads=0,down=false;
// Nothing in this file reaches the network: any other address answers 404.
globalThis.fetch=async url=>{if(String(url?.url||url)!==GOOGLE_CERTS)return new Response('',{status:404});reads++;return down?new Response('',{status:500}):Response.json({keys:served});};
const seconds=()=>Math.floor(Date.now()/1000);
// A token as Google would issue it; `claims` and `head` override single fields, `by` signs with another key.
async function idToken(sub,claims={},head={},by=google){
 const body=b64(JSON.stringify({alg:'RS256',kid:by.kid,typ:'JWT',...head}))+'.'+b64(JSON.stringify({iss:'https://accounts.google.com',aud:CLIENT,sub,email:'someone@example.com',name:'Some One',picture:'https://example.com/p.png',iat:seconds()-5,exp:seconds()+3600,...claims}));
 return body+'.'+b64(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',by.key,new TextEncoder().encode(body))));
}
const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
async function wall(extra={GOOGLE_CLIENT_ID:CLIENT}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return db.prepare(sql).run(...args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){db.exec('BEGIN');try{for(const s of list)db.prepare(s.sql).run(...s.args);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
 // The server keeps a ceiling on sign-ins and sign-outs per address in memory, a minute long. Most of this file signs
 // in from one address, so every new wall starts a new minute.
 forgetSigns();
 return {db,ctx:{waitUntil(){}},env:{ASSETS:{fetch:asset},DB,...extra}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const ask=(w,cookie,route,body,ip='203.0.113.5')=>worker.fetch(new Request('https://wall.example/'+route,{method:body?'POST':'GET',headers:{'CF-Connecting-IP':ip,...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:'sw_session='+cookie}:{})},body:body?JSON.stringify(body):undefined}),w.env,w.ctx);
// A browser: the first state read gives it a cookie and a guest account.
let browsers=0;
async function browser(w){const r=await ask(w,null,'api/state',null,'203.0.113.'+(++browsers%200+1));return {cookie:r.headers.get('Set-Cookie').match(/sw_session=([a-f0-9]{64})/)[1],state:await r.json()};}
const state=async(w,b)=>(await ask(w,b.cookie,'api/state')).json();
const login=async(w,b,credential,more={})=>{const r=await ask(w,b.cookie,'api/login/google',{credential,...more});return {status:r.status,...await r.json()};};
const count=(db,table,where='1')=>db.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).get().n;
const place=(stickerId='legacy-peepo-sad')=>({requestId:crypto.randomUUID(),stickerId,x:16000+Math.random()*4000,y:16000+Math.random()*4000});
// The free kit is different for every player: a placement that has to pass names a sticker the browser's own account
// was given (the one it had when it first came). One refused before the inventory is looked at names any sticker.
const ownPlace=b=>place(Object.keys(b.state.inventory)[0]);

test('without GOOGLE_CLIENT_ID the sign-in does not exist',{skip:!sqlite},async()=>{
 const w=await wall({}),b=await browser(w);
 for(const key of ['googleClientId','linked','signedIn','saveHint'])assert.ok(!(key in b.state),key);
 for(const route of ['api/login/google','api/logout']){const r=await ask(w,b.cookie,route,{credential:await idToken('sub-off')});assert.equal(r.status,404,route);assert.equal((await r.json()).error,'Не найдено');}
 assert.equal(count(w.db,'identities'),0);assert.equal(count(w.db,'session_links'),0);
 // A pointer left over from a time the feature was on is not followed either.
 const other=await browser(w);w.db.prepare('INSERT INTO session_links (session,account,since) VALUES (?,?,0)').run(b.state.owner,other.state.owner);
 assert.equal((await state(w,b)).owner,b.state.owner);
});

test('a valid token links the guest account, keeps everything and stores only the subject',{skip:!sqlite},async()=>{
 const w=await wall(),b=await browser(w);
 assert.equal(b.state.googleClientId,CLIENT);assert.equal(b.state.linked,false);assert.equal(b.state.signedIn,false);assert.equal(b.state.saveHint,false);
 const before=await state(w,b),d=await login(w,b,await idToken('sub-1'));
 assert.equal(d.status,200);assert.equal(d.linked,true);assert.equal(d.signedIn,false);assert.equal(d.owner,b.state.owner);
 assert.deepEqual([d.nick,d.balance,d.inventory],[before.nick,before.balance,before.inventory]);
 assert.deepEqual(w.db.prepare('SELECT * FROM identities').all().map(r=>({...r,linked_at:0})),[{provider:'google',subject:'sub-1',account:b.state.owner,linked_at:0}]);
 assert.equal(count(w.db,'session_links'),0);
 const dump=JSON.stringify([w.db.prepare('SELECT * FROM accounts').all(),w.db.prepare('SELECT * FROM identities').all()]);
 for(const secret of ['someone@example.com','Some One','p.png'])assert.ok(!dump.includes(secret),secret);
 // Counted once, however often the same person signs in again.
 await login(w,b,await idToken('sub-1'));
 assert.equal(w.db.prepare("SELECT sum(count) AS n FROM funnel WHERE step='account_linked'").get().n,1);
 const after=await state(w,b);assert.equal(after.linked,true);assert.equal(after.saveHint,false);assert.equal(count(w.db,'identities'),1);
 // The account takes one identity: a second Google account cannot be attached on top.
 const second=await login(w,b,await idToken('sub-other'));assert.equal(second.status,409);assert.match(second.error,/уже сохранён/);
});

test('the same subject from a second browser reaches the first account and its inventory',{skip:!sqlite},async()=>{
 const w=await wall(),first=await browser(w),cases=(await (await ask(w,null,'api/catalog')).json()).collections;
 const drop=await (await ask(w,first.cookie,'api/open',{requestId:crypto.randomUUID(),collectionId:cases[0].id})).json();assert.equal(drop.kind,'drop');
 await ask(w,first.cookie,'api/nick',{nick:'Первый_1'});
 assert.equal((await login(w,first,await idToken('sub-2'))).linked,true);
 const second=await browser(w);assert.notEqual(second.state.owner,first.state.owner);
 // A fresh guest has nothing to lose: no question, straight in.
 const d=await login(w,second,await idToken('sub-2'));
 assert.equal(d.status,200);assert.equal(d.owner,first.state.owner);assert.equal(d.signedIn,true);assert.equal(d.nick,'Первый_1');assert.equal(d.balance,drop.balance);assert.ok(d.inventory[drop.sticker.id]>0);
 const seen=await state(w,second);assert.deepEqual([seen.owner,seen.nick,seen.balance,seen.inventory,seen.linked,seen.signedIn],[first.state.owner,'Первый_1',drop.balance,drop.inventory,true,true]);
 // It plays as that account: the sticker belongs to it and leaves its inventory, on both devices.
 const put=await (await ask(w,second.cookie,'api/place',place(drop.sticker.id))).json();assert.equal(put.placement.owner,first.state.owner);
 assert.equal((await state(w,first)).mine,1);assert.equal((await state(w,first)).inventory[drop.sticker.id]||0,(drop.inventory[drop.sticker.id]||0)-1);
 // The guest account the second browser had is left exactly as it was, not merged.
 const guest=w.db.prepare('SELECT * FROM accounts WHERE id=?').get(second.state.owner);assert.equal(guest.balance,500);assert.deepEqual(JSON.parse(guest.inventory),second.state.inventory);
 assert.equal(count(w.db,'accounts'),2);
 // One limit for the account, whichever device acts: both browsers draw from the same counter.
 for(let i=0;i<RATE_BURST;i++)await ask(w,i%2?first.cookie:second.cookie,'api/report',{stickerId:'legacy-peepo-sad',reason:'duplicate'});
 assert.equal((await ask(w,second.cookie,'api/report',{stickerId:'legacy-peepo-sad',reason:'duplicate'})).status,429);
 assert.equal((await ask(w,first.cookie,'api/report',{stickerId:'legacy-peepo-sad',reason:'duplicate'})).status,429);
});

test('a guest with progress is asked first, and signing out returns the original guest',{skip:!sqlite},async()=>{
 const w=await wall(),first=await browser(w);await login(w,first,await idToken('sub-3'));
 for(const [what,act] of [['a sticker on the wall',b=>ask(w,b.cookie,'api/place',ownPlace(b))],['a changed nickname',b=>ask(w,b.cookie,'api/nick',{nick:'Гость_свой'})],['coins spent',async b=>ask(w,b.cookie,'api/open',{requestId:crypto.randomUUID(),collectionId:(await (await ask(w,null,'api/catalog')).json()).collections[0].id})]]){
  const b=await browser(w);assert.equal((await act(b)).status,200,what);
  const mine=await state(w,b),token=await idToken('sub-3'),asked=await login(w,b,token);
  assert.equal(asked.status,200,what);assert.equal(asked.confirm,true,what);assert.equal(asked.guest.nick,mine.nick);assert.equal(asked.guest.placed,mine.mine||0);assert.equal(asked.guest.spent,500-mine.balance);
  assert.ok(!('inventory' in asked)&&!('owner' in asked));
  // Nothing happened yet: still the guest.
  assert.equal(count(w.db,'session_links','session=?'.replace('?',`'${b.state.owner}'`)),0);assert.equal((await state(w,b)).owner,b.state.owner);
  const d=await login(w,b,token,{confirm:true});assert.equal(d.owner,first.state.owner,what);assert.equal(d.signedIn,true);
  assert.equal((await state(w,b)).owner,first.state.owner);
  // Sign-out: the same browser is its own guest again, with exactly what it had.
  const out=await ask(w,b.cookie,'api/logout',{});assert.equal(out.status,200);
  const back=await state(w,b);assert.deepEqual([back.owner,back.nick,back.balance,back.inventory,back.mine,back.linked,back.signedIn],[mine.owner,mine.nick,mine.balance,mine.inventory,mine.mine,false,false],what);
 }
 // Signing out where there is nothing saved changes nothing: no new cookie, the same guest, no rows.
 const plain=await browser(w),links=count(w.db,'session_links'),out=await ask(w,plain.cookie,'api/logout',{everywhere:true});
 assert.equal(out.status,200);assert.equal(out.headers.get('Set-Cookie'),null);assert.equal((await state(w,plain)).owner,plain.state.owner);assert.equal(count(w.db,'session_links'),links);
 // None of this touched the saved account or its own browser.
 const own=await state(w,first);assert.equal(own.owner,first.state.owner);assert.equal(own.linked,true);assert.equal(own.signedIn,false);
});

const cookieOf=r=>r.headers.get('Set-Cookie')?.match(/sw_session=([a-f0-9]{64})/)?.[1];
test('the browser a saved account was made in can sign out: it becomes a new guest and its old cookie opens nothing',{skip:!sqlite},async()=>{
 const w=await wall(),b=await browser(w);await ask(w,b.cookie,'api/nick',{nick:'Хозяин_1'});assert.equal((await ask(w,b.cookie,'api/place',ownPlace(b))).status,200);
 await login(w,b,await idToken('sub-origin'));const saved=await state(w,b);assert.equal(saved.linked,true);assert.equal(saved.signedIn,false);
 const out=await ask(w,b.cookie,'api/logout',{}),fresh=cookieOf(out);assert.equal(out.status,200);assert.ok(fresh&&fresh!==b.cookie,'a new cookie is issued');
 // The next person at this computer: a guest with nothing of the saved account.
 const next=await (await ask(w,fresh,'api/state')).json();
 assert.notEqual(next.owner,saved.owner);assert.equal(next.linked,false);assert.equal(next.signedIn,false);assert.notEqual(next.nick,'Хозяин_1');assert.equal(next.balance,500);assert.equal(next.mine||0,0);
 // The old cookie, kept by someone: every request with it is answered as a new guest with a new cookie, reads and actions alike.
 const stale=await ask(w,b.cookie,'api/state'),seen=await stale.json();assert.ok(cookieOf(stale)&&cookieOf(stale)!==b.cookie);assert.notEqual(seen.owner,saved.owner);assert.notEqual(seen.nick,'Хозяин_1');
 assert.equal((await ask(w,b.cookie,'api/nick',{nick:'Чужой_1'})).status,401);assert.equal((await ask(w,b.cookie,'api/place',place())).status,401);assert.equal((await ask(w,b.cookie,'api/logout',{})).status,200);
 // Nothing was lost or changed, and signing in again from the new guest opens it.
 const row=w.db.prepare('SELECT nick,balance FROM accounts WHERE id=?').get(saved.owner);assert.deepEqual([row.nick,row.balance],['Хозяин_1',saved.balance]);
 assert.equal(count(w.db,'placements',`owner='${saved.owner}'`),1);assert.equal(count(w.db,'identities',`account='${saved.owner}'`),1);
 const again=await login(w,{cookie:fresh},await idToken('sub-origin'));assert.equal(again.status,200);assert.equal(again.owner,saved.owner);assert.equal(again.nick,'Хозяин_1');assert.equal(again.signedIn,true);
 // From here it signs out like any signed-in browser: back to the guest it was, with the cookie it has.
 const back=await ask(w,fresh,'api/logout',{});assert.equal(cookieOf(back),undefined);assert.equal((await (await ask(w,fresh,'api/state')).json()).owner,next.owner);
 // A closed session is an empty pointer, never one to an account.
 assert.deepEqual(w.db.prepare('SELECT session,account FROM session_links').all().map(r=>({...r})),[{session:saved.owner,account:''}]);
});

test('signing out everywhere closes every browser of the account, the one it was made in included',{skip:!sqlite},async()=>{
 const w=await wall(),origin=await browser(w);await login(w,origin,await idToken('sub-all'));
 const second=await browser(w),third=await browser(w),other=await browser(w),bystander=await browser(w);
 for(const b of [second,third])assert.equal((await login(w,b,await idToken('sub-all'))).owner,origin.state.owner);
 await login(w,other,await idToken('sub-else'));assert.equal((await login(w,bystander,await idToken('sub-else'))).owner,other.state.owner);
 // The owner, on the third device, about a computer they no longer sit at.
 const out=await ask(w,third.cookie,'api/logout',{everywhere:true});assert.equal(out.status,200);assert.equal(cookieOf(out),undefined);
 for(const b of [second,third]){const s=await state(w,b);assert.equal(s.owner,b.state.owner);assert.equal(s.linked,false);}
 const left=await ask(w,origin.cookie,'api/state');assert.ok(cookieOf(left));assert.notEqual((await left.json()).owner,origin.state.owner);
 // Another saved account and its browsers are not touched.
 assert.equal((await state(w,bystander)).owner,other.state.owner);assert.equal((await state(w,other)).linked,true);
 // The account itself is one sign-in away.
 assert.equal((await login(w,third,await idToken('sub-all'))).owner,origin.state.owner);
 // The same from the browser the account was made in: it leaves too.
 const all=await ask(w,other.cookie,'api/logout',{everywhere:true});assert.ok(cookieOf(all));assert.equal((await state(w,bystander)).owner,bystander.state.owner);
 assert.notEqual((await (await ask(w,cookieOf(all),'api/state')).json()).owner,other.state.owner);
});

test('sign-in and sign-out leave no rows behind for cookies nobody has seen',{skip:!sqlite},async()=>{
 const w=await wall(),ip='198.51.100.40',own=()=>count(w.db,'rate_limits',"owner NOT LIKE 'ip-%' AND owner NOT LIKE 'visit:%'");
 const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
 // No cookie at all, and a made-up one each time. Such a sign-out has nothing to sign out of and is counted nowhere;
 // of a sign-in attempt only the address is counted.
 for(let i=0;i<15;i++){assert.equal((await ask(w,null,'api/logout',{},ip)).status,200);assert.equal((await ask(w,random(),'api/logout',{everywhere:true},ip)).status,200);assert.equal((await ask(w,i%2?null:random(),'api/login/google',{credential:'x'},ip)).status,401);}
 assert.equal(own(),0);assert.deepEqual(w.db.prepare('SELECT owner,minute_count AS n FROM rate_limits').all().map(r=>[r.owner.slice(0,7),r.n]),[['ip-act:',15]]);assert.equal(count(w.db,'session_links'),0);assert.equal(count(w.db,'accounts'),0);
 // A browser that has an account but nothing saved behind it: its sign-out is the same yes and leaves no row either.
 const known=await browser(w),rows=count(w.db,'rate_limits');
 for(const body of [{},{everywhere:true}]){const r=await ask(w,known.cookie,'api/logout',body,'198.51.100.41');assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true});assert.equal(r.headers.get('Set-Cookie'),null);}
 assert.equal(count(w.db,'rate_limits'),rows);assert.equal(own(),0);
 // Its sign-in attempt is counted for the address and for the browser, as before: this one has an account.
 assert.equal((await ask(w,known.cookie,'api/login/google',{credential:'x'},'198.51.100.41')).status,401);assert.equal(own(),1);assert.equal(count(w.db,'rate_limits'),rows+2);
 // The address counter in the database is still the limit every instance of the server shares. Each instance has its
 // own ceiling in memory (a new one is played here by forgetting); attempts that came through several of them stop at
 // the counter, with its own words, and a refused one writes nothing but that counter.
 let last;for(let i=0;i<=IP_ACTION_LIMITS[0];i++){if(i%SIGN_LIMIT===0)forgetSigns();last=await ask(w,null,'api/login/google',{credential:'x'},ip);}
 assert.equal(last.status,429);assert.ok(Number(last.headers.get('Retry-After'))>=1);assert.match((await last.json()).error,/^Слишком много действий подряд\. Подожди \d+ секунд/);
 const before=count(w.db,'rate_limits');assert.equal((await ask(w,known.cookie,'api/login/google',{credential:'x'},ip)).status,429);assert.equal(count(w.db,'rate_limits'),before);assert.equal(own(),1);
});

test('a flood of sign-outs and sign-in attempts from one address is stopped in memory: the database is written a bounded number of times, and a refused request asks it nothing',{skip:!sqlite},async()=>{
 const w=await wall({GOOGLE_CLIENT_ID:CLIENT,TURNSTILE_SECRET:'secret',TURNSTILE_SITE_KEY:'site'}),flood=500;
 const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
 const sqls=[],prepare=w.env.DB.prepare;w.env.DB.prepare=sql=>{sqls.push(sql);return prepare(sql);};
 const writes=()=>sqls.filter(sql=>/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)).length;
 const send=async(ip,route,body,n,cookie=()=>null)=>{const codes={};let last;for(let i=0;i<n;i++){last=await ask(w,cookie(),route,body,ip);codes[last.status]=(codes[last.status]||0)+1;}return {codes,last};};
 const refusal={error:'Слишком много запросов с этого адреса. Попробуй через минуту.'};
 // What the review did: a script without a cookie posts sign-outs as fast as it can. Every one of them used to write a
 // row. Now none does: there is nothing to sign out of, and past the ceiling the database is not even asked.
 let run=await send('198.51.100.61','api/logout',{},flood);
 assert.deepEqual(run.codes,{200:SIGN_LIMIT,429:flood-SIGN_LIMIT});assert.equal(writes(),0);assert.equal(count(w.db,'rate_limits'),0);
 assert.deepEqual(await run.last.json(),refusal);assert.ok(Number(run.last.headers.get('Retry-After'))>=1&&Number(run.last.headers.get('Retry-After'))<=60);assert.equal(run.last.headers.get('X-Content-Type-Options'),'nosniff');
 // Sign-in attempts with a made-up token and a new cookie each time, from another address. One that gets as far as
 // the address counter is one row written, the flood writes as many as the ceiling lets through and not one more.
 sqls.length=0;run=await send('198.51.100.62','api/login/google',{credential:'a.b.c'},flood,random);
 assert.deepEqual(run.codes,{401:SIGN_LIMIT,429:flood-SIGN_LIMIT});assert.deepEqual(await run.last.json(),refusal);
 assert.equal(writes(),SIGN_LIMIT);assert.deepEqual(w.db.prepare('SELECT minute_count AS n FROM rate_limits').all().map(r=>r.n),[SIGN_LIMIT]);
 assert.equal(count(w.db,'accounts'),0);assert.equal(count(w.db,'session_links'),0);
 // A refused request costs no statement at all, whichever of the two it is; sign-in and sign-out share the ceiling.
 sqls.length=0;
 for(const from of ['198.51.100.61','198.51.100.62'])for(const [route,body] of [['api/logout',{}],['api/logout',{everywhere:true}],['api/login/google',{credential:'a.b.c'}]])assert.deepEqual((await send(from,route,body,40,random)).codes,{429:40});
 assert.deepEqual(sqls,[]);
 // The rest of the address's requests are not touched by it, and neither is anybody else.
 assert.equal((await ask(w,null,'api/wall',null,'198.51.100.61')).status,200);assert.equal((await ask(w,null,'api/state',null,'198.51.100.61')).status,200);assert.equal((await ask(w,null,'api/logout',{},'198.51.100.63')).status,200);
 // The rest of an IPv6 /64 is the same address; the next /64 is another.
 for(let i=0;i<SIGN_LIMIT;i++)assert.equal((await ask(w,null,'api/logout',{},'2001:db8:9:9::'+(i+1).toString(16))).status,200);
 assert.equal((await ask(w,null,'api/logout',{},'2001:db8:9:9:ffff::1')).status,429);assert.equal((await ask(w,null,'api/logout',{},'2001:db8:9:a::1')).status,200);
 // What a page of another site makes a visitor's browser send is refused as before, and takes nothing from the
 // visitor: only requests the site's own pages could have sent are counted.
 const victim='198.51.100.64',foreign=headers=>worker.fetch(new Request('https://wall.example/api/logout',{method:'POST',headers:{'CF-Connecting-IP':victim,...headers},body:'{}'}),w.env,w.ctx);
 for(let i=0;i<SIGN_LIMIT+20;i++)for(const headers of [{'Content-Type':'application/json',Origin:'https://evil.example'},{'Content-Type':'text/plain'}])assert.equal((await foreign(headers)).status,403);
 for(let i=0;i<SIGN_LIMIT+20;i++)assert.equal((await ask(w,null,'api/logout',null,victim)).status,404);
 assert.equal((await ask(w,null,'api/logout',{},victim)).status,200);assert.equal((await ask(w,null,'api/login/google',{credential:'a.b.c'},victim)).status,401);
 // A minute later the address is served again.
 forgetSigns();assert.equal((await ask(w,null,'api/logout',{},'198.51.100.61')).status,200);assert.equal((await ask(w,null,'api/login/google',{credential:'a.b.c'},'198.51.100.62')).status,401);
 w.env.DB.prepare=prepare;
 // Local preview picks the player by a header and has no addresses: no ceiling there, as with the other limits.
 const local=await wall({GOOGLE_CLIENT_ID:CLIENT,LOCAL_PREVIEW:'true'});
 for(let i=0;i<SIGN_LIMIT+20;i++){const r=await worker.fetch(new Request('http://127.0.0.1/api/logout',{method:'POST',headers:{'x-preview-user':'bot-'+i%3,'Content-Type':'application/json'},body:'{}'}),local.env,local.ctx);if(r.status!==200)assert.fail('local sign-out '+i+' answered '+r.status);}
 // Without sign-in the two addresses do not exist, and nothing is counted for them.
 const off=await wall({});for(let i=0;i<SIGN_LIMIT+20;i++)assert.equal((await ask(off,null,'api/logout',{},'198.51.100.65')).status,401);
});

test('people signing in and out are not in the way of the ceiling, and a real sign-out is still counted like any action',{skip:!sqlite},async()=>{
 const w=await wall(),home='198.51.100.66',counted=()=>Object.fromEntries(w.db.prepare("SELECT owner,minute_count AS n FROM rate_limits WHERE owner NOT LIKE 'ip-new:%' AND owner NOT LIKE 'visit:%'").all().map(r=>[r.owner.startsWith('ip-act:')?'address':r.owner,r.n]));
 // One browser saves its progress and signs out: two actions of the address and of the account, as before.
 const first=await browser(w),saved=await ask(w,first.cookie,'api/login/google',{credential:await idToken('sub-home-0')},home);
 assert.equal(saved.status,200);assert.equal((await saved.json()).linked,true);
 const out=await ask(w,first.cookie,'api/logout',{},home),fresh=cookieOf(out);assert.equal(out.status,200);assert.ok(fresh&&fresh!==first.cookie);
 assert.deepEqual(counted(),{address:2,[first.state.owner]:2});
 assert.deepEqual(w.db.prepare('SELECT session,account FROM session_links').all().map(r=>({...r})),[{session:first.state.owner,account:''}]);
 // Signing out again, with the new cookie or the old one, has nothing left to sign out of: the same yes, nothing counted.
 for(const cookie of [fresh,first.cookie,null]){const again=await ask(w,cookie,'api/logout',{},home);assert.equal(again.status,200);assert.deepEqual(await again.json(),{ok:true});}
 assert.deepEqual(counted(),{address:2,[first.state.owner]:2});assert.equal(count(w.db,'session_links'),1);
 // A household behind the same address in the same minute: everyone signs in on a second device and signs out of it.
 const family=Math.floor((SIGN_LIMIT-6)/2);assert.ok(family>=20);
 for(let i=0;i<family;i++){
  const device=await browser(w),token=await idToken('sub-home-0');
  const entered=await ask(w,device.cookie,'api/login/google',{credential:token},home);assert.equal(entered.status,200,`sign-in ${i+1}`);assert.equal((await entered.json()).owner,first.state.owner);
  const left=await ask(w,device.cookie,'api/logout',{},home);assert.equal(left.status,200,`sign-out ${i+1}`);assert.equal((await state(w,device)).owner,device.state.owner);
 }
 assert.equal(count(w.db,'session_links'),1);
});

test('a token replayed from new cookies cannot pile up signed-in sessions',{skip:!sqlite},async()=>{
 const w=await wall(),first=await browser(w),token=await idToken('sub-replay');await login(w,first,token);
 const src=await readFile('worker/index.js','utf8'),cap=Number(src.match(/const SESSIONS_PER_ACCOUNT=(\d+);/)[1]);assert.ok(cap>=2);
 let cookie;for(let i=0;i<cap+15;i++){const r=await ask(w,null,'api/login/google',{credential:token},'198.51.100.'+(50+i%100));assert.equal(r.status,200);cookie=cookieOf(r);}
 assert.equal(count(w.db,'session_links'),cap);
 // The only browser with a counter of its own is the one that has an account.
 assert.deepEqual(w.db.prepare("SELECT owner FROM rate_limits WHERE owner NOT LIKE 'ip-%' AND owner NOT LIKE 'visit:%'").all().map(r=>r.owner),[first.state.owner]);
 // The newest stay signed in, the browser the account was made in is not affected, and the same browser signing in again adds nothing.
 assert.equal((await (await ask(w,cookie,'api/state')).json()).owner,first.state.owner);assert.equal((await state(w,first)).owner,first.state.owner);
 await ask(w,cookie,'api/login/google',{credential:token});assert.equal(count(w.db,'session_links'),cap);
});

test('limiter rows nobody has touched for days are swept, live ones stay',{skip:!sqlite},async()=>{
 const w=await wall(),now=Date.now(),put=(owner,start)=>w.db.prepare('INSERT INTO rate_limits (owner,burst_start,burst_count,minute_start,minute_count) VALUES (?,?,1,?,1)').run(owner,start,start);
 put('old-account',now-RATE_KEEP_MS-1000);put('ip-act:old',now-10*86400000);put('visit:old',now-RATE_KEEP_MS-1);put('fresh-account',now-60000);put('ip-new:today',now-86400000+1000);put('ip-daily:today',Date.parse(new Date(now).toISOString().slice(0,10)));
 await rateSweep(w.env.DB,now);
 assert.deepEqual(w.db.prepare('SELECT owner FROM rate_limits ORDER BY owner').all().map(r=>r.owner),['fresh-account','ip-daily:today','ip-new:today']);
 // A faster local clock stretches the windows, and what is kept with them.
 put('scaled',now-RATE_KEEP_MS*3);await rateSweep(w.env.DB,now,10);assert.equal(count(w.db,'rate_limits',"owner='scaled'"),1);await rateSweep(w.env.DB,now,1);assert.equal(count(w.db,'rate_limits',"owner='scaled'"),0);
 // The worker runs it on the same occasional pass that trims the action log, in one batch with it and with its own clock.
 const src=await readFile('worker/index.js','utf8');assert.match(src,/await db\.batch\(\[actionSweep\(db,clock\(\)\),rateSweepOf\(db,clock\(\),clockScale\)\]\)\.catch/);
 assert.match(await readFile('drizzle/0010_cleanup_indexes.sql','utf8'),/CREATE INDEX rate_limits_minute_start ON rate_limits \(minute_start\)/);
});

test('every token Google did not issue for this site is refused',{skip:!sqlite},async()=>{
 const w=await wall(),b=await browser(w),good=await idToken('sub-4'),[h,p,s]=good.split('.');
 const flip=x=>x.slice(0,10)+(x[10]==='A'?'B':'A')+x.slice(11);
 const forged=b64(JSON.stringify({iss:'https://accounts.google.com',aud:CLIENT,sub:'sub-victim',exp:seconds()+3600}));
 const bad={
  'wrong audience':await idToken('sub-4',{aud:'other-client.apps.googleusercontent.com'}),
  'audience list':await idToken('sub-4',{aud:[CLIENT]}),
  'wrong issuer':await idToken('sub-4',{iss:'https://accounts.example.com'}),
  'expired':await idToken('sub-4',{iat:seconds()-7200,exp:seconds()-1}),
  'no expiry':await idToken('sub-4',{exp:undefined}),
  'issued in the future':await idToken('sub-4',{iat:seconds()+3600}),
  'bad signature':h+'.'+p+'.'+flip(s),
  'payload swapped under a real signature':h+'.'+forged+'.'+s,
  'unknown key id':await idToken('sub-4',{},{},stranger),
  'another key under a known key id':await idToken('sub-4',{},{kid:google.kid},stranger),
  'unsigned':b64(JSON.stringify({alg:'none',kid:google.kid}))+'.'+forged+'.',
  'unsigned with a stolen signature':b64(JSON.stringify({alg:'none',kid:google.kid}))+'.'+forged+'.'+s,
  'symmetric algorithm':await idToken('sub-4',{},{alg:'HS256'}),
  'no subject':await idToken(undefined),
  'not a token':'hello','empty':'','too long':good+'A'.repeat(5000),'not a string':{a:1}};
 for(const [name,credential] of Object.entries(bad)){
  const d=await login(w,b,credential);assert.equal(d.status,401,name);assert.match(d.error,/^Google не подтвердил вход/,name);
 }
 assert.equal(count(w.db,'identities'),0);assert.equal(count(w.db,'session_links'),0);assert.equal((await state(w,b)).linked,false);
 // Google's keys unreachable and none remembered: a plain "try later", still nothing linked. (Run on a second key address.)
 await assert.rejects(googleSubject(good,CLIENT,{certs:'https://keys.invalid/a'}),e=>e.google==='keys');
 assert.equal((await login(w,b,good)).status,200);
});

test('a session cannot be aimed at an account, and the wall tells nothing that would help',{skip:!sqlite},async()=>{
 const w=await wall(),victim=await browser(w),thief=await browser(w);
 await login(w,victim,await idToken('sub-5'));assert.equal((await ask(w,victim.cookie,'api/place',ownPlace(victim))).status,200);
 const seen=await (await ask(w,thief.cookie,'api/wall?x=18000&y=18000&width=32000&height=32000')).text();
 assert.ok(seen.includes(victim.state.owner));assert.ok(!seen.includes('sub-5'));assert.ok(!seen.includes(victim.cookie));
 // The account id read from the wall, used as a cookie, is just another new guest.
 const r=await ask(w,victim.state.owner,'api/state');assert.notEqual((await r.json()).owner,victim.state.owner);
 // Naming the account in the request does nothing: only a token for its identity opens it.
 for(const extra of [{account:victim.state.owner},{owner:victim.state.owner},{session:victim.state.owner,confirm:true}]){
  const d=await login(w,thief,await idToken('sub-thief'),extra);assert.equal(d.owner,thief.state.owner);
 }
 // Nor in a sign-out: the thief leaves its own saved account and is a new guest, the victim's account is as it was.
 for(const extra of [{account:victim.state.owner},{owner:victim.state.owner,everywhere:true},{session:victim.state.owner}]){
  const out=await ask(w,thief.cookie,'api/logout',extra);assert.equal(out.status,200);
  const now=await (await ask(w,out.headers.get('Set-Cookie')?.match(/sw_session=([a-f0-9]{64})/)?.[1]||thief.cookie,'api/state')).json();assert.notEqual(now.owner,victim.state.owner);
  const kept=await state(w,victim);assert.equal(kept.owner,victim.state.owner);assert.equal(kept.linked,true);assert.equal(kept.mine,1);
 }
 // A signed-in browser that presents a Google account nobody linked is told to sign out first: it is not attached to the account it is visiting.
 const guest=await browser(w);await login(w,guest,await idToken('sub-5'));
 const d=await login(w,guest,await idToken('sub-new'));assert.equal(d.status,409);assert.equal(count(w.db,'identities',"subject='sub-new'"),0);
 // Sign-in attempts are limited like any other action.
 const flood=await browser(w);let last;for(let i=0;i<=RATE_BURST;i++)last=await login(w,flood,'x');assert.equal(last.status,429);
});

test('with the human check on, a new device signs in without an account of its own',{skip:!sqlite},async()=>{
 const w=await wall({GOOGLE_CLIENT_ID:CLIENT}),first=await browser(w);await login(w,first,await idToken('sub-6'));
 w.env.TURNSTILE_SECRET='secret';
 const second=await browser(w);assert.equal(second.state.guest,true);assert.equal(second.state.googleClientId,CLIENT);
 const fresh=await login(w,second,await idToken('sub-nobody'));assert.equal(fresh.status,401);assert.match(fresh.error,/не робот/);
 const d=await login(w,second,await idToken('sub-6'));assert.equal(d.owner,first.state.owner);assert.equal(count(w.db,'accounts'),1);
 assert.equal((await ask(w,second.cookie,'api/place',ownPlace(first))).status,200);
});

test('a guest is reminded only on a later day than the account was made',{skip:!sqlite},async()=>{
 const w=await wall(),b=await browser(w);assert.equal((await state(w,b)).saveHint,false);
 w.db.prepare("UPDATE accounts SET created_day='2026-01-01' WHERE id=?").run(b.state.owner);assert.equal((await state(w,b)).saveHint,true);
 await login(w,b,await idToken('sub-7'));assert.equal((await state(w,b)).saveHint,false);
});

test('keys are cached by key id and read again when an unknown one appears, but not on every request',async()=>{
 const url=GOOGLE_CERTS,t0=Date.now()+10*KEYS_REFRESH_MS,start=reads;
 served=[google.jwk];
 // Another key address first, so that what earlier tests left in the cache is dropped and this one starts empty.
 await assert.rejects(googleSubject(await idToken('sub-8'),CLIENT,{now:t0,certs:'https://keys.invalid/b'}),e=>e.google==='keys');
 assert.equal(await googleSubject(await idToken('sub-8'),CLIENT,{now:t0,certs:url}),'sub-8');const first=reads;assert.equal(first,start+1);
 for(let i=0;i<5;i++)await googleSubject(await idToken('sub-8'),CLIENT,{now:t0+i,certs:url});assert.equal(reads,first);
 // Rotation: a token signed by a key published a moment ago.
 served=[google.jwk,stranger.jwk];const rotated=await idToken('sub-9',{},{},stranger);
 await assert.rejects(googleSubject(rotated,CLIENT,{now:t0+KEYS_REFRESH_MS-1,certs:url}),e=>e.google==='token');assert.equal(reads,first);
 assert.equal(await googleSubject(rotated,CLIENT,{now:t0+KEYS_REFRESH_MS,certs:url}),'sub-9');assert.equal(reads,first+1);
 // Made-up key ids do not make the worker call Google again and again.
 for(let i=0;i<5;i++)await assert.rejects(googleSubject(await idToken('x',{},{kid:'made-up-'+i}),CLIENT,{now:t0+KEYS_REFRESH_MS+1+i,certs:url}));assert.equal(reads,first+1);
 // Google down while keys are remembered: known keys keep working.
 down=true;await assert.rejects(googleSubject(await idToken('x',{},{kid:'gone'}),CLIENT,{now:t0+5*KEYS_REFRESH_MS,certs:url}),e=>e.google==='token');
 assert.equal(await googleSubject(await idToken('sub-8'),CLIENT,{now:t0+5*KEYS_REFRESH_MS,certs:url}),'sub-8');down=false;
 // Expiry is judged by the time given, to the second.
 const exp=Math.floor(t0/1000)+100,short=await idToken('sub-8',{iat:exp-200,exp});
 assert.equal(await googleSubject(short,CLIENT,{now:(exp-1)*1000,certs:url}),'sub-8');
 await assert.rejects(googleSubject(short,CLIENT,{now:exp*1000,certs:url}),e=>e.google==='token');
 served=[google.jwk];assert.ok(start<=reads);
});

test('the migration has its schema mirror and the worker uses real time for the token',async()=>{
 const sql=await readFile('drizzle/0008_identities.sql','utf8'),schema=await readFile('db/schema.ts','utf8'),src=await readFile('worker/index.js','utf8');
 assert.match(sql,/CREATE TABLE identities \(provider text NOT NULL, subject text NOT NULL, account text NOT NULL, linked_at integer NOT NULL, PRIMARY KEY \(provider, subject\)\)/);
 assert.match(sql,/CREATE TABLE session_links \(session text PRIMARY KEY NOT NULL, account text NOT NULL, since integer NOT NULL\)/);
 assert.match(schema,/sqliteTable\('identities'/);assert.match(schema,/sqliteTable\('session_links'/);
 assert.ok(!/email|picture/.test(sql+(await readFile('worker/google.js','utf8'))));
 assert.match(src,/googleSubject\(body\?\.credential,google,\{now:Date\.now\(\)/);
 assert.match(src,/env\.LOCAL_PREVIEW==='true'&&env\.GOOGLE_CERTS_URL\|\|GOOGLE_CERTS/);
 // Every write of a session pointer follows the token check, and its target is the identity's own account.
 // The only other write is a closed session: its account is the empty string in the SQL itself, so it cannot name anyone.
 // The sign-in itself (signInWith) is shared by Google and Telegram; it is called only with an identity just verified:
 // Google's token, or the bot's one-time link taken from the database.
 assert.equal(src.match(/INSERT INTO session_links/g).length,2);
 assert.deepEqual([...src.matchAll(/await signInWith\(([^,]+),([^,]+),/g)].map(m=>[m[1],m[2]]),[["'google'",'subject'],['TELEGRAM_PROVIDER','user']]);
 assert.ok(src.indexOf("signInWith('google',subject")>src.indexOf('await googleSubject('));
 assert.ok(src.indexOf('signInWith(TELEGRAM_PROVIDER,user')>src.indexOf('user=await takeLogin('));
 assert.equal(src.match(/INSERT INTO session_links \(session,account,since\) VALUES \(\?,'',\?\) ON CONFLICT\(session\) DO UPDATE SET account='',/g).length,1);
 assert.equal(src.match(/UPDATE session_links/g),null);
 assert.match(src,/INSERT INTO session_links[^;]*\.bind\(self,found\.account,clock\(\)\)/);
});
