import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {caseArtwork} from '../public/case-art.js';

test('case carousel cycles through every case with matching price, action and previews',async()=>{
 const app=await readFile('public/app.js','utf8');
 const html=await readFile('public/index.html','utf8');
 const renderer=app.slice(app.indexOf('let featuredCaseIndex=0;'),app.indexOf("$('#featuredCase').addEventListener"));
 const collections=JSON.parse(await readFile('public/collections.json','utf8'));
 const controls=[{disabled:false},{disabled:false}];
 const slide={dataset:{},setAttribute(name,value){this[name]=value;}};
 const position={};
 const root={querySelectorAll:()=>controls};
 const nodes={'#featuredCase':root,'#featuredCaseSlide':slide,'#featuredCasePosition':position};
 const context={$:id=>nodes[id],collections,caseArtwork,shieldTimes:()=>"",num:String,stickersCount:String,matchMedia:()=>({matches:true}),esc:s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),RARITIES:Object.fromEntries(['common','rare','epic','legendary','mythic'].map(r=>[r,{label:r,color:'#fff'}]))};
 runInNewContext(renderer+';renderSidebar();',context);
 for(let i=0;i<collections.length;i++){
  const c=collections[i];
  assert.equal(slide.dataset.caseId,c.id);
  assert.equal(position.textContent,`${i+1} / ${collections.length}`);
  assert.ok(slide.innerHTML.includes(`data-case="${c.id}"`));
  assert.ok(slide.innerHTML.includes(` ${c.cost}</span>`));
  assert.ok(slide.innerHTML.includes(context.esc(c.name)));
  for(const s of c.preview)assert.ok(slide.innerHTML.includes(context.esc(s.url)));
  runInNewContext('shiftFeaturedCase(1);',context);
 }
 assert.equal(slide.dataset.caseId,collections[0].id);
 runInNewContext('shiftFeaturedCase(-1);',context);
 assert.equal(slide.dataset.caseId,collections.at(-1).id);
 assert.equal(root.innerHTML,undefined,'Navigation buttons must stay mounted to preserve keyboard focus');
 assert.ok(controls.every(c=>!c.disabled));
 context.collections=[collections[0]];
 runInNewContext('renderSidebar();',context);
 assert.ok(controls.every(c=>c.disabled));
 context.collections=[];
 runInNewContext('renderSidebar();',context);
 assert.match(slide.innerHTML,/Кейсы пока недоступны/);
 assert.match(html,/aria-label="Предыдущий кейс"/);
 assert.match(html,/aria-label="Следующий кейс"/);
 assert.ok(!html.includes('<h2>Открыть кейс</h2>'));
});

test('carousel inherits the original case and preview sizes without shrinking its content',async()=>{
 const css=await readFile('public/theme.css','utf8');
 const app=await readFile('public/app.js','utf8');
 const carousel=css.slice(css.indexOf('/* Self-contained case picker.'),css.indexOf('@media (min-width: 1081px)'));
 assert.ok(!carousel.includes('scale('));
 assert.ok(!/\.case-carousel-slide\s+\.(case-render|case-feature|case-copy|odds-art|subheading)/.test(carousel));
 assert.ok(!/\.case-carousel\s*\{[^}]*padding/.test(carousel),'Arrows must not steal width from the original content');
 assert.ok(!app.includes('case-carousel-art'));
});

test('carousel animates in the selected direction, cancels rapid transitions and respects reduced motion',async()=>{
 const app=await readFile('public/app.js','utf8');
 const renderer=app.slice(app.indexOf('let featuredCaseIndex=0;'),app.indexOf("$('#featuredCase').addEventListener"));
 const collections=JSON.parse(await readFile('public/collections.json','utf8')).slice(0,3);
 const animations=[],outgoing=[];
 const animate=(frames,options)=>{const animation={frames,options,cancelled:false,finished:new Promise(()=>{}),cancel(){this.cancelled=true;}};animations.push(animation);return animation;};
 const slide={dataset:{},setAttribute(){},animate,parentElement:{append(){}},cloneNode(){const clone={removed:false,removeAttribute(){},setAttribute(){},classList:{add(){}},animate,remove(){this.removed=true;}};outgoing.push(clone);return clone;}};
 const nodes={'#featuredCase':{querySelectorAll:()=>[]},'#featuredCaseSlide':slide,'#featuredCasePosition':{}};
 let reduced=false;
 const context={$:id=>nodes[id],collections,caseArtwork,shieldTimes:()=>"",num:String,stickersCount:String,esc:String,matchMedia:()=>({matches:reduced}),RARITIES:Object.fromEntries(['common','rare','epic','legendary','mythic'].map(r=>[r,{label:r,color:'#fff'}]))};
 runInNewContext(renderer+';renderSidebar();shiftFeaturedCase(1);',context);
 assert.equal(animations.length,2);
 assert.equal(animations[0].frames[1].transform,'translateX(-100%)');
 assert.equal(animations[1].frames[0].transform,'translateX(100%)');
 assert.equal(animations[1].options.duration,600);
 assert.equal(outgoing[0].inert,true);
 runInNewContext('shiftFeaturedCase(-1);',context);
 assert.ok(animations.slice(0,2).every(a=>a.cancelled));
 assert.ok(outgoing[0].removed);
 assert.equal(animations[3].frames[0].transform,'translateX(-100%)');
 reduced=true;
 runInNewContext('shiftFeaturedCase(1);',context);
 assert.equal(animations.length,4,'Reduced motion skips both animations');
 assert.ok(outgoing[1].removed);
 assert.equal(slide.dataset.caseId,collections[1].id);
});
