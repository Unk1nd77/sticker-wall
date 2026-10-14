import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {AVATAR_SIZE as SERVER_SIZE,avatarPixels,avatarBmp} from '../worker/avatar.js';

// The page's side of a player's own avatar (public/avatar.js), without a browser: the arithmetic that turns a sheet
// of points into 32 by 32, the addresses pictures are asked for by, and the panel both clients show, on a stand-in
// page: just enough of the DOM for it to draw into. What a real browser does with real files is checked by hand.
class El{
 constructor(tag){this.tag=tag;this.kids=[];this.className='';this.text='';this.attrs={};this.dataset={};this.isConnected=true;this.offsetParent={};this.disabled=false;this.hidden=false;this.clicks=0;
  if(tag==='canvas')this.getContext=()=>({createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData:image=>{this.painted=image.data;}});}
 set textContent(v){this.kids=[];this.text=String(v);}
 get textContent(){return this.text+this.kids.map(k=>k.textContent).join('');}
 append(...list){for(const k of list)if(typeof k!=='string'){const at=this.kids.indexOf(k);if(at>=0)this.kids.splice(at,1);this.kids.push(k);}}
 setAttribute(name,value){this.attrs[name]=String(value);}
 getAttribute(name){return this.attrs[name]??null;}
 click(){this.clicks++;if(!this.disabled)this.onclick?.();}
 all(test,found=[]){for(const k of this.kids){if(test(k))found.push(k);k.all(test,found);}return found;}
 find(cls){return this.all(k=>k.className.split(' ').includes(cls))[0]||null;}
}
const listeners=[];
globalThis.document={createElement:tag=>new El(tag),addEventListener:(type,fn,capture)=>listeners.push({type,fn,capture})};
const {AVATAR_SIZE,AVATAR_CAT,AVATAR_WORDS,UNREADABLE,TOO_BIG,GUARDED,avatarUrl,avatarTag,showAvatar,averaged,packed,sheetSide,avatarPanel}=await import('../public/avatar.js');
const settle=()=>new Promise(r=>setTimeout(r,5));
const nb=text=>text.replace(/[  ]/g,' ');
const source=async file=>readFile(file,'utf8');

test('a sheet of points becomes 32 by 32 by the mean of each block, and the text that is sent is what the server takes',()=>{
 assert.equal(AVATAR_SIZE,32);assert.equal(AVATAR_SIZE,SERVER_SIZE);
 // A picture of exactly 32 points a side goes through untouched; its alpha is not sent.
 const exact=new Uint8ClampedArray(32*32*4);for(let i=0;i<32*32;i++)exact.set([i%256,(i*3)%256,(i*7)%256,255],i*4);
 const same=averaged(exact,32);assert.equal(same.length,3072);
 for(const i of [0,1,31,32,500,1023])assert.deepEqual([...same.slice(i*3,i*3+3)],[i%256,(i*3)%256,(i*7)%256]);
 // A sheet of 64: each point is the mean of its four. A block of black, white, white, white is three quarters white.
 const sheet=new Uint8ClampedArray(64*64*4).fill(255);sheet.set([0,0,0,255],0);
 const out=averaged(sheet,64);assert.deepEqual([...out.slice(0,3)],[191,191,191]);assert.deepEqual([...out.slice(3,6)],[255,255,255]);
 // The largest sheet: a block of 32 by 32. Its left half red, its right half blue: the mean, and only in that one point.
 const big=new Uint8ClampedArray(1024*1024*4).fill(255);for(let y=0;y<32;y++)for(let x=0;x<32;x++)big.set(x<16?[255,0,0,255]:[0,0,255,255],(y*1024+x)*4);
 const mean=averaged(big,1024);assert.deepEqual([...mean.slice(0,3)],[128,0,128]);assert.deepEqual([...mean.slice(3,6)],[255,255,255]);assert.deepEqual([...mean.slice(32*3,32*3+3)],[255,255,255]);
 // The side of the sheet: 32 doubled as often as the picture allows, never above 1024, never below 32.
 for(const [side,size] of [[1,32],[8,32],[31,32],[32,32],[63,32],[64,64],[100,64],[128,128],[1000,512],[1024,1024],[1025,1024],[8000,1024],[100000,1024]])assert.equal(sheetSide(side),size,'side '+side);
 // What is sent: 4 096 characters the server's own check lets through, and the file the server writes from them
 // holds the same colours, the first point in the top left corner.
 const text=packed(same);assert.equal(text.length,4096);assert.equal(avatarPixels(text),true);
 const file=avatarBmp(text),at=(x,y)=>54+((31-y)*32+x)*3;
 for(const [x,y] of [[0,0],[31,0],[0,31],[31,31],[7,19]]){const i=y*32+x;assert.deepEqual([file[at(x,y)+2],file[at(x,y)+1],file[at(x,y)]],[i%256,(i*3)%256,(i*7)%256],x+','+y);}
});

