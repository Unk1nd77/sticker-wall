import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

test('home keeps profile beside stats and the owned picker under the wall',async()=>{
 const html=await readFile('public/index.html','utf8');
 const app=await readFile('public/app.js','utf8');
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(ids.length,new Set(ids).size);
 for(const [,id] of app.matchAll(/\$\('#([A-Za-z][\w-]*)'\)/g))assert.ok(ids.includes(id),`Missing DOM target ${id}`);
 for(const id of ['heroCatalogCount','profileCollections','catalogCounter'])assert.ok(!ids.includes(id));
 assert.ok(!html.includes('Этот браузер'));
 assert.match(html,/<span class="hero-title">Интернет клеит одну общую стену<\/span>/);
 assert.match(html,/<div class="hero-status"><button class="profile-summary"[\s\S]*?id="inventoryCount"[\s\S]*?class="global-stats"/);
 const wall=html.indexOf('<div class="wall-column">'),picker=html.indexOf('class="panel favorites-panel"'),sidebar=html.indexOf('<aside class="sidebar">');
 assert.ok(wall<picker&&picker<sidebar);
 const render=app.slice(app.indexOf('function renderFavorites()'),app.indexOf("$('#featuredStickers').addEventListener"));
 assert.match(render,/const list=own;/);
 assert.ok(!render.includes('.slice(0,3)'));
 assert.match(render,/strip\.scrollLeft=scrollLeft;/);
});

test('quick picker shows only owned stickers and preserves scroll after a selection',async()=>{
 const app=await readFile('public/app.js','utf8');
 const render=app.slice(app.indexOf('function renderFavorites()'),app.indexOf("$('#featuredStickers').addEventListener"));
 const strip={scrollLeft:450,_html:'',set innerHTML(value){this._html=value;this.scrollLeft=0;},get innerHTML(){return this._html;}};
 const a={id:'owned',name:'Owned',rarity:'rare',hp:200,shieldHours:6,url:'/owned.webp'};
 const b={...a,id:'unowned',name:'Unowned',url:'/unowned.webp'};
 const context={$:()=>strip,stickers:new Map([[a.id,a],[b.id,b]]),inventory:{owned:2,unowned:0},armed:'owned',
  RARITIES:{rare:{color:'#39f',label:'Rare'}},esc:String,num:String,hours:String};
 runInNewContext(render+';renderFavorites();',context);
 assert.match(strip.innerHTML,/data-arm="owned"/);
 assert.ok(!strip.innerHTML.includes('unowned'));
 assert.equal(strip.scrollLeft,450);
 context.inventory={};
 runInNewContext(render+';renderFavorites();',context);
 assert.match(strip.innerHTML,/data-tab="cases"/);
 assert.ok(!strip.innerHTML.includes('favorite-card'));
});
