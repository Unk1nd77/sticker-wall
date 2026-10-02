import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalInventory,stickerImageRect} from '../public/rules.js';

test('confirmed visual aliases combine copies without losing inventory or unknown IDs',()=>{
 const byId=new Map([['canonical',{id:'canonical'}],['alias',{visualIdentity:'canonical'}],['similar-name',{id:'similar-name'}]]);
 const input={canonical:2,alias:5,'similar-name':3,retired:4};
 assert.deepEqual(canonicalInventory(input,byId),{canonical:7,'similar-name':3,retired:4});
 assert.deepEqual(input,{canonical:2,alias:5,'similar-name':3,retired:4});
 assert.deepEqual(canonicalInventory(canonicalInventory(input,byId),byId),canonicalInventory(input,byId));
});
test('animated content bounds enlarge visible artwork but preserve the collision footprint',()=>{
 const sticker={renderBounds:{x:51,y:63,width:28,height:28,sourceWidth:128,sourceHeight:128}};
 assert.deepEqual(stickerImageRect(sticker,128,128,220),[51,63,28,28,-110,-110,220,220]);
 assert.deepEqual(stickerImageRect({},320,128,220),[0,0,320,128,-110,-44,220,88]);
 assert.deepEqual(stickerImageRect({renderBounds:{...sticker.renderBounds,x:999}},128,128,220),[0,0,128,128,-110,-110,220,220]);
});
