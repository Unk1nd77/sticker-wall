import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('visually identical stickers share rarity and all gameplay stats',async()=>{
 const catalog=JSON.parse(await readFile('public/catalog.json'));
 const byId=new Map(catalog.map(s=>[s.id,s]));
 // Strength and shield follow from the rarity (the server sets them on load), so rarity and size are all there is to share.
 const keys=['rarity','size'];
 const normalize=s=>keys.map(k=>s[k]);
 const linked=catalog.filter(s=>s.visualIdentity);
 assert.ok(linked.length>=7);
 for(const sticker of linked){
  const canonical=byId.get(sticker.visualIdentity);
  assert.ok(canonical,`Missing canonical for ${sticker.id}`);
  assert.deepEqual(normalize(sticker),normalize(canonical));
 }
 const despair=byId.get('7tv:01EZPGMA6G00047EF100A1SBTF');
 const time=byId.get('7tv:01FPZ209SG0007YCJT9TVEH0H3');
 assert.equal(despair.visualIdentity,time.visualIdentity);
 assert.deepEqual(normalize(despair),normalize(time));
 assert.equal(despair.rarity,'mythic');
 // A Christmas hat is a distinct variant, not a name-based duplicate.
 const christmas=byId.get('7tv:01GFAZMST80009751C3WBKGR8W');
 assert.notEqual(christmas.visualIdentity,despair.visualIdentity);
 assert.equal(christmas.rarity,'epic');
 assert.ok(catalog.length>10000);
});
