import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createCarouselAutoplay,CASE_CAROUSEL_INTERVAL} from '../public/carousel-autoplay.js';

test('autoplay advances in order, resets one timer and pauses/resumes without a catch-up burst',()=>{
 let blocked=false,advanced=0,nextId=0;
 const timers=new Map(),states=[];
 const autoplay=createCarouselAutoplay({blocked:()=>blocked,advance:()=>advanced++,onPlaying:p=>states.push(p),setTimer:(fn,ms)=>{assert.equal(ms,5000);const id=++nextId;timers.set(id,fn);return id;},clearTimer:id=>timers.delete(id)});
 assert.equal(CASE_CAROUSEL_INTERVAL,5000);
 const tick=()=>{const [id,fn]=[...timers][0];timers.delete(id);fn();};
 autoplay.refresh();
 autoplay.refresh();
 assert.equal(timers.size,1,'Repeated events must not stack autoplay timers');
 tick();tick();
 assert.equal(advanced,2);
 blocked=true;
 autoplay.refresh();
 assert.equal(timers.size,0);
 assert.equal(states.at(-1),false);
 blocked=false;
 autoplay.refresh();
 assert.equal(timers.size,1);
 assert.equal(advanced,2,'Resuming does not immediately skip the current case');
 blocked=true;
 tick();
 assert.equal(advanced,2,'A newly opened dialog also blocks an already scheduled tick');
 blocked=false;
 autoplay.refresh();
 autoplay.stop();
 assert.equal(timers.size,0);
});

test('UI pauses autoplay for interaction, dialogs, hidden tabs and offscreen cases',async()=>{
 const app=await readFile('public/app.js','utf8');
 for(const guard of ['featuredUserPaused','featuredHovered','!featuredCaseVisible',"activeTab!=='wall'",'document.hidden',"document.querySelector('dialog[open]')",'focus-visible'])assert.ok(app.includes(guard));
 // Autoplay still moves one case forward; since the pictures are fetched one slide ahead it first makes sure the next has arrived.
 assert.match(app,/advance:autoAdvance,/);assert.match(app,/function autoAdvance\(\)\{[^\n]*shiftFeaturedCase\(1\);\}/);
 assert.match(app,/pointerleave/);
 assert.match(app,/carouselDialogObserver/);
 assert.match(app,/prefers-reduced-motion/);
});
