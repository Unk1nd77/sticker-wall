import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {caseArtwork} from '../public/case-art.js';
import {CASE_ARTWORKS} from '../public/case-art-manifest.js';
import {CASE_HEROES} from '../public/case-heroes.js';

// Исходники картинок (artwork-sources/, 82 МБ) не хранятся в git: на CI их нет, сверка с ними — только на Mac.
const SOURCES=existsSync('artwork-sources');
const NO_SOURCES=!SOURCES&&'нет artwork-sources (не в git)';

test('all 27 cases map to their own approved hero and available artwork',async()=>{
 const collections=JSON.parse(await readFile('public/collections.json','utf8'));
 assert.equal(collections.length,27);
 assert.equal(Object.keys(CASE_ARTWORKS).length,27);
 const ready=collections.filter(c=>CASE_ARTWORKS[c.id].status==='ready');
 assert.equal(new Set(ready.map(c=>CASE_ARTWORKS[c.id].url)).size,ready.length);
 for(const c of collections){
  const a=CASE_ARTWORKS[c.id],markup=caseArtwork(c);
  assert.equal(a.heroId,CASE_HEROES[c.id].id);
  assert.ok(markup.includes(`data-case-art="${c.id}"`));
  assert.ok(markup.includes(`src="${a.url}"`));
  assert.match(markup,/width="1024" height="1024"/);
  assert.ok(!markup.includes('<svg'));
  const bytes=await readFile('public'+a.url);
  assert.equal(bytes.subarray(0,4).toString(),'RIFF');
  assert.equal(bytes.subarray(8,12).toString(),'WEBP');
  assert.ok(bytes.length<600_000,'Web delivery should not use multi-megabyte PNGs');
  if(a.status==='ready'){if(SOURCES)assert.ok((await stat(`artwork-sources/cases-v3/${c.id}.png`)).size>bytes.length);}
  else assert.equal(a.url,`/assets/cases/${c.family}-premium-v2.webp`,'Pending images retain previous art, not another meme');
 }
 const app=await readFile('public/app.js','utf8');
 // The grid of all 27 is the one place where the pictures are lazy: the home page must not fetch them.
 assert.ok(app.includes('class="case-art">${caseArtwork(c,true)}'));
 assert.ok(app.includes('class="case-render" aria-hidden="true">${caseArtwork(c)}'));
 assert.ok(app.includes("$('#caseStage .case-render').innerHTML=caseArtwork(c)"));
});

test('uniform delivery framing keeps source pixels, pose and proportions',async()=>{
 const audit=JSON.parse(await readFile('docs/case-art-v3-audit.json','utf8'));
 assert.equal(audit.background,'#000000');
 for(const a of audit.assets){
  const b=a.bounds;
  const occupied=Math.max((b.maxX-b.minX+1)/a.width,(b.maxY-b.minY+1)/a.height)*a.frame.size/100;
  assert.ok(Math.abs(occupied-.9)<.00001,a.caseId);
 }
 const script=await readFile('scripts/prepare-case-art-v3.mjs','utf8');
 assert.ok(!/\.rotate\(|\.resize\(|\.extract\(/.test(script));
 const css=await readFile('public/theme.css','utf8');
 assert.match(css,/\.case-card \.case-art \{[^}]*aspect-ratio: 1/);
 assert.match(css,/\.case-image-frame img\.case-illustration \{[^}]*object-fit: contain/);
 assert.ok(caseArtwork({id:'<bad>'}).includes('data-case-art="&lt;bad&gt;"'));
});

test('art refresh does not change catalog, case prices, contents or odds',async()=>{
 const baseline=JSON.parse(await readFile('docs/case-art-v3-data-baseline.json','utf8'));
 for(const [name,hash] of Object.entries(baseline)){
  assert.equal(createHash('sha256').update(await readFile('public/'+name)).digest('hex'),hash,name);
 }
});

test('Amogus and all Pepe use individually themed non-pet interiors',async()=>{
 for(const id of ['classic-10','pepe-1','pepe-2','pepe-3','pepe-4','pepe-5','pepe-6']){
  const r=JSON.parse(await readFile(`docs/case-art-v3-results/${id}.json`,'utf8'));
  assert.equal(r.kind,'thematic-interior');
  assert.ok(r.prompt.includes('Interior theme:'));
  assert.ok(r.prompt.includes('Replace the shaggy terry towel'));
  assert.ok(r.prompt.includes('Remove every pet food bowl'));
  assert.ok(r.prompt.includes('Keep the main meme artwork'));
 }
});

test('remaining meme silhouettes preserve source files without monitors',{skip:NO_SOURCES},async()=>{
 for(const id of ['classic-8','classic-9']){
  const r=JSON.parse(await readFile(`docs/case-art-v3-results/${id}.json`,'utf8'));
  const p=JSON.parse(await readFile(r.compositionProvenance,'utf8'));
  assert.equal(r.kind,'composited');
  const original=id==='classic-9'?'artwork-sources/pikachu-case-v4/classic-9-original.png':`artwork-sources/case-composites-v2/${id}-original.png`;
  assert.equal(createHash('sha256').update(await readFile(original)).digest('hex'),p.originalSha256);
  assert.equal(r.compositionConfig,id==='classic-9'?'scripts/compose-pikachu-case-v4.mjs':'docs/case-composites-v2-config.json');
  assert.ok(p.maskPath.startsWith('M '));
  assert.ok(p.placement.width>0&&p.placement.height>0);
  assert.match(p.method,/no screen or rectangular photo/);
  assert.equal(p.screenQuad,undefined);
  if(id==='classic-8')assert.equal(p.checkerboardRemoved,true);
 }
});

test('the other 25 accepted case images remain byte-identical',async()=>{
 const frozen=JSON.parse(await readFile('docs/case-composites-v2-unchanged25.json','utf8'));
 assert.equal(Object.keys(frozen).length,25);
 for(const [id,hash] of Object.entries(frozen)){
  const actual=createHash('sha256').update(await readFile(`public/assets/cases/v3/${id}.webp`)).digest('hex');
  assert.equal(actual,hash,id);
 }
});

test('Pikachu finishing changes none of the other 26 case images',{skip:NO_SOURCES},async()=>{
 const frozen=JSON.parse(await readFile('docs/pikachu-case-v4-unchanged26.json','utf8'));
 assert.equal(Object.keys(frozen).length,26);
 for(const [id,hash] of Object.entries(frozen)){
  assert.equal(createHash('sha256').update(await readFile(`public/assets/cases/v3/${id}.webp`)).digest('hex'),hash,id);
 }
 const p=JSON.parse(await readFile('artwork-sources/pikachu-case-v4/classic-9-composition.json','utf8'));
 assert.match(p.method,/dimensional resin relief/);
});

test('first gallery case has a separate orientation correction; rejected Harold edit is not selected',async()=>{
 const cat=JSON.parse(await readFile('docs/case-art-v3-results/cats-1.json','utf8'));
 assert.equal(cat.kind,'orientation-match');
 assert.ok(cat.previousPath);
 const harold=JSON.parse(await readFile('docs/case-art-v3-results/classic-6.json','utf8'));
 assert.equal(harold.kind,'normalize');
});
