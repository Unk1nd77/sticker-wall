import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {WORLD_SIZE} from '../public/rules.js';

// What a change of zoom does to the wall of the main page. The page's own functions are run on stand-ins, as in
// connection.test.mjs: canvases that only write down what was drawn on them, and timers fired by hand.
// What this cannot see is the picture itself. That no frame goes bare during a zoom was measured in a browser,
// frame by frame; here are the decisions behind it: what is kept, what is painted from the stickers already here,
// and when the server is asked.
const app=await readFile('public/app.js','utf8');
// Values made inside the page's own context are compared as plain data.
const plain=v=>JSON.parse(JSON.stringify(v));
const cut=(from,to)=>{const a=app.indexOf(from),b=app.indexOf(to,a);assert.ok(a>=0&&b>a,`${from} … ${to}`);return app.slice(a,b);};
const source=[
 'let camera={x:16000,y:16000,zoom:1},viewWidth=800,viewHeight=600,placements=[],owner="me",wallTimer,wallLoading=0;',
 cut('const screen=p=>','function localPoint('),
 cut('const TILE=','function imageArrived('),
 cut('function visibleTiles(){','function paintTileBackground('),
 'const sprites=new Map();',
 cut('function loadedPart(wx,wy){','function bakeTiles(){'),
 cut('function drawTiles(bare){','function draw(){'),
 app.slice(app.indexOf('function queueWall(){'),app.indexOf('\n',app.indexOf('function zoomTo('))),
 `this.page={zoomTo,queueWall,ensureTiles,drawTiles,keepPicture,viewLoaded,loadedPart,tiles,bakeQueue,
  get kept(){return kept},get keptCanvas(){return keptCanvas},get memo(){return memo},get bakedZoom(){return bakedZoom},get camera(){return camera},
  set camera(v){camera=v},set loaded(v){loadedRect=v},set reading(v){wallLoading=v},set placements(v){placements=v;placementsVersion++;},set dpr(v){bakedDpr=v}};`,
].join('\n');
// A wall 800 x 600 at zoom 1 around the middle shows tiles 30..32 x 30..31 of 512 wall units: that is what a read covers.
const HOME={x0:15360,y0:15360,x1:16896,y1:16384,serial:1};
function wall(){
 const drawn=[],timers=[],calls={reads:0,draws:0,kept:0};
 const surface=name=>{const c={name,width:0,height:0,getContext:()=>pen};const pen={canvas:c,fillStyle:'',imageSmoothingEnabled:true,imageSmoothingQuality:'',
  fillRect(){drawn.push({on:name,fill:pen.fillStyle});},clearRect(){drawn.push({on:name,clear:true});},drawImage(from,...at){drawn.push({on:name,from:from.name,at});}};return c;};
 const canvas=surface('wall');canvas.width=800;canvas.height=600;
 const context={WORLD_SIZE,Math,canvas,ctx:canvas.getContext(),document:{createElement:()=>surface('made'+(++context.made))},made:0,
  setTimeout:(run,ms)=>{timers.push({run,ms,live:true});return timers.length;},clearTimeout:id=>{if(timers[id-1])timers[id-1].live=false;},
  clampCamera(){},drawSoon(){},draw(){calls.draws++;},loadWall(){calls.reads++;}};
 runInNewContext(source,context);
 const page=context.page;
 // Every timer that is due: the page's own waits are 150 ms (a queued read) and 160 ms (the end of a zoom).
 const settle=()=>{for(let i=0;i<timers.length;i++){const t=timers[i];if(t.live){t.live=false;t.run();}}};
 // The tiles of the view, painted: stand-ins for what bakeTiles would leave.
 const paint=()=>{page.ensureTiles();for(const job of page.bakeQueue.splice(0))page.tiles.set(job.key,{canvas:surface('tile '+job.key),sig:job.sig,pending:false,epoch:job.epoch,part:job.part});};
 return {page,drawn,timers,calls,settle,paint,surface};
}

test('a zoom in inside the loaded wall asks the server for nothing and paints every tile from the stickers already here',()=>{
 const w=wall(),{page}=w;
 page.loaded=HOME;page.placements=[{x:16000,y:16000,size:128,layer:5},{x:16100,y:15900,size:96,layer:6}];
 w.paint();assert.equal(page.tiles.size,6);
 page.zoomTo(2);
 assert.equal(w.calls.reads,0);assert.equal(page.bakedZoom,1,'Nothing is rebuilt while the wheel is still turning');
 w.settle();
 assert.equal(page.bakedZoom,2);assert.equal(page.tiles.size,0,'Tiles of the old zoom are gone');
 assert.equal(w.calls.reads,0,'The view lies inside the last read: no new one');
 assert.ok(page.kept,'What the old tiles showed was kept first');
 assert.equal(w.calls.draws,1,'And the wall is drawn again at once, not a frame later');
 page.ensureTiles();
 // 800 x 600 at zoom 2 is 400 x 300 of wall: tiles 61..63 x 61..63 of 256 units, all inside the read.
 assert.equal(page.bakeQueue.length,9);
 assert.ok(page.bakeQueue.every(job=>job.part===null),'Each of them whole');
 assert.deepEqual(plain(page.bakeQueue.find(job=>job.key==='62:62').list.map(p=>p.layer)),[5,6]);
});

