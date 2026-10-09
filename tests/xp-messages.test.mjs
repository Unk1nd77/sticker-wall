import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

const xp=await readFile('public/xp.js','utf8');
const between=(from,to)=>xp.slice(xp.indexOf(from),xp.indexOf(to));

test('xp: shield lengths, time left and counts are said in round numbers and correct Russian',()=>{
 const context={};
 runInNewContext(between('const num=','const RARITY_NAME=')+';this.hours=hours;this.timeLeft=timeLeft;this.plural=plural;',context);
 const {hours,timeLeft,plural}=context;
 // A dearer case stretches the shield by a fraction: one decimal at most, as the main client shows it.
 for(const [h,text] of [[.25,'15 мин'],[.9715,'58 мин'],[6,'6 ч'],[10.026845637583893,'10 ч'],[23.31543624161074,'23,3 ч'],[40.10738255033557,'40,1 ч'],[56.21476510067114,'2,3 дн'],[72,'3 дн'],[93.26174496644296,'3,9 дн'],[168,'7 дн']])assert.equal(hours(h),text);
 for(const [ms,text] of [[1,'1 мин'],[60001,'2 мин'],[3540000,'59 мин'],[3600000,'1 ч 0 мин'],[3600001,'1 ч 1 мин'],[7199999,'2 ч 0 мин'],[7200001,'2 ч 1 мин']])assert.equal(timeLeft(ms),text);
 for(let ms=1;ms<4*3600000;ms+=59999)assert.ok(!/ 60 мин$/.test(timeLeft(ms)),`${ms}: ${timeLeft(ms)}`);
 for(const [n,word] of [[0,'стикеров'],[1,'стикер'],[2,'стикера'],[4,'стикера'],[5,'стикеров'],[11,'стикеров'],[14,'стикеров'],[21,'стикер'],[22,'стикера'],[111,'стикеров'],[849,'стикеров'],[1001,'стикер']])assert.equal(plural(n,'стикер','стикера','стикеров'),word);
 assert.ok(!/\$\{num\([^)]*\)\} (стикеров|экземпляров)/.test(xp),'A count is declined through plural, not shown with a fixed word');
});

test('xp: a request that failed reaches the player in plain words, and an action is retried once with the same id',async()=>{
 let answers=[],calls=[];
 const fetch=async(url,options)=>{calls.push({url,id:options.body&&JSON.parse(options.body).requestId});const answer=answers.shift();if(answer instanceof Error)throw answer;return answer;};
 const reply=(status,body)=>({ok:status<400,status,json:async()=>JSON.parse(body)});
 let ids=0;
 const context={fetch,sleep:async()=>{},crypto:{randomUUID:()=>`id-${++ids}`},TypeError,Error,Object,AbortController,setTimeout,clearTimeout};
 runInNewContext(between('const OFFLINE=','function learn(')+';this.api=api;this.action=action;',context);
 const run=async(list,call)=>{answers=list;calls=[];try{return {data:await call()};}catch(error){return {error};}};
 const offline='Нет связи с сервером. Проверь интернет и попробуй ещё раз.',silent='Сервер сейчас не отвечает. Попробуй ещё раз чуть позже.';
 // The same two sentences as the main client.
 const app=await readFile('public/app.js','utf8');
 for(const text of [offline,silent])assert.ok(app.includes(text)&&xp.includes(text),text);

 let r=await run([new TypeError('Failed to fetch')],()=>context.api('leaders',{}));
 assert.equal(r.error.message,offline);assert.ok(r.error instanceof TypeError);

 r=await run([new TypeError('Failed to fetch'),new TypeError('Load failed')],()=>context.action('place',{stickerId:'s'}));
 // Lost twice: the action may have happened on the server, and the message says that nobody knows.
 assert.equal(r.error.message,'Связь пропала, и неизвестно, выполнилось ли действие. Проверь монеты и стикеры, прежде чем повторять.');assert.ok(r.error instanceof TypeError);
 assert.deepEqual(calls.map(c=>c.url),['/api/place','/api/place']);
 assert.ok(calls[0].id&&calls[0].id===calls[1].id,'The retry carries the same request id, so the server answers it once');

 r=await run([new TypeError('Failed to fetch'),reply(200,'{"balance":351}')],()=>context.action('open',{collectionId:'pepe-1'}));
 assert.equal(r.data.balance,351);assert.equal(calls.length,2);assert.equal(calls[0].id,calls[1].id);

 r=await run([reply(502,'<html>Bad Gateway</html>')],()=>context.action('open',{collectionId:'pepe-1'}));
 assert.equal(r.error.message,silent);assert.ok(!(r.error instanceof TypeError));
 assert.equal(calls.length,1,'An answer that is not JSON is not a lost connection: nothing is sent twice');

 // The server's own refusal comes through as written, with its status: the club quarter is told apart by it.
 r=await run([reply(403,'{"error":"Это квартал клуба"}')],()=>context.action('place',{stickerId:'s'}));
 assert.equal(r.error.message,'Это квартал клуба');assert.equal(r.error.status,403);assert.equal(calls.length,1);
});

