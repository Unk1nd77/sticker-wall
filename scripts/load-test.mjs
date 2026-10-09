#!/usr/bin/env node
// Burst load against a LOCAL preview server (LOCAL_PREVIEW=true, so x-preview-user picks the player).
// Fires every request of a burst in the same instant and reports the share of 409s and the latency.
//
//   node scripts/load-test.mjs --port 4401                 all four checks
//   node scripts/load-test.mjs --port 4401 --mode spread   200 players, 200 different places
//   node scripts/load-test.mjs --port 4401 --mode spot     100 players, one and the same spot, then the wall is checked against rules.js
//   node scripts/load-test.mjs --port 4401 --mode open     50 players each open a case
//   node scripts/load-test.mjs --port 4401 --mode idem     the same requestId sent many times is applied once
//   options: --n N (players in the burst)  --json (one machine-readable line per check)
//
// Exit code is 1 when a consistency check fails. Never point it at production: it creates accounts and spends stickers.

import assert from 'node:assert/strict';
import {placementOutcome,footprintSize,overlaps,WORLD_SIZE} from '../public/rules.js';

const flag=name=>process.argv.includes('--'+name);
const arg=(name,fallback)=>{const i=process.argv.indexOf('--'+name);return i>0?process.argv[i+1]:fallback;};
const PORT=Number(arg('port',4401)),MODE=arg('mode','all'),BASE=`http://127.0.0.1:${PORT}`,RUN=Date.now().toString(36);
const percentile=(sorted,p)=>sorted.length?sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*p)-1)]:0;

