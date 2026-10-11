import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import worker from '../worker/index.js';
import {RARITIES,extendPrice,shieldHoursFor,footprintSize,hiddenUnder,overlaps,regionOf,corners} from '../public/rules.js';
import {RATE_BURST} from '../worker/rate-limit.js';

// What a player with developer tools found besides the log of answers: values in a body that cannot be turned into a
// number or a text, ordinary refusals in the error log, a shield that ends on a fraction of a millisecond, an
// extension refused in the wrong words, a destroyed sticker left under others, a search with a space at the end.
// The worker's real code and SQL on SQLite with every migration applied (D1's shape).
const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
async function wall(extra={}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
 const pause=()=>new Promise(r=>setTimeout(r,Math.random()*2));
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){await pause();return db.prepare(sql).get(...args)??null;},async all(){await pause();return {results:db.prepare(sql).all(...args)};},async run(){await pause();return db.prepare(sql).run(...args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){await pause();db.exec('BEGIN');try{for(const s of list)db.prepare(s.sql).run(...s.args);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
 return {db,ctx:{waitUntil(){}},env:{LOCAL_PREVIEW:'true',SIM_GRANT:'true',ASSETS:{fetch:asset},DB,...extra}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const id=()=>crypto.randomUUID();
// raw: the body as the text it is sent as, for values JSON.stringify would not write.
const ask=(w,player,route,body,raw)=>worker.fetch(new Request('http://127.0.0.1/'+route,{method:body||raw?'POST':'GET',headers:{'x-preview-user':player,...(body||raw?{'Content-Type':'application/json'}:{})},body:raw??(body?JSON.stringify(body):undefined)}),w.env,w.ctx);
const get=async(w,player,route,body,raw)=>{const r=await ask(w,player,route,body,raw);return {status:r.status,...await r.json()};};
const hand=(db,player,inventory)=>db.prepare('UPDATE accounts SET inventory=?,revision=revision+1 WHERE id=?').run(JSON.stringify(inventory),player);
const catalog=JSON.parse(await readFile('public/catalog.json','utf8')),cases=JSON.parse(await readFile('public/collections.json','utf8')).sort((a,b)=>a.cost-b.cost);
const cheapest=cases[0],SAD='legacy-peepo-sad',inCases=catalog.filter(s=>!s.caseExcluded),source=await readFile('worker/index.js','utf8');
// Everything the code writes to the error log while `run` runs.
async function logged(run){const real=console.error,lines=[];console.error=(...parts)=>lines.push(parts.join(' '));try{await run();}finally{console.error=real;}return lines;}

test('a value that cannot be turned into a number or a text is an ordinary refusal, never «не удалось сохранить»',{skip:!sqlite},async()=>{
 const w=await wall(),me='devtools',state=await get(w,me,'api/state'),[sticker,second]=Object.keys(state.inventory);
 const mine=await get(w,me,'api/place',{requestId:id(),stickerId:second,x:20000,y:20000});assert.equal(mine.kind,'place');
 // As JSON text: an object whose own toString is not a function, one with nothing to convert by, the same inside an
 // array, an array nested seven thousand deep, and plain values of the wrong kind.
 const deep='['.repeat(7000)+']'.repeat(7000),odd=['{"toString":1}','{"toString":null,"valueOf":null}','[{"toString":1}]',deep,'{}','[]','[1,2]','true'];
 const good={place:{stickerId:sticker,x:9000,y:9000,rotation:0,requestId:'r'.repeat(20)},open:{collectionId:cheapest.id,requestId:'r'.repeat(20)},charge:{requestId:'r'.repeat(20)},daily:{requestId:'r'.repeat(20)},extend:{placementId:mine.placement.id,requestId:'r'.repeat(20)},'sim-grant':{coins:5}};
 const fields=[['place','x'],['place','y'],['place','rotation'],['place','requestId'],['place','stickerId'],['open','requestId'],['open','collectionId'],['charge','requestId'],['daily','requestId'],['extend','placementId'],['extend','requestId'],['sim-grant','coins'],['nick','nick'],['report','stickerId'],['report','reason']];
 const before={accounts:w.db.prepare('SELECT balance,inventory,daily_day,charge_at FROM accounts WHERE id=?').get(me),placements:w.db.prepare('SELECT count(*) AS n FROM placements').get().n};
 const lines=await logged(async()=>{
  for(const [route,field] of fields)for(const value of odd){
   // The body is written by hand: the field's value is the odd text itself.
   const rest=Object.entries({...(good[route]||{}),...(route==='report'?{stickerId:sticker,reason:'not_meme'}:{})}).filter(([k])=>k!==field).map(([k,v])=>JSON.stringify(k)+':'+JSON.stringify(v));
   const raw='{'+[...rest,JSON.stringify(field)+':'+value].join(',')+'}';assert.ok(raw.length<16000);
   // The limit on actions is not what is looked at here: its counters start anew for every request.
   w.db.prepare('DELETE FROM rate_limits').run();
   const r=await get(w,me,'api/'+route,null,raw);
   assert.equal(r.status,400,`${route} ${field}=${value.slice(0,30)} → ${r.status} ${r.error}`);assert.match(r.error,/[а-яё]/i);assert.ok(!/Не удалось сохранить/.test(r.error));
  }
 });
 assert.deepEqual(lines,[],'None of it is a fault of the server');
 // Nothing was done for any of them (the limiter counted them and that is all).
 assert.deepEqual(w.db.prepare('SELECT balance,inventory,daily_day,charge_at FROM accounts WHERE id=?').get(me),before.accounts);assert.equal(w.db.prepare('SELECT count(*) AS n FROM placements').get().n,before.placements);
 assert.equal(w.db.prepare('SELECT count(*) AS n FROM actions').get().n,1);
});

test('numbers sent as text keep working; a request id is a text and nothing else',{skip:!sqlite},async()=>{
 const w=await wall({DISABLE_SHIELDS:'true'}),me='lenient';await get(w,me,'api/state');hand(w.db,me,{[SAD]:9});
 const put=async(extra,requestId=id())=>get(w,me,'api/place',{requestId,stickerId:SAD,...extra});
 // Stickers are no longer turned, and a paste that asks for a turn is refused (the test after this one). What asks for
 // none: a zero in any writing, no field at all, null, a text that is no number.
 let p=await put({x:'16000',y:' 3000 ',rotation:'0.0'});assert.equal(p.kind,'place');assert.deepEqual([p.placement.x,p.placement.y,p.placement.rotation],[16000,3000,0]);
 p=await put({x:'1.8e4',y:3000});assert.deepEqual([p.placement.x,p.placement.rotation],[18000,0],'No rotation is no turn');
 p=await put({x:20000,y:3000,rotation:null});assert.equal(p.placement.rotation,0);
 p=await put({x:22000,y:3000,rotation:'sideways'});assert.equal(p.placement.rotation,0,'A text that is no number is no turn, as before');
 for(const bad of [{x:'here',y:3000},{x:24000},{x:null,y:3000},{x:'Infinity',y:3000},{x:24000,y:'1e9',rotation:0}]){const r=await put(bad);assert.equal(r.status,400,JSON.stringify(bad));assert.match(r.error,/внутри границ стены/);}
 // A turn written as a text is a turn all the same, and so is one no sticker could ever be given: none of them is
 // said to be outside the wall any more.
 for(const turn of ['90',' 15 ',361,'1e9','Infinity',-.5]){const r=await put({x:24000,y:3000,rotation:turn});assert.equal(r.status,400,JSON.stringify(turn));assert.match(r.error,/больше не поворачиваются/);}
 // The id of a request: 12 to 80 letters, digits and hyphens, as a text. (The limit on actions is not what is looked at here.)
 w.db.prepare('DELETE FROM rate_limits').run();
 for(const bad of [123456789012345,['a'.repeat(20)],null,undefined,true,'short','with space 1234567','x'.repeat(81)]){const r=await get(w,me,'api/place',{stickerId:SAD,x:26000,y:3000,requestId:bad});assert.equal(r.status,400,JSON.stringify(bad));assert.match(r.error,/Не удалось подтвердить действие/);}
 assert.equal((await put({x:26000,y:3000},'x'.repeat(80))).kind,'place');
 assert.equal(w.db.prepare('SELECT count(*) AS n FROM placements').get().n,5);assert.equal(JSON.parse(w.db.prepare('SELECT inventory FROM accounts WHERE id=?').get(me).inventory)[SAD],4);
 // Local coins: a number or a text that reads as one. (The limit on actions is not what is looked at here.)
 w.db.prepare('DELETE FROM rate_limits').run();
 const start=w.db.prepare('SELECT balance FROM accounts WHERE id=?').get(me).balance;
 assert.equal((await get(w,me,'api/sim-grant',{coins:'25'})).balance,start+25);assert.equal((await get(w,me,'api/sim-grant',{coins:10})).balance,start+35);assert.equal((await get(w,me,'api/sim-grant',{})).balance,start+35);
});

// The owner's decision of 10 October 2026: stickers are not turned. Pasted at every angle they made a mess of the wall
// and left white gaps. Neither page sends a turn any more (careless-player.test.mjs); a page left open since before, or
// a script, may.
const TURN_REFUSAL='Стикеры больше не поворачиваются. Обнови страницу и наклей ещё раз.';
test('a paste that asks for a turn is refused in plain words: nothing is pasted straight instead, nothing is spent or stored; straight, the same request is a paste',{skip:!sqlite},async()=>{
 const w=await wall(),me='old-page',other='stands-there';await get(w,me,'api/state');await get(w,other,'api/state');hand(w.db,me,{[SAD]:4});
 const sad=catalog.find(s=>s.id===SAD),at={x:9000,y:9000};
 // Two stickers of another player stand near: one open to a blow (a paste on it would be spent), one under a shield.
 const row=w.db.prepare("INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) VALUES (?,?,?,?,?,92,0,30,30,?,1,?)");
 row.run('open',SAD,other,at.x+400,at.y,1,1);row.run('shielded',SAD,other,at.x+800,at.y,Date.now()+9e8,2);
 w.db.prepare('INSERT INTO world (id,revision) VALUES (1,2) ON CONFLICT(id) DO UPDATE SET revision=2').run();
 const all=()=>JSON.stringify({account:w.db.prepare('SELECT * FROM accounts WHERE id=?').get(me),wall:w.db.prepare('SELECT * FROM placements ORDER BY id').all(),actions:w.db.prepare('SELECT * FROM actions').all(),regions:w.db.prepare('SELECT * FROM regions ORDER BY id').all(),world:w.db.prepare('SELECT * FROM world').all(),funnel:w.db.prepare('SELECT * FROM funnel ORDER BY day,step').all(),collected:w.db.prepare('SELECT * FROM collected ORDER BY account,sticker_id').all()});
 const before=all(),put=(body,requestId=id())=>{w.db.prepare('DELETE FROM rate_limits').run();return get(w,me,'api/place',{requestId,stickerId:SAD,...body});};
 // Every turn a page could send (steps of 15°), and what only a script would: a full circle, a fraction, a turn as
 // a text. On a free place, on a sticker it would have fought, on a shield: the answer is the same, and it is not
 // «не удалось сохранить». The sticker is not put up straight instead.
 const asked=[],lines=await logged(async()=>{
  for(const [rotation,dx] of [[15,0],[345,0],[90,0],[180,0],[-15,0],[360,0],[720,0],[.5,0],[1e-9,0],['45',0],[15,400],[90,800]]){
   const key=id(),r=await put({x:at.x+dx,y:at.y,rotation},key);asked.push(key);
   assert.deepEqual(r,{status:400,error:TURN_REFUSAL},JSON.stringify([rotation,dx]));
  }
 });
 assert.deepEqual(lines,[],'A refusal written for the player is not a fault');assert.equal(all(),before,'Nothing was spent, pasted, fought, counted or stored');
 // What is said first. A place outside the wall is outside for a straight sticker too, and that is still the answer.
 // At 50,50 this sticker lies inside the wall straight, and turned by 45° it did not: the turn is what is refused.
 assert.deepEqual(await put({x:10,y:10,rotation:45}),{status:400,error:'Наклей стикер внутри границ стены'});
 assert.ok(corners({...at,...footprintSize(sad,sad.size),x:50,y:50,size:sad.size,rotation:45}).some(([x,y])=>x<0||y<0));
 assert.deepEqual(await put({x:50,y:50,rotation:45}),{status:400,error:TURN_REFUSAL});
 // A value that is no number at all is a wrong request, as it was.
 assert.equal((await get(w,me,'api/place',null,JSON.stringify({requestId:id(),stickerId:SAD,...at}).replace('}',',"rotation":[15]}'))).error,'Неверный запрос');
 assert.equal(all(),before);
 // The refused request sent again without the turn (the player took the sticker in hand anew, or reloaded the page:
 // the id is not kept by a refusal) is an ordinary paste: with `rotation` 0, and with no `rotation` at all.
 const first=await put({...at,rotation:0},asked[0]);
 assert.deepEqual([first.status,first.kind,first.placement.rotation,first.inventory[SAD]],[200,'place',0,3]);
 const second=await put({x:at.x,y:at.y+400},asked[1]);
 assert.deepEqual([second.status,second.kind,second.placement.rotation,second.inventory[SAD]],[200,'place',0,2]);
 assert.deepEqual(w.db.prepare('SELECT x,y,rotation FROM placements WHERE owner=? ORDER BY y').all(me).map(r=>[r.x,r.y,r.rotation]),[[at.x,at.y,0],[at.x,at.y+400,0]]);
 // And on the sticker the turned paste would have fought it fights now, as any paste does.
 const blow=await put({x:at.x+400,y:at.y},asked[10]);assert.equal(blow.kind,'attack');assert.deepEqual(blow.fights.map(f=>[f.id,f.destroyed]),[['open',true]]);assert.equal(blow.inventory[SAD],1);
 const guarded=await put({x:at.x+800,y:at.y},asked[11]);assert.deepEqual([guarded.kind,guarded.target.id,guarded.inventory[SAD]],['shield','shielded',1]);
 assert.equal(w.db.prepare('SELECT count(*) AS n FROM actions WHERE applied=1').get().n,3);
 // A request that was answered is answered the same way whatever is sent under its id afterwards (that is what the id
 // is for): a page from before the change that made its turned paste in time and lost the answer asks again with the
 // turn in the body, and gets the answer of the paste it made, not a refusal.
 const again=await put({...at,rotation:15},asked[0]);assert.equal(again.status,200);assert.equal(again.placement.id,first.placement.id);assert.equal(again.inventory[SAD],1);
 assert.equal(w.db.prepare('SELECT count(*) AS n FROM placements WHERE owner=?').get(me).n,2);
 // The wall says how each sticker lies: every new one straight, and one that lay turned before the change as it lies.
 // The geometry still weighs it turned (mechanics.test.mjs, piles.test.mjs).
 w.db.prepare("INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) VALUES ('turned-before',?,?,?,?,92,30,30,30,1,1,9)").run(SAD,other,at.x-400,at.y);
 const seen=(await get(w,me,`api/wall?x=${at.x}&y=${at.y}`)).placements,lies=Object.fromEntries(seen.map(p=>[p.id,p.rotation]));
 assert.deepEqual(lies,{[first.placement.id]:0,[second.placement.id]:0,open:0,shielded:0,'turned-before':30});
 // The words, as the player reads them: what happened and what to do, with no word of the other client's («щит»), so
 // the XP page shows them as written and adds its own «Стикер не списан.»
 assert.ok(source.includes(`if(turned)fail('${TURN_REFUSAL}');`));assert.ok(!/щит|HP/i.test(TURN_REFUSAL));
});

test('the error log is for faults: a refusal written for the player leaves no line in it',{skip:!sqlite},async()=>{
 // A minute of its own for the log, by a clock a week ahead from the first line of the test to the last: the limit
 // on lines (see the next test) must not be what keeps the log empty here.
 const real=Date.now,shift=7*86400000;Date.now=()=>real()+shift;
 const w=await wall(),me='refused',state=await get(w,me,'api/state'),[sticker]=Object.keys(state.inventory);
 await get(w,'neighbour','api/state');const theirs=await get(w,'neighbour','api/place',{requestId:id(),stickerId:Object.keys((await get(w,'neighbour','api/state')).inventory)[0],x:9000,y:9000});
 const seen=[];
 const lines=await logged(async()=>{
  const refuse=async(status,pattern,...call)=>{const r=await get(w,...call);assert.equal(r.status,status,JSON.stringify(call)+' '+r.error);assert.match(r.error,pattern);seen.push(status);};
  w.db.prepare('UPDATE accounts SET balance=10 WHERE id=?').run(me);
  await refuse(400,/Недостаточно монет/,me,'api/open',{requestId:id(),collectionId:cheapest.id});
  await refuse(400,/Коллекция не найдена/,me,'api/open',{requestId:id(),collectionId:'no-such-case'});
  assert.equal((await get(w,me,'api/charge',{requestId:id()})).kind,'charge');
  await refuse(409,/Бесплатный стикер ещё копится/,me,'api/charge',{requestId:id()});
  await refuse(400,/Стикер не найден/,me,'api/place',{requestId:id(),stickerId:'no-such-sticker',x:1,y:1});
  await refuse(400,/внутри границ стены/,me,'api/place',{requestId:id(),stickerId:sticker,x:-5,y:1});
  await refuse(400,/больше не поворачиваются/,me,'api/place',{requestId:id(),stickerId:sticker,x:12000,y:9000,rotation:15});
  await refuse(403,/только щит своего стикера/,me,'api/extend',{requestId:id(),placementId:theirs.placement.id});
  await refuse(400,/Ник/,me,'api/nick',{nick:'<b>'});
  await refuse(400,/Неверный запрос/,me,'api/open',null,'{"collectionId":');
  await refuse(404,/Не найдено/,me,'api/no-such-route',{});
  // A shield is an answer, not even a refusal.
  assert.equal((await get(w,me,'api/place',{requestId:id(),stickerId:sticker,x:9000,y:9000})).kind,'shield');
  // Too many actions in a row.
  const flood=await Promise.all(Array.from({length:RATE_BURST+6},()=>get(w,'flooder','api/nick',{nick:'Потоп_1'})));assert.ok(flood.some(r=>r.status===429));
  // Another site's request, a body too big, a player nobody knows (with the gate on).
  const foreign=await worker.fetch(new Request('http://127.0.0.1/api/open',{method:'POST',headers:{'x-preview-user':me,'Content-Type':'application/json',Origin:'https://elsewhere.example'},body:'{}'}),w.env,w.ctx);assert.equal(foreign.status,403);
  await refuse(413,/Слишком большой/,me,'api/open',null,'{"pad":"'+'x'.repeat(17000)+'"}');
  const gated=await worker.fetch(new Request('https://wall.example/api/open',{method:'POST',headers:{'CF-Connecting-IP':'198.51.100.7','Content-Type':'application/json'},body:'{}'}),{...w.env,LOCAL_PREVIEW:'',TURNSTILE_SECRET:'s'},w.ctx);assert.equal(gated.status,401);
 }).finally(()=>{Date.now=real;});
 assert.ok(seen.length>=10);assert.deepEqual(lines,[]);
});

test('a real fault is logged with the address asked, and a fault on every request cannot flood the log',{skip:!sqlite},async()=>{
 const w=await wall(),me='faulty';await get(w,me,'api/state');
 const limit=Number(/const LOG_LINES=(\d+)/.exec(source)[1]);assert.ok(limit>=5&&limit<=60);
 const broken={...w.env,DB:{prepare(){throw Error('D1_ERROR: the database is on fire');},batch(){throw Error('D1_ERROR: the database is on fire');}}};
 const real=Date.now;let now=real()+10*86400000;Date.now=()=>now;
 try{
  // One fault: one line, with the route and what went wrong; the player is told nothing of it.
  let lines=await logged(async()=>{const r=await worker.fetch(new Request('http://127.0.0.1/api/state',{headers:{'x-preview-user':me}}),broken,w.ctx);assert.equal(r.status,503);assert.deepEqual(await r.json(),{error:'Не удалось сохранить действие. Проверь соединение и повтори.'});});
  assert.equal(lines.length,1);assert.match(lines[0],/^StickerWall API \/api\/state D1_ERROR: the database is on fire$/);
  // A refusal of the 5xx kind is the server's trouble too, whoever worded it.
  now+=61000;
  lines=await logged(async()=>{const r=await worker.fetch(new Request('http://127.0.0.1/api/wall',{headers:{'x-preview-user':me}}),{...w.env,DB:undefined},w.ctx);assert.equal(r.status,503);assert.match((await r.json()).error,/временно недоступна/);});
  assert.equal(lines.length,1);assert.match(lines[0],/^StickerWall API \/api\/wall Стена временно недоступна/);
  // The same fault on a hundred requests inside one minute: no more than the limit of lines.
  now+=61000;
  lines=await logged(async()=>{for(let i=0;i<100;i++){now+=100;assert.equal((await worker.fetch(new Request('http://127.0.0.1/api/state',{headers:{'x-preview-user':me}}),broken,w.ctx)).status,503);}});
  assert.equal(lines.length,limit);
  // The next minute says how many were left out, and starts counting again.
  now+=61000;
  lines=await logged(async()=>{for(let i=0;i<3;i++)await worker.fetch(new Request('http://127.0.0.1/api/state',{headers:{'x-preview-user':me}}),broken,w.ctx);});
  assert.equal(lines.length,3);assert.match(lines[0],new RegExp(`\\(and ${100-limit} more not logged\\)$`));assert.ok(!/not logged/.test(lines[1]));
  // A very long address does not make a very long line.
  now+=61000;
  lines=await logged(async()=>{await worker.fetch(new Request('http://127.0.0.1/api/'+'x'.repeat(3000),{headers:{'x-preview-user':me}}),broken,w.ctx);});
  assert.equal(lines.length,1);assert.ok(lines[0].length<200);
 }finally{Date.now=real;}
 // The one place the log is written from: no other console.error in the game's server.
 assert.equal([...source.matchAll(/console\.error/g)].length,1);
});

test('a shield ends on a whole millisecond, whatever the price of the sticker\'s case, when placed and when extended',{skip:!sqlite},async()=>{
 const w=await wall(),me='dear-case',dear=cases.find(c=>c.cost>cheapest.cost),common=inCases.find(s=>s.collectionId===dear.id&&s.rarity==='common'),rare=inCases.find(s=>s.collectionId===dear.id&&s.rarity==='rare');
 // The length of such a shield is not a whole number of milliseconds: that is what used to be stored.
 const exact=shieldHoursFor('common',dear.cost,cheapest.cost)*3600000;assert.ok(!Number.isInteger(exact));
 await get(w,me,'api/state');hand(w.db,me,{[common.id]:1,[rare.id]:1});await get(w,me,'api/sim-grant',{coins:100000});
 const kind=placement=>({...w.db.prepare('SELECT typeof(shield_until) AS t,shield_until AS until FROM placements WHERE id=?').get(placement)});
 for(const [s,x] of [[common,5000],[rare,9000]]){
  const length=Math.round(shieldHoursFor(s.rarity,dear.cost,cheapest.cost)*3600000);
  const put=await get(w,me,'api/place',{requestId:id(),stickerId:s.id,x,y:5000});assert.equal(put.kind,'place');
  assert.ok(Number.isInteger(put.placement.shieldUntil));assert.equal(put.placement.shieldUntil,put.placement.placedAt+length);assert.deepEqual(kind(put.placement.id),{t:'integer',until:put.placement.shieldUntil});
  // Six extensions: each adds the sticker's own shield again, in whole milliseconds, and the fractions do not add
  // up: after any number of them the shield ends within half a millisecond of the exact sum of its lengths.
  let until=put.placement.shieldUntil;const exact=shieldHoursFor(s.rarity,dear.cost,cheapest.cost)*3600000;
  for(let n=0;n<6;n++){
   const more=await get(w,me,'api/extend',{requestId:id(),placementId:put.placement.id});assert.equal(more.kind,'extend',more.error);assert.equal(more.price,extendPrice(s.rarity,dear.cost,n));
   assert.ok(Number.isInteger(more.shieldUntil));assert.ok([length-1,length,length+1].includes(more.shieldUntil-until));assert.ok(Math.abs(more.shieldUntil-(put.placement.placedAt+(n+2)*exact))<=.5,`${n+1} extensions`);
   assert.deepEqual(kind(put.placement.id),{t:'integer',until:more.shieldUntil});until=more.shieldUntil;
  }
  assert.equal(until,put.placement.placedAt+Math.round(7*exact));
  // A shield stored before, with its fraction: the next extension leaves a whole number.
  w.db.prepare('UPDATE placements SET shield_until=shield_until+0.8457 WHERE id=?').run(put.placement.id);assert.equal(kind(put.placement.id).t,'real');
  const fixed=await get(w,me,'api/extend',{requestId:id(),placementId:put.placement.id});assert.ok(Number.isInteger(fixed.shieldUntil));assert.equal(fixed.shieldUntil,until+1+Math.round(8*exact)-Math.round(7*exact));assert.equal(kind(put.placement.id).t,'integer');
  const onWall=(await get(w,me,`api/wall?x=${x}&y=5000&width=400&height=400`)).placements.find(p=>p.id===put.placement.id);assert.equal(onWall.shieldUntil,fixed.shieldUntil);
 }
 assert.equal(w.db.prepare("SELECT count(*) AS n FROM placements WHERE typeof(shield_until)<>'integer'").get().n,0);
 // The cheapest case needs no rounding and is as it was.
 assert.equal(RARITIES.common.shieldHours*3600000,900000);
});

test('extending a sticker that was placed without a shield is refused in its own words, not as a shield that ran out',{skip:!sqlite},async()=>{
 const w=await wall(),me='thirty-first';await get(w,me,'api/state');hand(w.db,me,{[SAD]:3});
 const first=await get(w,me,'api/place',{requestId:id(),stickerId:SAD,x:5000,y:5000});assert.ok(first.placement.shieldUntil>first.placement.placedAt);
 // Past the limit of shielded stickers the next one goes up bare: thirty more shielded ones are written straight to the wall.
 const row=w.db.prepare("INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) VALUES (?,?,?,?,25000,92,0,30,30,?,?,?)");
 for(let i=0;i<30;i++)row.run(id(),SAD,me,1000+i*300,Date.now()+3600000,Date.now(),100+i);
 const bare=await get(w,me,'api/place',{requestId:id(),stickerId:SAD,x:9000,y:5000});assert.equal(bare.kind,'place');assert.equal(bare.placement.shieldUntil,bare.placement.placedAt);
 const before=w.db.prepare('SELECT balance FROM accounts WHERE id=?').get(me).balance;
 const no=await get(w,me,'api/extend',{requestId:id(),placementId:bare.placement.id});
 assert.equal(no.status,409);assert.equal(no.error,'Продлевать нечего: этот стикер с самого начала стоит открытым.');
 // A shield that was there and ran out keeps its own sentence; one still on is extended.
 w.db.prepare('UPDATE placements SET shield_until=placed_at+5 WHERE id=?').run(first.placement.id);
 const late=await get(w,me,'api/extend',{requestId:id(),placementId:first.placement.id});assert.equal(late.status,409);assert.equal(late.error,'Щит уже закончился — продлить можно, только пока он действует.');
 assert.equal(w.db.prepare('SELECT balance FROM accounts WHERE id=?').get(me).balance,before);assert.equal(w.db.prepare('SELECT count(*) AS n FROM placements WHERE extensions>0').get().n,0);
 // The XP client rewrites every refusal of an extension that has «щит» in it (in «защита» as well) into its own
 // sentence about a shield that ran out. This one has no such letters in it and reaches both clients as written.
 assert.ok(!/щит/i.test(no.error));
 const xp=await readFile('public/xp.js','utf8'),context={};
 (await import('node:vm')).runInNewContext(xp.slice(xp.indexOf('const extendRefusal='),xp.indexOf('function retitle('))+';this.say=extendRefusal;',context);
 assert.equal(context.say(Object.assign(Error(no.error),{status:409})),no.error);
});

test('a sticker destroyed under others by a hit is removed at once when nothing of it can be seen',{skip:!sqlite},async()=>{
 const w=await wall({DISABLE_SHIELDS:'true'}),sad=catalog.find(s=>s.id===SAD),at={x:12000,y:20000};   // clear of the club quarter
 const shape=(s,extra)=>({...footprintSize(s,s.size),size:s.size,rotation:0,...at,...extra});
 // A cover: a bigger sticker of the same case that hides a Sad Peepo lying exactly under it.
 const cover=inCases.find(s=>s.rarity==='epic'&&s.collectionId===cheapest.id&&hiddenUnder(shape(sad),[shape(s)]));assert.ok(cover);
 for(const p of ['under','over','hitter','passer'])await get(w,p,'api/state');hand(w.db,'hitter',{[SAD]:4});hand(w.db,'passer',{[SAD]:2});
 const put=(key,stickerId,owner,hp,layer,x=at.x)=>{const s=catalog.find(c=>c.id===stickerId);w.db.prepare('INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) VALUES (?,?,?,?,?,?,0,?,?,1,1,?)').run(key,stickerId,owner,x,at.y,s.size,hp,RARITIES[s.rarity].hp,layer);return key;};
 // From the bottom up: a destroyed sticker an earlier hit left hidden, a live one, and over both a destroyed cover
 // (what is seen of it stays on the wall). Aside: a destroyed sticker that is in plain sight.
 const stale=put(id(),SAD,'under',0,1),live=put(id(),SAD,'under',30,2),top=put(id(),cover.id,'over',0,3),seen=put(id(),SAD,'under',0,4,13000);
 w.db.prepare('INSERT INTO world (id,revision) VALUES (1,4) ON CONFLICT(id) DO UPDATE SET revision=4').run();
 const region=()=>w.db.prepare('SELECT revision FROM regions WHERE id=?').get(regionOf(at.x,at.y))?.revision||0,before=region();
 // The hit goes "through" the destroyed cover to the live sticker under it and destroys it.
 const hit={requestId:id(),stickerId:SAD,...at},d=await get(w,'hitter','api/place',hit);
 assert.equal(d.kind,'attack');assert.equal(d.targetId,live);assert.ok(d.destroyed);assert.equal(d.bounty,10);
 // Nothing of it can be seen: its row goes with the hit, and so does the one left hidden before. The cover stays.
 assert.deepEqual([...d.removed].sort(),[stale,live].sort());
 assert.deepEqual(w.db.prepare('SELECT id FROM placements ORDER BY layer').all().map(r=>r.id),[top,seen]);
 assert.equal(region(),before+1);assert.equal(w.db.prepare('SELECT revision FROM world WHERE id=1').get().revision,5);
 // The same request again: the same answer, nothing more removed.
 const again=await get(w,'hitter','api/place',hit);assert.deepEqual(again.removed,d.removed);assert.equal(again.targetId,live);assert.equal(w.db.prepare('SELECT count(*) AS n FROM placements').get().n,2);
 // A destroyed sticker that can still be seen is not erased by a hit, and neither is one that only lost some HP.
 const rare=inCases.find(s=>s.rarity==='rare'&&s.collectionId===cheapest.id),wounded=put(id(),rare.id,'under',600,6,14000);
 const graze=await get(w,'hitter','api/place',{requestId:id(),stickerId:SAD,x:14000,y:at.y});assert.equal(graze.kind,'attack');assert.ok(!graze.destroyed);assert.deepEqual(graze.removed,[]);assert.equal(w.db.prepare('SELECT hp FROM placements WHERE id=?').get(wounded).hp,570);
 const open=put(id(),SAD,'under',30,7,15000),kill=await get(w,'hitter','api/place',{requestId:id(),stickerId:SAD,x:15000,y:at.y});
 assert.ok(kill.destroyed,JSON.stringify(kill));assert.deepEqual(kill.removed,[]);assert.equal(w.db.prepare('SELECT hp FROM placements WHERE id=?').get(open).hp,0);
 assert.ok(overlaps(shape(sad),shape(cover)));
});

test('the catalog search does not mind spaces around the words or several between them',{skip:!sqlite},async()=>{
 const w=await wall(),find=async q=>{const r=await worker.fetch(new Request('http://127.0.0.1/api/catalog?q='+encodeURIComponent(q)),w.env,w.ctx);assert.equal(r.status,200);const d=await r.json();return {total:d.total,ids:d.stickers.map(s=>s.id)};};
 const plain=await find('sadge');assert.ok(plain.total>=10);
 // A phone's keyboard leaves a space after the word.
 for(const q of ['sadge ',' sadge','  sadge  ','sadge\t','sadge ','SADGE ','\n sadge'])assert.deepEqual(await find(q),plain,JSON.stringify(q));
 const two=await find('sad peepo');assert.ok(two.total>=1);assert.ok(two.ids.includes(SAD));
 for(const q of ['sad  peepo','Sad   Peepo ',' sad \t peepo'])assert.deepEqual(await find(q),two,JSON.stringify(q));
 // The space between two words still counts: it is one space, not none.
 assert.ok(!(await find('sadpeepo')).ids.includes(SAD));assert.equal((await find('no such sticker at all 12345')).total,0);
 // Nothing but spaces is no search.
 const all=await find('');assert.equal(all.total,inCases.length);assert.deepEqual(await find('   '),all);
 // With a case chosen as well.
 const r=await worker.fetch(new Request('http://127.0.0.1/api/catalog?collection='+cheapest.id+'&q='+encodeURIComponent(' peepo ')),w.env,w.ctx),d=await r.json();
 assert.ok(d.total>=1);assert.ok(d.stickers.every(s=>s.collectionId===cheapest.id&&/peepo/i.test(s.name)));
});
