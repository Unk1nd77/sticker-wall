// Mechanical catalog append/recount. No visual classification, removals or reranking.
import {readFile,writeFile,copyFile,mkdtemp} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {RARITIES} from '../public/rules.js';
const read=async name=>JSON.parse(await readFile(name,'utf8'));
const plan=await read('docs/iconic-meme-replacements-v2.json');
const stickers=await read('public/catalog.json'),collections=await read('public/collections.json');
const report=await read('public/curation-report.json');
const byId=new Map(stickers.map(s=>[s.id,s]));
const added=[],hashes=new Set();
for(const p of plan.replacements){
 const c=collections.find(c=>c.id===p.caseId);if(!c)throw Error('Unknown case '+p.caseId);
 const bytes=await readFile('public/assets/iconic-memes/'+p.file);
 const hash=createHash('sha256').update(bytes).digest('hex');
 if(hashes.has(hash))throw Error('Repeated replacement image');hashes.add(hash);
 const id=p.existingId||'iconic:'+p.slug;
 let s=byId.get(id);
 if(p.existingId&&(!s||s.caseExcluded||s.collectionId!==c.id))throw Error('Existing meme is not eligible in '+c.id);
 if(!s){
  const r=RARITIES.epic;
  s={id,name:p.label,url:'/assets/iconic-memes/'+p.file,family:c.family,collectionId:c.id,collectionName:c.name,source:'Meme reference',sourcePageUrl:p.reference,sourceAssetUrl:p.sourceAssetUrl,rarity:'epic',value:Math.round(r.value*c.tier),hp:Math.round(r.value*c.tier),damage:Math.round(r.value*c.tier),shieldHours:r.shieldHours,size:r.size,manualReviewSource:'iconic-meme-replacements-v2',manualReviewDecision:'KEEP',assetSha256:hash};
  stickers.push(s);byId.set(id,s);added.push(id);
 }
 c.cover=s.url;
}
for(const c of collections){
 const pool=stickers.filter(s=>s.collectionId===c.id&&!s.caseExcluded);
 c.count=pool.length;c.preview=Object.keys(RARITIES).map(r=>pool.find(s=>s.rarity===r)).filter(Boolean);
 c.rarityCounts=Object.fromEntries(Object.keys(RARITIES).map(r=>[r,pool.filter(s=>s.rarity===r).length]));
 const weight=Object.entries(c.rarityCounts).reduce((sum,[r,n])=>sum+(n?RARITIES[r].weight:0),0);
 c.odds=Object.fromEntries(Object.entries(c.rarityCounts).filter(([,n])=>n).map(([r])=>[r,+(RARITIES[r].weight/weight*100).toFixed(4)]));
}
if(new Set(stickers.map(s=>s.id)).size!==stickers.length)throw Error('Duplicate IDs');
report.iconicExpansion={source:'iconic-meme-replacements-v2.json',added:stickers.filter(s=>s.id.startsWith('iconic:')).length,ids:stickers.filter(s=>s.id.startsWith('iconic:')).map(s=>s.id),replacedCovers:plan.replacements.length,originalImportTotal:25025};
if(!process.argv.includes('--apply')){console.log(JSON.stringify({dryRun:true,added,replacedCovers:plan.replacements.length}));process.exit(0);}
const backup=await mkdtemp('materials/sticker-catalog-before-iconic-');
for(const name of ['catalog.json','collections.json','curation-report.json'])await copyFile('public/'+name,backup+'/'+name);
await writeFile('public/catalog.json',JSON.stringify(stickers));
await writeFile('public/collections.json',JSON.stringify(collections));
await writeFile('public/curation-report.json',JSON.stringify(report));
console.log(JSON.stringify({added,replacedCovers:plan.replacements.length,backup,total:stickers.length}));
