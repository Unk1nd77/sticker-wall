import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('transparent CDN previews use recovered local WebP in catalog, cases and covers',async()=>{
 const stickers=JSON.parse(await readFile('public/catalog.json'));
 const collections=JSON.parse(await readFile('public/collections.json'));
 const report=JSON.parse(await readFile('public/curation-report.json'));
 assert.ok(report.imageAudit);
 assert.equal(report.imageAudit.checked,stickers.length-(report.iconicExpansion?.added||0)+report.imageAudit.excluded+(report.classicsPolicy?.retired||0)+(report.manualClassicsReview?.retired||0));
 const archived=JSON.parse(await readFile('public/retired-catalog.json'));
 const restored=[...stickers,...archived].filter(s=>s.imageSourceUrl);
 assert.ok(restored.length>=report.imageAudit.recovered);
 const example=stickers.find(s=>s.sourceId==='01F6MYGA9R000F76KNAAV8Z5SG');
 assert.ok(/^\/assets\/(recovered|normalized)\//.test(example.url));
 for(const s of restored){
  assert.ok(/^\/assets\/(recovered|normalized|readable)\//.test(s.url));
  const bytes=await readFile('public'+s.url);
  assert.equal(bytes.toString('ascii',0,4),'RIFF');assert.equal(bytes.toString('ascii',8,12),'WEBP');assert.ok(bytes.length>44);
 }
 const byId=new Map(stickers.map(s=>[s.id,s]));
 for(const c of collections){for(const s of c.preview)assert.equal(s.url,byId.get(s.id).url);assert.ok(stickers.some(s=>s.collectionId===c.id&&s.url===c.cover));}
});
