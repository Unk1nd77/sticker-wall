import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

test('home keeps profile in the header and a full-width picker after the canvas row',async()=>{
 const html=await readFile('public/index.html','utf8');
 const app=await readFile('public/app.js','utf8');
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(ids.length,new Set(ids).size);
 for(const [,id] of app.matchAll(/\$\('#([A-Za-z][\w-]*)'\)/g))assert.ok(ids.includes(id),`Missing DOM target ${id}`);
 for(const id of ['heroCatalogCount','profileCollections','catalogCounter','participantCount','wallCount','inventoryCount','profilePlaced'])assert.ok(!ids.includes(id));
 assert.ok(!html.includes('Этот браузер'));
 assert.match(html,/<span class="hero-title">Интернет клеит одну общую стену<\/span>/);
 assert.ok(!html.includes('hero-status'));
 assert.match(html,/<button class="mini-profile"[\s\S]*?<strong>Гость<\/strong>/);
 const wall=html.indexOf('<div class="play-layout">'),picker=html.indexOf('class="panel favorites-panel"'),sidebar=html.indexOf('<aside class="sidebar">');
 assert.ok(wall<sidebar&&sidebar<picker);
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

test('semantic action and text colors have readable contrast on neutral surfaces',async()=>{
 const css=await readFile('public/theme.css','utf8');
 const token=name=>css.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))[1];
 const luminance=hex=>{const channels=hex.slice(1).match(/../g).map(s=>parseInt(s,16)/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4);return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;};
 const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
 assert.ok(contrast('#ffffff',token('accent'))>=4.5);
 assert.ok(contrast(token('text'),token('surface'))>=4.5);
 assert.ok(contrast(token('muted'),token('surface'))>=4.5);
 assert.ok(contrast(token('accent-text'),token('surface'))>=4.5);
 assert.match(css,/\.primary \{ background: var\(--accent\); box-shadow: none; \}/);
});
