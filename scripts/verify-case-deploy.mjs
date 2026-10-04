// Read-only production checks: no purchases, placements or database mutations.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const root=process.argv[2]||'https://sticker-wall.d-a-shahov1.workers.dev';
const fetchBytes=async(path)=>{
 const r=await fetch(root+path,{signal:AbortSignal.timeout(30000)});
 assert.equal(r.status,200,path);return Buffer.from(await r.arrayBuffer());
};
const html=(await fetchBytes('/')).toString();
assert.ok(html.includes('/app.js?v=16'));
assert.ok(html.includes('/theme.css?v=4'));
const audit=JSON.parse(await readFile('docs/case-art-v3-audit.json'));
for(const name of ['app.js','case-art.js','case-art-manifest.js','case-heroes.js','theme.css']){
 assert.deepEqual(await fetchBytes('/'+name),await readFile('public/'+name),name);
}
await Promise.all(audit.assets.map(async a=>{
 const bytes=await fetchBytes('/assets/cases/v3/'+a.caseId+'.webp');
 assert.equal(createHash('sha256').update(bytes).digest('hex'),a.sha256,a.caseId);
}));
const api=JSON.parse((await fetchBytes('/api/catalog')).toString());
const local=JSON.parse(await readFile('public/collections.json'));
assert.equal(api.collections.length,27);
for(const c of local){
 const deployed=api.collections.find(x=>x.id===c.id);
 assert.ok(deployed,c.id);assert.equal(deployed.cost,c.cost);
 assert.equal(deployed.count,c.count);assert.ok(deployed.hero,c.id);
}
console.log('PASS: production HTML, JS/CSS, all 27 artwork hashes, API collections, heroes, prices and contents');
