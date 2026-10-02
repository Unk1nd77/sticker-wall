import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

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
 const context={$:id=>nodes[id],collections,num:String,esc:s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),RARITIES:Object.fromEntries(['common','rare','epic','legendary','mythic'].map(r=>[r,{label:r,color:'#fff'}]))};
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