async function call(player,route,body){
 const t=performance.now();let status=0,data=null,text='';
 try{
  const r=await fetch(BASE+'/api/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  status=r.status;text=await r.text();try{data=JSON.parse(text);}catch{}
 }catch(e){text='fetch: '+e.message;}
 return {status,data,text,ms:performance.now()-t};
}
// Accounts are created on first contact; do it calmly beforehand so the burst measures the action alone.
// The free kit is different for every player, one copy of each sticker: each pastes the first sticker of its own.
async function players(n,tag){
 const ids=Array.from({length:n},(_,i)=>`load-${RUN}-${tag}-${i}`),states=[];
 for(let i=0;i<n;i+=20)states.push(...await Promise.all(ids.slice(i,i+20).map(async id=>{const r=await call(id,'state');assert.equal(r.status,200,r.text);return r.data;})));
 return ids.map((id,i)=>({id,before:states[i],stickerId:states[i].stickers[0].id}));
}
function summary(name,results){
 const ms=results.map(r=>r.ms).sort((a,b)=>a-b),statuses={},kinds={};
 for(const r of results){statuses[r.status]=(statuses[r.status]||0)+1;if(r.status===200)kinds[r.data.kind]=(kinds[r.data.kind]||0)+1;}
 const s={check:name,requests:results.length,statuses,kinds,conflicts:results.filter(r=>r.status===409).length,nonJson:results.filter(r=>!r.data).length,
  share409:+(results.filter(r=>r.status===409).length/results.length*100).toFixed(2),p50:Math.round(percentile(ms,.5)),p95:Math.round(percentile(ms,.95)),p99:Math.round(percentile(ms,.99)),max:Math.round(ms.at(-1))};
 if(flag('json'))console.log(JSON.stringify(s));
 else console.log(`${name}: ${s.requests} запросов, статусы ${JSON.stringify(statuses)}, исходы ${JSON.stringify(kinds)}\n  409: ${s.conflicts} (${s.share409}%), не-JSON ответов: ${s.nonJson}, p50 ${s.p50} мс, p95 ${s.p95} мс, p99 ${s.p99} мс, максимум ${s.max} мс`);
 for(const r of results)if(!r.data)console.log('  НЕ JSON:',r.status,JSON.stringify(r.text.slice(0,120)));
 return s;
}
const wallAt=async(x,y)=>{const r=await call('load-'+RUN+'-viewer','wall?x='+x+'&y='+y+'&width=200&height=200');assert.equal(r.status,200,r.text);return r.data.placements;};
// Every account must hold exactly what it had minus what the server said it took; nothing may go below zero.
async function audit(list,results,spent){
 let problems=0;const bad=m=>{problems++;console.log('  ОШИБКА:',m);};
 for(let i=0;i<list.length;i++){
  const after=(await call(list[i].id,'state')).data,before=list[i].before,r=results[i],stickerId=list[i].stickerId;
  const took=spent(r),had=before.inventory[stickerId]||0,has=after.inventory[stickerId]||0;
  if(stickerId&&had-has!==took)bad(`${list[i].id}: было ${had}, стало ${has}, а сервер ответил ${r.status} ${r.data?.kind||r.data?.error}`);
  if(after.balance<0||Object.values(after.inventory).some(n=>n<0))bad(`${list[i].id}: ушёл в минус`);
  if(stickerId&&after.balance!==before.balance)bad(`${list[i].id}: баланс изменился от наклейки`);
 }
 return problems;
}
const committed=r=>r.status===200&&['place','attack','conquer'].includes(r.data.kind);

async function spread(n){
 const list=await players(n,'spread');
 const results=await Promise.all(list.map(p=>call(p.id,'place',{requestId:crypto.randomUUID(),stickerId:p.stickerId,x:400+Math.random()*(WORLD_SIZE-800),y:400+Math.random()*(WORLD_SIZE-800),rotation:0})));
 const s=summary(`Разные места (${n} игроков)`,results);
 return s.nonJson+await audit(list,results,r=>committed(r)?1:0);
}
async function spot(n){
 // Every sticker of a kit is a common: the same HP whoever pastes. The model below replays the footprint of the first.
 const list=await players(n,'spot'),sticker=list[0].before.stickers[0];
 let x,y;do{x=1000+Math.round(Math.random()*(WORLD_SIZE-2000));y=1000+Math.round(Math.random()*(WORLD_SIZE-2000));}while((await wallAt(x,y)).length);
 const results=await Promise.all(list.map(p=>call(p.id,'place',{requestId:crypto.randomUUID(),stickerId:p.stickerId,x,y,rotation:0})));
 const s=summary(`Одна точка ${x},${y} (${n} игроков, у каждого свой обычный стикер, HP ${sticker.hp})`,results);
 let problems=s.nonJson+await audit(list,results,r=>committed(r)?1:0);const bad=m=>{problems++;console.log('  ОШИБКА:',m);};
 // What the server says happened: every sticker it placed, minus every sticker it reported destroyed, must be exactly what is on the wall.
 const done=results.filter(committed).map(r=>r.data),placed=new Map(done.filter(d=>d.placement).map(d=>[d.placement.id,d.placement])),hp=new Map([...placed].map(([id,p])=>[id,p.hp])),killed=[];
 // A paste fights every live sticker under it: each answer lists its fights, whether its own sticker was spent or pasted.
 for(const d of done)for(const f of d.fights||[]){if(!placed.has(f.id))bad('удар по стикеру, которого никто не клеил: '+f.id);hp.set(f.id,Math.min(hp.get(f.id)??Infinity,f.hp));if(f.destroyed)killed.push(f.id);}
 if(new Set(killed).size!==killed.length)bad('один стикер уничтожен дважды');
 const expected=[...placed.keys()].filter(id=>!killed.includes(id)).sort(),wall=await wallAt(x,y),actual=wall.map(p=>p.id).sort();
 if(JSON.stringify(expected)!==JSON.stringify(actual))bad(`на стене ${actual.length} стикеров, по ответам сервера должно быть ${expected.length}`);
 for(const p of wall)if(hp.has(p.id)&&hp.get(p.id)!==p.hp)bad(`HP ${p.id}: на стене ${p.hp}, по ответам ${hp.get(p.id)}`);
 if(new Set(wall.map(p=>p.layer)).size!==wall.length||new Set([...placed.values()].map(p=>p.layer)).size!==placed.size)bad('два стикера получили один слой');
 for(const p of wall)if(placed.get(p.id)?.layer!==p.layer)bad(`слой ${p.id}: в ответе ${placed.get(p.id)?.layer}, на стене ${p.layer}`);
 // Replay the same number of committed actions one by one through rules.js: the outcomes and the survivors must match.
 const kinds={place:0,attack:0,conquer:0},proposal={x,y,size:sticker.size,...footprintSize(sticker,sticker.size),rotation:0};let model=[],now=0;
 for(let i=0;i<done.length;i++){
  const o=placementOutcome(proposal,model,sticker,now);
  if(o.kind==='shield'){bad(`последовательно применилось бы только ${i} действий, сервер применил ${done.length}`);break;}
  kinds[o.kind]++;
  for(const f of o.fights)model=f.hp===0?model.filter(p=>p.id!==f.target.id):model.map(p=>p.id===f.target.id?{...p,hp:f.hp}:p);
  if(o.kind!=='attack'){const real=[...placed.values()].sort((a,b)=>a.layer-b.layer)[kinds.place+kinds.conquer-1];model.push({...proposal,id:'m'+i,hp:o.kind==='conquer'?o.attackerHp:sticker.hp,shieldUntil:real?real.shieldUntil:0,layer:i+1});now=real?real.placedAt:now;}
 }
 const got={place:0,attack:0,conquer:0};for(const d of done)got[d.kind]++;
 if(JSON.stringify(got)!==JSON.stringify(kinds))bad(`исходы ${JSON.stringify(got)}, последовательное применение даёт ${JSON.stringify(kinds)}`);
 if(JSON.stringify(model.map(p=>p.hp).sort())!==JSON.stringify(wall.map(p=>p.hp).sort()))bad(`выжившие: на стене HP ${JSON.stringify(wall.map(p=>p.hp))}, последовательное применение даёт ${JSON.stringify(model.map(p=>p.hp))}`);
 for(const a of wall)for(const b of wall)if(a.id<b.id&&overlaps(a,b)&&a.hp>0&&b.hp>0&&a.shieldUntil>b.placedAt&&b.placedAt>a.placedAt)bad('стикер наклеен поверх чужого активного щита');
 console.log(`  применено ${done.length}, на стене осталось ${wall.length}; последовательная модель: ${JSON.stringify(kinds)}, осталось ${model.length} — ${problems?'РАСХОЖДЕНИЕ':'совпадает'}`);
 return problems;
}
async function open(n){
 const list=await players(n,'open'),cat=(await call(list[0].id,'catalog')).data,c=cat.collections.filter(c=>c.cost<=list[0].before.balance).sort((a,b)=>a.cost-b.cost)[0];
 const results=await Promise.all(list.map(p=>call(p.id,'open',{requestId:crypto.randomUUID(),collectionId:c.id})));
 for(const r of results)if(r.status===200)r.data.kind='drop';
 const s=summary(`Открытие кейса ${c.id} за ${c.cost} (${n} игроков)`,results);let problems=s.nonJson;
 for(let i=0;i<n;i++){const after=(await call(list[i].id,'state')).data,paid=list[i].before.balance-after.balance;if(paid!==(results[i].status===200?c.cost:0)||after.balance<0){problems++;console.log('  ОШИБКА:',list[i].id,'списано',paid,'ответ',results[i].status);}}
 return problems;
}
// One requestId sent ten times at once and once more later: applied once, the same answer every time.
async function idem(){
 const [p,q]=await players(2,'idem'),stickerId=p.stickerId,cat=(await call(p.id,'catalog')).data,c=cat.collections.sort((a,b)=>a.cost-b.cost)[0];let problems=0;const bad=m=>{problems++;console.log('  ОШИБКА:',m);};
 const place={requestId:crypto.randomUUID(),stickerId,x:400+Math.random()*(WORLD_SIZE-800),y:400+Math.random()*(WORLD_SIZE-800),rotation:0};
 const a=[...await Promise.all(Array.from({length:10},()=>call(p.id,'place',place))),await call(p.id,'place',place)].filter(r=>r.status!==409);
 if(!a.length||a.some(r=>r.status!==200||r.data.kind!=='place'||r.data.placement.id!==a[0].data.placement.id||r.data.placement.layer!==a[0].data.placement.layer))bad('повтор наклейки дал разные ответы: '+JSON.stringify(a.map(r=>[r.status,r.data?.placement?.id])));
 const state=(await call(p.id,'state')).data;if(state.inventory[stickerId]!==p.before.inventory[stickerId]-1)bad(`наклейка списана ${p.before.inventory[stickerId]-state.inventory[stickerId]} раз`);
 if((await wallAt(place.x,place.y)).filter(s=>s.owner===p.id).length!==1)bad('на стене не ровно один стикер');
 const opening={requestId:crypto.randomUUID(),collectionId:c.id};
 const b=[...await Promise.all(Array.from({length:10},()=>call(q.id,'open',opening))),await call(q.id,'open',opening)].filter(r=>r.status!==409);
 if(!b.length||b.some(r=>r.status!==200||r.data.sticker.id!==b[0].data.sticker.id))bad('повтор открытия дал разные ответы');
 const paid=q.before.balance-(await call(q.id,'state')).data.balance;if(paid!==c.cost)bad(`кейс за ${c.cost} списан на ${paid}`);
 // Spending more than there is: four times as many simultaneous placements of one sticker as the player has copies of it.
 const [r]=await players(1,'spend'),copies=r.before.inventory[r.stickerId];
 const many=await Promise.all(Array.from({length:copies*4},()=>call(r.id,'place',{requestId:crypto.randomUUID(),stickerId:r.stickerId,x:400+Math.random()*(WORLD_SIZE-800),y:400+Math.random()*(WORLD_SIZE-800),rotation:0})));
 const ok=many.filter(committed).length,left=(await call(r.id,'state')).data.inventory[r.stickerId]||0;
 if(ok>copies||left!==copies-ok||left<0)bad(`из ${copies} копий наклеено ${ok}, осталось ${left}`);
 console.log(`Повторы и перерасход: наклейка x11 с одним requestId — ${a.length} одинаковых ответов; кейс x11 — списано ${paid}; ${copies*4} наклеек при ${copies} копиях — прошло ${ok}, осталось ${left} — ${problems?'ОШИБКА':'верно'}`);
 return problems;
}
const checks={spread:()=>spread(Number(arg('n',200))),spot:()=>spot(Number(arg('n',100))),open:()=>open(Number(arg('n',50))),idem};
if(MODE!=='all'&&!checks[MODE])throw Error('Неизвестный режим: '+MODE);
let problems=0;for(const name of MODE==='all'?Object.keys(checks):[MODE])problems+=await checks[name]();
if(problems){console.log(`Найдено расхождений: ${problems}`);process.exit(1);}
