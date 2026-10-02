import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {caseArtwork} from '../public/case-art.js';

test('every case has themed artwork, its own emblem and non-colliding SVG definitions',async()=>{
 const collections=JSON.parse(await readFile('public/collections.json','utf8'));
 const artworks=collections.map(caseArtwork);
 const ids=artworks.flatMap(svg=>[...svg.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
 assert.equal(ids.length,new Set(ids).size);
 assert.equal(new Set(artworks).size,collections.length);
 assert.equal(new Set(artworks.map(svg=>svg.match(/<stop stop-color="([^"]+)"/)[1])).size,collections.length,'All case volumes have distinct shell colors');
 const labels={pepe:'PEPE',cats:'CATS',doge:'DOGE',wojak:'WOJAK',troll:'TROLL',classic:'CLASSICS'};
 for(let i=0;i<collections.length;i++){
  assert.ok(artworks[i].includes(`data-case-art="${collections[i].id}"`));
  assert.ok(artworks[i].includes(`href="${collections[i].cover}"`));
  assert.match(artworks[i],/viewBox="0 0 225 163"/);
  assert.ok(artworks[i].includes(`>${labels[collections[i].family]}</text>`));
  assert.ok(!artworks[i].includes('sticker-wall-reference.png'));
 }
 const app=await readFile('public/app.js','utf8');
 assert.match(app,/class="case-art">\$\{caseArtwork\(c\)\}/);
 assert.match(app,/class="case-render" aria-hidden="true">\$\{caseArtwork\(c\)\}/);
 assert.match(app,/\$\('#caseStage \.case-render'\)\.innerHTML=caseArtwork\(c\)/);
});
