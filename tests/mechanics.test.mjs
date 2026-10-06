import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {WORLD_SIZE,placementOutcome,overlaps,weightedPick,RARITIES} from '../public/rules.js';
const basic={x:1000,y:1000,size:90,rotation:0};
const defender={...basic,id:'epic',size:172,hp:1000,maxHp:1000,shieldUntil:1000,layer:1};
test('active shield blocks even a powerful attack, exact expiry unlocks HP',()=>{
 assert.equal(placementOutcome(basic,[defender],{hp:15000},999).kind,'shield');
 assert.equal(placementOutcome(basic,[defender],{hp:10},1000).hp,990);
});
test('100 common stickers burn through epic; 101st can stick',()=>{
 let p={...defender};for(let i=1;i<=100;i++){const r=placementOutcome(basic,[p],{hp:10},2000);assert.equal(r.kind,'attack');assert.equal(r.hp,1000-i*10);p={...p,hp:r.hp};}
 assert.equal(placementOutcome(basic,[p],{hp:10},2000).kind,'place');
});
test('strong attacker survives with the defender HP subtracted',()=>{
 const weak={...basic,id:'weak',hp:10,maxHp:10,shieldUntil:0,layer:1};
 const result=placementOutcome({...basic,size:172},[weak],{hp:1000},2000);
 assert.equal(result.kind,'conquer');
 assert.equal(result.hp,0);
 assert.equal(result.attackerHp,990);
 assert.equal(result.damage,10);
 assert.equal(placementOutcome(basic,[weak],{hp:10},2000).attackerHp,0);
});
test('a lower-layer shield blocks attack on top layer; attack selects only top HP',()=>{
 const low={...defender,shieldUntil:3000},high={...defender,id:'top',shieldUntil:0,layer:2};
 assert.equal(placementOutcome(basic,[low,high],{hp:10},2000).kind,'shield');
 assert.equal(placementOutcome(basic,[{...low,shieldUntil:0},high],{hp:10},2000).target.id,'top');
});
test('rotated footprints, edge contact, and distant stickers',()=>{
 assert.equal(overlaps(basic,{...basic,x:1090}),false);
 assert.equal(overlaps(basic,{...basic,x:1089}),true);
 assert.equal(overlaps(basic,{...basic,x:1095,rotation:45}),true);
 assert.equal(overlaps(basic,{...basic,x:20000}),false);assert.ok(WORLD_SIZE>=32000);
});
test('curated assets: rejected excluded, families consistent, each image in one case',async()=>{
 const stickers=JSON.parse(await readFile('public/catalog.json'));
 const collections=JSON.parse(await readFile('public/collections.json'));
 const report=JSON.parse(await readFile('public/curation-report.json'));
 const rejected=JSON.parse(await readFile('public/retired-catalog.json'));
 const added=report.iconicExpansion?.added||0;
 assert.equal(stickers.length,report.retained+added);
 assert.equal(stickers.length+rejected.length,(report.iconicExpansion?.originalImportTotal||25025)+added);
 assert.equal(new Set(stickers.map(s=>s.id)).size,stickers.length);assert.equal(new Set(stickers.map(s=>s.url)).size,stickers.length);
 const excluded=new Set(rejected.map(s=>s.id));assert.ok(stickers.every(s=>!excluded.has(s.id)));
 const available=stickers.filter(s=>!s.caseExcluded);
 assert.equal(collections.reduce((n,c)=>n+c.count,0),available.length);
 const identities=available.map(s=>s.visualIdentity||s.id);
 assert.equal(new Set(identities).size,identities.length,'Known visual duplicates cannot appear in multiple cases');
 for(const c of collections){const pool=available.filter(s=>s.collectionId===c.id);assert.equal(pool.length,c.count);assert.ok(pool.every(s=>s.family===c.family));assert.ok(c.cost>0);assert.ok(c.count>0&&c.count<=900);for(let i=0;i<100;i++)assert.equal(weightedPick(pool).collectionId,c.id);for(const s of c.preview)assert.ok(pool.some(x=>x.id===s.id));}
 for(const s of stickers){assert.ok(collections.some(c=>c.id===s.collectionId));assert.ok(RARITIES[s.rarity].hp>0&&RARITIES[s.rarity].shieldHours>0);for(const k of ['value','hp','damage','shieldHours'])assert.ok(!(k in s),k);}
 // Strength and shield are not stored with a sticker: the server sets them from its rarity and the price of its case.
 for(const s of rejected)for(const k of ['value','hp','damage','shieldHours'])assert.ok(!(k in s),k);
 assert.equal(RARITIES.epic.shieldHours,24);for(const c of collections)assert.ok(!('tier' in c));
});

