import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {generateNick,cleanNick,NICK_WORDS,NICK_RULE} from '../public/rules.js';

test('a generated nickname is a meme word plus four digits and passes its own rule',()=>{
 for(const r of [0,.5,.999999,1]){const nick=generateNick(()=>r);assert.match(nick,/^[А-Яа-яЁё]+_\d{4}$/);assert.equal(cleanNick(nick),nick);}
 assert.equal(generateNick(()=>0),NICK_WORDS[0]+'_1000');
 for(const w of NICK_WORDS)assert.ok(cleanNick(w+'_9999'),w);
 assert.ok(new Set(Array.from({length:200},()=>generateNick())).size>150);
});

test('nickname rule: trimmed, 3-20, letters, digits, underscore and hyphen only',()=>{
 for(const ok of ['abc','Пепе_4821','Ёж-ёж','a_b-c','x'.repeat(20),'  Кек_1  '])assert.equal(cleanNick(ok),ok.trim());
 for(const bad of ['','  ','   \t\n','ab',' ab ','x'.repeat(21),'two words','<b>hi</b>','a&b','a"b',"a'b",'a>b','кот😀','a.b','a/b','абв​','a b',null,undefined,42,{},['abc']])assert.equal(cleanNick(bad),null,JSON.stringify(bad));
 assert.equal(cleanNick('йод'),'йод');
 assert.match(NICK_RULE,/3 до 20/);
});

test('the worker validates, stores and joins nicknames without leaking anything new',async()=>{
 const worker=await readFile('worker/index.js','utf8');
 assert.match(worker,/const nick=cleanNick\(body\?\.nick\);if\(!nick\)fail\(NICK_RULE\);/);
 assert.match(worker,/LEFT JOIN accounts a ON a\.id=p\.owner/);
 assert.equal(worker.match(/FROM accounts WHERE id=\?/g).length,worker.match(/FROM accounts/g).length-1);   // the list of the day, which shows nicks and counts only; nothing counts every account any more
 assert.match(await readFile('drizzle/0006_account_nick.sql','utf8'),/ALTER TABLE accounts ADD COLUMN nick text NOT NULL DEFAULT ''/);
 assert.match(await readFile('db/schema.ts','utf8'),/nick: text\('nick'\)\.notNull\(\)\.default\(''\)/);
});

test('both clients escape the owner nickname and have their edit controls in the page',async()=>{
 const app=await readFile('public/app.js','utf8'),xp=await readFile('public/xp.js','utf8'),xpHtml=await readFile('public/xp.html','utf8');
 for(const src of [app,xp]){
  // On the main page the nick by a sticker comes from the owner's card (wall-data.js) or, read the old way, with the
  // sticker: either way it is `by.n` when it is written.
  assert.match(src,src===app?/esc\(by\.n\)/:/esc\(p\.ownerNick\)/);
  // The only places a nickname may enter markup are esc() calls; everything else goes through textContent.
  for(const m of src.matchAll(/innerHTML[^;]*ownerNick[^;]*;/g))assert.ok(!/\$\{p\.ownerNick/.test(m[0]),'raw nickname in markup');
  for(const m of src.matchAll(/\$\{[^}]*\bby\.n\b[^}]*\}/g))assert.match(m[0],/^\$\{esc\(by\.n\)\}$|^\$\{p\.owner===owner/,'raw nickname in markup: '+m[0]);
  assert.ok(!/Игрок #/.test(src));
 }
 assert.match(xp,/item\.innerHTML=`<em>\$\{esc\(who\)\}/);
 const ids=[...xpHtml.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
 for(const id of ['nickButton','nickForm','nickInput','startName','loginName'])assert.ok(ids.includes(id),id);
});
