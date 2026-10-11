import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import game from '../worker/index.js';
import admin from '../admin/index.js';
import {healthTick,forgetSpoken} from '../admin/health.js';
import {SCRIPTS,signInPage,appPage} from '../admin/page.js';

// The owner's page itself: its real script, run against the real tools worker and the real game on one database.
// There is no browser here, so the page gets a small stand-in for the document that behaves like the real one where
// it matters: text goes in as text, and anything appended that is not an element becomes its words ("null" included).
const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
const KEY='test-only-owner-key-0123456789',ORIGIN='https://tools.example',ODD='7tv:01JC2VYF9GH650W2J6GF4X6CVY';
async function wall(){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const file of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())db.exec((await readFile('drizzle/'+file,'utf8')).replaceAll('--> statement-breakpoint',''));
 const one=(sql,args)=>/^\s*SELECT|RETURNING/i.test(sql)?{results:db.prepare(sql).all(...args),meta:{}}:{results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}};
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){return db.prepare(sql).get(...args)??null;},async all(){return {results:db.prepare(sql).all(...args)};},async run(){return one(sql,args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){db.exec('BEGIN');try{const out=list.map(s=>one(s.sql,s.args));db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 forgetSpoken();
 return {db,game:{LOCAL_PREVIEW:'true',ASSETS:{fetch:asset},DB},admin:{ADMIN_KEY:KEY,ASSETS:{fetch:asset},DB,MAIN_URL:'https://wall.example'}};
}
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const play=(w,player,route,body)=>game.fetch(new Request('http://127.0.0.1/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),w.game);
// The page is shown known pictures (two players pasting the same one, its name, its image). The free kit is different
// for every player and has none of them for certain, so the picture is put into the player's hands before it is pasted.
const hand=(w,player,stickerId)=>{const inventory=JSON.parse(w.db.prepare('SELECT inventory FROM accounts WHERE id=?').get(player).inventory);inventory[stickerId]=(inventory[stickerId]||0)+1;w.db.prepare('UPDATE accounts SET inventory=? WHERE id=?').run(JSON.stringify(inventory),player);};
const stick=async(w,player,x,y,stickerId='legacy-peepo-sad')=>{await play(w,player,'api/state');hand(w,player,stickerId);const r=await play(w,player,'api/place',{requestId:crypto.randomUUID(),stickerId,x,y});assert.equal(r.status,200,await r.clone().text());return (await r.json()).placement;};

// The stand-in document.
class Node{
 constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.attributes={};this.listeners={};this.className='';this.hidden=false;this.disabled=false;this.value='';this.open=false;}
 get textContent(){return this.children.map(c=>typeof c==='string'?c:c.textContent).join('');}
 set textContent(text){this.children=[String(text)];}
 append(...kids){for(const kid of kids)this.children.push(kid instanceof Node?kid:String(kid));}
 replaceChildren(...kids){this.children=[];this.append(...kids);}
 setAttribute(name,value){this.attributes[name]=String(value);}
 getAttribute(name){return this.attributes[name]??null;}
 addEventListener(type,fn){(this.listeners[type]||=[]).push(fn);}
 fire(type,event={}){const e={preventDefault(){},...event};for(const fn of this.listeners[type]||[])fn(e);const own=this['on'+type];if(typeof own==='function')own(e);}
 click(){if(!this.disabled)this.fire('click');}
 showModal(){this.open=true;}close(){this.open=false;}focus(){}select(){}
 all(test,found=[]){for(const c of this.children)if(c instanceof Node){if(test(c))found.push(c);c.all(test,found);}return found;}
}
function page(html){
 const made=[],byId=new Map();
 for(const [,tag,attrs] of html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g,'').matchAll(/<(\w+)((?:\s[^<>]*)?)>/g)){
  const id=attrs.match(/\sid="([^"]+)"/)?.[1];if(!id)continue;
  const n=new Node(tag);n.id=id;n.hidden=/\shidden(?=\s|$)/.test(attrs);n.className=attrs.match(/\sclass="([^"]+)"/)?.[1]||'';byId.set(id,n);
 }
 const document={hidden:false,getElementById:id=>byId.get(id)||assert.fail('the page has no element '+id),createElement:tag=>{const n=new Node(tag);made.push(n);return n;},addEventListener(){}};
 const location={hash:'',reloads:0,reload(){this.reloads++;}},history={replaceState:(a,b,hash)=>{location.hash=hash;}};
 return {document,location,history,made,$:id=>document.getElementById(id)};
}
const run=(script,p,fetch)=>new Function('document','location','history','fetch','setInterval',script)(p.document,p.location,p.history,fetch,()=>0);
// Long enough for the page's requests to the worker to come back on a busy machine (the whole suite runs in parallel).
const settle=async()=>{for(let i=0;i<40;i++)await new Promise(r=>setTimeout(r,3));};
const button=(root,text)=>root.all(n=>n.tagName==='BUTTON'&&n.textContent.includes(text))[0]||assert.fail('no button "'+text+'" in: '+root.textContent);
const plainNumbers=text=>text.replace(/[  ]/g,' ');

