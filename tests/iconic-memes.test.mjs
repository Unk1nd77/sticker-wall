import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {CASE_HEROES} from '../public/case-heroes.js';
import {RARITIES} from '../public/rules.js';

test('all 27 numbered cover memes actually belong to eligible case pools',async()=>{
 const stickers=JSON.parse(await readFile('public/catalog.json'));
 const collections=JSON.parse(await readFile('public/collections.json'));
 assert.equal(Object.keys(CASE_HEROES).length,27);
 assert.deepEqual(Object.values(CASE_HEROES).map(h=>h.number).sort((a,b)=>a-b),Array.from({length:27},(_,i)=>i+1));
 for(const c of collections){
  const hero=CASE_HEROES[c.id];assert.ok(hero);
  const s=stickers.find(s=>s.id===hero.id);
  assert.ok(s&&!s.caseExcluded);assert.equal(s.collectionId,c.id);
  assert.equal(s.family,c.family);assert.equal(hero.rarity,s.rarity);
  assert.ok(hero.reference.startsWith('https://knowyourmeme.com/'));
  assert.ok((await readFile('public'+hero.url)).length>1000);
 }
});

test('only requested 11 covers change; additions preserve existing rarity weights',async()=>{
 const plan=JSON.parse(await readFile('docs/iconic-meme-replacements-v2.json'));
 const stickers=JSON.parse(await readFile('public/catalog.json'));
 const collections=JSON.parse(await readFile('public/collections.json'));
 const report=JSON.parse(await readFile('public/curation-report.json'));
 assert.deepEqual(plan.replacements.map(p=>p.number),[1,2,3,10,11,12,14,15,17,20,24]);
 assert.equal(report.iconicExpansion.added,11);
 const hashes=new Set();
 for(const p of plan.replacements){
  const h=CASE_HEROES[p.caseId];assert.equal(h.number,p.number);assert.equal(h.label,p.label);
  const s=stickers.find(s=>s.id===h.id),c=collections.find(c=>c.id===p.caseId);
  assert.equal(c.cover,s.url);
  const hash=createHash('sha256').update(await readFile('public'+h.url)).digest('hex');
  assert.ok(!hashes.has(hash),'Replacement covers must not be exact duplicates');hashes.add(hash);
  if(!p.existingId){assert.equal(s.manualReviewDecision,'KEEP');assert.equal(s.assetSha256,hash);assert.equal(s.rarity,'epic');assert.equal(s.hp,Math.round(RARITIES.epic.value*c.tier));}
  assert.equal(s.hp,s.damage);
 }
 for(const c of collections){const pool=stickers.filter(s=>!s.caseExcluded&&s.collectionId===c.id);assert.equal(c.count,pool.length);assert.equal(Object.values(c.rarityCounts).reduce((a,b)=>a+b,0),pool.length);}
 // Unrequested choices remain exactly the previous selected IDs.
 const unchanged={'cats-4':'01F6MQ33FG000FFJ97ZB8MWV52','cats-5':'01JEMBAA71ZW1QJR22RQFH2S81','cats-6':'01F6NPEJT0000B70V1XA8MNBC9','classic-1':'01GV5V16EG000BPQW0TVXQ4F6X','classic-2':'01F6NT49D8000AAS5FM9Q48AZ2','classic-3':'01F5GVWSZR0001A689QW2R8A6Q','classic-7':'01F6QHXZZR0000TEKRM6BF7J21','classic-10':'01F6NHAQMR00015NVG2J8J00CX','doge-2':'01G464EGZG000EG77XRC690R3Y','doge-3':'01FWGZBKY0000EGAS9XF7552AK','pepe-2':'01F6Q76NN80005589X3BDK9CN1','pepe-3':'01F6P0803G000898NRWSAKGYXT','pepe-4':'01GB8HJ61R0000X4MX5ZF49QE8','pepe-6':'01EZPGBXMR0001DCZS00AD662R','troll-1':'01J6PY52YR000CKHTDYB3MA5EN','wojak-1':'01F6NA1050000EJ3T4BS1X0N0T'};
 for(const [caseId,id] of Object.entries(unchanged))assert.equal(CASE_HEROES[caseId].id,'7tv:'+id);
});
