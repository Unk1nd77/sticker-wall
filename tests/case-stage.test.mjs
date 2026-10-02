import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('opening keeps the full chest visible instead of collapsing its stage',async()=>{
 const css=await readFile('public/game.css','utf8');
 const stage=css.match(/\.case-stage\{height:(\d+)px;/);
 const chest=css.match(/\.case-stage \.case-render\{width:\d+px;height:(\d+)px;/);
 assert.ok(Number(stage[1])>=Number(chest[1])+10,'Leave room for the chest animation');
 const spinning=css.match(/\.case-dialog\.spinning \.case-stage\{([^}]+)\}/)[1];
 assert.ok(!/height|transform/.test(spinning),'Spinning must not shrink or move the chest stage');
 assert.match(spinning,/opacity:1/);
 const mobile=css.slice(css.indexOf('@media(max-width:600px)'));
 assert.match(mobile,/\.case-stage\{height:180px\}/);
 assert.match(css,/\.case-dialog\.won \.case-stage\{height:0;opacity:0\}/,'Only hide the chest once the result is shown');
});