test('measured stickers collide by their visible box, unmeasured ones by the full square',async()=>{
 const {footprintSize,overlaps,corners}=await import('../public/rules.js');
 const wide={hitBounds:{x:0,y:20,width:100,height:40,sourceWidth:100,sourceHeight:100}};
 assert.deepEqual(footprintSize(wide,200),{w:200,h:80,ox:0,oy:-20});
 assert.deepEqual(footprintSize({},200),{w:200,h:200,ox:0,oy:0});
 const a={x:0,y:0,size:200,rotation:0,...footprintSize(wide,200)},above={x:0,y:-100,size:200,rotation:0,...footprintSize(wide,200)};
 assert.deepEqual(corners(a)[0],[-100,-60]);
 assert.equal(overlaps(a,above),false);
 assert.equal(overlaps({x:0,y:0,size:200,rotation:0},{x:0,y:-100,size:200,rotation:0}),true);
});
test('a destroyed sticker is hidden only when nothing of it can be seen',async()=>{
 const {hiddenUnder}=await import('../public/rules.js');
 const big={x:1000,y:1000,size:200,rotation:0},nick={x:1090,y:1000,size:40,rotation:0};
 // A small sticker that beat a big one by its edge hides nothing of it.
 assert.equal(hiddenUnder(big,[nick]),false);
 // One sticker of the same size on the same spot leaves the edges in doubt, two do not.
 assert.equal(hiddenUnder(big,[{...big}]),false);assert.equal(hiddenUnder(big,[{...big},{...big,rotation:0}]),true);
 // A clearly larger one hides it alone; a rotated one of the same size leaves corners out.
 assert.equal(hiddenUnder(big,[{...big,size:260}]),true);assert.equal(hiddenUnder(big,[{...big,size:200,rotation:45},{...big,rotation:45}]),false);
});
test('strength comes from rarity; a sticker two or more steps below hits four times weaker per step',async()=>{
 const {strikeShare,shieldHoursFor}=await import('../public/rules.js');
 assert.equal(strikeShare('common','common'),1);assert.equal(strikeShare('common','rare'),1);assert.equal(strikeShare('mythic','common'),1);
 assert.equal(strikeShare('common','epic'),1/4);assert.equal(strikeShare('epic','mythic'),1/4);assert.equal(strikeShare('rare','mythic'),1/16);assert.equal(strikeShare('common','mythic'),1/64);
 const on=(rarity,hp=RARITIES[rarity].hp)=>[{id:'t',x:500,y:500,size:100,rotation:0,hp,maxHp:RARITIES[rarity].hp,shieldUntil:0,layer:1,rarity}];
 const hit=(a,t,hp)=>placementOutcome({x:500,y:500,size:100,rotation:0},on(t,hp),{rarity:a,hp:RARITIES[a].hp},10);
 // Three legendaries bring a mythic down; an epic takes a sixtieth, a common next to nothing but never zero.
 assert.equal(hit('legendary','mythic').damage,15000);assert.equal(hit('epic','mythic').damage,750);assert.equal(hit('common','mythic').damage,1);
 // A win leaves the winner what it did not spend: a rare over an epic's last 100 HP pays 400 of its own.
 const win=hit('rare','epic',100);assert.equal(win.kind,'conquer');assert.equal(win.attackerHp,600-100);
 const far=hit('rare','legendary',10);assert.equal(far.kind,'conquer');assert.equal(far.attackerHp,600-40);
 // The shield follows the price of the case, the strength does not.
 assert.equal(shieldHoursFor('mythic',149,149),168);assert.equal(shieldHoursFor('mythic',298,149),336);assert.equal(shieldHoursFor('common',100,149),.25);
});
