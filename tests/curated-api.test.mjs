import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import worker from '../worker/index.js';
import {RARITIES,shieldHoursFor} from '../public/rules.js';
import {pictureKey} from '../worker/pictures.js';

test('curated API pools exclude retired stickers but old wall images remain resolvable',async()=>{
 const catalog=JSON.parse(await readFile('public/catalog.json'));
 const retired=JSON.parse(await readFile('public/retired-catalog.json'));
 const active=catalog.find(s=>!s.caseExcluded),old=retired[0];
 const inventory={[active.id]:2,[old.id]:3};
 const alias=catalog.find(s=>s.caseExcluded==='duplicate');
 assert.ok(alias);
 inventory[alias.id]=5;
 inventory[alias.visualIdentity]=(inventory[alias.visualIdentity]||0)+1;
 const expectedInventory={[active.id]:2};
 expectedInventory[alias.visualIdentity]=(expectedInventory[alias.visualIdentity]||0)+6;
 const placement={id:'old-placement',sticker_id:old.id,owner:'preview-player',x:16000,y:16000,size:92,rotation:0,hp:10,max_hp:10,shield_until:0,placed_at:1,layer:1,owner_nick:'Пепе_4821'};
 const env={LOCAL_PREVIEW:'true',ASSETS:{async fetch(request){return Response.json(JSON.parse(await readFile('public'+new URL(request.url).pathname,'utf8')));}},DB:{prepare(sql){return {bind(){return this;},async first(){if(sql.includes('FROM accounts WHERE'))return {id:'preview-player',balance:10000,inventory:JSON.stringify(inventory),revision:0,nick:'Пепе_4821',collection_seeded:1};if(sql.includes('AS mine'))return {mine:1};return {revision:1};},async all(){return {results:[placement]};}};}}};
 const request=async path=>{const r=await worker.fetch(new Request('http://127.0.0.1:4175/api/'+path),env);assert.equal(r.status,200);return r.json();};
 const data=await request('catalog');
 assert.equal(data.catalogTotal,catalog.filter(s=>!s.caseExcluded).length);
 for(const c of data.collections){const pool=await request('catalog?collection='+encodeURIComponent(c.id));assert.equal(pool.total,c.count);assert.ok(pool.stickers.every(s=>s.family===c.family&&s.collectionId===c.id&&!s.retired&&!s.caseExcluded));
  // Strength by rarity alone, shield by rarity and the price of the case; no older copies of the number travel along.
  assert.ok(pool.stickers.every(s=>s.hp===RARITIES[s.rarity].hp&&s.caseCost===c.cost&&s.shieldHours===shieldHoursFor(s.rarity,c.cost,data.cheapestCase)&&!('value' in s)&&!('damage' in s)),c.id);}
 const state=await request('state');assert.deepEqual(state.inventory,expectedInventory);assert.equal(state.stickers.length,Object.keys(expectedInventory).length);assert.ok(!state.inventory[alias.id]);assert.equal(state.nick,'Пепе_4821');assert.equal(state.mine,1);
 const wall=await request('wall');assert.equal(wall.placements[0].stickerId,old.id);assert.equal(wall.stickers[0].id,old.id);assert.equal(wall.stickers[0].url,'/p/'+pictureKey(old.url));assert.equal(wall.stickers[0].hp,RARITIES[old.rarity].hp);assert.equal(wall.stickers[0].shieldHours,RARITIES[old.rarity].shieldHours);assert.equal(wall.placements[0].ownerNick,'Пепе_4821');
});