test('a zoom out asks once per pause, takes over a read that was only queued, and keeps the old picture until the answer',()=>{
 const w=wall(),{page}=w;
 page.loaded=HOME;w.paint();
 page.queueWall();page.zoomTo(.8);page.zoomTo(.6);page.zoomTo(.5);
 assert.equal(w.timers.filter(t=>t.live).length,1,'One wait is left: the end of the zoom');
 w.settle();
 assert.equal(w.calls.reads,1,'One read for the whole gesture');
 assert.equal(page.bakedZoom,.5);assert.ok(page.kept);
 // Tiles are 1024 wall units now. 15:15 is wall 15360..16384 both ways, inside the old read: whole, painted at once.
 // Of 16:15 the old read covers the left half: with the new read on its way it waits, the answer would repaint it.
 // The tiles around them touch the old read by an edge only: nothing to paint.
 page.reading=1;page.ensureTiles();
 assert.deepEqual(plain(page.bakeQueue.map(job=>[job.key,job.part])),[['15:15',null]]);
 // The read is lost (no connection): the half that is here is shown after all.
 page.reading=0;page.ensureTiles();
 assert.deepEqual(plain(page.bakeQueue.map(job=>[job.key,job.part])),[['15:15',null],['16:15',[0,0,256,512]]]);
});

test('a tile that hangs out of the loaded wall shows only its loaded piece, and is never traded for one that shows less',()=>{
 const w=wall(),{page}=w;
 // As after a zoom: the read was asked at another zoom, so its edges fall inside tiles.
 page.loaded={x0:15700,y0:15750,x1:16300,y1:16250,serial:2};
 assert.deepEqual(plain(page.loadedPart(15360,15360)),[340,390,512,512],'In tile pixels');
 assert.equal(page.loadedPart(14848,15360),null,'A tile wholly outside waits for a read');
 assert.equal(page.viewLoaded(),false);
 page.loaded={...HOME,x0:0,serial:3};
 assert.deepEqual(plain(page.loadedPart(-512,15360)),[0,0,512,512],'Beyond the edge of the world there is nothing to wait for');
 page.loaded=HOME;w.paint();
 const whole=page.tiles.get('31:30');assert.equal(whole.part,null);
 // A later, smaller read: the tile on screen would now be complete only in part. It stays as it is.
 page.loaded={x0:15900,y0:15400,x1:16200,y1:16300,serial:4};page.placements=[{x:16000,y:15500,size:64,layer:9}];
 page.ensureTiles();
 assert.equal(page.bakeQueue.length,0);assert.equal(page.tiles.get('31:30'),whole);
 // The same piece again with a new sticker on it (pasted a moment ago): that is a repaint.
 page.tiles.clear();page.loaded={x0:15900,y0:15400,x1:16200,y1:16300,serial:5};w.paint();
 assert.ok(page.tiles.get('31:30').part);
 // Also while the read that follows a paste is on its way: what the paste changed is shown at once.
 page.reading=1;page.placements=[{x:16000,y:15500,size:64,layer:9},{x:16050,y:15600,size:64,layer:10}];page.ensureTiles();
 assert.deepEqual(plain(page.bakeQueue.map(job=>job.key)),['31:30']);
});

test('zoom steps that come faster than tiles are painted never throw the kept picture away',()=>{
 const w=wall(),{page,drawn}=w;
 page.loaded=HOME;w.paint();
 page.zoomTo(.8);w.settle();
 const first=page.kept;assert.ok(first);assert.equal(page.keptCanvas.width,800);
 // The answer has not come and nothing was painted; the next step, and the next.
 for(const z of [.6,.45,.3]){page.zoomTo(z);w.settle();assert.equal(page.kept,first,'Still the same picture, of the same piece of wall');}
 drawn.length=0;page.drawTiles();
 const under=drawn.find(d=>d.from==='made1');assert.ok(under,'And it is on screen');
 // Stretched to where that piece of wall is now: it was the whole 800 x 600 at zoom .8, now zoom is .3.
 assert.deepEqual(plain(under.at.slice(2).map(Math.round)),[300,225]);
 assert.equal(drawn[0].fill,'#e8ecf1');assert.equal(drawn[1].fill,'#f4f6f9','Around it the quiet colour of a place not loaded, not the white of an empty wall');
 // Tiles painted in between are added to the picture: the next keep is drawn from the old one and from them.
 page.loaded={x0:14000,y0:14500,x1:18000,y1:17500,serial:6};w.paint();assert.ok(page.tiles.size>0);
 page.zoomTo(.25);drawn.length=0;w.settle();
 assert.notEqual(page.kept,first);
 const scratch=drawn.filter(d=>d.on==='wall');
 assert.ok(scratch[0].clear);assert.equal(scratch[1].from,'made1','The earlier picture first');assert.ok(scratch.slice(2).every(d=>d.from.startsWith('tile ')),'Then the tiles, and nothing else');
 assert.deepEqual(plain(drawn.at(-1)),{on:'made1',from:'wall',at:[0,0]});
});

test('at rest the frame is what it always was: white, then each tile once, pixel for pixel',()=>{
 const w=wall(),{page,drawn}=w;
 page.loaded=HOME;w.paint();
 page.zoomTo(2);w.settle();w.paint();
 drawn.length=0;page.drawTiles();
 assert.equal(page.kept,null,'The kept picture has done its work');assert.equal(page.keptCanvas.width,0,'and its memory is given back');
 assert.deepEqual(plain(drawn[0]),{on:'wall',fill:'#fff'});
 assert.equal(drawn.length,10);
 for(const d of drawn.slice(1)){assert.ok(d.from.startsWith('tile '));assert.equal(d.at.length,4);assert.deepEqual(plain(d.at.slice(2)),[512,512]);}
 // One tile missing (a place just dragged into view): the remembered wall and the quiet colour go under the rest.
 page.tiles.delete('62:62');drawn.length=0;page.drawTiles();
 assert.deepEqual(plain(drawn.slice(0,2).map(d=>d.fill)),['#e8ecf1','#f4f6f9']);assert.equal(drawn.filter(d=>d.from?.startsWith('tile ')).length,8);
});
