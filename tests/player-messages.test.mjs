import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

test('the count of stickers is said in correct Russian',async()=>{
 const app=await readFile('public/app.js','utf8');
 const context={num:String};
 runInNewContext(app.slice(app.indexOf('const plural='),app.indexOf('const hours='))+';this.say=stickersCount;',context);
 for(const [n,word] of [[0,'стикеров'],[1,'стикер'],[2,'стикера'],[4,'стикера'],[5,'стикеров'],[10,'стикеров'],[11,'стикеров'],[12,'стикеров'],[14,'стикеров'],[20,'стикеров'],[21,'стикер'],[22,'стикера'],[30,'стикеров'],[101,'стикер'],[111,'стикеров'],[113,'стикеров'],[621,'стикер'],[753,'стикера'],[849,'стикеров'],[1001,'стикер']])assert.equal(context.say(n),`${n} ${word}`);
 assert.ok(!/\$\{num\([^)]*\)\} стикеров/.test(app),'A count is shown through stickersCount, not with a fixed word');
});

test('a request that failed reaches the player in plain words, and an action is retried once with the same id',async()=>{
 const app=await readFile('public/app.js','utf8');
 let answers=[],calls=[];
 const fetch=async(url,options)=>{calls.push({url,id:options.body&&JSON.parse(options.body).requestId});const answer=answers.shift();if(answer instanceof Error)throw answer;return answer;};
 const reply=(status,body)=>({ok:status<400,json:async()=>JSON.parse(body)});
 let ids=0;
 const context={fetch,sleep:async()=>{},crypto:{randomUUID:()=>`id-${++ids}`},TypeError,Error,AbortController,setTimeout,clearTimeout};
 runInNewContext(app.slice(app.indexOf('const OFFLINE='),app.indexOf('function remember('))+';this.api=api;this.action=action;',context);
 const run=async(list,call)=>{answers=list;calls=[];try{return {data:await call()};}catch(error){return {error};}};
 const offline='Нет связи с сервером. Проверь интернет и попробуй ещё раз.',silent='Сервер сейчас не отвечает. Попробуй ещё раз чуть позже.';

 let r=await run([new TypeError('Failed to fetch')],()=>context.api('state'));
 assert.equal(r.error.message,offline);assert.ok(r.error instanceof TypeError);

 r=await run([new TypeError('Failed to fetch'),new TypeError('Load failed')],()=>context.action('open',{collectionId:'pepe-1'}));
 // Lost twice: the action may have happened on the server, and the message says that nobody knows.
 assert.equal(r.error.message,'Связь пропала, и неизвестно, выполнилось ли действие. Проверь монеты и стикеры, прежде чем повторять.');assert.ok(r.error instanceof TypeError);
 assert.deepEqual(calls.map(c=>c.url),['/api/open','/api/open']);
 assert.ok(calls[0].id&&calls[0].id===calls[1].id,'The retry carries the same request id, so the server answers it once');

 r=await run([new TypeError('Failed to fetch'),reply(200,'{"balance":351}')],()=>context.action('open',{collectionId:'pepe-1'}));
 assert.equal(r.data.balance,351);assert.equal(calls.length,2);assert.equal(calls[0].id,calls[1].id);

 r=await run([reply(503,'Your worker restarted mid-request')],()=>context.action('open',{collectionId:'pepe-1'}));
 assert.equal(r.error.message,silent);assert.ok(!(r.error instanceof TypeError));
 assert.equal(calls.length,1,'An answer that is not JSON is not a lost connection: nothing is sent twice');

 r=await run([reply(400,'{"error":"Недостаточно монет"}')],()=>context.action('open',{collectionId:'pepe-1'}));
 assert.equal(r.error.message,'Недостаточно монет');assert.equal(calls.length,1);
});

test('the stickers that come by the clock are called free stickers; nothing a player reads says «заряд»',async()=>{
 const app=await readFile('public/app.js','utf8'),html=await readFile('public/index.html','utf8');
 // The button, the message and the line in the activity log.
 assert.ok(app.includes('`Забрать стикеры: ${n} шт.`'));
 assert.ok(app.includes('toast(`Бесплатные стикеры: +${d.stickers.length} шт. в инвентаре.`);eventLog(`Бесплатные стикеры: получено ${d.stickers.length} шт.`);'));
 // The word is nowhere in the script, and in the page only inside the rules dialog, which has its own wording.
 assert.ok(!/заряд/i.test(app),'app.js');
 const rules=/<dialog class="rules-dialog" id="rulesDialog">[\s\S]*?<\/dialog>/.exec(html);
 assert.ok(rules,'the page still has the rules dialog');
 assert.ok(!/заряд/i.test(html.replace(rules[0],'')),'index.html');
});