test('a picture is asked for by the account and the number of its picture; the cat stands in for none, and for one that did not come',()=>{
 assert.equal(AVATAR_CAT,'/assets/stickers/cat-0.png');
 assert.equal(avatarUrl('abc',3),'/api/avatar?id=abc&v=3');
 for(const [owner,rev] of [['abc',0],['abc',undefined],['abc',null],['abc',-1],['abc','x'],['',5],[undefined,5],[null,1]])assert.equal(avatarUrl(owner,rev),AVATAR_CAT);
 // Nothing in an account's name or a number gets out of the address or the attribute.
 assert.equal(avatarUrl('a b&c=d"<x>\'',2),'/api/avatar?id=a%20b%26c%3Dd%22%3Cx%3E\'&v=2');assert.equal(avatarUrl('abc',2.9),'/api/avatar?id=abc&v=2');
 assert.equal(avatarTag('abc',3),'<img class="nick-avatar" src="/api/avatar?id=abc&amp;v=3" alt="" data-avatar="own" decoding="async">');
 assert.equal(avatarTag('abc',0),'<img class="nick-avatar" src="/assets/stickers/cat-0.png" alt="" data-avatar="" decoding="async">');
 assert.equal(avatarTag(undefined,undefined),avatarTag('abc',0));
 assert.ok(!/["<>]/.test(avatarTag('"><script>alert(1)</script>',1).replace(/^<img class="nick-avatar" src="/,'').replace(/" alt="" data-avatar="own" decoding="async">$/,'')));
 // An <img> is told its address once, and whether the picture is a player's own.
 const img=new El('img');let sets=0;const set=img.setAttribute.bind(img);img.setAttribute=(n,v)=>{sets++;set(n,v);};
 showAvatar(img,'abc',3);showAvatar(img,'abc',3);assert.equal(img.getAttribute('src'),'/api/avatar?id=abc&v=3');assert.equal(img.dataset.avatar,'own');assert.equal(sets,1,'The same address is not set twice: the picture would blink');
 showAvatar(img,'abc',0);assert.equal(img.getAttribute('src'),AVATAR_CAT);assert.equal(img.dataset.avatar,'');
 // A picture that fails gives its place to the cat, wherever it is on the page, and is not asked for again at once.
 assert.equal(listeners.length,1);assert.equal(listeners[0].type,'error');assert.equal(listeners[0].capture,true,'error does not bubble: it is caught on the way down');
 const failed=new El('img');failed.tagName='IMG';showAvatar(failed,'gone',7);listeners[0].fn({target:failed});
 assert.equal(failed.getAttribute('src'),AVATAR_CAT);assert.equal(failed.dataset.avatar,'');assert.equal(avatarUrl('gone',7),AVATAR_CAT);assert.equal(avatarUrl('gone',8),'/api/avatar?id=gone&v=8');
 // Other pictures of the page, and the cat itself, are none of its business.
 const sticker=new El('img');sticker.tagName='IMG';sticker.setAttribute('src','/assets/x.png');listeners[0].fn({target:sticker});assert.equal(sticker.getAttribute('src'),'/assets/x.png');
 const cat=new El('img');cat.tagName='IMG';showAvatar(cat,'abc',0);listeners[0].fn({target:cat});assert.equal(cat.getAttribute('src'),AVATAR_CAT);
 listeners[0].fn({target:{}});listeners[0].fn({target:null});
});

// A panel on the stand-in page. answer(body) is what the server says; files become points through `made`.
function panel({words,guestNote=()=>'Секунду: проверяем, что ты не робот…',made=async file=>({pixels:'P:'+file.name,rgb:new Uint8Array(3072).fill(file.name.length)})}={}){
 const box=new El('div'),sent=[],told=[],failed=[],faces=[];let answer=()=>({});
 const pane=avatarPanel(box,{send:async body=>{sent.push(body);const d=await answer(body);pane.update(d);return d;},told:(text,title)=>told.push([text,title]),failed:(e,title)=>failed.push([e.message,title]),shown:a=>faces.push([a.owner,a.rev]),guestNote,words,shrinkFile:made});
 const input=()=>box.find('avatar-file'),choose=async name=>{const i=input();i.files=[{name,size:10}];await i.onchange();};
 return {box,pane,sent,told,failed,faces,choose,input,reply:fn=>{answer=fn;},text:()=>nb(box.textContent),go:()=>box.find('avatar-go'),pick:()=>box.find('avatar-pick'),cat:()=>box.find('avatar-cat'),note:()=>box.find('avatar-note'),large:()=>box.find('avatar-large').kids[0]};
}
const account=(over={})=>({owner:'me',nick:'Вжух_1',balance:500,avatar:{rev:0,bought:false,price:2000},...over});

test('the panel: the cat and the price for one who has not bought, the picture chosen shown from the very points that are sent',async()=>{
 const p=panel();p.pane.update(account({balance:2500}));p.pane.show();
 assert.deepEqual(p.faces,[['me',0]]);
 assert.equal(p.text(),'Сейчас у тебя:в шапкеНаклеил Вжух_1на стене и в лидерахПодойдёт любая картинка с устройства: игра сама уменьшит её до 32×32 точек. Сам файл никуда не отправляется.◎ 2 000 один раз, потом менять бесплатноВыбрать картинку');
 // Three pictures: large, as in the player's own corner, and as in the line of a nick. All the cat.
 const pictures=()=>p.box.all(k=>k.tag==='img'||k.tag==='canvas');
 assert.deepEqual(pictures().map(k=>[k.tag,k.getAttribute('src'),k.dataset.avatar]),[['img',AVATAR_CAT,''],['img',AVATAR_CAT,''],['img',AVATAR_CAT,'']]);
 assert.equal(p.go(),null,'Nothing to confirm before a picture is chosen');assert.equal(p.cat(),null);assert.equal(p.pick().className,'avatar-pick main');
 // The file chooser takes pictures only, is never shown itself, and opens on the button.
 assert.deepEqual([p.input().type,p.input().accept,p.input().hidden],['file','image/*',true]);
 let opened=0;p.input().click=()=>opened++;p.pick().click();assert.equal(opened,1);
 // A file is chosen: the preview is painted from the points themselves, in all three places, and the button names the price.
 await p.choose('cat.jpg');
 assert.match(p.text(),/^Так будет выглядеть:/);assert.deepEqual(pictures().map(k=>k.tag),['canvas','canvas','canvas']);
 for(const c of pictures()){assert.deepEqual([c.width,c.height],[32,32]);assert.equal(c.painted.length,4096);assert.deepEqual([...c.painted.slice(0,4)],[7,7,7,255]);assert.equal(c.dataset.avatar,'own');}
 assert.equal(nb(p.go().textContent),'Купить за ◎ 2 000');assert.equal(p.go().disabled,false);assert.equal(nb(p.pick().textContent),'Выбрать другую');assert.equal(p.input().value,'','The same file can be chosen again');
 assert.deepEqual(p.sent,[],'Choosing sends nothing');
 // The same file input all along: a redraw must not close the chooser of a phone.
 const first=p.input();await p.choose('dog.png');assert.equal(p.input(),first);
 // Buying: one request with the points and nothing else; the answer is the account's, and the player is told.
 p.reply(body=>({kind:'avatar',set:1,paid:2000,balance:500,avatar:{rev:1,bought:true,price:2000}}));
 p.go().click();assert.equal(p.go().disabled,true,'Off until the answer comes');assert.equal(p.pick().disabled,true);assert.equal(p.note().textContent,'Секунду…');p.go().click();
 await settle();
 assert.deepEqual(p.sent,[{pixels:'P:dog.png'}]);assert.deepEqual(p.told.map(([t,title])=>[nb(t),title]),[['Аватарка твоя: списано ◎ 2 000. Менять её теперь можно бесплатно.','Аватарка куплена']]);assert.deepEqual(p.failed,[]);
 assert.deepEqual(p.faces.at(-1),['me',1]);assert.equal(p.pane.rev,1);
 // Now: the picture stands, shown from the points this page already holds (no request for it), with the way back.
 assert.match(p.text(),/^Сейчас у тебя:.*Аватарка куплена: менять её можно бесплатно\.Выбрать картинкуВернуть кота$/);assert.equal(p.go(),null);
 assert.deepEqual(pictures().map(k=>k.tag),['canvas','canvas','canvas']);assert.deepEqual([...p.large().painted.slice(0,4)],[7,7,7,255]);
 // Another picture is free and says so.
 await p.choose('third.gif');assert.equal(p.go().textContent,'Поставить эту картинку');
 p.reply(()=>({kind:'avatar',set:2,paid:0,balance:500,avatar:{rev:2,bought:true,price:2000}}));p.go().click();await settle();
 assert.deepEqual(p.sent.at(-1),{pixels:'P:third.gif'});assert.deepEqual(p.told.at(-1),['Аватарка обновлена.','Аватарка изменена']);
 // Back to the cat: one request, the cat is shown, what was paid stays paid.
 p.reply(()=>({kind:'avatar',set:0,paid:0,balance:500,avatar:{rev:0,bought:true,price:2000}}));p.cat().click();await settle();
 assert.deepEqual(p.sent.at(-1),{reset:true});assert.deepEqual(p.told.at(-1),['Кот вернулся. Покупка осталась: свою картинку можно поставить снова бесплатно.','Кот вернулся']);
 assert.equal(p.cat(),null);assert.deepEqual(pictures().map(k=>[k.tag,k.getAttribute('src')]),[['img',AVATAR_CAT],['img',AVATAR_CAT],['img',AVATAR_CAT]]);assert.match(p.text(),/Аватарка куплена: менять её можно бесплатно\.Выбрать картинку$/);
 // A picture set on another device is the server's to show: this page holds no points for it.
 p.pane.update({avatar:{rev:5,bought:true,price:2000}});
 assert.deepEqual(pictures().map(k=>[k.tag,k.getAttribute('src'),k.dataset.avatar]),[['img','/api/avatar?id=me&v=5','own'],['img','/api/avatar?id=me&v=5','own'],['img','/api/avatar?id=me&v=5','own']]);assert.ok(p.cat());
});

test('the panel: too few coins, no account yet, a file that is no picture, a refusal, a lost answer — each said in plain words',async()=>{
 // Too few coins: the price, how much is missing, and a button that says so and sends nothing.
 const poor=panel();poor.pane.update(account({balance:1943}));poor.pane.show();
 assert.match(poor.text(),/◎ 2 000 один раз, потом менять бесплатноНе хватает ◎ 57: на счету ◎ 1 943\.Выбрать картинку$/);
 await poor.choose('a.png');assert.equal(poor.go().textContent,'Недостаточно монет');assert.equal(poor.go().disabled,true);poor.go().click();await settle();assert.deepEqual(poor.sent,[]);
 // Coins arrive (another tab, a bounty): the button comes alive without anything being chosen again.
 poor.pane.update({balance:2000});assert.equal(nb(poor.go().textContent),'Купить за ◎ 2 000');assert.equal(poor.go().disabled,false);assert.ok(!poor.text().includes('Не хватает'));
 // One who has bought is never short, with no coins at all.
 const owner=panel();owner.pane.update(account({balance:0,avatar:{rev:0,bought:true,price:2000}}));owner.pane.show();await owner.choose('a.png');
 assert.equal(owner.go().textContent,'Поставить эту картинку');assert.equal(owner.go().disabled,false);assert.ok(!owner.text().includes('Не хватает'));
 // No account yet (the «не робот» step is still going): the button says what the client says everywhere else.
 const guest=panel();guest.pane.update({owner:'g',guest:true,nick:'',balance:0,avatar:{rev:0,bought:false,price:2000}});guest.pane.show();await guest.choose('a.png');
 assert.equal(guest.go().textContent,'Секунду: проверяем, что ты не робот…');assert.equal(guest.go().disabled,true);assert.ok(!guest.text().includes('Не хватает'));assert.match(guest.text(),/Наклеил Игрок/);
 guest.pane.update({owner:'g',nick:'Новый_1',balance:2500});assert.equal(nb(guest.go().textContent),'Купить за ◎ 2 000');assert.equal(guest.go().disabled,false);
 // A file that is no picture, one too big, a browser that scrambles what the page reads: the reason stays on the
 // panel, nothing is chosen, nothing is sent; the picture chosen before it stays chosen.
 for(const reason of [UNREADABLE,TOO_BIG,GUARDED]){
  let fail=false;const p=panel({made:async file=>{if(fail)throw Error(reason);return {pixels:'P',rgb:new Uint8Array(3072)};}});p.pane.update(account({balance:5000}));p.pane.show();
  fail=true;await p.choose('notes.txt');assert.equal(p.note().textContent,reason);assert.equal(p.note().className,'avatar-note bad');assert.equal(p.note().getAttribute('role'),'status');assert.equal(p.go(),null);assert.deepEqual(p.sent,[]);
  fail=false;await p.choose('ok.png');assert.equal(p.note(),null);assert.ok(p.go());
  fail=true;await p.choose('again.txt');assert.equal(p.note().textContent,reason);assert.ok(p.go(),'The picture chosen before is still there to confirm');
  // Opened anew, the panel starts clean.
  p.pane.show();assert.equal(p.note(),null);assert.equal(p.go(),null);
 }
 assert.equal(UNREADABLE,'Этот файл не открылся как картинка. Выбери другой: подойдёт JPG, PNG, GIF или WebP.');assert.equal(TOO_BIG,'Файл больше 50 МБ. Выбери картинку поменьше.');
 assert.equal(GUARDED,'Браузер не дал игре прочитать картинку: в нём включена защита от слежки. Разреши этому сайту доступ к canvas (значок в адресной строке) или открой игру в другом браузере.');
 // Something that throws no words at all is still said in words.
 const odd=panel({made:async()=>{throw undefined;}});odd.pane.update(account());odd.pane.show();await odd.choose('x');assert.equal(odd.note().textContent,UNREADABLE);
 // A slow file is overtaken by the next one: only the last choice counts.
 let release;const slow=panel({made:file=>file.name==='slow.jpg'?new Promise(r=>{release=()=>r({pixels:'SLOW',rgb:new Uint8Array(3072)});}):Promise.resolve({pixels:'FAST',rgb:new Uint8Array(3072).fill(9)})});
 slow.pane.update(account({balance:5000}));slow.pane.show();const waiting=slow.choose('slow.jpg');await settle();assert.equal(slow.note().textContent,'Открываю картинку…');assert.equal(slow.note().className,'avatar-note');
 await slow.choose('fast.png');release();await waiting;slow.reply(()=>({set:1,paid:2000,avatar:{rev:1,bought:true,price:2000}}));slow.go().click();await settle();assert.deepEqual(slow.sent,[{pixels:'FAST'}]);
 // The server refuses, or the answer is lost: the client's own way of saying it gets the server's own words; the
 // picture stays chosen, the buttons come back, nothing is claimed.
 const p=panel();p.pane.update(account({balance:5000}));p.pane.show();await p.choose('a.png');
 for(const words of ['Своя аватарка стоит ◎ 2 000 — монет не хватает.','Связь пропала, и неизвестно, выполнилось ли действие. Проверь монеты и стикеры, прежде чем повторять.','Дневной предел новых аватарок: 10. Следующую можно поставить завтра, а вернуть кота — в любой момент.','Этот аккаунт заблокирован за нарушение правил. Смотреть стену можно, клеить и открывать кейсы — нельзя.']){
  p.reply(()=>{throw Error(words);});p.go().click();await settle();
  assert.deepEqual(p.failed.at(-1),[words,'Аватарка не изменена']);assert.deepEqual(p.told,[]);assert.equal(p.go().disabled,false);assert.equal(p.note(),null);assert.equal(p.pane.rev,0);
 }
 assert.equal(p.sent.length,4);assert.ok(p.sent.every(b=>b.pixels==='P:a.png'));
 // The lost request did reach the server: the account read afterwards shows a picture. The panel then shows what the
 // account has, with the way back to the cat, and no longer offers the same picture as if it were still to be set.
 p.pane.update({balance:3000,avatar:{rev:1,bought:true,price:2000}});
 assert.match(p.text(),/^Сейчас у тебя:.*Аватарка куплена: менять её можно бесплатно\.Выбрать картинкуВернуть кота$/);assert.equal(p.go(),null);assert.equal(p.large().getAttribute('src'),'/api/avatar?id=me&v=1');
 // Coins alone moving under a chosen picture drop nothing.
 await p.choose('b.png');p.pane.update({balance:2999});assert.equal(p.go().textContent,'Поставить эту картинку');
});

test('the panel: after a request that was lost on the way its buttons stay off until the account has been read',async()=>{
 const UNSURE='Связь пропала, и неизвестно, выполнилось ли действие. Проверь монеты и стикеры, прежде чем повторять.';
 const p=panel();p.pane.update(account({balance:50000,linked:false}));p.pane.show();await p.choose('a.png');
 assert.equal(nb(p.go().textContent),'Купить за ◎ 2 000');assert.equal(p.go().disabled,false);
 // The purchase is sent and its answer is lost twice: the clients' action() says so with a TypeError.
 p.reply(()=>{throw new TypeError(UNSURE);});p.go().click();await settle();
 assert.deepEqual(p.failed,[[UNSURE,'Аватарка не изменена']]);assert.equal(p.sent.length,1);
 // Nobody here knows whether it was bought. The panel still shows the choice, with every button off, and says why.
 assert.equal(nb(p.go().textContent),'Купить за ◎ 2 000');assert.equal(p.go().disabled,true,'«Купить» is not offered for what may be bought already');assert.equal(p.pick().disabled,true);
 assert.equal(p.note().textContent,'Связь пропала, и неизвестно, прошло ли действие. Кнопки включатся, когда сервер ответит.');assert.equal(p.note().className,'avatar-note');
 // A press all the same (the keyboard, a script) sends nothing; nor does a file from a chooser left open.
 p.go().click();p.go().onclick();await settle();assert.equal(p.sent.length,1);
 await p.choose('other.png');assert.equal(nb(p.go().textContent),'Купить за ◎ 2 000');assert.equal(p.sent.length,1);
 // An answer that is not a reading of the account (another action's: coins moved) ends nothing.
 p.pane.update({balance:49990});assert.equal(p.go().disabled,true);
 // Closed and opened again: still unknown.
 p.pane.show();assert.equal(p.pick().disabled,true);assert.match(p.text(),/Кнопки включатся, когда сервер ответит\./);
 // The account is read: the purchase did happen. The panel shows what the account has, with live buttons, and no «Купить».
 p.pane.update(account({balance:48000,avatar:{rev:1,bought:true,price:2000},linked:false}));
 assert.match(p.text(),/^Сейчас у тебя:.*Аватарка куплена: менять её можно бесплатно\.Выбрать картинкуВернуть кота$/);assert.equal(p.go(),null);assert.equal(p.pick().disabled,false);assert.equal(p.cat().disabled,false);assert.equal(p.note(),null);
 // The other ending: the request never reached the server. The account read says nothing has changed, and the same
 // choice is offered again, live: the read ends the doubt even when it changes nothing.
 const q=panel();q.pane.update(account({balance:50000,linked:false}));q.pane.show();await q.choose('a.png');
 q.reply(()=>{throw new TypeError(UNSURE);});q.go().click();await settle();assert.equal(q.go().disabled,true);
 q.pane.update(account({balance:50000,linked:false}));
 assert.equal(q.go().disabled,false);assert.equal(nb(q.go().textContent),'Купить за ◎ 2 000');assert.equal(q.note(),null);
 q.reply(()=>({kind:'avatar',set:1,paid:2000,balance:48000,avatar:{rev:1,bought:true,price:2000}}));q.go().click();await settle();assert.equal(q.sent.length,2);assert.equal(q.pane.rev,1);
 // A refusal is an answer: nothing is in doubt, the buttons are live at once (the test above).
 const r=panel();r.pane.update(account({balance:50000,linked:false}));r.pane.show();await r.choose('a.png');
 r.reply(()=>{throw Error('Дневной предел новых аватарок: 10.');});r.go().click();await settle();assert.equal(r.go().disabled,false);
 // The main client asks for the account at once after such a loss: with only the answer lost it comes at once.
 const app=await readFile('public/app.js','utf8'),xp=await readFile('public/xp.js','utf8');
 assert.ok(app.includes("failed:e=>{toast(e.message);refused(e);if(e instanceof TypeError)refreshState().catch(()=>{});},"));
 assert.ok(xp.includes("failed:(e,title)=>{fail(failTitle(e,title),e.message);refreshState().catch(()=>{});},"));
});

test('the panel draws only when it is on screen, tells the page whose face to show, and takes the words of its client',async()=>{
 const p=panel();p.box.offsetParent=null;
 p.pane.update(account());assert.equal(p.box.kids.length,0,'Off screen nothing is drawn');assert.deepEqual(p.faces,[['me',0]]);
 p.pane.update({balance:7});p.pane.update({avatar:{rev:0,bought:false,price:2000}});assert.deepEqual(p.faces,[['me',0]],'The face is told when it changes, not with every answer');
 p.pane.update({avatar:{rev:3,bought:true,price:2000}});assert.deepEqual(p.faces.at(-1),['me',3]);
 // Another account in this browser (signed in, signed out): its face.
 p.pane.update({owner:'other',nick:'Другой_2',balance:0,avatar:{rev:0,bought:false,price:2000}});assert.deepEqual(p.faces.at(-1),['other',0]);
 p.pane.update(null);p.pane.update(undefined);p.pane.update({});assert.equal(p.faces.length,3);
 // An answer that says nothing about the avatar (a placement, a case) changes nothing of it.
 p.pane.update({balance:1,inventory:{}});assert.equal(p.pane.rev,0);
 // The XP client's words go where they belong; what it does not say differently stays.
 const xp=panel({guestNote:()=>'Аккаунт ещё создаётся…',words:{now:'Текущий рисунок:',pick:'Обзор…',set:'Изменить рисунок',poor:'Не хватает монет',boughtTitle:'Аватарка куплена',bought:paid=>`Списано ◎ ${paid}.`}});
 xp.pane.update(account({balance:100}));xp.pane.show();
 assert.match(xp.text(),/^Текущий рисунок:.*◎ 2 000 один раз, потом менять бесплатноНе хватает ◎ 1 900: на счету ◎ 100\.Обзор…$/);
 await xp.choose('a.bmp');assert.equal(xp.go().textContent,'Не хватает монет');
 xp.pane.update({balance:2000});xp.reply(()=>({set:1,paid:2000,avatar:{rev:1,bought:true,price:2000}}));xp.go().click();await settle();assert.deepEqual(xp.told,[['Списано ◎ 2000.','Аватарка куплена']]);
 assert.equal(AVATAR_WORDS.price(2000).replace(/\s/g,' '),'◎ 2 000 один раз, потом менять бесплатно');
});

test('both clients: the avatar is the player\'s own picture or the cat, it opens the way to change it at every width, and it stands by the nick',async()=>{
 const [app,xp,index,xpPage,module,wallfirst,css,xpCss]=await Promise.all(['public/app.js','public/xp.js','public/index.html','public/xp.html','public/avatar.js','public/wallfirst.css','public/avatar.css','public/xp.css'].map(source));
 for(const [name,code] of [['app.js',app],['xp.js',xp]]){
  assert.match(code,/^import \{avatarPanel,showAvatar,avatarTag\} from '\.\/avatar\.js';$/m,name);
  assert.match(code,/avatarPane\.update\(d\);/,name+': every account answer reaches the panel');
  // By the nick of whoever pasted a sticker, by one's own sticker, and in every list of the leaders.
  // (The main page takes the nick, the club mark and the avatar from the owner's card: `by`, see showTarget.)
  assert.ok(code.includes(name==='app.js'?'Наклеил ${avatarTag(p.owner,by.a)}${esc(by.n)}':'Наклеил ${avatarTag(p.owner,p.ownerAvatar)}${esc(p.ownerNick)}'),name+': the tip');assert.ok(code.includes('${avatarTag(owner,myAvatar)}'),name+': one\'s own sticker');
  assert.equal(code.match(/avatarTag\(l\.owner,l\.avatar\)/g).length,name==='app.js'?2:1,name+': the leaders');
  // The price is the server's: no client writes it.
  assert.ok(!/2[\s ]?000 один раз|AVATAR_PRICE|avatar[^;]{0,40}2000/.test(code),name);
 }
 assert.ok(!/\b2[\s ]?000\b/.test(module),'The shared module names no price');assert.ok(!/2[\s ]000/.test(index+xpPage));
 // Main client: the header avatar is a button of its own that opens the dialog through showDialog, like the other five.
 assert.match(index,/<button class="mini-profile-avatar" id="avatarButton" title="Сменить аватарку" aria-label="Сменить аватарку"><span class="avatar"><img id="avatarImage" src="\/assets\/stickers\/cat-0\.png" alt="" data-avatar=""><\/span><\/button>/);
 assert.match(index,/<dialog class="rules-dialog avatar-dialog" id="avatarDialog"><div class="dialog-head">.*<button class="dialog-close" id="avatarClose" aria-label="Закрыть">×<\/button><\/div><div class="rules-content avatar-panel" id="avatarPanel"><\/div><\/dialog>/);
 assert.ok(app.includes("function openAvatar(){showDialog($('#avatarDialog'));avatarPane.show();}"));assert.ok(app.includes("$('#avatarButton').onclick=openAvatar;$('#avatarClose').onclick=()=>$('#avatarDialog').close();"));
 assert.match(app,/const reopen=\{[^}]*avatarDialog:openAvatar\};/);assert.match(app,/for\(const id of \[[^\]]*'avatarDialog'\]\)closeOnBackdrop\(/);
 assert.ok(app.includes("send:body=>asked(action('avatar',body))"),'The answer takes its place among the account answers, like every other action');
 // It is never taken off the header: the rule that hid it below 1350 points is gone, and nothing else hides it.
 for(const sheet of [wallfirst,css,...await Promise.all(['public/styles.css','public/game.css','public/home.css','public/theme.css','public/rarity.css'].map(source))])assert.ok(!/\.mini-profile-avatar[^{}]*\{[^}]*display:\s*none/.test(sheet));
 assert.match(index,/<link rel="stylesheet" href="\/avatar\.css">/);
 // By a nick the picture is sized by the text around it and has its box before it loads.
 assert.match(css,/\.nick-avatar,\.leaders img\.nick-avatar\{[^}]*width:1\.3em;height:1\.3em;[^}]*background:/);assert.match(xpCss,/\.nick-avatar,\.leaders img\.nick-avatar,\.props img\.nick-avatar\{[^}]*width:14px;height:14px;[^}]*background:/);
 for(const sheet of [css,xpCss])assert.match(sheet,/\[data-avatar=own\][^{]*\{image-rendering:pixelated\}/);
 // XP: the picture of the account on the welcome screen and at the top of the Start menu, where a press opens the window.
 assert.match(xpPage,/<img id="loginAvatar" src="\/assets\/stickers\/cat-0\.png" alt="" data-avatar="">/);
 assert.match(xpPage,/<header><button class="avatar-button" data-open="avatar" title="[^"]+" aria-label="[^"]+"><img id="startAvatar" src="\/assets\/stickers\/cat-0\.png" alt="" data-avatar=""><\/button>/);
 assert.match(xpPage,/<section class="win dialog" id="w-avatar" data-title="[^"]+" data-icon="[^"]+" hidden>\s*<div class="dialog-body"><div class="avatar-panel" id="avatarPanel"><\/div><\/div>\s*<div class="dialog-foot"><button class="btn" data-close="avatar">Закрыть<\/button><\/div>/);
 assert.ok(xp.includes('onOpen.avatar=()=>avatarPane.show();'));assert.ok(xp.includes("for(const img of [$('#loginAvatar'),$('#startAvatar')])showAvatar(img,a.owner,a.rev);"));
 // The rarest sticker is nobody's avatar any more.
 assert.ok(!/function avatar\(\)|=avatar\(\)/.test(xp));
 // The address of the picture is the game's own API: files of the site never stand in its way.
 const config=JSON.parse((await source('wrangler.jsonc')).replace(/^\s*\/\/.*$/gm,''));assert.deepEqual(config.assets.run_worker_first,['/api/*','/p/*']);assert.ok(!(await readdir('public')).includes('api'));
 // What the site keeps is on its page before it is kept.
 const privacy=await source('public/privacy.html');assert.match(privacy,/<b>Аватарка\.<\/b>[^<]*32×32 точек[^<]*остаётся на вашем устройстве/);assert.match(privacy,/Другим игрокам видны только ник, аватарка, ваши стикеры на стене и число ваших достижений\./);
});
