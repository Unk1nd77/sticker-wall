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
const stick=async(w,player,x,y,stickerId='legacy-peepo-sad')=>{const r=await play(w,player,'api/place',{requestId:crypto.randomUUID(),stickerId,x,y});assert.equal(r.status,200,await r.clone().text());return (await r.json()).placement;};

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
const settle=async()=>{for(let i=0;i<12;i++)await new Promise(r=>setTimeout(r,2));};
const button=(root,text)=>root.all(n=>n.tagName==='BUTTON'&&n.textContent.includes(text))[0]||assert.fail('no button "'+text+'" in: '+root.textContent);
const plainNumbers=text=>text.replace(/[  ]/g,' ');

test('the owner\'s page end to end: complaints, the wall, a player, the steps, the site — every text shown as text',{skip:!sqlite},async()=>{
 const w=await wall();
 for(const [player,nick] of [['ann','Аня_Стена'],['bob','Боб_2']]){await play(w,player,'api/state');await play(w,player,'api/nick',{nick});}
 await stick(w,'ann',9000,9000);await stick(w,'bob',12000,9000);const smile=await stick(w,'bob',20000,20000,'legacy-peepo-smile');
 for(const [player,stickerId,reason] of [['ann','legacy-peepo-sad','duplicate'],['bob','legacy-peepo-sad','not_meme'],['ann',ODD,'blank_image']])assert.equal((await play(w,player,'api/report',{stickerId,reason})).status,200);
 await healthTick(w.admin,{fetcher:async()=>Response.json({placements:[],serverNow:1}),sleep:async()=>{},now:()=>Date.now()-60000});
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
 assert.match(plainNumbers(player().textContent),/^Боб_2Номер игрока: bobМонеты: 500 · стикеров на стене: 1 · в игре с \d+ \S+ \d{4} г\.Заблокировать/);

 // Blocking asks first, then the game refuses the player; unblocking lets them back.
 button(player(),'Заблокировать').click();await settle();
 assert.equal($('confirmText').textContent,'Заблокировать игрока Боб_2? Он сможет смотреть стену, но не сможет клеить, открывать кейсы и менять ник.');$('confirmYes').click();await settle();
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
