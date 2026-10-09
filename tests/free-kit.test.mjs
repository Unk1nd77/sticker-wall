import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import worker from '../worker/index.js';
import {RARITIES,shieldHoursFor} from '../public/rules.js';

// The free kit of a new player: fifteen different commons, three from the cases of the lowest price and twelve from the
// cases of the next, decided by the account id. The worker's real code and SQL on SQLite with every migration applied,
// D1's shape (each call yields, so simultaneous requests interleave between statements; a batch is one transaction).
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
// Local preview: the player is picked by a header. `server` is the worker, or another copy of it with a catalog of its own.
const get=async(w,player,route,body,server=worker)=>{const r=await server.fetch(new Request('http://127.0.0.1/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),w.env,w.ctx);return {status:r.status,...await r.json()};};
// A real browser: a cookie and a network address.
const visit=async(w,cookie,ip,route)=>{const r=await worker.fetch(new Request('https://wall.example/'+route,{headers:{'CF-Connecting-IP':ip,...(cookie?{Cookie:'sw_session='+cookie}:{})}}),w.env,w.ctx);return {status:r.status,cookie:r.headers.get('Set-Cookie')?.match(/sw_session=([a-f0-9]{64})/)?.[1],...await r.json()};};
const catalog=JSON.parse(await readFile('public/catalog.json','utf8')),cases=JSON.parse(await readFile('public/collections.json','utf8')),byId=new Map(catalog.map(s=>[s.id,s]));
// What a case can give, the cases that give anything, and their prices from the lowest up: read from the catalog files.
const drops=new Set(catalog.filter(s=>!s.caseExcluded).map(s=>s.collectionId)),live=cases.filter(c=>drops.has(c.id)),prices=[...new Set(live.map(c=>c.cost))].sort((a,b)=>a-b);
const caseOf=sticker=>live.find(c=>c.id===byId.get(sticker).collectionId),costOf=sticker=>caseOf(sticker).cost;
const row=(db,player)=>db.prepare('SELECT * FROM accounts WHERE id=?').get(player);
const recorded=(db,player)=>db.prepare('SELECT sticker_id FROM collected WHERE account=? ORDER BY sticker_id').all(player).map(r=>r.sticker_id);
const perCase=ids=>{const counts={};for(const s of ids)counts[byId.get(s).collectionId]=(counts[byId.get(s).collectionId]||0)+1;return counts;};
// Everything the rule says about one kit, whatever the prices of the catalog it was drawn from.
function checkKit(state,price=costOf,steps=prices){
 const ids=Object.keys(state.inventory);
 assert.equal(state.balance,500);assert.equal(ids.length,15);assert.equal(new Set(ids).size,15);assert.ok(ids.every(s=>state.inventory[s]===1),'one copy of each');
 assert.deepEqual(state.stickers.map(s=>s.id).sort(),[...ids].sort());
 // Only what a case gives as well: a common that is in the catalog, drops from its case, and is no alias of another picture.
 for(const s of ids){const sticker=byId.get(s);assert.ok(sticker,s);assert.equal(sticker.rarity,'common',s);assert.ok(!sticker.caseExcluded,s);assert.ok(!sticker.visualIdentity,s);assert.ok(caseOf(s),s);}
 assert.deepEqual(ids.map(price).sort((a,b)=>a-b),steps.length>1?[...Array(3).fill(steps[0]),...Array(12).fill(steps[1])]:Array(15).fill(steps[0]));
 // In a fight: the strength of a common, and the shield its case's price gives.
 for(const s of state.stickers){assert.equal(s.hp,RARITIES.common.hp);assert.equal(s.caseCost,price(s.id));assert.equal(s.shieldHours,shieldHoursFor('common',price(s.id),steps[0]));}
 return ids;
}

test('a new player starts with 500 coins and fifteen different commons: three from the cases of the lowest price, twelve from the next',{skip:!sqlite},async()=>{
 const w=await wall();assert.ok(prices.length>1);
 // The two steps as they are today; the rule itself reads them from the catalog (see the test with other prices).
 assert.deepEqual(prices.slice(0,2),[149,249]);
 for(const me of ['kit-one','kit-two','kit-three','k','a-player-with-a-much-longer-name-than-the-others-0123456789']){
  const state=await get(w,me,'api/state'),ids=checkKit(state);
  // What is in the database is what the player was told, and nothing but the kit.
  assert.deepEqual(JSON.parse(row(w.db,me).inventory),state.inventory);assert.equal(row(w.db,me).balance,500);
  // Every one of them can be pasted: the first lands, and its only copy is spent.
  const put=await get(w,me,'api/place',{requestId:id(),stickerId:ids[0],x:3000+Math.random()*9000,y:16000+Math.random()*12000});
  assert.equal(put.status,200,put.error);assert.ok(!(ids[0] in put.inventory),'A used-up sticker has no entry, not one at zero');assert.equal(Object.keys(put.inventory).length,14);
  assert.deepEqual(JSON.parse(row(w.db,me).inventory),put.inventory);
 }
 // The same through the front door: a browser with a cookie, in the production shape.
 const prod=await wall({LOCAL_PREVIEW:''}),first=await visit(prod,null,'198.51.100.40','api/state');
 assert.ok(first.cookie);checkKit(first);assert.deepEqual((await visit(prod,first.cookie,'198.51.100.40','api/state')).inventory,first.inventory);
});

test('different players get different kits, and together they cover every case of the two prices',{skip:!sqlite},async()=>{
 const w=await wall(),kits=[];
 for(let i=0;i<40;i++)kits.push(checkKit(await get(w,'variety-'+i,'api/state')));
 assert.equal(new Set(kits.map(k=>[...k].sort().join(' '))).size,40);
 // Six hundred stickers handed out: nearly all of them different pictures, and no picture in many hands.
 const hands=new Map();for(const s of kits.flat())hands.set(s,(hands.get(s)||0)+1);
 assert.ok(hands.size>500,`${hands.size} different stickers in 40 kits`);assert.ok(Math.max(...hands.values())<=4);
 const from=new Set([...hands.keys()].map(s=>byId.get(s).collectionId));
 for(const c of live.filter(c=>c.cost<=prices[1]))assert.ok(from.has(c.id),c.id);assert.equal(from.size,live.filter(c=>c.cost<=prices[1]).length);
 // No two players start with more than a couple of pictures in common.
 for(let a=0;a<kits.length;a++)for(let b=a+1;b<kits.length;b++)assert.ok(kits[a].filter(s=>kits[b].includes(s)).length<=3,`variety-${a} and variety-${b}`);
});

test('the kit is decided by the account id: the same on any server, and first requests arriving together agree',{skip:!sqlite},async()=>{
 // Two databases that have never heard of each other give one id the same fifteen, in the same order.
 const here=await wall(),there=await wall(),me='same-everywhere';
 const one=await get(here,me,'api/state'),two=await get(there,me,'api/state');
 assert.deepEqual(Object.keys(one.inventory),Object.keys(two.inventory));assert.notDeepEqual(Object.keys(one.inventory),Object.keys((await get(here,me+'2','api/state')).inventory));
 // Twelve first requests of one new account at once. Every one of them finds no account and goes on to create it:
 // one insert wins, and every one of them records its kit as obtained.
 const w=await wall(),racer='first-twelve',batch=w.env.DB.batch,creating=[];
 w.env.DB.batch=list=>{if(list.some(s=>/^INSERT OR IGNORE INTO accounts/.test(s.sql)))creating.push(list.find(s=>/INTO collected/.test(s.sql)).args.find(a=>typeof a==='string'&&a.startsWith('[')));return batch(list);};
 const answers=await Promise.all(Array.from({length:12},()=>get(w,racer,'api/state')));
 w.env.DB.batch=batch;
 assert.ok(creating.length>1,'the first requests really raced: '+creating.length);assert.equal(new Set(creating).size,1,'every racing request drew the same kit');
 for(const a of answers){assert.equal(a.status,200);assert.deepEqual(a.inventory,answers[0].inventory);}
 assert.equal(w.db.prepare('SELECT count(*) AS n FROM accounts').get().n,1);
 // The account holds the kit, and the record of what it has obtained is that kit exactly: nothing it never had.
 const kept=checkKit(await get(w,racer,'api/state'));
 assert.deepEqual(Object.keys(JSON.parse(row(w.db,racer).inventory)),kept);assert.deepEqual(recorded(w.db,racer),[...kept].sort());
 assert.deepEqual((await get(w,racer,'api/state')).collected,perCase(kept));
 // The same race through the front door: one cookie that has no account yet, eight state reads at once.
 const prod=await wall({LOCAL_PREVIEW:''}),cookie=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
 const reads=await Promise.all(Array.from({length:8},()=>visit(prod,cookie,'198.51.100.41','api/state')));
 for(const r of reads){assert.equal(r.status,200);assert.deepEqual(r.inventory,reads[0].inventory);assert.equal(r.owner,reads[0].owner);}
 assert.equal(prod.db.prepare('SELECT count(*) AS n FROM accounts').get().n,1);
 assert.deepEqual(recorded(prod.db,reads[0].owner),Object.keys(reads[0].inventory).sort());checkKit(reads[0]);
});

test('the kit counts in the collection: fifteen obtained from the first moment, and still fifteen when they are used up',{skip:!sqlite},async()=>{
 const w=await wall(),me='kit-collector',state=await get(w,me,'api/state'),kit=checkKit(state);
 assert.deepEqual(state.collected,perCase(kit));assert.equal(Object.values(state.collected).reduce((a,b)=>a+b),15);
 assert.deepEqual(recorded(w.db,me),[...kit].sort());assert.equal(row(w.db,me).collection_seeded,1);
 // Pasting all fifteen empties the hands and keeps the record.
 for(const [i,stickerId] of kit.entries())assert.equal((await get(w,me,'api/place',{requestId:id(),stickerId,x:2000+i*1500,y:24000})).kind,'place');
 const used=await get(w,me,'api/state');
 assert.deepEqual(used.inventory,{});assert.equal(row(w.db,me).inventory,'{}');assert.deepEqual(used.stickers,[]);assert.equal(used.mine,15);assert.deepEqual(used.collected,state.collected);
 // A case that gives one of them again is a duplicate: the server knows the kit's stickers as obtained.
 for(const s of kit)assert.ok(w.db.prepare('SELECT 1 AS yes FROM collected WHERE account=? AND sticker_id=?').get(me,s));
});

test('the two steps come from the prices of the catalog as it is: other prices move the kit, one price gives all fifteen from it',{skip:!sqlite},async()=>{
 // The worker reads the catalog once and keeps it, so each catalog here gets a copy of the worker of its own.
 const served=async(name,files)=>{const server=(await import('../worker/index.js?catalog='+name)).default,w=await wall();w.env.ASSETS={fetch:async request=>{const file=files[new URL(request.url).pathname];return file?Response.json(file):asset(request);}};return {w,server};};
 const priced=async(name,change)=>({...await served(name,{'/collections.json':cases.map(c=>({...c,cost:change(c.cost)}))}),price:sticker=>change(costOf(sticker)),steps:[...new Set(prices.map(change))].sort((a,b)=>a-b)});
 // Upside down: the dearest cases of today are the cheapest, and the kit is drawn from them and from the next ones.
 const turned=await priced('turned',cost=>1000-cost);assert.deepEqual(turned.steps.slice(0,2),[1000-prices.at(-1),1000-prices.at(-2)]);
 for(const me of ['kit-one','kit-two','kit-three']){
  const kit=checkKit(await get(turned.w,me,'api/state',null,turned.server),turned.price,turned.steps);
  assert.deepEqual(kit.map(costOf).sort((a,b)=>a-b),[...Array(12).fill(prices.at(-2)),...Array(3).fill(prices.at(-1))]);
 }
 // One price for every case: there is no second step, and all fifteen are commons of that price.
 const flat=await priced('flat',()=>300);assert.deepEqual(flat.steps,[300]);const seen=new Set();
 for(let i=0;i<12;i++)for(const s of checkKit(await get(flat.w,'flat-'+i,'api/state',null,flat.server),flat.price,flat.steps))seen.add(byId.get(s).collectionId);
 assert.ok(seen.size>live.filter(c=>c.cost<=prices[1]).length,'the kit is drawn from every case, not from those of today\'s two steps');
});

test('fifteen different stickers even when there is little to draw from, and only what a case gives',{skip:!sqlite},async()=>{
 // A catalog where the cases of the two steps give four commons and thirteen: every other common of theirs is marked as
 // not dropping, and one more that does drop is an alias of one of the thirteen (in the inventory it would fold into it).
 const commons=cost=>catalog.filter(s=>!s.caseExcluded&&!s.visualIdentity&&s.rarity==='common'&&caseOf(s.id)?.cost===cost),spread=(list,n)=>Array.from({length:n},(_,i)=>list[Math.floor(i*list.length/n)]);
 const low=spread(commons(prices[0]),4).map(s=>s.id),next=spread(commons(prices[1]),14).map(s=>s.id),alias=next.pop(),given=new Set([...low,...next]);
 assert.equal(given.size,17);assert.ok(new Set(low.map(s=>byId.get(s).collectionId)).size>1);
 const thin=catalog.map(s=>s.id===alias?{...s,visualIdentity:next[0]}:s.rarity==='common'&&!s.caseExcluded&&caseOf(s.id)?.cost<=prices[1]&&!given.has(s.id)?{...s,caseExcluded:'manual'}:s);
 const server=(await import('../worker/index.js?catalog=thin')).default,w=await wall();
 w.env.ASSETS={fetch:async request=>new URL(request.url).pathname==='/catalog.json'?Response.json(thin):asset(request)};
 // Three of four and twelve of thirteen: a draw falls on a sticker already taken all the time, and gives way to the next.
 const kits=new Set();
 for(let i=0;i<40;i++){
  const kit=checkKit(await get(w,'thin-'+i,'api/state',null,server));kits.add([...kit].sort().join(' '));
  assert.ok(kit.every(s=>given.has(s)),'only what the cases give');assert.ok(!kit.includes(alias));
  assert.equal(kit.filter(s=>low.includes(s)).length,3);assert.equal(kit.filter(s=>next.includes(s)).length,12);
 }
 // Fifty-two kits are possible; forty players do not all get one.
 assert.ok(kits.size>10,String(kits.size));
});

test('a new player starts with the game\'s 500 coins unless the owner set another number for a test period',{skip:!sqlite},async()=>{
 // No variable, or one that is not a sensible number: the game's own figure.
 for(const [n,extra] of [[1,{}],[2,{START_BALANCE:''}],[3,{START_BALANCE:'abc'}],[4,{START_BALANCE:'-5'}],[5,{START_BALANCE:'0'}],[6,{START_BALANCE:'12.5'}],[7,{START_BALANCE:'99999999999'}]]){
  const w=await wall(extra);assert.equal((await get(w,'plain-'+n,'api/state')).balance,500,JSON.stringify(extra));assert.equal(row(w.db,'plain-'+n).balance,500);
 }
 // The variable set: that many coins for an account created now; the kit is the same fifteen stickers.
 const rich=await wall({START_BALANCE:'50000'}),state=await get(rich,'tester','api/state');
 assert.equal(state.balance,50000);assert.equal(row(rich.db,'tester').balance,50000);assert.equal(Object.keys(state.inventory).length,15);
 // The variable taken away again (the same database, a worker without it): the account keeps what it got, a new one gets 500.
 const back={...rich,env:{...rich.env,START_BALANCE:undefined}};
 assert.equal((await get(back,'tester','api/state')).balance,50000);assert.equal((await get(back,'later','api/state')).balance,500);
});
