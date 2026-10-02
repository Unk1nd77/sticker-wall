import assert from 'node:assert/strict';
const root=process.argv[2]||'http://127.0.0.1:4173';
if(!root.startsWith('http://127.0.0.1:'))throw Error('Use local preview for destructive gameplay tests');
const player='test-'+crypto.randomUUID();
async function api(path,body){const r=await fetch(root+'/api/'+path,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});const d=await r.json();assert.equal(r.status,200,JSON.stringify(d));return d;}
const state=await api('state'),req={requestId:crypto.randomUUID(),stickerId:'legacy-peepo-torch',x:2000+Math.random()*10000,y:2000,size:1,hp:999999};
const placed=await api('place',req);assert.equal(placed.kind,'place');assert.equal(placed.placement.hp,1000);assert.equal(placed.placement.size,172);assert.ok(Math.abs(placed.placement.shieldUntil-placed.placement.placedAt-86400000)<10);
const replay=await api('place',req);assert.equal(replay.placement.id,placed.placement.id);assert.equal(replay.inventory[req.stickerId],state.inventory[req.stickerId]-1);
const blocked=await api('place',{requestId:crypto.randomUUID(),stickerId:'legacy-peepo-tired',x:req.x,y:req.y});assert.equal(blocked.kind,'shield');assert.equal(blocked.inventory['legacy-peepo-tired'],state.inventory['legacy-peepo-tired']);
const cat=await api('catalog');const cases=cat.collections.filter(c=>c.family!=='genesis');const selected=[...new Map(cases.map(c=>[c.family,c])).values()];
const drops=await Promise.all(selected.map(c=>api('open',{requestId:crypto.randomUUID(),collectionId:c.id})));drops.forEach((d,i)=>assert.equal(d.sticker.collectionId,selected[i].id));
const after=await api('state');assert.equal(after.balance,state.balance-selected.reduce((n,c)=>n+c.cost,0));
const replayCase=cat.collections[0];const opening={requestId:crypto.randomUUID(),collectionId:replayCase.id};const [d1,d2]=await Promise.all([api('open',opening),api('open',opening)]);assert.equal(d1.sticker.id,d2.sticker.id);assert.equal((await api('state')).balance,after.balance-replayCase.cost);
console.log('PASS: authoritative size/HP, 24h shield, no spend on shield, placement replay, six distinct family drops, concurrent spending, opening replay');
