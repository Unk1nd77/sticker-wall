import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
test('tiny padded meme fills the sticker and uses a verified higher-resolution source',async()=>{
 const catalog=JSON.parse(await readFile('public/catalog.json'));
 const kekw=catalog.find(s=>s.id==='7tv:01HCZ4G7X00002P0ZDTYVGYHBY');
 assert.ok(kekw.url.startsWith('/assets/readable/'));
 assert.ok(kekw.width>=80&&kekw.height>=80);
 assert.equal(kekw.readableSourceId,'7tv:01HY3DRMH8000553FZQ1WCDVHA');
 assert.ok((await readFile('public'+kekw.url)).length>1000);
 assert.ok(catalog.filter(s=>s.artSourceUrl).length>1000);
 const byId=new Map(catalog.map(s=>[s.id,s]));
 for(const alias of catalog.filter(s=>s.caseExcluded==='duplicate')){
  assert.ok(alias.visualIdentity);
  assert.notEqual(alias.id,alias.visualIdentity);
  assert.ok(byId.has(alias.visualIdentity));
  assert.ok(!byId.get(alias.visualIdentity).caseExcluded);
 }
});
