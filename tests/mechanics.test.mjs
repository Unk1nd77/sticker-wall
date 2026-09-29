import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {WORLD_SIZE,placementOutcome,overlaps,weightedPick,RARITIES} from '../public/rules.js';
const basic={x:1000,y:1000,size:90,rotation:0};
const defender={...basic,id:'epic',size:172,hp:1000,maxHp:1000,shieldUntil:1000,layer:1};
test('active shield blocks even a powerful attack, exact expiry unlocks HP',()=>{
 assert.equal(placementOutcome(basic,[defender],{damage:15000},999).kind,'shield');
 assert.equal(placementOutcome(basic,[defender],{damage:10},1000).hp,990);
});
test('100 common stickers burn through epic; 101st can stick',()=>{
 let p={...defender};for(let i=1;i<=100;i++){const r=placementOutcome(basic,[p],{damage:10},2000);assert.equal(r.kind,'attack');assert.equal(r.hp,1000-i*10);p={...p,hp:r.hp};}
 assert.equal(placementOutcome(basic,[p],{damage:10},2000).kind,'place');
});
test('a lower-layer shield blocks attack on top layer; attack selects only top HP',()=>{
 const low={...defender,shieldUntil:3000},high={...defender,id:'top',shieldUntil:0,layer:2};
 assert.equal(placementOutcome(basic,[low,high],{damage:10},2000).kind,'shield');
 assert.equal(placementOutcome(basic,[{...low,shieldUntil:0},high],{damage:10},2000).target.id,'top');
});
test('rotated footprints, edge contact, and distant stickers',()=>{
 assert.equal(overlaps(basic,{...basic,x:1090}),false);
 assert.equal(overlaps(basic,{...basic,x:1089}),true);
 assert.equal(overlaps(basic,{...basic,x:1095,rotation:45}),true);
 assert.equal(overlaps(basic,{...basic,x:20000}),false);assert.ok(WORLD_SIZE>=32000);
});
test('25k real assets; every ID and remote image belongs to exactly one case',async()=>{
 const stickers=JSON.parse(await readFile('public/catalog.json'));
 const collections=JSON.parse(await readFile('public/collections.json'));
 assert.equal(stickers.length,25025);assert.equal(new Set(stickers.map(s=>s.id)).size,25025);assert.equal(new Set(stickers.map(s=>s.url)).size,25025);
 assert.equal(collections.reduce((n,c)=>n+c.count,0),stickers.length);
 for(const c of collections){const pool=stickers.filter(s=>s.collectionId===c.id);assert.equal(pool.length,c.count);assert.ok(c.cost>0);for(let i=0;i<100;i++)assert.equal(weightedPick(pool).collectionId,c.id);}
 for(const s of stickers){assert.ok(collections.some(c=>c.id===s.collectionId));assert.ok(s.hp>0&&s.damage>0);assert.equal(s.shieldHours,RARITIES[s.rarity].shieldHours);if(s.rarity==='epic')assert.equal(s.shieldHours,24);}
});
