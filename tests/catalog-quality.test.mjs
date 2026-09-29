import test from 'node:test';
import assert from 'node:assert/strict';
import {eligibleCatalog} from '../worker/index.js';

test('case pool rejects duplicate names, wrong-family Doge entries and broken assets',()=>{
 const source=[
  {id:'a',name:'DogeDance',family:'doge'},
  {id:'b',name:'doge dance',family:'doge'},
  {id:'c',name:'ssibalCoom',family:'doge'},
  {id:'d',name:'Cheems',family:'doge'},
  {id:'7tv:01GRXKG2QG0009VK0EKNR8M77V',name:'peepoEvilPlot',family:'pepe'},
  {id:'e',name:'OMEGA12345678901234567890',family:'classic'}
 ];
 assert.deepEqual(eligibleCatalog(source).map(s=>s.id),['a','d']);
 assert.equal(source.length,6,'moderation never deletes existing catalog records');
});
