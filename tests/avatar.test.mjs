import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import worker from '../worker/index.js';
import admin from '../admin/index.js';
import {forgetAttempts} from '../admin/tools.js';
import {AVATAR_SIZE,AVATAR_PRICE,AVATAR_PER_DAY,avatarPixels,avatarBmp,avatarView} from '../worker/avatar.js';
import {PICTURE_LIMIT,READ_LIMIT,pictureLimit} from '../worker/rate-limit.js';
import {CLUB_COINS} from '../public/rules.js';

// A player's own avatar: a picture of 32 by 32 points bought once for coins (the owner's decision of 9 October 2026).
// The real code and SQL of the game's server and of the owner's tools on one SQLite with every migration applied, in
// D1's shape: each call yields, so requests interleave between statements, and a batch is one transaction that
// answers with one result per statement.
const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
const migrations=await Promise.all((await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort().map(async f=>[f,(await readFile('drizzle/'+f,'utf8')).replaceAll('--> statement-breakpoint','')]));
const KEY='test-only-owner-key-0123456789',TOOLS='https://tools.example';
// upTo: only the migrations before this one, for a database that has not had the newest yet.
async function wall(extra={},upTo='9999'){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:'),sqls=[];
 for(const [file,sql] of migrations)if(file<upTo)db.exec(sql);
 const pause=()=>new Promise(r=>setTimeout(r,Math.random()*2));
 const one=(sql,args)=>/^\s*SELECT|RETURNING/i.test(sql)?{results:db.prepare(sql).all(...args),meta:{}}:{results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}};
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){sqls.push(sql);await pause();return db.prepare(sql).get(...args)??null;},async all(){sqls.push(sql);await pause();return {results:db.prepare(sql).all(...args)};},async run(){sqls.push(sql);await pause();return one(sql,args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){await pause();for(const s of list)sqls.push(s.sql);db.exec('BEGIN');try{const out=list.map(s=>one(s.sql,s.args));db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 forgetAttempts();
 return {db,sqls,ctx:{waitUntil(){}},env:{LOCAL_PREVIEW:'true',SIM_GRANT:'true',ASSETS:{fetch:asset},DB,...extra},tools:{ADMIN_KEY:KEY,ASSETS:{fetch:asset},DB,MAIN_URL:'https://wall.example'}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const id=()=>crypto.randomUUID();
// The game as a local preview player. raw: the body as the text it is sent as.
const ask=(w,player,route,body,raw)=>worker.fetch(new Request('http://127.0.0.1/'+route,{method:body||raw?'POST':'GET',headers:{'x-preview-user':player,...(body||raw?{'Content-Type':'application/json'}:{})},body:raw??(body?JSON.stringify(body):undefined)}),w.env,w.ctx);
const get=async(w,player,route,body,raw)=>{const r=await ask(w,player,route,body,raw);return {status:r.status,...await r.json()};};
// The game in the production shape: no local preview, players are cookies, addresses come in CF-Connecting-IP.
const visit=(w,ip,route,body,cookie,headers={})=>worker.fetch(new Request('https://wall.example/'+route,{method:body?'POST':'GET',headers:{'CF-Connecting-IP':ip,...(body?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:'sw_session='+cookie}:{}),...headers},body:body?JSON.stringify(body):undefined}),w.env,w.ctx);
const issued=r=>r.headers.get('Set-Cookie')?.match(/sw_session=([a-f0-9]{64})/)?.[1];
// The owner's tools. A body makes it a POST from the tools' own page (own origin, JSON) unless told otherwise.
const call=(w,route,{body,cookie,origin=TOOLS,type='application/json'}={})=>admin.fetch(new Request(TOOLS+route,{method:body!==undefined?'POST':'GET',headers:{'CF-Connecting-IP':'203.0.113.9',...(body!==undefined&&type?{'Content-Type':type}:{}),...(body!==undefined&&origin?{Origin:origin}:{}),...(cookie?{Cookie:cookie}:{})},body:body!==undefined?JSON.stringify(body):undefined}),w.tools);
const signIn=async w=>{const r=await call(w,'/login',{body:{key:KEY}});assert.equal(r.status,200,await r.clone().text());return r.headers.get('Set-Cookie').split(';')[0];};
const row=(db,player)=>db.prepare('SELECT * FROM accounts WHERE id=?').get(player);
const kept=(db,player)=>db.prepare('SELECT * FROM avatars WHERE account=?').get(player)??null;
const count=(db,table,where='1',...args)=>db.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).get(...args).n;
// Everything the code writes to the error log while `run` runs.
async function logged(run){const real=console.error,lines=[];console.error=(...parts)=>lines.push(parts.join(' '));try{await run();}finally{console.error=real;}return lines;}
// A picture as the page sends it: 32 by 32 points, three bytes each, as base64. Each seed is another picture.
const BYTES=AVATAR_SIZE*AVATAR_SIZE*3;
const colours=seed=>Uint8Array.from({length:BYTES},(_,i)=>(i*7+seed*31+(i%3)*85)&255);
const picture=seed=>Buffer.from(colours(seed)).toString('base64');
// The colours a BMP file holds, read back the way a browser reads it: the header says where and how.
function readBmp(bytes){
 const file=new Uint8Array(bytes),head=new DataView(file.buffer,file.byteOffset,file.byteLength),from=head.getUint32(10,true),width=head.getInt32(18,true),height=head.getInt32(22,true),out=new Uint8Array(width*height*3);
 assert.equal(String.fromCharCode(file[0],file[1]),'BM');assert.equal(head.getUint32(2,true),file.length);assert.equal(head.getUint32(14,true),40);assert.equal(head.getUint16(26,true),1);assert.equal(head.getUint16(28,true),24);assert.equal(head.getUint32(30,true),0,'not compressed');
 const line=Math.ceil(width*3/4)*4;assert.equal(file.length,from+line*height);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const at=from+(height-1-y)*line+x*3,to=(y*width+x)*3;out[to]=file[at+2];out[to+1]=file[at+1];out[to+2]=file[at];}
 return {width,height,colours:out};
}
const shown=async(w,player,rev)=>ask(w,'anyone',`api/avatar?id=${encodeURIComponent(player)}&v=${rev}`);
const newcomer=async(w,player,coins=AVATAR_PRICE)=>{const state=await get(w,player,'api/state');if(coins)await get(w,player,'api/sim-grant',{coins});return state.balance+coins;};
// Every action of an account is counted (twenty in two seconds, see rate-limit.js). A test that sends more than a
// person could starts the count anew; the day's count of new pictures is another row and stays.
const calm=(w,player)=>w.db.prepare('DELETE FROM rate_limits WHERE owner=?').run(player);
const CEILING='Дневной предел новых аватарок: 10. Следующую можно поставить завтра, а вернуть кота — в любой момент.';

test('the migration adds two columns and one table, and touches nothing a player has',{skip:!sqlite},async()=>{
 const {db}=await wall(),sql=await readFile('drizzle/0015_avatars.sql','utf8');
 assert.equal((await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort().at(-1),'0015_avatars.sql');
 for(const name of ['avatar','avatar_made'])assert.ok(db.prepare('PRAGMA table_info(accounts)').all().some(c=>c.name===name&&c.dflt_value==='0'&&c.notnull===1),name);
 assert.deepEqual(db.prepare('PRAGMA table_info(avatars)').all().map(c=>[c.name,c.type,c.pk]),[['account','TEXT',1],['revision','INTEGER',0],['pixels','TEXT',0]]);
 assert.ok(!/\b(UPDATE|DELETE|DROP)\b/i.test(sql.replace(/^--.*$/gm,'')));
 const schema=await readFile('db/schema.ts','utf8');
 for(const piece of ["integer('avatar')","integer('avatar_made')","sqliteTable('avatars'"])assert.ok(schema.includes(piece),piece);
 // The picture is not on the account's row: that row is read with every request.
 assert.ok(!db.prepare('PRAGMA table_info(accounts)').all().some(c=>/pixel/i.test(c.name)));
});

test('the picture is a file the server writes itself: a 24-bit BMP of the colours it was given, and nothing else passes as colours',()=>{
 assert.equal(AVATAR_SIZE,32);assert.equal(AVATAR_PRICE,2000);assert.equal(AVATAR_PER_DAY,10);
 const text=picture(3),file=avatarBmp(text),read=readBmp(file);
 assert.equal(text.length,4096);assert.equal(file.length,54+3072);assert.deepEqual([read.width,read.height],[32,32]);
 assert.deepEqual(read.colours,colours(3));
 // The top left point is the first one sent, the bottom right the last: a corner each, told apart.
 const corners=new Uint8Array(BYTES).fill(200);corners.set([255,0,0],0);corners.set([0,0,255],BYTES-3);
 const turned=readBmp(avatarBmp(Buffer.from(corners).toString('base64'))).colours;
 assert.deepEqual([...turned.slice(0,3)],[255,0,0]);assert.deepEqual([...turned.slice(-3)],[0,0,255]);
 assert.equal(avatarPixels(text),true);
 for(const wrong of [text.slice(1),text+'A',text.slice(0,-4),text.slice(0,-1)+'=',text.slice(0,-2)+'==','-'+text.slice(1),'_'+text.slice(1),' '+text.slice(1),text.slice(0,100)+'\n'+text.slice(101),'é'+text.slice(1),'','A'.repeat(4095),'A'.repeat(4097),null,undefined,4096,[text],{length:4096},new String(text)])assert.equal(avatarPixels(wrong),false,String(wrong).slice(0,20));
 assert.deepEqual(avatarView(),{rev:0,bought:false,price:2000});assert.deepEqual(avatarView({avatar:0,avatar_made:3}),{rev:0,bought:true,price:2000});assert.deepEqual(avatarView({avatar:4,avatar_made:4}),{rev:4,bought:true,price:2000});
});

test('buying: 2 000 coins once, the picture is kept and given out as it was sent, and the state says so',{skip:!sqlite},async()=>{
 const w=await wall(),me='buyer',had=await newcomer(w,me);
 assert.deepEqual((await get(w,me,'api/state')).avatar,{rev:0,bought:false,price:AVATAR_PRICE});
 const bought=await get(w,me,'api/avatar',{requestId:id(),pixels:picture(1)});
 assert.equal(bought.status,200);assert.equal(bought.kind,'avatar');assert.equal(bought.set,1);assert.equal(bought.paid,AVATAR_PRICE);assert.equal(bought.balance,had-AVATAR_PRICE);
 assert.deepEqual(bought.avatar,{rev:1,bought:true,price:AVATAR_PRICE});
 assert.equal(row(w.db,me).balance,had-AVATAR_PRICE);assert.deepEqual([row(w.db,me).avatar,row(w.db,me).avatar_made],[1,1]);
 assert.deepEqual({...kept(w.db,me)},{account:me,revision:1,pixels:picture(1)});
 assert.deepEqual((await get(w,me,'api/state')).avatar,{rev:1,bought:true,price:AVATAR_PRICE});
 // No other number of the account moves, and the stickers stay.
 const before=await get(w,'someone','api/state'),after=await get(w,me,'api/state');
 assert.equal(Object.keys(after.inventory).length,15);assert.equal(after.purchased,AVATAR_PRICE,'the test coins, not the avatar');assert.equal(before.avatar.rev,0);
 // The picture, as anyone gets it.
 const r=await shown(w,me,1);
 assert.equal(r.status,200);assert.equal(r.headers.get('Content-Type'),'image/bmp');assert.equal(r.headers.get('X-Content-Type-Options'),'nosniff');
 assert.equal(r.headers.get('Cache-Control'),'public, max-age=31536000, immutable');assert.equal(r.headers.get('Cross-Origin-Resource-Policy'),'same-origin');
 assert.equal(r.headers.get('Content-Security-Policy'),"default-src 'none'; sandbox");assert.equal(r.headers.get('Set-Cookie'),null);
 assert.deepEqual(readBmp(await r.arrayBuffer()).colours,colours(1));
 // The stored answer is what the action did, nothing of the picture and nothing of the account.
 const stored=w.db.prepare('SELECT result FROM actions WHERE owner=?').all(me).map(a=>JSON.parse(a.result));
 assert.deepEqual(stored,[{kind:'avatar',set:1,paid:AVATAR_PRICE}]);
});

test('not enough coins: refused in plain words, nothing is taken, kept or logged',{skip:!sqlite},async()=>{
 const w=await wall(),me='poor',had=await newcomer(w,me,0);
 assert.ok(had<AVATAR_PRICE,'A new player cannot afford it: '+had);
 const lines=await logged(async()=>{
  const no=await get(w,me,'api/avatar',{requestId:id(),pixels:picture(2)});
  assert.equal(no.status,400);assert.equal(no.error,'Своя аватарка стоит ◎ 2 000 — монет не хватает.');
  // One coin short is short.
  await get(w,me,'api/sim-grant',{coins:AVATAR_PRICE-had-1});
  assert.equal((await get(w,me,'api/avatar',{requestId:id(),pixels:picture(2)})).status,400);
 });
 assert.deepEqual(lines,[]);
 assert.equal(row(w.db,me).balance,AVATAR_PRICE-1);assert.deepEqual([row(w.db,me).avatar,row(w.db,me).avatar_made],[0,0]);assert.equal(kept(w.db,me),null);assert.equal(count(w.db,'actions','owner=?',me),0);
 assert.deepEqual((await get(w,me,'api/state')).avatar,{rev:0,bought:false,price:AVATAR_PRICE});
 // The exact price is enough, and leaves nothing.
 await get(w,me,'api/sim-grant',{coins:1});
 const yes=await get(w,me,'api/avatar',{requestId:id(),pixels:picture(2)});assert.equal(yes.paid,AVATAR_PRICE);assert.equal(yes.balance,0);
});

test('the same request sent again is answered once: charged once, one picture, and a late repeat brings the avatar as it is now',{skip:!sqlite},async()=>{
 const w=await wall(),me='twice',had=await newcomer(w,me,AVATAR_PRICE*3),requestId=id();
 const first=await get(w,me,'api/avatar',{requestId,pixels:picture(1)}),again=await get(w,me,'api/avatar',{requestId,pixels:picture(1)});
 assert.deepEqual(again,first);assert.equal(row(w.db,me).balance,had-AVATAR_PRICE);assert.equal(count(w.db,'actions','owner=?',me),1);assert.equal(row(w.db,me).avatar_made,1);
 // Ten copies of one request at once, a new one: still one purchase.
 const other=await newcomer(w,'burst',AVATAR_PRICE*3),same=id(),copies=await Promise.all(Array.from({length:10},()=>get(w,'burst','api/avatar',{requestId:same,pixels:picture(5)})));
 for(const c of copies)assert.deepEqual(c,copies[0]);assert.equal(copies[0].paid,AVATAR_PRICE);assert.equal(row(w.db,'burst').balance,other-AVATAR_PRICE);assert.equal(row(w.db,'burst').avatar_made,1);
 // Two different requests at once: one is the purchase, the other a free change. Never two payments.
 const racer=await newcomer(w,'racer',AVATAR_PRICE*3),pair=await Promise.all([get(w,'racer','api/avatar',{requestId:id(),pixels:picture(6)}),get(w,'racer','api/avatar',{requestId:id(),pixels:picture(7)})]);
 assert.deepEqual(pair.map(p=>p.status),[200,200]);assert.deepEqual(pair.map(p=>p.paid).sort((a,b)=>a-b),[0,AVATAR_PRICE]);assert.deepEqual(pair.map(p=>p.set).sort(),[1,2]);
 assert.equal(row(w.db,'racer').balance,racer-AVATAR_PRICE);assert.equal(row(w.db,'racer').avatar,2);assert.equal(kept(w.db,'racer').revision,2);
 // The first request arrives once more after the player has changed the picture and spent coins elsewhere: the
 // answer still says what that action did, and the avatar, the coins and the stickers are the account's own of now.
 await get(w,me,'api/avatar',{requestId:id(),pixels:picture(2)});await get(w,me,'api/sim-grant',{coins:7});
 const late=await get(w,me,'api/avatar',{requestId,pixels:picture(1)});
 assert.equal(late.set,1);assert.equal(late.paid,AVATAR_PRICE);assert.deepEqual(late.avatar,{rev:2,bought:true,price:AVATAR_PRICE});assert.equal(late.balance,had-AVATAR_PRICE+7);
 assert.equal(kept(w.db,me).pixels,picture(2),'A repeat puts no old picture back');
});

test('after the purchase a new picture is free, and only the picture shown now is kept and given out',{skip:!sqlite},async()=>{
 const w=await wall(),me='changer',had=await newcomer(w,me);
 await get(w,me,'api/avatar',{requestId:id(),pixels:picture(1)});
 const next=await get(w,me,'api/avatar',{requestId:id(),pixels:picture(2)});
 assert.equal(next.status,200);assert.equal(next.paid,0);assert.equal(next.set,2);assert.equal(next.balance,had-AVATAR_PRICE);assert.deepEqual(next.avatar,{rev:2,bought:true,price:AVATAR_PRICE});
 assert.equal(count(w.db,'avatars','account=?',me),1);assert.equal(kept(w.db,me).pixels,picture(2));
 // With no coins at all, too.
 w.db.prepare('UPDATE accounts SET balance=0,revision=revision+1 WHERE id=?').run(me);
 assert.equal((await get(w,me,'api/avatar',{requestId:id(),pixels:picture(3)})).set,3);assert.equal(row(w.db,me).balance,0);
 // The old numbers are not given out any more; the new one is the new picture.
 for(const old of [1,2]){const gone=await shown(w,me,old);assert.equal(gone.status,404);assert.equal(gone.headers.get('Cache-Control'),'no-store');}
 assert.deepEqual(readBmp(await (await shown(w,me,3)).arrayBuffer()).colours,colours(3));
});

test('back to the cat: free, the picture is deleted and no longer given out, the purchase stays, and a number is never used twice',{skip:!sqlite},async()=>{
 const w=await wall(),me='undo',had=await newcomer(w,me);
 await get(w,me,'api/avatar',{requestId:id(),pixels:picture(1)});
 const back=await get(w,me,'api/avatar',{requestId:id(),reset:true});
 assert.equal(back.status,200);assert.equal(back.kind,'avatar');assert.equal(back.set,0);assert.equal(back.paid,0);assert.deepEqual(back.avatar,{rev:0,bought:true,price:AVATAR_PRICE});assert.equal(back.balance,had-AVATAR_PRICE);
 assert.equal(kept(w.db,me),null);assert.deepEqual([row(w.db,me).avatar,row(w.db,me).avatar_made],[0,1]);assert.equal((await shown(w,me,1)).status,404);
 assert.deepEqual((await get(w,me,'api/state')).avatar,{rev:0,bought:true,price:AVATAR_PRICE});
 // The cat is there already: the same yes, and nothing is written for it.
 const writes=count(w.db,'actions','owner=?',me),again=await get(w,me,'api/avatar',{requestId:id(),reset:true});
 assert.equal(again.status,200);assert.equal(again.set,0);assert.deepEqual(again.avatar,{rev:0,bought:true,price:AVATAR_PRICE});assert.equal(count(w.db,'actions','owner=?',me),writes);
 // So it is for someone who never bought one.
 await newcomer(w,'plain',0);const never=await get(w,'plain','api/avatar',{requestId:id(),reset:true});
 assert.equal(never.status,200);assert.deepEqual(never.avatar,{rev:0,bought:false,price:AVATAR_PRICE});assert.equal(count(w.db,'actions','owner=?','plain'),0);
 // A picture again: free, under a number of its own. The old address must not come back to life with a new picture
 // behind it: a browser that kept the old one would go on showing it.
 const anew=await get(w,me,'api/avatar',{requestId:id(),pixels:picture(4)});
 assert.equal(anew.paid,0);assert.equal(anew.set,2);assert.equal(anew.balance,had-AVATAR_PRICE);assert.equal((await shown(w,me,1)).status,404);assert.equal((await shown(w,me,2)).status,200);
});

test('ten new pictures a day and no more; the return to the cat is never refused; tomorrow counts anew',{skip:!sqlite},async()=>{
 const w=await wall(),me='restless';await newcomer(w,me);
 for(let i=1;i<=AVATAR_PER_DAY;i++)assert.equal((await get(w,me,'api/avatar',{requestId:id(),pixels:picture(i)})).set,i,'picture '+i);
 const lines=await logged(async()=>{
  const over=await get(w,me,'api/avatar',{requestId:id(),pixels:picture(99)});
  assert.equal(over.status,429);assert.equal(over.error,CEILING);
 });
 assert.deepEqual(lines,[]);
 assert.equal(row(w.db,me).avatar_made,AVATAR_PER_DAY);assert.equal(kept(w.db,me).pixels,picture(AVATAR_PER_DAY));
 // Fifteen more at once: none gets in.
 calm(w,me);
 const flood=await Promise.all(Array.from({length:15},(_,i)=>get(w,me,'api/avatar',{requestId:id(),pixels:picture(100+i)})));
 assert.ok(flood.every(f=>f.status===429&&f.error===CEILING));assert.equal(row(w.db,me).avatar_made,AVATAR_PER_DAY);
 // The cat is always a press away, and does not count.
 calm(w,me);
 assert.equal((await get(w,me,'api/avatar',{requestId:id(),reset:true})).set,0);assert.equal((await get(w,me,'api/avatar',{requestId:id(),pixels:picture(1)})).error,CEILING);
 // A request refused or repeated is not counted: a second player sends each picture three times and still sets ten.
 await newcomer(w,'patient');
 for(let i=1;i<=AVATAR_PER_DAY;i++){const requestId=id();calm(w,'patient');for(let n=0;n<3;n++)assert.equal((await get(w,'patient','api/avatar',{requestId,pixels:picture(i)})).set,i);}
 assert.equal((await get(w,'patient','api/avatar',{requestId:id(),pixels:picture(50)})).error,CEILING);
 // Of twenty different pictures sent at once by a third, ten are set and one of them is paid for. The rest are told
 // of the day's limit, or that the account changed under them once too often to be decided (and may be sent again).
 await newcomer(w,'hasty');calm(w,'hasty');
 const rush=await Promise.all(Array.from({length:20},(_,i)=>get(w,'hasty','api/avatar',{requestId:id(),pixels:picture(i)})));
 assert.ok(rush.every(r=>r.status===200||r.error===CEILING||r.status===409),rush.map(r=>r.status+' '+(r.error||'')).join('|'));
 assert.ok(rush.filter(r=>r.status===200).length<=AVATAR_PER_DAY);assert.equal(rush.filter(r=>r.status===200).length,row(w.db,'hasty').avatar_made);assert.equal(rush.filter(r=>r.paid>0).length,1);
 assert.equal(w.db.prepare("SELECT minute_count AS n FROM rate_limits WHERE owner='avatar:hasty'").get().n,row(w.db,'hasty').avatar_made,'Every picture set is counted, and only those');
 calm(w,'hasty');
 for(let i=row(w.db,'hasty').avatar_made;i<AVATAR_PER_DAY;i++)assert.equal((await get(w,'hasty','api/avatar',{requestId:id(),pixels:picture(i)})).status,200);
 assert.equal((await get(w,'hasty','api/avatar',{requestId:id(),pixels:picture(77)})).error,CEILING);assert.equal(row(w.db,'hasty').avatar_made,AVATAR_PER_DAY);
 // The count is the day's: with yesterday's date on it, the next picture goes through.
 const day=Date.parse(new Date().toISOString().slice(0,10));
 assert.equal(w.db.prepare("SELECT minute_count AS n FROM rate_limits WHERE owner='avatar:restless' AND minute_start=?").get(day).n,AVATAR_PER_DAY);
 w.db.prepare("UPDATE rate_limits SET minute_start=?,burst_start=? WHERE owner='avatar:restless'").run(day-86400000,day-86400000);
 const tomorrow=await get(w,me,'api/avatar',{requestId:id(),pixels:picture(1)});assert.equal(tomorrow.status,200);assert.equal(tomorrow.set,AVATAR_PER_DAY+1);
 assert.equal(w.db.prepare("SELECT minute_count AS n FROM rate_limits WHERE owner='avatar:restless'").get().n,1);
});

test('a browser without an account and a blocked player cannot set an avatar',{skip:!sqlite},async()=>{
 // The production shape with the «не робот» step: a visitor has a cookie and no account until the step is passed.
 const w=await wall({LOCAL_PREVIEW:undefined,TURNSTILE_SECRET:'secret',TURNSTILE_SITE_KEY:'site'}),ip='198.51.100.70';
 const first=await visit(w,ip,'api/state'),cookie=issued(first),state=await first.json();
 assert.equal(state.guest,true);assert.deepEqual(state.avatar,{rev:0,bought:false,price:AVATAR_PRICE});
 for(const body of [{requestId:id(),pixels:picture(1)},{requestId:id(),reset:true}]){
  const r=await visit(w,ip,'api/avatar',body,cookie,{Origin:'https://wall.example'});
  assert.equal(r.status,401);assert.match((await r.json()).error,/Сначала подтверди, что ты не робот/);
 }
 // Without a cookie at all, and from another site's page: no.
 assert.equal((await visit(w,ip,'api/avatar',{requestId:id(),pixels:picture(1)})).status,401);
 assert.equal((await visit(w,ip,'api/avatar',{requestId:id(),pixels:picture(1)},cookie,{Origin:'https://evil.example'})).status,403);
 assert.equal(count(w.db,'accounts'),0);assert.equal(count(w.db,'avatars'),0);assert.equal(count(w.db,'actions'),0);
 // A blocked player: every action is refused, this one too. What the player set before stays until the owner takes it off.
 const local=await wall(),me='banned',had=await newcomer(local,me,AVATAR_PRICE*2);
 await get(local,me,'api/avatar',{requestId:id(),pixels:picture(1)});
 local.db.prepare('UPDATE accounts SET blocked=? WHERE id=?').run(Date.now(),me);
 for(const body of [{requestId:id(),pixels:picture(2)},{requestId:id(),reset:true}]){
  const no=await get(local,me,'api/avatar',body);assert.equal(no.status,403);assert.match(no.error,/Этот аккаунт заблокирован/);
 }
 assert.equal(kept(local.db,me).pixels,picture(1));assert.equal(row(local.db,me).balance,had-AVATAR_PRICE);
 assert.deepEqual((await get(local,me,'api/state')).avatar,{rev:1,bought:true,price:AVATAR_PRICE});assert.equal((await shown(local,me,1)).status,200);
});

test('anything but exactly the colours of 32 by 32 points is a wrong request: nothing kept, nothing taken, nothing logged',{skip:!sqlite},async()=>{
 const w=await wall(),me='devtools',had=await newcomer(w,me,AVATAR_PRICE*2),good=picture(1),requestId='r'.repeat(20);
 const text=body=>JSON.stringify(body),bodies=[
  // The wrong length, by one character and by a lot; nothing; padding; the other alphabet of base64; things that are not base64.
  {requestId,pixels:good.slice(1)},{requestId,pixels:good+'A'},{requestId,pixels:good+good},{requestId,pixels:''},{requestId,pixels:'A'.repeat(4092)},{requestId,pixels:good.slice(0,-1)+'='},{requestId,pixels:good.slice(0,-2)+'=='},
  {requestId,pixels:'-'+good.slice(1)},{requestId,pixels:'_'+good.slice(1)},{requestId,pixels:' '+good.slice(1)},{requestId,pixels:good.slice(0,2000)+'\n'+good.slice(2001)},{requestId,pixels:'<'+good.slice(1)},{requestId,pixels:'я'+good.slice(1)},
  // A real file where the colours should be: the start of a PNG, of an SVG, a data address.
  {requestId,pixels:'iVBORw0KGgoAAAANSUhEUgAA'},{requestId,pixels:('<svg onload=alert(1)>'+good).slice(0,4096)},{requestId,pixels:('data:image/png;base64,'+good).slice(0,4096)},
  // Not a text.
  {requestId,pixels:null},{requestId,pixels:4096},{requestId,pixels:true},{requestId,pixels:[good]},{requestId,pixels:{length:4096}},{requestId,pixels:{toString:1}},{requestId},
  // One field more, whatever it is; both kinds of request in one; a return to the cat that is not exactly that.
  {requestId,pixels:good,name:'me.png'},{requestId,pixels:good,type:'image/svg+xml'},{requestId,pixels:good,rev:7},{requestId,pixels:good,account:'someone-else'},{requestId,pixels:good,reset:true},{requestId,pixels:good,reset:false},
  {requestId,reset:false},{requestId,reset:1},{requestId,reset:'true'},{requestId,reset:true,account:'someone-else'},{requestId,reset:true,price:0},{pixels:good},{reset:true},{}];
 const raws=[`{"requestId":"${requestId}","pixels":"${good}","__proto__":{"reset":true}}`,`{"requestId":"${requestId}","pixels":"${good}","pixels ":"x"}`,'[]','"'+good+'"','null',good];
 const lines=await logged(async()=>{
  for(const body of bodies){calm(w,me);const r=await get(w,me,'api/avatar',body);assert.equal(r.status,400,text(body).slice(0,90));assert.equal(r.error,'Неверный запрос',text(body).slice(0,90));}
  calm(w,me);
  for(const raw of raws){const r=await get(w,me,'api/avatar',null,raw);assert.equal(r.status,400,raw.slice(0,60));assert.equal(r.error,'Неверный запрос',raw.slice(0,60));}
  // The colours are right and the request has no usable id: refused in the words every action uses for that.
  for(const bad of [undefined,'short',7,null,['r'.repeat(20)]]){const r=await get(w,me,'api/avatar',{requestId:bad,pixels:good});assert.equal(r.status,400);assert.match(r.error,/Неверный запрос|Не удалось подтвердить действие/);}
  // More than a request may weigh.
  const big=await ask(w,me,'api/avatar',{requestId,pixels:'A'.repeat(20000)});assert.equal(big.status,413);
 });
 assert.deepEqual(lines,[]);
 assert.equal(count(w.db,'avatars'),0);assert.equal(count(w.db,'actions','owner=?',me),0);assert.equal(row(w.db,me).balance,had);assert.deepEqual([row(w.db,me).avatar,row(w.db,me).avatar_made],[0,0]);
 // And the picture that does fit goes through with the very id that was refused before: a refusal is not remembered.
 assert.equal((await get(w,me,'api/avatar',{requestId,pixels:good})).set,1);
 // Whatever is kept is what the check lets through, so a row that could not be a picture is never given out as one.
 w.db.prepare('UPDATE avatars SET pixels=? WHERE account=?').run('<script>alert(1)</script>',me);
 const odd=await shown(w,me,1);assert.equal(odd.status,404);assert.deepEqual(await odd.json(),{error:'Не найдено'});
});

test('the picture: only the one shown now, the same «не найдено» for everything else, no cookie, nothing written',{skip:!sqlite},async()=>{
 const w=await wall({LOCAL_PREVIEW:undefined}),ip='198.51.100.71';
 // A real player of the production shape: a cookie, an account made by the first state read.
 const first=await visit(w,ip,'api/state'),cookie=issued(first),me=(await first.json()).owner;
 assert.match(me,/^[a-f0-9]{64}$/);
 w.db.prepare('UPDATE accounts SET balance=? WHERE id=?').run(AVATAR_PRICE,me);
 const set=await visit(w,ip,'api/avatar',{requestId:id(),pixels:picture(9)},cookie,{Origin:'https://wall.example'});assert.equal(set.status,200);assert.equal((await set.json()).avatar.rev,1);
 // A second player, who has the cat.
 const other=(await (await visit(w,'198.51.100.74','api/state')).json()).owner;
 const tables=()=>Object.fromEntries(['accounts','rate_limits','funnel','session_links','actions','avatars'].map(t=>[t,count(w.db,t)])),before=tables();
 // Asked without a cookie, with the player's own, with somebody else's, from another address: the same file, and no cookie comes back.
 for(const [from,jar] of [['198.51.100.72',undefined],[ip,cookie],['198.51.100.73','f'.repeat(64)]]){
  const r=await visit(w,from,`api/avatar?id=${me}&v=1`,null,jar);
  assert.equal(r.status,200);assert.equal(r.headers.get('Content-Type'),'image/bmp');assert.equal(r.headers.get('Set-Cookie'),null);assert.equal(r.headers.get('Content-Length')??'3126','3126');
  assert.deepEqual(readBmp(await r.arrayBuffer()).colours,colours(9));
 }
 // One read of one row by its key, and nothing else is asked of the database.
 w.sqls.length=0;await visit(w,ip,`api/avatar?id=${me}&v=1`);
 assert.deepEqual(w.sqls,['SELECT pixels FROM avatars WHERE account=? AND revision=?']);
 assert.match(w.db.prepare('EXPLAIN QUERY PLAN SELECT pixels FROM avatars WHERE account=? AND revision=?').all(me,1).map(r=>r.detail).join(' '),/SEARCH avatars USING (INDEX sqlite_autoindex_avatars_1|PRIMARY KEY)/);
 // Everything that is not the picture shown now: an old or a future number, the cat's, an account with the cat, one
 // that does not exist. The answers cannot be told apart, so nothing here says whether an account exists.
 const missing=[];
 for(const route of [`api/avatar?id=${me}&v=2`,`api/avatar?id=${me}&v=999999999`,`api/avatar?id=${other}&v=1`,`api/avatar?id=${'0'.repeat(64)}&v=1`,`api/avatar?id=${me.slice(0,63)}&v=1`]){
  w.sqls.length=0;const r=await visit(w,ip,route);
  assert.equal(r.status,404,route);assert.equal(r.headers.get('Set-Cookie'),null);assert.equal(r.headers.get('Cache-Control'),'no-store');assert.equal(r.headers.get('X-Content-Type-Options'),'nosniff');
  missing.push(JSON.stringify([await r.text(),r.headers.get('Content-Type'),w.sqls]));
 }
 assert.equal(new Set(missing).size,1,missing.join('\n'));
 // An address that makes no sense is answered without the database.
 for(const route of ['api/avatar','api/avatar?id='+me,'api/avatar?v=1',`api/avatar?id=${me}&v=0`,`api/avatar?id=${me}&v=-1`,`api/avatar?id=${me}&v=1.0`,`api/avatar?id=${me}&v=01`,`api/avatar?id=${me}&v=1e3`,`api/avatar?id=${me}&v=1%20OR%201=1`,`api/avatar?id=${me}%27--&v=1`,`api/avatar?id=${'a'.repeat(81)}&v=1`,`api/avatar?id=../../accounts&v=1`,`api/avatar?id=%25&v=1`,`api/avatar?id=${me}&v=${'9'.repeat(12)}`]){
  w.sqls.length=0;const r=await visit(w,ip,route);
  assert.equal(r.status,404,route);assert.deepEqual(await r.json(),{error:'Не найдено'});assert.deepEqual(w.sqls,[],route);assert.equal(r.headers.get('Set-Cookie'),null);
 }
 // Asking for pictures made no account, no cookie, no count and no row of any kind.
 assert.deepEqual(tables(),before);
 // Only GET reads; the same address by POST is the action, which needs the site's own origin.
 assert.equal((await worker.fetch(new Request(`https://wall.example/api/avatar?id=${me}&v=1`,{method:'HEAD',headers:{'CF-Connecting-IP':ip}}),w.env,w.ctx)).status,404);
 assert.equal((await worker.fetch(new Request(`https://wall.example/api/avatar?id=${me}&v=1`,{method:'DELETE',headers:{'CF-Connecting-IP':ip}}),w.env,w.ctx)).status,404);
 assert.equal(kept(w.db,me).pixels,picture(9));
});

test('pictures have a ceiling per address of their own, in memory: it takes nothing from the reads of the wall',{skip:!sqlite},async()=>{
 const T=1_800_000_000_000,counts=new Map();
 assert.ok(PICTURE_LIMIT>=40*20,'Twenty players behind one address opening the lists at once');assert.ok(PICTURE_LIMIT<=READ_LIMIT);
 for(let i=0;i<PICTURE_LIMIT;i++)assert.equal(pictureLimit('a',T+i,counts),0);
 assert.equal(pictureLimit('a',T+20000,counts),40000);assert.equal(pictureLimit('b',T+20000,counts),0);assert.equal(pictureLimit('a',T+60000,counts),0);
 const w=await wall({LOCAL_PREVIEW:undefined}),ip='198.51.100.80',quiet='api/wall?x=100&y=100&width=100&height=100';
 const me=(await (await visit(w,'198.51.100.81','api/state')).json()).owner,route=`api/avatar?id=${me}&v=1`;
 for(let i=0;i<PICTURE_LIMIT;i++){const r=await visit(w,ip,route);if(r.status!==404)assert.fail('picture '+i+' answered '+r.status);}
 w.sqls.length=0;
 const over=await visit(w,ip,route);
 assert.equal(over.status,429);assert.match((await over.json()).error,/Слишком много запросов с этого адреса/);assert.ok(Number(over.headers.get('Retry-After'))>=1&&Number(over.headers.get('Retry-After'))<=60);assert.equal(over.headers.get('Set-Cookie'),null);
 assert.deepEqual(w.sqls,[],'A request over the ceiling asks the database nothing');
 // The wall and the state are still read from that address, and pictures from another.
 assert.equal((await visit(w,ip,quiet)).status,200);assert.equal((await visit(w,ip,'api/state')).status,200);assert.equal((await visit(w,'198.51.100.82',route)).status,404);
 // Local preview has no addresses to tell apart: no ceiling there.
 const local=await wall();
 for(let i=0;i<PICTURE_LIMIT+20;i++){const r=await ask(local,'reader','api/avatar?id=reader&v=1');if(r.status!==404)assert.fail('local picture '+i+' answered '+r.status);}
 assert.equal(count(local.db,'accounts'),0,'Asking for a picture makes no account, in local preview either');
});

test('the wall and the leaders carry the number of the owner\'s picture and nothing of the picture; a wall read costs what it did',{skip:!sqlite},async()=>{
 const w=await wall({DISABLE_SHIELDS:'true'}),held=async player=>Object.keys((await get(w,player,'api/state')).inventory);
 await newcomer(w,'fancy');await newcomer(w,'plain',0);
 await get(w,'fancy','api/avatar',{requestId:id(),pixels:picture(1)});await get(w,'fancy','api/avatar',{requestId:id(),pixels:picture(2)});
 const mine=await get(w,'fancy','api/place',{requestId:id(),stickerId:(await held('fancy'))[0],x:9000,y:9000}),theirs=await get(w,'plain','api/place',{requestId:id(),stickerId:(await held('plain'))[0],x:12000,y:9000});
 assert.equal(mine.kind,'place');assert.equal(theirs.kind,'place');
 w.sqls.length=0;
 const read=await get(w,'viewer','api/wall?x=10500&y=9000&width=6000&height=2000'),wallSqls=w.sqls.filter(s=>/FROM \(SELECT \* FROM placements/.test(s)||/FROM world/.test(s));
 const [a,b]=['fancy','plain'].map(o=>read.placements.find(p=>p.owner===o));
 assert.equal(a.ownerAvatar,2);assert.ok(!('ownerAvatar' in b),'A sticker of a player with the cat carries nothing more than before');
 // One read of the placements with their owners and one of the wall's counter, as before: no statement more.
 assert.equal(wallSqls.length,2);assert.match(wallSqls[0],/a\.avatar AS owner_avatar/);
 assert.ok(!w.sqls.some(s=>/avatars|pixels/.test(s)),'The wall read never touches the pictures');assert.ok(!JSON.stringify(read).includes(picture(2).slice(0,40)));
 const wallRead=(await readFile('worker/index.js','utf8')).match(/if\(wallRead\)\{[\s\S]*?\n  \}/)[0];
 assert.equal(wallRead.match(/db\.prepare\(/g).length,2);
 // The lists: a player with a picture comes with the account and the number, everyone else as before.
 w.sqls.length=0;
 const lists=await get(w,'viewer','api/leaders',{});
 const top=lists.today.pasters,[fancy,plain]=['fancy','plain'].map(o=>top.find(t=>t.nick===row(w.db,o).nick));
 assert.deepEqual([fancy.owner,fancy.avatar,fancy.n],['fancy',2,1]);assert.deepEqual(Object.keys(plain).sort(),['club','n','nick']);
 const [long,short]=[mine,theirs].map(d=>lists.leaders.find(l=>l.id===d.placement.id));
 assert.deepEqual([long.owner,long.avatar],['fancy',2]);assert.ok(!('owner' in short)&&!('avatar' in short));
 assert.ok(!w.sqls.some(s=>/avatars|pixels/.test(s)));assert.ok(!JSON.stringify(lists).includes(picture(2).slice(0,40)));
 // Back to the cat: the next read of the wall and of the lists says so.
 await get(w,'fancy','api/avatar',{requestId:id(),reset:true});
 const after=await get(w,'viewer','api/wall?x=10500&y=9000&width=6000&height=2000');assert.ok(!('ownerAvatar' in after.placements.find(p=>p.owner==='fancy')));
 assert.ok(!('avatar' in (await get(w,'viewer','api/leaders',{})).leaders.find(l=>l.id===mine.placement.id)));
 // The answer to a placement is not changed by any of this: the page knows its own avatar from its state.
 assert.ok(!('ownerAvatar' in mine.placement));
});

test('a database that has not had the migration yet: the game goes on as before, with the cat for everyone',{skip:!sqlite},async()=>{
 const w=await wall({DISABLE_SHIELDS:'true'},'0015'),me='early';
 assert.ok(!w.db.prepare('PRAGMA table_info(accounts)').all().some(c=>c.name==='avatar'));
 const state=await get(w,me,'api/state');
 assert.equal(state.status,200);assert.deepEqual(state.avatar,{rev:0,bought:false,price:AVATAR_PRICE});
 await get(w,me,'api/sim-grant',{coins:CLUB_COINS});
 const put=await get(w,me,'api/place',{requestId:id(),stickerId:Object.keys(state.inventory)[0],x:9000,y:9000});assert.equal(put.kind,'place');
 const read=await get(w,'viewer','api/wall?x=9000&y=9000&width=2000&height=2000');
 assert.equal(read.status,200);assert.equal(read.placements.length,1);assert.equal(read.placements[0].ownerNick,state.nick);assert.ok(!('ownerAvatar' in read.placements[0]));
 // What this database does have is still shown: the club mark comes from a migration it has had.
 assert.equal(read.placements[0].ownerClub,true);
 const lists=await get(w,'viewer','api/leaders',{});
 assert.equal(lists.status,200);assert.equal(lists.leaders.length,1);assert.equal(lists.today.pasters.length,1);assert.deepEqual(Object.keys(lists.today.pasters[0]).sort(),['club','n','nick']);
 const open=await get(w,me,'api/open',{requestId:id(),collectionId:JSON.parse(await readFile('public/collections.json','utf8')).sort((a,b)=>a.cost-b.cost)[0].id});assert.equal(open.kind,'drop');
 assert.equal((await get(w,me,'api/nick',{nick:'Ранний_1'})).nick,'Ранний_1');
 // The avatar itself is not there yet: said in plain words, nothing is taken, and a picture asked for is not found.
 const balance=row(w.db,me).balance;
 const lines=await logged(async()=>{
  for(const body of [{requestId:id(),pixels:picture(1)},{requestId:id(),reset:true}]){const no=await get(w,me,'api/avatar',body);assert.equal(no.status,503);assert.equal(no.error,'Свои аватарки ещё не включены. Попробуй позже.');}
 });
 assert.ok(lines.length>=1&&lines.every(l=>/StickerWall API \/api\/avatar/.test(l)),'The owner\'s log says that the migration is missing: '+lines.join('|'));
 assert.equal(row(w.db,me).balance,balance);assert.equal(count(w.db,'actions','owner=? AND applied=0',me),0);
 const none=await ask(w,me,`api/avatar?id=${me}&v=1`);assert.equal(none.status,404);assert.deepEqual(await none.json(),{error:'Не найдено'});
 // The migration arrives while the game runs: from the next request on, everything is there.
 w.db.exec(migrations.find(([f])=>f.startsWith('0015'))[1]);
 const bought=await get(w,me,'api/avatar',{requestId:id(),pixels:picture(1)});assert.equal(bought.set,1);assert.equal(bought.paid,AVATAR_PRICE);
 assert.equal((await get(w,'viewer','api/wall?x=9000&y=9000&width=2000&height=2000')).placements[0].ownerAvatar,1);assert.equal((await shown(w,me,1)).status,200);
});

test('the owner\'s tools show a player\'s avatar and take it off: the cat is back, the picture is gone, the purchase stays',{skip:!sqlite},async()=>{
 const w=await wall(),had=await newcomer(w,'rude',AVATAR_PRICE*2);await newcomer(w,'fine',0);
 await get(w,'rude','api/avatar',{requestId:id(),pixels:picture(1)});await get(w,'rude','api/avatar',{requestId:id(),pixels:picture(2)});
 const cookie=await signIn(w),players=async q=>(await (await call(w,'/api/players?q='+q,{cookie})).json()).players;
 // Where a player is shown: the number of the picture for one who has it, nothing more for one with the cat.
 const [rude]=await players('rude'),[fine]=await players('fine');
 assert.equal(rude.avatar,2);assert.equal(rude.avatarBought,true);assert.ok(!('avatar' in fine)&&!('avatarBought' in fine));
 // The picture itself, from the tools' own address: only for the signed-in owner.
 const seen=await call(w,'/api/avatar?id=rude&v=2',{cookie});
 assert.equal(seen.status,200);assert.equal(seen.headers.get('Content-Type'),'image/bmp');assert.equal(seen.headers.get('X-Content-Type-Options'),'nosniff');assert.equal(seen.headers.get('Cache-Control'),'no-store');
 assert.deepEqual(readBmp(await seen.arrayBuffer()).colours,colours(2));
 for(const route of ['/api/avatar?id=rude&v=1','/api/avatar?id=fine&v=1','/api/avatar?id=nobody&v=1','/api/avatar?id=rude','/api/avatar?id=rude&v=0','/api/avatar?id=rude%27&v=2'])assert.equal((await call(w,route,{cookie})).status,404,route);
 assert.equal((await call(w,'/api/avatar?id=rude&v=2')).status,401);
 // Taking it off needs what every action of the tools needs: the session, the tools' own origin, JSON.
 assert.equal((await call(w,'/api/avatar/reset',{body:{account:'rude'}})).status,401);
 assert.equal((await call(w,'/api/avatar/reset',{body:{account:'rude'},cookie,origin:'https://wall.example'})).status,403);
 assert.equal((await call(w,'/api/avatar/reset',{body:{account:'rude'},cookie,origin:null})).status,403);
 assert.equal((await call(w,'/api/avatar/reset',{body:{account:'rude'},cookie,type:'text/plain'})).status,403);
 for(const body of [{account:'nobody'},{account:''},{account:['rude']},{account:{toString:1}},{}]){const r=await call(w,'/api/avatar/reset',{body,cookie});assert.equal(r.status,400);assert.equal((await r.json()).error,'Игрок не найден.');}
 assert.equal(kept(w.db,'rude').pixels,picture(2),'Nothing above took it off');
 const r=await call(w,'/api/avatar/reset',{body:{account:'rude'},cookie}),done=await r.json();
 assert.equal(r.status,200);assert.equal(done.reset,true);assert.ok(!('avatar' in done.player));assert.equal(done.player.avatarBought,true);assert.equal(done.player.balance,had-AVATAR_PRICE);
 assert.equal(kept(w.db,'rude'),null);assert.deepEqual([row(w.db,'rude').avatar,row(w.db,'rude').avatar_made],[0,2]);
 // The game: the picture is not given out any more, by the game or by the tools, and the player's state shows the cat, bought.
 assert.equal((await shown(w,'rude',2)).status,404);assert.equal((await call(w,'/api/avatar?id=rude&v=2',{cookie})).status,404);
 assert.deepEqual((await get(w,'rude','api/state')).avatar,{rev:0,bought:true,price:AVATAR_PRICE});assert.equal(row(w.db,'rude').balance,had-AVATAR_PRICE,'No coins come back and none are taken');
 // Once more, and for a player with the cat: the same yes, with nothing to take off.
 assert.equal((await (await call(w,'/api/avatar/reset',{body:{account:'rude'},cookie})).json()).reset,false);
 assert.equal((await (await call(w,'/api/avatar/reset',{body:{account:'fine'},cookie})).json()).reset,false);assert.deepEqual([row(w.db,'fine').avatar,row(w.db,'fine').avatar_made],[0,0]);
 // The player may set another, for free, under a new number; a blocked one may not.
 const anew=await get(w,'rude','api/avatar',{requestId:id(),pixels:picture(3)});assert.equal(anew.paid,0);assert.equal(anew.set,3);
 await call(w,'/api/block',{body:{account:'rude',blocked:true},cookie});await call(w,'/api/avatar/reset',{body:{account:'rude'},cookie});
 assert.equal((await get(w,'rude','api/avatar',{requestId:id(),pixels:picture(4)})).status,403);assert.equal(kept(w.db,'rude'),null);
 // Who complained: an account with a picture comes with its number there too.
 await get(w,'fine','api/avatar',{requestId:id(),reset:true});w.db.prepare('UPDATE accounts SET balance=? WHERE id=?').run(AVATAR_PRICE,'fine');await get(w,'fine','api/avatar',{requestId:id(),pixels:picture(5)});
 await get(w,'fine','api/report',{stickerId:'legacy-peepo-sad',reason:'not_meme'});
 const who=(await (await call(w,'/api/complaints/accounts?sticker=legacy-peepo-sad',{cookie})).json()).accounts;
 assert.equal(who.length,1);assert.equal(who[0].avatar,1);
});

test('blocking a player takes their avatar off in the same step: a picture that earned a block is not shown on',{skip:!sqlite},async()=>{
 const w=await wall();await newcomer(w,'rude',AVATAR_PRICE*2);await newcomer(w,'calm',AVATAR_PRICE*2);
 await get(w,'rude','api/avatar',{requestId:id(),pixels:picture(1)});await get(w,'calm','api/avatar',{requestId:id(),pixels:picture(3)});
 const cookie=await signIn(w);
 assert.equal((await call(w,'/api/avatar?id=rude&v=1',{cookie})).status,200);
 const r=await call(w,'/api/block',{body:{account:'rude',blocked:true},cookie}),done=await r.json();
 assert.equal(r.status,200);assert.ok(!('avatar' in done.player),'The cat is back');assert.equal(done.player.avatarBought,true,'What was paid stays paid');
 assert.equal(kept(w.db,'rude'),null,'The picture is deleted');assert.equal((await call(w,'/api/avatar?id=rude&v=1',{cookie})).status,404);
 // Nobody else's picture is touched, and taking the block off does not bring the picture back.
 assert.equal(kept(w.db,'calm').pixels,picture(3));
 await call(w,'/api/block',{body:{account:'rude',blocked:false},cookie});assert.equal(kept(w.db,'rude'),null);
 assert.equal((await call(w,'/api/block',{body:{account:'calm',blocked:false},cookie})).status,200);assert.equal(kept(w.db,'calm').pixels,picture(3),'Unblocking takes nothing off');
});
