import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {caseArtwork,caseArtUrl} from '../public/case-art.js';
// The slide fetches its neighbours' pictures ahead through Image: a stand-in that remembers what was asked for.
const fetched=[];
class Image{set src(url){this.url=url;fetched.push(url);}get src(){return this.url;}}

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
 const context={$:id=>nodes[id],collections,caseArtwork,caseArtUrl,Image,Map,shieldTimes:()=>"",num:String,stickersCount:String,matchMedia:()=>({matches:true}),esc:s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),RARITIES:Object.fromEntries(['common','rare','epic','legendary','mythic'].map(r=>[r,{label:r,color:'#fff'}]))};
 runInNewContext(renderer+';renderSidebar();',context);
 for(let i=0;i<collections.length;i++){
  const c=collections[i];
  assert.equal(slide.dataset.caseId,c.id);
  assert.equal(position.textContent,`${i+1} / ${collections.length}`);
  assert.ok(slide.innerHTML.includes(`data-case="${c.id}"`));
  assert.ok(slide.innerHTML.includes(` ${c.cost}</span>`));
  assert.ok(slide.innerHTML.includes(context.esc(c.name)));
  for(const s of c.preview)assert.ok(slide.innerHTML.includes(context.esc(s.url)));
  // The five possible stickers are seen in the stacked layout of a narrow screen alone; lazy, they are fetched only there.
  assert.equal(slide.innerHTML.match(/<div class="odds-art"><img loading="lazy" src="/g).length,c.preview.length);
  // The picture opens the case as the button does, and the slide says nothing of the guarantee: the case dialog does.
  assert.ok(slide.innerHTML.includes(`<div data-case="${c.id}" class="case-render" aria-hidden="true">`));
  assert.ok(!/guarantee|Гарантия/.test(slide.innerHTML));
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
 const context={$:id=>nodes[id],collections,caseArtwork,caseArtUrl,Image,Map,shieldTimes:()=>"",num:String,stickersCount:String,esc:String,matchMedia:()=>({matches:reduced}),RARITIES:Object.fromEntries(['common','rare','epic','legendary','mythic'].map(r=>[r,{label:r,color:'#fff'}]))};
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

test('the home page fetches only the pictures it is about to show: the slide\'s own and its two neighbours\'',async()=>{
 const app=await readFile('public/app.js','utf8'),xp=await readFile('public/xp.js','utf8');
 const renderer=app.slice(app.indexOf('let featuredCaseIndex=0;'),app.indexOf("$('#featuredCase').addEventListener"));
 const collections=JSON.parse(await readFile('public/collections.json','utf8'));
 const slide={dataset:{},setAttribute(){}};
 const nodes={'#featuredCase':{querySelectorAll:()=>[]},'#featuredCaseSlide':slide,'#featuredCasePosition':{}};
 const context={$:id=>nodes[id],collections,caseArtwork,caseArtUrl,Image,Map,shieldTimes:()=>"",num:String,stickersCount:String,esc:String,matchMedia:()=>({matches:true}),RARITIES:Object.fromEntries(['common','rare','epic','legendary','mythic'].map(r=>[r,{label:r,color:'#fff'}]))};
 const url=i=>caseArtUrl(collections[(i+collections.length)%collections.length]);
 const inSlide=()=>[...slide.innerHTML.matchAll(/src="(\/assets\/cases\/[^"]+)"/g)].map(m=>m[1]);
 fetched.length=0;
 runInNewContext(renderer+';renderSidebar();',context);
 // On the first slide: its own picture in the slide, the next and the previous fetched ahead. Three of 27.
 assert.deepEqual(inSlide(),[url(0)]);
 assert.deepEqual(fetched,[url(1),url(-1)]);
 assert.ok(!/loading="lazy"/.test(slide.innerHTML.match(/<img class="case-illustration"[^>]*>/)[0]),'The picture on screen is not lazy');
 // One step on: only the picture of the slide after next is new (the one left behind is in the browser already).
 runInNewContext('shiftFeaturedCase(1);',context);
 assert.deepEqual(inSlide(),[url(1)]);
 assert.deepEqual(fetched,[url(1),url(-1),url(2),url(0)]);
 // All the way round: every picture was asked for ahead exactly once.
 for(let i=2;i<=collections.length;i++)runInNewContext('shiftFeaturedCase(1);',context);
 assert.equal(fetched.length,collections.length);assert.equal(new Set(fetched).size,collections.length);
 runInNewContext('shiftFeaturedCase(-1);shiftFeaturedCase(1);',context);
 assert.equal(fetched.length,collections.length,'A picture that arrived is kept, not fetched again');

 // The page of all cases draws nothing until it is opened, and its pictures are lazy; so are the xp list's.
 assert.match(app,/function renderCases\(\)\{if\(activeTab!=='cases'\)return;/);
 assert.match(app,/function showTab\(name,fill=true\)\{activeTab=name;[^\n]*if\(name==='cases'\)renderCases\(\);/);
 assert.ok(app.includes('class="case-art">${caseArtwork(c,true)}'));
 assert.ok(xp.includes('title="${esc(c.name)}">${caseArtwork(c,true)}<span>'));
 assert.ok(xp.includes('<div class="case-pic">${caseArtwork(c)}</div>'),'The xp wizard shows one case at a time: its picture is fetched at once');
 const one=collections[0];
 assert.match(caseArtwork(one,true),/ decoding="async" loading="lazy" /);
 assert.ok(!caseArtwork(one).includes('loading='));
 assert.equal(caseArtwork(one,true).replace(' loading="lazy"',''),caseArtwork(one),'Lazy changes nothing else in the picture');
 // Both clients ask for the module by the same address, so it is fetched once.
 for(const src of [app,xp])assert.match(src,/from '\.\/case-art\.js\?v=4';/);
});

test('autoplay does not bring in a blank slide: it moves on when the next picture has arrived',async()=>{
 const app=await readFile('public/app.js','utf8');
 const renderer=app.slice(app.indexOf('let featuredCaseIndex=0;'),app.indexOf("$('#featuredCase').addEventListener"));
 const collections=JSON.parse(await readFile('public/collections.json','utf8')).slice(0,4);
 // A picture that arrives when the test says so.
 const made=[];
 class Picture{constructor(){this.complete=false;this.naturalWidth=0;made.push(this);}set src(url){this.url=url;}arrive(){this.complete=true;this.naturalWidth=1024;this.onload?.();}fail(){this.complete=true;this.onerror?.();}}
 const slide={dataset:{},setAttribute(){}};
 const nodes={'#featuredCase':{querySelectorAll:()=>[]},'#featuredCaseSlide':slide,'#featuredCasePosition':{}};
 const context={$:id=>nodes[id],collections,caseArtwork,caseArtUrl,Image:Picture,Map,shieldTimes:()=>"",num:String,stickersCount:String,esc:String,matchMedia:()=>({matches:true}),RARITIES:Object.fromEntries(['common','rare','epic','legendary','mythic'].map(r=>[r,{label:r,color:'#fff'}]))};
 runInNewContext(renderer+';renderSidebar();',context);
 const at=()=>slide.dataset.caseId,next=()=>made.filter(p=>p.url===caseArtUrl(collections[1])).at(-1);
 // Still on its way when the turn comes: the slide stays for another turn.
 runInNewContext('autoAdvance();',context);
 assert.equal(at(),collections[0].id);
 // Arrived: the next turn moves on, and from there every turn does while pictures keep arriving.
 next().arrive();
 runInNewContext('autoAdvance();',context);
 assert.equal(at(),collections[1].id);
 for(const p of made)if(!p.complete)p.arrive();
 runInNewContext('autoAdvance();',context);
 assert.equal(at(),collections[2].id);
 // A picture that failed is asked for again on the next turn; if it never comes, the carousel waits three turns and moves on.
 const lost=made.filter(p=>p.url===caseArtUrl(collections[3])).at(-1);
 lost.fail();
 const before=made.length;
 for(let turn=1;turn<=3;turn++){runInNewContext('autoAdvance();',context);assert.equal(at(),collections[2].id,'turn '+turn);made.at(-1).fail();}
 assert.equal(made.length,before+3,'Asked for again each turn');
 runInNewContext('autoAdvance();',context);
 assert.equal(at(),collections[3].id,'Not stuck for good on a picture that cannot be had');
 // The arrows are the player's: they move at once, whatever has arrived.
 runInNewContext('shiftFeaturedCase(1);',context);
 assert.equal(at(),collections[0].id);
 assert.match(app,/advance:autoAdvance,/);
});
