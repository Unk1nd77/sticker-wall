import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('compact case grid has five desktop columns and progressively fewer on narrow screens',async()=>{
 const css=await readFile('public/theme.css','utf8');
 assert.match(css,/\.cases-grid \{ grid-template-columns: repeat\(5,minmax\(0,1fr\)\); gap: 14px;/);
 for(const [width,columns] of [[1199,4],[979,3],[759,2]]){
  assert.ok(css.includes(`@media (max-width: ${width}px) { .cases-grid { grid-template-columns: repeat(${columns},minmax(0,1fr)); } }`));
 }
 assert.match(css,/@media \(max-width: 479px\) \{ \.cases-grid \{ grid-template-columns: minmax\(0,1fr\);/);
 assert.match(css,/\.case-card \.primary \{[^}]*font-size: 12px/);
 assert.ok((await readFile('public/index.html','utf8')).includes('/theme.css?v=4'));
});
