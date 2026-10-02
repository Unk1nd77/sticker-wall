import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {RARITIES} from '../public/rules.js';

const source=process.argv[2];
if(!source)throw Error('Provide curator directory');
const read=async path=>JSON.parse(await readFile(path,'utf8'));
const entries=await read(join(source,'catalog.categorized.json'));
const rejected=await read(join(source,'catalog.rejected.final.json'));
const summary=await read(join(source,'category_review/summary.json'));
const previous=await read('public/catalog.json');
const original=await read(join(source,'catalog.json'));
assert.equal(entries.length,summary.retained);
assert.equal(entries.length+rejected.length,original.length);
assert.deepEqual(new Set([...entries,...rejected].map(s=>s.id)),new Set(original.map(s=>s.id)));
const backup=join(source,'backups','site-catalog-'+new Date().toISOString().replaceAll(':','-'));
await mkdir(backup,{recursive:true});
for(const name of ['catalog.json','collections.json','retired-catalog.json','curation-report.json']){
 try{await copyFile('public/'+name,join(backup,name));}catch(error){if(error.code!=='ENOENT')throw error;}
}
const styles={pepe:['Pepe & Peepo','#79e79a',199,2],cats:['Internet Cats','#54c3ff',149,1.5],doge:['Doge & Dogs','#ffcd50',249,2.5],wojak:['Wojak & Chad','#bda9ff',299,3],troll:['Trollface & Rage','#ff877b',349,3.5],classic:['Internet Classics','#ff85d6',399,4]};
const stickers=[],collections=[];
for(const [family,[title,color,cost,tier]] of Object.entries(styles)){
 const items=entries.filter(s=>s.family===family);
 if(!items.length)continue;
 const count=Math.ceil(items.length/900),buckets=Array.from({length:count},()=>[]);
 // Balance each rarity across volumes, rather than concentrating rare drops in Vol. 1.
 let cursor=0;
 for(const rarity of Object.keys(RARITIES)){
  for(const item of items.filter(s=>s.rarity===rarity).sort((a,b)=>(b.popularity||0)-(a.popularity||0)||a.id.localeCompare(b.id))){
   buckets[cursor++%count].push(item);
  }
 }
 assert.equal(cursor,items.length);
 buckets.forEach((bucket,index)=>{
  const id=family+'-'+(index+1),name=title+' · Vol. '+(index+1);
  const pool=bucket.sort((a,b)=>(b.popularity||0)-(a.popularity||0)||a.id.localeCompare(b.id)).map(s=>({...s,collectionId:id,collectionName:name,damage:s.hp}));
  const eligible=pool.filter(s=>!s.caseExcluded);
  const rarityCounts=Object.fromEntries(Object.keys(RARITIES).map(r=>[r,eligible.filter(s=>s.rarity===r).length]));
  const weight=Object.entries(rarityCounts).reduce((sum,[r,n])=>sum+(n?RARITIES[r].weight:0),0);
  const odds=Object.fromEntries(Object.entries(rarityCounts).filter(([,n])=>n).map(([r])=>[r,+(RARITIES[r].weight/weight*100).toFixed(4)]));
  const preview=Object.keys(RARITIES).map(r=>eligible.find(s=>s.rarity===r)).filter(Boolean);
  if(eligible.length)collections.push({id,name,family,familyName:title,color,cost:cost+index*20,tier:tier+index*.2,number:collections.length+1,count:eligible.length,cover:eligible[0].url,preview,rarityCounts,odds});
  stickers.push(...pool);
 });
}
assert.equal(stickers.length,entries.length);
assert.equal(new Set(stickers.map(s=>s.id)).size,stickers.length);
assert.equal(new Set(stickers.map(s=>s.url)).size,stickers.length);
assert.ok(!stickers.some(s=>rejected.some(r=>r.id===s.id)));
const retired=rejected.map(s=>({...s,collectionId:'',collectionName:'Архив · исключён из кейсов',retired:true}));
await writeFile('public/catalog.json',JSON.stringify(stickers));
await writeFile('public/collections.json',JSON.stringify(collections));
await writeFile('public/retired-catalog.json',JSON.stringify(retired));
const report={...summary,collections:collections.length,backup,builtAt:new Date().toISOString(),decisionsSource:'review-decisions (2).json',statsPreserved:true};
await writeFile('public/curation-report.json',JSON.stringify(report));
console.log(JSON.stringify(report));