test('xp: a refused extension speaks of «защита», the word this client uses, whatever the server calls it',()=>{
 const context={};
 runInNewContext(between('const extendRefusal=','function retitle(')+';this.say=extendRefusal;',context);
 const refusal=(message,status)=>context.say(Object.assign(Error(message),{status}));
 // The two sentences about a shield the server has for /api/extend, as worker/index.js words them.
 assert.equal(refusal('Щит уже закончился — продлить можно, только пока он действует.',409),'Защита уже закончилась — продлить можно, только пока она действует.');
 assert.equal(refusal('Продлить можно только щит своего стикера.',403),'Продлить можно только защиту своего стикера.');
 // Everything else is the server's to say: a sticker placed without a shield has a sentence without that word.
 assert.equal(refusal('Продлевать нечего: этот стикер с самого начала стоит открытым.',409),'Продлевать нечего: этот стикер с самого начала стоит открытым.');
 assert.equal(refusal('Продление стоит ◎ 43 — монет не хватает.',400),'Продление стоит ◎ 43 — монет не хватает.');
 assert.equal(refusal('Стена только что изменилась. Попробуй ещё раз.',409),'Стена только что изменилась. Попробуй ещё раз.');
 assert.ok(!/[^а-яё]щит/i.test(xp.replace(/\/\/.*$/gm,'').replace(/\/щит\/i/,'')),'No «щит» in what this client shows');
});

test('xp: the stickers that come by the clock are called free stickers; nothing a player reads says «заряд»',async()=>{
 // The Start menu line and the battery's tooltip, with stickers waiting and with none.
 const el=()=>({hidden:false,disabled:false,title:'',textContent:'',innerHTML:'',classList:{toggle(){}}}),els={};
 const context={$:id=>els[id]??=el(),num:String,Math,String,Array,setInterval(){},now:()=>1000};
 runInNewContext("let charge=null,chargeBusy=false;"+between('const chargeReady=','// What the player reads when the request itself failed.')+between('let chargeShown=','async function takeCharge(){')+';this.set=c=>{charge=c;renderCharge();};',context);
 context.set({ready:3,max:6,every:600000,nextAt:601000});
 assert.equal(els['#chargeItemText'].textContent,'Забрать стикеры: 3 шт.');
 assert.equal(els['#chargeButton'].title,'Бесплатные стикеры: 3 из 6. Щёлкни, чтобы забрать. Раз в 10 мин копится один бесплатный обычный стикер, до 6 шт.');
 context.set({ready:0,max:6,every:600000,nextAt:601000});
 // In the menu the waiting line is short enough for one line of the menu (28 characters with «через» were not).
 assert.equal(els['#chargeItemText'].textContent,'Бесплатный стикер: 10:00');
 assert.equal(els['#chargeButton'].title,'Бесплатный стикер через 10:00. Раз в 10 мин копится один бесплатный обычный стикер, до 6 шт.');
 // The balloons and the line in the feed.
 for(const said of ["balloon('Стикеры готовы',","balloon('Стикеры копятся',","balloon('Стикеры получены',","fail(failTitle(e,'Стикеры не получены'),","say('Ты',`забрал бесплатные стикеры: <b>+${num(n)} шт.</b>`"])assert.ok(xp.includes(said),said);
 // Outside the text of the rules (which has its own wording) the word is nowhere in this client, nor on the privacy page.
 const rules=xp.indexOf('function renderRules(){'),end=xp.indexOf('\n}\n',rules);
 assert.ok(rules>0&&end>rules,'the rules are still drawn by renderRules');
 assert.ok(!/заряд/i.test(xp.slice(0,rules)+xp.slice(end)),'xp.js');
 for(const file of ['public/xp.html','public/privacy.html'])assert.ok(!/заряд/i.test(await readFile(file,'utf8')),file);
});