test('the owner\'s page end to end: complaints, the wall, a player, the steps, the site — every text shown as text',{skip:!sqlite},async()=>{
 const w=await wall();
 for(const [player,nick] of [['ann','Аня_Стена'],['bob','Боб_2']]){await play(w,player,'api/state');await play(w,player,'api/nick',{nick});}
 await stick(w,'ann',9000,9000);await stick(w,'bob',12000,9000);const smile=await stick(w,'bob',20000,20000,'legacy-peepo-smile');
 for(const [player,stickerId,reason] of [['ann','legacy-peepo-sad','duplicate'],['bob','legacy-peepo-sad','not_meme'],['ann',ODD,'blank_image']])assert.equal((await play(w,player,'api/report',{stickerId,reason})).status,200);
 await healthTick(w.admin,{fetcher:async()=>Response.json({ok:true,serverNow:1}),sleep:async()=>{},now:()=>Date.now()-60000});
 const signed=await admin.fetch(new Request(ORIGIN+'/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:ORIGIN},body:JSON.stringify({key:KEY})}),w.admin),cookie=signed.headers.get('Set-Cookie').split(';')[0];
 // The page's own requests, as a browser would send them: same origin, with the cookie.
 const calls=[],fetch=async(path,init={})=>{calls.push((init.method||'GET')+' '+path);assert.equal(init.credentials,'same-origin');assert.equal(init.cache,'no-store');return admin.fetch(new Request(ORIGIN+path,{method:init.method,headers:{...init.headers,Cookie:cookie,...(init.method==='POST'?{Origin:ORIGIN}:{})},body:init.body}),w.admin);};
 const html=await (await admin.fetch(new Request(ORIGIN+'/',{headers:{Cookie:cookie}}),w.admin)).text(),p=page(html),$=p.$;
 assert.equal(html,appPage(html.match(/nonce="([a-f0-9]+)"/)[1]));
 run(SCRIPTS[1],p,fetch);await settle();

 // Complaints open first; the header already says how the site is.
 assert.deepEqual(['complaints','wall','players','funnel','site'].map(t=>$('tab-'+t).hidden),[false,true,true,true,true]);assert.equal($('nav-complaints').getAttribute('aria-selected'),'true');
 assert.equal($('complaintsNote').textContent,'Стикеров с жалобами: 2, жалоб всего: 3.');assert.equal($('navCount').textContent,'2');assert.equal($('navCount').hidden,false);
 assert.equal($('sitePill').textContent,'Сайт работает');assert.equal($('sitePill').className,'pill ok');
 const cards=()=>$('complaintsList').children;assert.equal(cards().length,2);
 const [sad,odd]=cards();
 assert.match(plainNumbers(sad.textContent),/2 жалобы · последняя .*Повтор · 1.*Не мем · 1.*Сейчас на стене: 2/);
 assert.equal(sad.all(n=>n.tagName==='IMG')[0].getAttribute('src'),'/assets/stickers/peepo-6.webp');assert.equal(sad.all(n=>n.tagName==='IMG')[0].getAttribute('referrerpolicy'),'no-referrer');
 // A sticker whose name is written like markup: the name is on the page as the very text it is, and made no tags.
 assert.match(odd.all(n=>n.tagName==='H3')[0].textContent,/^Chad<br>\?<br>\?<em>\?/);assert.match(odd.textContent,/1 жалоба .*Пустая или битая картинка · 1.*Сейчас на стене его нет\./);
 assert.match(odd.all(n=>n.tagName==='IMG')[0].getAttribute('src'),/^https:\/\/cdn\.7tv\.app\//);assert.equal(button(odd,'На стене его нет').disabled,true);
 // (STRONG is the line about the site, drawn at the same time for the header.)
 assert.deepEqual([...new Set(p.made.map(n=>n.tagName))].sort(),['ARTICLE','BUTTON','DIV','H3','IMG','P','SPAN','STRONG']);

 // Removing asks first. "Отмена" changes nothing; a yes removes the stickers from the wall and the list shows it.
 button(sad,'Убрать со стены (2)').click();await settle();
 assert.equal($('confirm').open,true);assert.match($('confirmText').textContent,/^Убрать со стены все стикеры «.+» \(2 шт\.\)\? Вернуть их будет нельзя\.$/);assert.equal($('confirmYes').textContent,'Убрать со стены');
 // (The box for one more choice belongs to blocking: here it is not shown and not ticked.)
 assert.deepEqual([$('confirmOptionRow').hidden,$('confirmOption').checked],[true,false]);
 $('confirmNo').click();await settle();assert.equal($('confirm').open,false);assert.equal(w.db.prepare('SELECT count(*) AS n FROM placements').get().n,3);assert.ok(!calls.some(c=>c.startsWith('POST')));
 button(cards()[0],'Убрать со стены (2)').click();await settle();$('confirmYes').click();await settle();
 assert.deepEqual(w.db.prepare('SELECT id FROM placements').all().map(r=>r.id),[smile.id]);assert.equal($('toast').textContent,'Убрано со стены: 2');assert.equal($('toast').hidden,false);assert.equal($('toast').className,'toast');
 assert.equal(button(cards()[0],'На стене его нет').disabled,true);
 // Closing a sticker's complaints takes it off the list.
 button(cards()[0],'Закрыть жалобы').click();await settle();
 assert.equal(cards().length,1);assert.equal($('complaintsNote').textContent,'Стикеров с жалобами: 1, жалоб всего: 1.');assert.equal(w.db.prepare("SELECT count(*) AS n FROM sticker_reports WHERE sticker_id='legacy-peepo-sad'").get().n,0);

 // The wall: the place as the game shows it leads to the sticker, and its nickname leads to the player.
 $('nav-wall').click();assert.equal($('tab-wall').hidden,false);assert.equal(p.location.hash,'#wall');
 $('wallQuery').value='X: 20 010 · Y: 19 995';$('wallForm').fire('submit');await settle();
 assert.equal(plainNumbers($('wallHead').textContent),'Рядом с местом X 20 010 · Y 19 995: ближайшие сверху.');
 assert.equal($('wallList').children.length,1);assert.match(plainNumbers($('wallList').textContent),/Наклеил: Боб_2.*Место: X 20 000 · Y 20 000 · наклеен .*Прочность: 30 из 30/);
 // An empty place says so in words, with no stray "null" anywhere on the page.
 $('wallQuery').value='500 500';$('wallForm').fire('submit');await settle();assert.equal($('wallHead').textContent,'Рядом с местом X 500 · Y 500 стикеров нет.');assert.equal($('wallList').children.length,0);
 $('wallQuery').value='16000, 15800';$('wallForm').fire('submit');await settle();assert.ok(calls.includes('GET /api/placements?x=16000&y=15800'));
 // A name instead of a place: the one sticker on the wall with such a name is shown straight away, with "remove all".
 $('wallQuery').value='legacy-peepo-smile';$('wallForm').fire('submit');await settle();
 assert.match($('wallHead').textContent,/^Стикер «.+»: на стене 1\.Убрать все \(1\)$/);assert.equal($('wallList').children.length,1);
 $('wallQuery').value='такого названия нет';$('wallForm').fire('submit');await settle();assert.equal($('wallHead').textContent,'Стикера с таким названием нет.');
 $('wallQuery').value=smile.id;$('wallForm').fire('submit');await settle();assert.equal($('wallHead').textContent,'Стикер с этим номером:');assert.ok(calls.includes('GET /api/placements?id='+smile.id));
 button($('wallList'),'Боб_2').click();await settle();
 assert.equal($('tab-players').hidden,false);assert.equal($('playersQuery').value,'bob');assert.equal($('playersNote').textContent,'Найдено: 1.');
 const player=()=>$('playersList').children[0];
 assert.match(plainNumbers(player().textContent),/^Боб_2Номер игрока: bobМонеты: 500 · стикеров на стене: 1 · в игре с \d+ \S+ \d{4} г\.Аватарка: кот, как у всех\.Серия дней: 0 · монет за задания, серию и достижения: 0Заблокировать/);

 // Blocking asks first, then the game refuses the player; unblocking lets them back.
 button(player(),'Заблокировать').click();await settle();
 assert.equal($('confirmText').textContent,'Заблокировать игрока Боб_2? Он сможет смотреть стену, но не сможет клеить, открывать кейсы и менять ник.');
 // The same question offers to close the complaints this account filed, ticked from the start.
 assert.deepEqual([$('confirmOptionRow').hidden,$('confirmOptionText').textContent,$('confirmOption').checked],[false,'Убрать жалобы этого аккаунта',true]);
 $('confirmYes').click();await settle();
 assert.ok(w.db.prepare("SELECT blocked FROM accounts WHERE id='bob'").get().blocked>0);assert.equal($('toast').textContent,'Игрок Боб_2 заблокирован.');
 assert.match(player().textContent,/^Боб_2заблокирован/);assert.match(player().textContent,/Заблокирован \d+ .*РазблокироватьУбрать его стикеры \(1\)Его стикеры на стене$/);
 assert.equal((await play(w,'bob','api/nick',{nick:'Боб_3'})).status,403);
 $('playersBlocked').click();await settle();assert.equal($('playersNote').textContent,'Заблокированные игроки: 1.');assert.equal($('playersList').children.length,1);
 button(player(),'Разблокировать').click();await settle();
 assert.equal(w.db.prepare("SELECT blocked FROM accounts WHERE id='bob'").get().blocked,0);assert.equal($('playersNote').textContent,'Заблокированных игроков нет.');assert.equal((await play(w,'bob','api/nick',{nick:'Боб_3'})).status,200);
 // Blocked and swept in one step.
 $('playersQuery').value='Боб';$('playersForm').fire('submit');await settle();
 button(player(),'Заблокировать и убрать стикеры (1)').click();await settle();
 assert.equal($('confirmText').textContent,'Заблокировать игрока Боб_3 и убрать со стены все его стикеры (1 шт.)? Вернуть стикеры будет нельзя.');assert.equal($('confirmYes').textContent,'Заблокировать и убрать');$('confirmYes').click();await settle();
 assert.equal(w.db.prepare('SELECT count(*) AS n FROM placements').get().n,0);assert.equal($('toast').textContent,'Игрок Боб_3 заблокирован. Убрано со стены: 1.');
 assert.match(player().textContent,/стикеров на стене: 0.*Разблокировать$/);
 $('playersQuery').value='никого такого';$('playersForm').fire('submit');await settle();assert.equal($('playersNote').textContent,'Никого не нашлось. Проверь большие и маленькие буквы в нике.');

 // The steps, as a table: a column per step in plain words, totals first, then the days.
 $('nav-funnel').click();await settle();
 const rows=$('funnelBox').all(n=>n.tagName==='TR').map(r=>r.children.map(c=>c.textContent));
 assert.deepEqual(rows[0],['День','Зашли на сайт','Начали играть','Наклеили первый стикер','Сменили ник','Вернулись в другой день','Открыли кейс дня','Получили монеты за чужой стикер']);
 assert.deepEqual(rows[1],['Всего','2','2','2','2','0','0','0']);assert.deepEqual(rows[2],['Из зашедших','100,0%','100,0%','100,0%','100,0%','0,0%','0,0%','0,0%']);
 assert.equal(rows.length,4);assert.match(rows[3][0],/^\d+ \S+ \d{4} г\.$/);assert.deepEqual(rows[3].slice(1),rows[1].slice(1));
 assert.match($('funnelNote').textContent,/^Сколько игроков впервые дошли до каждого шага, по дням, с .+ по .+\. Сутки считаются по всемирному времени \(UTC\)\.$/);

 // The site: working, then down with what the check saw and the outage in the list.
 $('nav-site').click();await settle();
 assert.equal($('siteState').className,'state ok');assert.match($('siteState').textContent,/^Сайт работаетРаботает с .+ — уже 1 мин\.Проверяется адрес https:\/\/wall\.example раз в 2 мин\. Последняя проверка: .+\.Оповещения не подключены: о сбое можно узнать только на этой странице\.$/);
 assert.equal($('outages').textContent,'Сбоев не было.');
 await healthTick(w.admin,{fetcher:async()=>new Response('',{status:503}),sleep:async()=>{},now:()=>Date.now()-30000});
 $('sitePill').click();await settle();
 assert.equal($('sitePill').textContent,'Сайт не отвечает');assert.equal($('sitePill').className,'pill bad');assert.equal($('siteState').className,'state bad');
 assert.match($('siteState').textContent,/^Сайт не отвечаетНе отвечает с .+ — уже 1 мин\.Что видно: Сервер ответил ошибкой 503\.Проверяется/);
 assert.match($('outages').textContent,/ — ещё не отвечаетСервер ответил ошибкой 503$/);
 $('alertTest').click();await settle();assert.equal($('toast').className,'toast bad');assert.match($('toast').textContent,/^Оповещения не подключены/);
 assert.ok(!$('siteState').textContent.includes('null')&&!$('wallHead').textContent.includes('null')&&!p.made.some(n=>n.children.includes('null')||n.children.includes('undefined')));

 // A mistake of the server reaches the owner in words; a session that ended sends the page back to the sign-in form.
 w.db.exec('ALTER TABLE sticker_reports RENAME TO sticker_reports_gone');$('nav-complaints').click();await settle();
 assert.equal($('complaintsList').textContent,'База ещё не обновлена. Нужно выкатить заново: npm run deploy:admin.');w.db.exec('ALTER TABLE sticker_reports_gone RENAME TO sticker_reports');
 assert.equal(p.location.reloads,0);w.db.exec('DELETE FROM admin_sessions');$('complaintsReload').click();await settle();assert.equal(p.location.reloads,1);
 // Every request the page made was one of the tools' own, and nothing was changed by a GET.
 for(const c of calls)assert.match(c,/^(GET \/api\/(complaints|stickers\?name=|placements\?(x=|id=|sticker=|owner=)|players\?(q=|blocked=1)|funnel|health)|POST \/api\/(remove|complaints\/dismiss|block|alert-test)$)/,c);
});

test('the sign-in form sends the key in the body of a POST and says in words when it does not fit',{skip:!sqlite},async()=>{
 const w=await wall(),p=page(signInPage('n')),$=p.$,calls=[];
 const fetch=async(path,init)=>{calls.push([path,init.method,init.headers['Content-Type'],init.body]);return admin.fetch(new Request(ORIGIN+path,{method:init.method,headers:{...init.headers,Origin:ORIGIN},body:init.body}),w.admin);};
 run(SCRIPTS[0],p,fetch);
 $('f').fire('submit');await settle();assert.deepEqual(calls,[]);
 $('k').value='not-the-key-but-long-enough-000';$('f').fire('submit');await settle();
 assert.deepEqual(calls,[['/login','POST','application/json','{"key":"not-the-key-but-long-enough-000"}']]);assert.equal($('m').textContent,'Ключ не подходит.');assert.equal($('b').disabled,false);assert.equal(p.location.reloads,0);
 $('k').value=KEY;$('f').fire('submit');await settle();
 assert.equal(p.location.reloads,1);assert.equal($('m').textContent,'');assert.equal(w.db.prepare('SELECT count(*) AS n FROM admin_sessions').get().n,1);
 // The server out of reach: said in words too.
 const q=page(signInPage('n'));run(SCRIPTS[0],q,async()=>{throw new TypeError('Failed to fetch');});q.$('k').value='x';q.$('f').fire('submit');await settle();assert.equal(q.$('m').textContent,'Нет связи. Попробуй ещё раз.');
});

test('the complaints list on the page turns to newest first with one press, and back',{skip:!sqlite},async()=>{
 const w=await wall(),insert=w.db.prepare('INSERT INTO sticker_reports (id,sticker_id,owner,reason,created_at) VALUES (?,?,?,?,?)');
 // Two old complaints on one sticker, a fresh one on another (whose name is written like markup).
 insert.run('a:legacy-peepo-sad','legacy-peepo-sad','a','duplicate',1000);insert.run('b:legacy-peepo-sad','legacy-peepo-sad','b','not_meme',2000);insert.run('c:'+ODD,ODD,'c','blank_image',9000);
 const signed=await admin.fetch(new Request(ORIGIN+'/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:ORIGIN},body:JSON.stringify({key:KEY})}),w.admin),cookie=signed.headers.get('Set-Cookie').split(';')[0];
 const calls=[],fetch=async(path,init={})=>{calls.push((init.method||'GET')+' '+path);return admin.fetch(new Request(ORIGIN+path,{method:init.method,headers:{...init.headers,Cookie:cookie,...(init.method==='POST'?{Origin:ORIGIN}:{})},body:init.body}),w.admin);};
 const html=await (await admin.fetch(new Request(ORIGIN+'/',{headers:{Cookie:cookie}}),w.admin)).text(),p=page(html),$=p.$;
 // The switch is part of the empty frame: two buttons with their words written in the page, the usual order pressed.
 assert.match(html,/<div class="switch" role="group" aria-label="Порядок списка"><button id="complaintsByCount" type="button" aria-pressed="true">По числу жалоб<\/button><button id="complaintsByNew" type="button" aria-pressed="false">Сначала новые<\/button><\/div>/);
 run(SCRIPTS[1],p,fetch);await settle();
 const names=()=>$('complaintsList').children.map(card=>card.all(n=>n.tagName==='H3')[0].textContent),sad=names()[0];
 assert.equal(names().length,2);assert.match(names()[1],/^Chad<br>/);assert.deepEqual(calls.filter(c=>c.includes('complaints')),['GET /api/complaints']);
 $('complaintsByNew').click();await settle();
 assert.equal(calls.at(-1),'GET /api/complaints?order=new');assert.deepEqual(names().map(n=>n===sad),[false,true]);assert.match(names()[0],/^Chad<br>\?<br>\?<em>/);
 assert.deepEqual([$('complaintsByNew').getAttribute('aria-pressed'),$('complaintsByCount').getAttribute('aria-pressed')],['true','false']);assert.equal($('complaintsByNew').disabled,false);
 // The chosen order stays while the list is reloaded and complaints are closed.
 $('complaintsReload').click();await settle();assert.equal(calls.at(-1),'GET /api/complaints?order=new');
 button($('complaintsList').children[0],'Закрыть жалобы').click();await settle();assert.equal(calls.at(-1),'GET /api/complaints?order=new');assert.deepEqual(names(),[sad]);
 $('complaintsByCount').click();await settle();
 assert.equal(calls.at(-1),'GET /api/complaints');assert.deepEqual([$('complaintsByNew').getAttribute('aria-pressed'),$('complaintsByCount').getAttribute('aria-pressed')],['false','true']);
 // A list too long to show says which part of it is on the page.
 for(let i=0;i<130;i++)insert.run('flood:'+i,'made-up-'+i,'flood','duplicate',20000+i);
 $('complaintsByNew').click();await settle();assert.equal(plainNumbers($('complaintsNote').textContent),'Стикеров с жалобами: 131, жалоб всего: 132. Показаны первые 100, с самыми новыми жалобами.');
 assert.equal(names()[0],'made-up-129');
 $('complaintsByCount').click();await settle();assert.equal(plainNumbers($('complaintsNote').textContent),'Стикеров с жалобами: 131, жалоб всего: 132. Показаны первые 100, с самым большим числом жалоб.');assert.equal(names()[0],sad);
 // Only elements made by the page's one helper, text as text.
 assert.deepEqual([...new Set(p.made.map(n=>n.tagName))].sort(),['ARTICLE','BUTTON','DIV','H3','IMG','P','SPAN','STRONG']);
});

test('on the page: more complaints with one press, who complained with another, and a flooding account blocked from there together with its complaints',{skip:!sqlite},async()=>{
 const w=await wall(),insert=w.db.prepare('INSERT INTO sticker_reports (id,sticker_id,owner,reason,created_at) VALUES (?,?,?,?,?)'),SLY='sly-account-0123456789abcdef';
 for(const [player,nick] of [['ann','Аня_Стена'],['spam','Спамер_1']]){await play(w,player,'api/state');await play(w,player,'api/nick',{nick});}
 // An account whose nickname is written like markup (the game would not take such a nickname; the page must not care).
 w.db.prepare("INSERT INTO accounts (id,balance,inventory,nick) VALUES (?,0,'{}','<b>Хитрый</b>')").run(SLY);
 // Two accounts complain about 230 harmless stickers. The one real complaint is older: by either order it is the last of 231.
 for(let i=0;i<230;i++){const id='fine-'+String(i).padStart(3,'0');insert.run('spam:'+id,id,'spam','blank_image',1000+i);insert.run(SLY+':'+id,id,SLY,'duplicate',999+i);}
 insert.run('ann:legacy-peepo-sad','legacy-peepo-sad','ann','not_meme',500);insert.run('spam:legacy-peepo-sad','legacy-peepo-sad','spam','blank_image',400);
 const signed=await admin.fetch(new Request(ORIGIN+'/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:ORIGIN},body:JSON.stringify({key:KEY})}),w.admin),cookie=signed.headers.get('Set-Cookie').split(';')[0];
 const calls=[],sent=[],fetch=async(path,init={})=>{calls.push((init.method||'GET')+' '+path);if(init.body)sent.push([path,JSON.parse(init.body)]);assert.equal(init.credentials,'same-origin');return admin.fetch(new Request(ORIGIN+path,{method:init.method,headers:{...init.headers,Cookie:cookie,...(init.method==='POST'?{Origin:ORIGIN}:{})},body:init.body}),w.admin);};
 const html=await (await admin.fetch(new Request(ORIGIN+'/',{headers:{Cookie:cookie}}),w.admin)).text(),p=page(html),$=p.$;
 // The button for more and the box in the question are parts of the empty frame, with their words written in the page.
 assert.match(html,/<div id="complaintsList" class="list"><\/div>\n<div><button id="complaintsMore" type="button" hidden>Показать ещё<\/button><\/div>/);
 assert.match(html,/<dialog id="confirm"><p id="confirmText"><\/p><label id="confirmOptionRow" class="check" hidden><input id="confirmOption" type="checkbox"><span id="confirmOptionText"><\/span><\/label>/);
 run(SCRIPTS[1],p,fetch);await settle();
 const cards=()=>$('complaintsList').children,names=()=>cards().map(card=>card.all(n=>n.tagName==='H3')[0].textContent),note=()=>plainNumbers($('complaintsNote').textContent);
 const complaints=()=>calls.filter(c=>c.startsWith('GET /api/complaints')&&!c.includes('/accounts'));
 const sadName=(await (await admin.fetch(new Request(ORIGIN+'/api/complaints/accounts?sticker=legacy-peepo-sad',{headers:{Cookie:cookie}}),w.admin)).json()).sticker.name;

 // The first hundred, and a way to the rest. The real complaint is not among them.
 assert.equal(cards().length,100);assert.equal(note(),'Стикеров с жалобами: 231, жалоб всего: 462. Показаны первые 100, с самым большим числом жалоб.');
 assert.equal($('complaintsMore').hidden,false);assert.ok(!names().includes(sadName));assert.deepEqual(complaints(),['GET /api/complaints']);
 // One press: the next hundred under the first, asked for from where the first ended. Another: the rest, and the button goes.
 $('complaintsMore').click();await settle();
 assert.equal(cards().length,200);assert.equal(note(),'Стикеров с жалобами: 231, жалоб всего: 462. Показаны первые 200, с самым большим числом жалоб.');assert.equal($('complaintsMore').hidden,false);assert.equal($('complaintsMore').disabled,false);
 assert.match(complaints().at(-1),/^GET \/api\/complaints\?after=%5B2%2C1130%2C%22fine-130%22%5D$/);
 $('complaintsMore').click();await settle();
 assert.equal(cards().length,231);assert.equal(note(),'Стикеров с жалобами: 231, жалоб всего: 462.');assert.equal($('complaintsMore').hidden,true);
 assert.equal(new Set(names()).size,231);assert.equal(names().at(-1),sadName);assert.equal(names()[0],'fine-229');assert.equal(complaints().length,3);
 // Loading the list anew brings back as many pages as were on screen, one after another.
 $('complaintsReload').click();await settle();
 assert.equal(cards().length,231);assert.deepEqual(complaints().slice(-3).map(c=>c.replace(/after=.*/,'after')),['GET /api/complaints','GET /api/complaints?after','GET /api/complaints?after']);assert.equal(complaints().length,6);assert.equal($('complaintsMore').hidden,true);
 // Another order starts from its first page; more of it is asked for in that order.
 $('complaintsByNew').click();await settle();
 assert.equal(cards().length,100);assert.equal(complaints().at(-1),'GET /api/complaints?order=new');assert.equal(note(),'Стикеров с жалобами: 231, жалоб всего: 462. Показаны первые 100, с самыми новыми жалобами.');assert.equal($('complaintsMore').hidden,false);
 $('complaintsMore').click();await settle();assert.equal(cards().length,200);assert.match(complaints().at(-1),/^GET \/api\/complaints\?order=new&after=%5B/);
 $('complaintsByCount').click();await settle();assert.equal(cards().length,100);assert.equal(complaints().at(-1),'GET /api/complaints');
 $('complaintsMore').click();await settle();$('complaintsMore').click();await settle();assert.equal(cards().length,231);

 // Who complained about the real one: the accounts, newest complaint first, with what they said and how much they file.
 const sad=()=>cards().at(-1),who=card=>card.all(n=>n.className==='who')[0],rows=card=>who(card).all(n=>n.className==='who-row');
 assert.equal(who(sad()).hidden,true);assert.equal(rows(sad()).length,0);
 button(sad(),'Кто жаловался').click();await settle();
 assert.equal(calls.at(-1),'GET /api/complaints/accounts?sticker=legacy-peepo-sad');assert.equal(who(sad()).hidden,false);assert.equal(rows(sad()).length,2);
 assert.match(plainNumbers(who(sad()).textContent),/^Кто жаловался:Аня_Стена · номер annНе мем · .+ · всего жалоб от этого игрока: 1ЗаблокироватьСпамер_1 · номер spamПустая или битая картинка · .+ · всего жалоб от этого игрока: 231Заблокировать$/);
 // On a flooded sticker: the same account with its count again, and a nickname written like markup shown as the text it is.
 button(cards()[0],'Кто жаловался').click();await settle();
 assert.equal(calls.at(-1),'GET /api/complaints/accounts?sticker=fine-229');
 assert.deepEqual(rows(cards()[0]).map(r=>plainNumbers(r.textContent).replace(/ · \d+ \S+,? \d\d:\d\d · /,' · ')),['Спамер_1 · номер spamПустая или битая картинка · всего жалоб от этого игрока: 231Заблокировать','<b>Хитрый</b> · номер sly-account-…Повтор · всего жалоб от этого игрока: 230Заблокировать']);
 assert.deepEqual(rows(cards()[0])[1].all(n=>n.tagName==='CODE').map(n=>n.textContent),['sly-account-…']);
 // The second press on the button closes the list.
 button(cards()[0],'Кто жаловался').click();await settle();assert.equal(who(cards()[0]).hidden,true);assert.equal(rows(cards()[0]).length,0);
 button(sad(),'Кто жаловался').click();await settle();button(sad(),'Кто жаловался').click();await settle();assert.equal(rows(sad()).length,2);

 // Blocking from there asks first, with the box about the account's complaints ticked. "Отмена" changes nothing.
 button(rows(sad())[1],'Заблокировать').click();await settle();
 assert.equal($('confirm').open,true);assert.equal($('confirmText').textContent,'Заблокировать игрока Спамер_1? Он сможет смотреть стену, но не сможет клеить, открывать кейсы и менять ник.');
 assert.deepEqual([$('confirmOptionRow').hidden,$('confirmOptionText').textContent,$('confirmOption').checked,$('confirmYes').textContent],[false,'Убрать жалобы этого аккаунта',true,'Заблокировать']);
 $('confirmNo').click();await settle();assert.deepEqual(sent,[]);assert.equal(w.db.prepare("SELECT blocked FROM accounts WHERE id='spam'").get().blocked,0);
 // A yes: the account is blocked and its 231 complaints leave the queue with it, in one request.
 button(rows(sad())[1],'Заблокировать').click();await settle();$('confirmYes').click();await settle();
 assert.deepEqual(sent,[['/api/block',{account:'spam',blocked:true,removeStickers:false,removeComplaints:true}]]);
 assert.ok(w.db.prepare("SELECT blocked FROM accounts WHERE id='spam'").get().blocked>0);assert.equal(w.db.prepare("SELECT count(*) AS n FROM sticker_reports WHERE owner='spam'").get().n,0);
 assert.equal(plainNumbers($('toast').textContent),'Игрок Спамер_1 заблокирован. Закрыто его жалоб: 231.');assert.equal($('toast').className,'toast');
 // The list is read anew with as many pages as before, and the same sticker's list of accounts is open again: one left.
 assert.equal(cards().length,231);assert.equal(note(),'Стикеров с жалобами: 231, жалоб всего: 231.');assert.equal(names().at(-1),sadName);
 assert.equal(who(sad()).hidden,false);assert.equal(rows(sad()).length,1);assert.match(who(sad()).textContent,/^Кто жаловался:Аня_Стена · номер ann/);
 // With the box unticked the account is blocked and its complaints stay; it is then shown as blocked, with nothing to press.
 button(cards()[0],'Кто жаловался').click();await settle();assert.equal(rows(cards()[0]).length,1);
 button(rows(cards()[0])[0],'Заблокировать').click();await settle();assert.equal($('confirmOption').checked,true);$('confirmOption').checked=false;$('confirmYes').click();await settle();
 assert.deepEqual(sent.at(-1),['/api/block',{account:SLY,blocked:true,removeStickers:false,removeComplaints:false}]);assert.equal($('toast').textContent,'Игрок <b>Хитрый</b> заблокирован.');
 assert.ok(w.db.prepare('SELECT blocked FROM accounts WHERE id=?').get(SLY).blocked>0);assert.equal(w.db.prepare('SELECT count(*) AS n FROM sticker_reports WHERE owner=?').get(SLY).n,230);
 assert.equal(cards().length,231);assert.match(plainNumbers(rows(cards()[0])[0].textContent),/^<b>Хитрый<\/b> · номер sly-account-…заблокированПовтор · .+ · всего жалоб от этого игрока: 230$/);
 assert.equal(rows(cards()[0])[0].all(n=>n.tagName==='BUTTON'&&n.textContent==='Заблокировать').length,0);
 // The nickname leads to the player, found by the whole id: blocking there asks the same question with the same box.
 rows(cards()[0])[0].all(n=>n.tagName==='BUTTON'&&n.className==='link')[0].click();await settle();
 assert.equal($('tab-players').hidden,false);assert.equal($('playersQuery').value,SLY);assert.equal($('playersList').children.length,1);assert.equal(calls.at(-1),'GET /api/players?q='+SLY);
 $('playersQuery').value='ann';$('playersForm').fire('submit');await settle();
 button($('playersList').children[0],'Заблокировать').click();await settle();assert.deepEqual([$('confirmOptionRow').hidden,$('confirmOption').checked],[false,true]);$('confirmYes').click();await settle();
 assert.deepEqual(sent.at(-1),['/api/block',{account:'ann',blocked:true,removeStickers:false,removeComplaints:true}]);assert.equal($('toast').textContent,'Игрок Аня_Стена заблокирован. Закрыто его жалоб: 1.');
 // Her complaint is gone from the queue behind the other tab too: the badge on its name counts one sticker fewer.
 assert.equal($('navCount').textContent,'230');assert.equal(w.db.prepare("SELECT count(*) AS n FROM sticker_reports WHERE sticker_id='legacy-peepo-sad'").get().n,0);
 // Unblocking asks nothing and closes nothing.
 button($('playersList').children[0],'Разблокировать').click();await settle();assert.equal($('confirm').open,false);assert.deepEqual(sent.at(-1),['/api/block',{account:'ann',blocked:false,removeStickers:false,removeComplaints:false}]);
 // Every piece of the page was made by its one helper, text as text; every request was one of the tools' own.
 assert.deepEqual([...new Set(p.made.map(n=>n.tagName))].sort(),['ARTICLE','BUTTON','CODE','DIV','H3','IMG','P','SPAN','STRONG']);
 assert.ok(!p.made.some(n=>n.children.includes('null')||n.children.includes('undefined')));
 for(const c of calls)assert.match(c,/^(GET \/api\/(complaints(\?(order=new)?&?(after=%5B[\w%.-]+%5D)?|\/accounts\?sticker=[\w-]+)?|players\?q=[\w-]+|health)|POST \/api\/block)$/,c);
});

test('on the page: a player\'s avatar stands where the player is shown, and «Сбросить аватарку» takes it off after a second yes',{skip:!sqlite},async()=>{
 const w=await wall(),pixels=seed=>Buffer.from(Uint8Array.from({length:3072},(_,i)=>(i*7+seed)&255)).toString('base64');
 for(const [player,nick] of [['bob','Боб_2'],['ann','Аня_Стена']]){await play(w,player,'api/state');await play(w,player,'api/nick',{nick});}
 w.db.prepare("UPDATE accounts SET balance=2500 WHERE id='bob'").run();
 const set=async seed=>{const r=await play(w,'bob','api/avatar',{requestId:crypto.randomUUID(),pixels:pixels(seed)});assert.equal(r.status,200,await r.clone().text());return (await r.json()).avatar.rev;};
 assert.equal(await set(1),1);
 const signed=await admin.fetch(new Request(ORIGIN+'/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:ORIGIN},body:JSON.stringify({key:KEY})}),w.admin),cookie=signed.headers.get('Set-Cookie').split(';')[0];
 const calls=[],sent=[],fetch=async(path,init={})=>{calls.push((init.method||'GET')+' '+path);if(init.body)sent.push([path,JSON.parse(init.body)]);return admin.fetch(new Request(ORIGIN+path,{method:init.method,headers:{...init.headers,Cookie:cookie,...(init.method==='POST'?{Origin:ORIGIN}:{})},body:init.body}),w.admin);};
 const html=await (await admin.fetch(new Request(ORIGIN+'/',{headers:{Cookie:cookie}}),w.admin)).text(),p=page(html),$=p.$;
 run(SCRIPTS[1],p,fetch);await settle();
 const find=async q=>{$('playersQuery').value=q;$('playersForm').fire('submit');await settle();return $('playersList').children[0];};
 const faces=root=>root.all(n=>n.tagName==='IMG'&&n.className.split(' ').includes('face')),kept=()=>w.db.prepare("SELECT revision FROM avatars WHERE account='bob'").get()?.revision??null;
 // A player with a picture of their own: the picture, from the tools' own address, and the way to take it off.
 let card=await find('bob');
 assert.deepEqual(faces(card).map(f=>[f.getAttribute('src'),f.className]),[['/api/avatar?id=bob&v=1','pic face own']]);
 assert.match(card.textContent,/Аватарка: своя картинка\.Серия дней: 0 · монет за задания, серию и достижения: 0ЗаблокироватьСбросить аватарку$/);
 // The picture the page asks for is the one the tools give the signed-in owner, and it fits the page's own policy for pictures.
 const seen=await admin.fetch(new Request(ORIGIN+faces(card)[0].getAttribute('src'),{headers:{Cookie:cookie}}),w.admin);
 assert.equal(seen.status,200);assert.equal(seen.headers.get('Content-Type'),'image/bmp');assert.match((await admin.fetch(new Request(ORIGIN+'/',{headers:{Cookie:cookie}}),w.admin)).headers.get('Content-Security-Policy'),/img-src 'self'/);
 // A player with the cat: the cat, from the tools' own copy of the game's pictures, and nothing to take off.
 const plain=await find('ann');
 assert.deepEqual(faces(plain).map(f=>[f.getAttribute('src'),f.className]),[['/assets/stickers/cat-0.png','pic face']]);
 assert.match(plain.textContent,/Аватарка: кот, как у всех\.Серия дней: 0 · монет за задания, серию и достижения: 0Заблокировать$/);assert.ok(!plain.textContent.includes('Сбросить аватарку'));
 assert.equal((await admin.fetch(new Request(ORIGIN+'/assets/stickers/cat-0.png',{headers:{Cookie:cookie}}),w.admin)).status,200);
 // The press asks first; «Отмена» changes nothing.
 card=await find('bob');button(card,'Сбросить аватарку').click();await settle();
 assert.equal($('confirm').open,true);assert.equal($('confirmYes').textContent,'Сбросить аватарку');assert.equal($('confirmOptionRow').hidden,true);
 assert.equal($('confirmText').textContent,'Сбросить аватарку игрока Боб_2? У него снова будет обычный кот, а картинка удалится. Покупка останется: он сможет поставить другую картинку бесплатно. Чтобы не смог — заблокируй его.');
 $('confirmNo').click();await settle();assert.equal(kept(),1);assert.ok(!calls.some(c=>c.startsWith('POST /api/avatar')));
 // The second yes: one request, the picture is gone, the card shows the cat and says that the purchase stays.
 button($('playersList').children[0],'Сбросить аватарку').click();await settle();$('confirmYes').click();await settle();
 assert.deepEqual(sent,[['/api/avatar/reset',{account:'bob'}]]);assert.equal(kept(),null);assert.equal($('toast').textContent,'Аватарка игрока Боб_2 сброшена: теперь у него кот.');
 card=$('playersList').children[0];
 assert.deepEqual(faces(card).map(f=>f.getAttribute('src')),['/assets/stickers/cat-0.png']);assert.match(card.textContent,/Аватарка: кот\. Своя куплена, но сейчас не стоит\.Серия дней: 0 · монет за задания, серию и достижения: 0Заблокировать$/);
 assert.deepEqual((await (await play(w,'bob','api/state')).json()).avatar,{rev:0,bought:true,price:2000});
 // Where a complainer is shown with the way to block: the avatar and the way to take it off are there too.
 assert.equal(await set(2),2);
 for(const player of ['bob','ann'])assert.equal((await play(w,player,'api/report',{stickerId:'legacy-peepo-sad',reason:'not_meme'})).status,200);
 $('nav-complaints').click();await settle();
 const sad=$('complaintsList').children[0],rows=()=>sad.all(n=>n.className==='who-row');
 button(sad,'Кто жаловался').click();await settle();
 const [mine,theirs]=['Боб_2','Аня_Стена'].map(nick=>rows().find(r=>r.textContent.startsWith(nick)));
 assert.deepEqual(faces(mine).map(f=>[f.getAttribute('src'),f.className]),[['/api/avatar?id=bob&v=2','pic face own small']]);assert.match(mine.textContent,/ЗаблокироватьСбросить аватарку$/);
 assert.equal(faces(theirs).length,0);assert.match(theirs.textContent,/Заблокировать$/);assert.ok(!theirs.textContent.includes('аватарку'));
 button(mine,'Сбросить аватарку').click();await settle();$('confirmYes').click();await settle();
 assert.equal(kept(),null);assert.deepEqual(sent.at(-1),['/api/avatar/reset',{account:'bob'}]);
 assert.ok(!rows().find(r=>r.textContent.startsWith('Боб_2')).textContent.includes('аватарку'),'The list of who complained is shown anew, without the picture');
 // Every text of the new part is put in as text, like the rest of the page.
 assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(SCRIPTS[1]));
});
