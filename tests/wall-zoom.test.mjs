import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {WORLD_SIZE,REGION_SIZE,REGION_SPAN,regionOf} from '../public/rules.js';
import {createWall,nearView,nearZoom,cellsOver,cellIds,REACH,RING,OV_WORLD,OV_SPAN} from '../public/wall-data.js';

// What a change of zoom does to the wall of the main page. The page's own functions are run on stand-ins, as in
// connection.test.mjs: canvases that only write down what was drawn on them, and timers fired by hand.
// What this cannot see is the picture itself. That no frame goes bare during a zoom was measured in a browser,
// frame by frame; here are the decisions behind it: what is kept, what is painted from the stickers already here,
// and when the server is asked.
// The wall is read in one of three ways (near: squares; far: the server's pictures; old: /api/wall). The first five
// tests hold the old read, which is what a far view uses while the overview is off, to what it did before; the rest
// hold the other two, with the page's own data module (wall-data.js) on a server that is a few lines here.
const app=await readFile('public/app.js','utf8');
// Values made inside the page's own context are compared as plain data.
const plain=v=>JSON.parse(JSON.stringify(v));
const cut=(from,to)=>{const a=app.indexOf(from),b=app.indexOf(to,a);assert.ok(a>=0&&b>a,`${from} … ${to}`);return app.slice(a,b);};
const source=[
 'let camera={x:16000,y:16000,zoom:1},viewWidth=800,viewHeight=600,placements=[],owner="me",hover=null,wallTimer,wallLoading=0,inView=new Set();let PICTURES=24;',
 cut('const screen=p=>','function localPoint('),
 cut('const TILE=','function imageArrived('),
 cut('function visibleTiles(){','function paintTileBackground('),
 'const sprites=new Map();',
 cut('const modeAt=','function bakeTiles(){'),
 cut('function drawTiles(bare){','function draw(){'),
 cut('function wallChanged(){','\n'),
 app.slice(app.indexOf('function queueWall(){'),app.indexOf('\n',app.indexOf('function zoomTo('))),
 `this.page={zoomTo,queueWall,ensureTiles,drawTiles,keepPicture,viewLoaded,loadedPart,setMode,here,farView,paintGround,memoTile,stampPicture,stampEmpties,tiles,bakeQueue,
  get kept(){return kept},get keptCanvas(){return keptCanvas},get memo(){return memo},get bakedZoom(){return bakedZoom},get camera(){return camera},get mode(){return wallMode},get placements(){return placements},get loaded(){return loadedRect},get inView(){return inView},
  set camera(v){camera=v},set loaded(v){loadedRect=v},set reading(v){wallLoading=v},set placements(v){placements=v;placementsVersion++;},set dpr(v){bakedDpr=v},set mode(v){wallMode=v},set zoom(v){camera.zoom=bakedZoom=v},set view(v){[viewWidth,viewHeight]=v},set pictures(v){PICTURES=v},
  changed:wallChanged};`,
].join('\n');
// A wall 800 x 600 at zoom 1 around the middle shows tiles 30..32 x 30..31 of 512 wall units: that is what a read covers.
const HOME={x0:15360,y0:15360,x1:16896,y1:16384,serial:1};
// A server without squares, as during a rollback: every view is read the old way.
const LEGACY={legacy:true,overview:false,heard:false,version:0,placements:[],recent:[],has:()=>false,tile:()=>null,pic:()=>null,seen:()=>undefined};
function wall(data=LEGACY){
 const drawn=[],timers=[],calls={reads:0,draws:0,kept:0,asked:[]};
 const surface=name=>{const c={name,width:0,height:0,getContext:()=>pen};const pen={canvas:c,fillStyle:'',imageSmoothingEnabled:true,imageSmoothingQuality:'',
  fillRect(...at){drawn.push({on:name,fill:pen.fillStyle,at});},clearRect(){drawn.push({on:name,clear:true});},drawImage(from,...at){drawn.push({on:name,from:from.name,at,how:pen.globalCompositeOperation});},save(){},restore(){pen.globalCompositeOperation='source-over';},setTransform(){},globalCompositeOperation:'source-over'};return c;};
 const canvas=surface('wall');canvas.width=800;canvas.height=600;
 const context={WORLD_SIZE,REGION_SIZE,REGION_SPAN,nearView,nearZoom,cellsOver,cellIds,REACH,RING,OV_WORLD,OV_SPAN,wall:data,Math,canvas,ctx:canvas.getContext(),document:{createElement:()=>surface('made'+(++context.made))},made:0,
  setTimeout:(run,ms)=>{timers.push({run,ms,live:true});return timers.length;},clearTimeout:id=>{if(timers[id-1])timers[id-1].live=false;},
  clampCamera(){},drawSoon(){},draw(){calls.draws++;},showTarget(){},unpin(){},renderPlan(){},sync(ask){calls.reads++;calls.asked.push(ask);}};
 runInNewContext(source,context);
 const page=context.page;if(data===LEGACY)page.mode='old';
 // Every timer that is due: the page's own waits are 150 ms (a queued read) and 160 ms (the end of a zoom).
 const settle=()=>{for(let i=0;i<timers.length;i++){const t=timers[i];if(t.live){t.live=false;t.run();}}};
 // The tiles of the view, painted: stand-ins for what bakeTiles would leave.
 const paint=()=>{page.ensureTiles();for(const job of page.bakeQueue.splice(0))page.tiles.set(job.key,{canvas:surface('tile '+job.key),sig:job.sig,pending:false,epoch:job.epoch,part:job.part});};
 return {page,drawn,timers,calls,settle,paint,surface,context};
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
 assert.deepEqual(plain(drawn.at(-1)),{on:'made1',from:'wall',at:[0,0],how:'source-over'});
});

test('at rest the frame is what it always was: white, then each tile once, pixel for pixel',()=>{
 const w=wall(),{page,drawn}=w;
 page.loaded=HOME;w.paint();
 page.zoomTo(2);w.settle();w.paint();
 drawn.length=0;page.drawTiles();
 assert.equal(page.kept,null,'The kept picture has done its work');assert.equal(page.keptCanvas.width,0,'and its memory is given back');
 assert.deepEqual(plain(drawn[0]),{on:'wall',fill:'#fff',at:[0,0,800,600]});
 assert.equal(drawn.length,10);
 for(const d of drawn.slice(1)){assert.ok(d.from.startsWith('tile '));assert.equal(d.at.length,4);assert.deepEqual(plain(d.at.slice(2)),[512,512]);}
 // One tile missing (a place just dragged into view): the remembered wall and the quiet colour go under the rest.
 page.tiles.delete('62:62');drawn.length=0;page.drawTiles();
 assert.deepEqual(plain(drawn.slice(0,2).map(d=>d.fill)),['#e8ecf1','#f4f6f9']);assert.equal(drawn.filter(d=>d.from?.startsWith('tile ')).length,8);
});

// --- near and far -----------------------------------------------------------------------------------------------
// A server of squares and of overview pictures, in a few lines: what wall-data.js asks of worker/wall-read.js.
function squares(){
 let clock=1e12;
 const s={w:0,p:0,ov:null,at:new Map(),calls:[],held:null,made:[],now:()=>clock,pass(ms){clock+=ms;},
  put(id,x,y,layer,size=92){const sq=regionOf(x,y),have=s.at.get(sq)||{v:0,rows:[]};have.rows.push([id,x,y,layer,size]);have.v++;s.at.set(sq,have);s.w=Math.max(s.w,layer);return s;},
  fetch(path){
   s.calls.push(path);
   const answer=()=>{
    const u=new URL('http://wall/api/'+path);
    if(u.pathname.endsWith('/rev'))return {now:clock,c:'aaaaaaaa',w:s.w,p:s.p,r:[...s.at].map(([id,q])=>[id,q.v]).sort((a,b)=>a[0]-b[0]),ov:s.ov};
    return {c:'aaaaaaaa',sq:u.searchParams.get('q').split(',').map(part=>{const id=Number(part.split('.')[0]),q=s.at.get(id)||{v:0,rows:[]};return {id,v:q.v,w:s.w,cut:0,o:['ann'],s:[['cat','Кот','/cat.png','common',92,149,null]],p:q.rows.map(r=>[r[0],0,0,r[1],r[2],r[4],30,30,0,0,r[3],0])};})};
   };
   return s.held?new Promise(r=>s.held.push(()=>r(answer()))):Promise.resolve(answer());
  },
  // A picture is whatever the page draws with: here a thing with a name, as the stand-in canvases have.
  picture(url){s.made.push(url);return Promise.resolve({name:'pic '+url.split('/ov/1/')[1]});}};
 return s;
}
const near=s=>{let w;const data=createWall({fetch:s.fetch,now:s.now,picture:s.picture,pictures:24,pictured:(id,pic)=>w.page.stampPicture(id,pic)});w=wall(data);return {...w,data};};
// The squares the view of the stand-in page is drawn from: 800 x 600 at zoom 1 around the middle is wall
// 15600..16400 by 15700..16300, and a sticker reaches 264 beyond its own square.
const VIEW=[495,496,527,528];

test('near: a tile is painted when every square it is drawn from is here, and one that hangs out of the view shows the piece the view\'s squares make whole',async()=>{
 const s=squares().put('a',16000,16000,5).put('b',16100,15900,6).put('c',17300,16000,7),{page,data,calls,paint}=near(s);
 assert.equal(page.mode,'near','The page starts on squares');
 page.ensureTiles();assert.equal(page.bakeQueue.length,0,'Before the poll nothing is known, not even that a square is empty');assert.equal(page.viewLoaded(),false);
 await data.poll();page.changed();
 // Two of the view's four squares hold stickers and have not come: no tile can be whole, none is started.
 page.ensureTiles();assert.equal(page.bakeQueue.length,0);assert.equal(page.here(),null);
 await data.load(VIEW);page.changed();
 assert.equal(page.viewLoaded(),true);
 assert.deepEqual(plain(page.here()),{x0:15264,y0:15264,x1:16736,y1:16736,serial:page.here().serial},'What is here around the view: its squares, less the strip a sticker of a square beyond could reach into');
 page.ensureTiles();
 // Tiles 30..32 by 30..31 of 512. The column 32 reaches to 16896, and a sticker of square 17,16 (which has one, and
 // has not come) could lie on it: only its piece inside what is here is painted. The others are whole.
 assert.deepEqual(plain(page.bakeQueue.map(job=>[job.key,job.part])),[['30:30',null],['31:30',null],['32:30',[0,0,352,512]],['30:31',null],['31:31',null],['32:31',[0,0,352,512]]]);
 assert.deepEqual(plain(page.bakeQueue.find(job=>job.key==='31:31').list.map(p=>p.id)),['a','b']);assert.deepEqual(plain(page.bakeQueue.find(job=>job.key==='31:30').list.map(p=>p.id)),['b']);
 assert.deepEqual([...page.inView],['cat'],'The kinds of sticker on the tiles in view: what the queue of pictures goes by');
 paint();
 // The ring around the view comes (a small view takes its neighbours too): the two tiles are whole now.
 // No sticker of the new squares lies on them: what was painted is the whole of them, and nothing is painted twice.
 await data.load(VIEW,[529,497,561]);page.changed();page.ensureTiles();
 assert.equal(page.bakeQueue.length,0);assert.deepEqual(plain(['32:30','32:31'].map(key=>page.tiles.get(key).part)),[null,null]);
 // Dragged a tile to the right: the squares there are here already, the new column is painted at once and whole.
 page.camera={x:16512,y:16000,zoom:1};page.ensureTiles();
 assert.deepEqual(plain(page.bakeQueue.map(job=>[job.key,job.part,job.list.map(p=>p.id)])),[['33:30',null,[]],['33:31',null,['c']]]);
 // A square of the view changes on the server: the tile stays as it is until the new square has come, then it is painted again.
 page.camera={x:16000,y:16000,zoom:1};page.bakeQueue.length=0;paint();
 s.pass(7000);s.put('d',16050,16050,8);await data.poll();page.changed();page.ensureTiles();
 assert.equal(page.bakeQueue.length,0,'Out of date is not missing: what is here is still shown');assert.equal(page.viewLoaded(),true);
 await data.load(VIEW);page.changed();page.ensureTiles();
 assert.deepEqual(plain(page.bakeQueue.map(job=>[job.key,job.list.map(p=>p.id)])),[['31:31',['a','b','d']]]);
 // While squares are on their way a tile that would be only a piece is not started; the whole ones are.
 const far=squares().put('a',16000,16000,5).put('c',17300,16000,7),other=near(far);
 await other.data.poll();await other.data.load(VIEW);other.page.changed();other.page.reading=1;other.page.ensureTiles();
 assert.deepEqual(plain(other.page.bakeQueue.map(job=>job.key)),['30:30','31:30','30:31','31:31']);
 assert.equal(calls.reads,0);
});

test('near: the end of a zoom asks for what the new view lacks without a poll, and a drag asks as it goes, once in 150 ms',async()=>{
 const s=squares().put('a',16000,16000,5),{page,data,calls,timers,settle,paint}=near(s);
 await data.poll();await data.load(VIEW);page.changed();paint();
 page.zoomTo(2);settle();
 assert.equal(page.mode,'near');assert.equal(page.bakedZoom,2);assert.ok(page.kept);
 assert.deepEqual(calls.asked,[false],'No poll: only what the view lacks, which the page works out itself');
 // Three moves of a drag: one request for the three, 150 ms after the first.
 page.queueWall();page.queueWall();page.queueWall();
 assert.deepEqual(timers.filter(t=>t.live).map(t=>t.ms),[150]);settle();assert.deepEqual(calls.asked,[false,false]);
 page.queueWall();assert.equal(timers.filter(t=>t.live).length,1,'And the next move starts the next wait');
 // A zoom takes a queued request over.
 page.zoomTo(1.5);assert.deepEqual(timers.filter(t=>t.live).map(t=>t.ms),[160]);
 // The old read waits until the wall has rested: every move puts it off.
 const old=wall();old.page.queueWall();old.page.queueWall();
 assert.deepEqual(old.timers.filter(t=>t.live).map(t=>t.ms),[150]);assert.equal(old.timers.length,2);
});

test('zoomed out past the edge of the near view, the tiles are made again another way: from the server\'s pictures, or by the old read when there are none',async()=>{
 assert.equal(nearView(.1,800,600),false);
 // With an overview: the four pictures around the middle of the wall are listed, every other part of it is empty.
 const s=squares().put('a',16000,16000,5);s.ov={m:'e5f6a7b8',t:[[27,3,5],[28,3,5],[35,3,5],[36,3,5]]};s.p=1;
 const {page,data,calls,settle,paint}=near(s);
 await data.poll();await data.load(VIEW);page.changed();paint();assert.equal(page.tiles.size,6);
 page.zoomTo(.16);assert.deepEqual(calls.asked,[],'Still near');
 page.zoomTo(.12);assert.equal(page.mode,'near','Nothing is rebuilt while the wheel is still turning');
 assert.deepEqual(calls.asked,[false],'But the step that crossed the edge asked for the pictures at once');
 page.zoomTo(.1);assert.deepEqual(calls.asked,[false],'once a gesture');
 settle();
 assert.equal(page.mode,'far');assert.equal(page.bakedZoom,.1);assert.equal(page.tiles.size,0);assert.ok(page.kept,'What the near tiles showed is kept on screen meanwhile');
 assert.deepEqual(plain(page.placements),[],'Far out nothing lies under the pointer');assert.deepEqual(calls.asked,[false,false],'And the end of the zoom asks for what the view it stopped at still lacks');
 // The view is wall 12000..20000 by 13000..19000: the pictures of columns 3..5 and rows 3..4, the nearest first.
 assert.deepEqual(plain(page.farView()),{ids:[27,28,35,36,29,37],soft:false});
 page.ensureTiles();assert.equal(page.bakeQueue.length,0,'No picture has come: no tile');assert.equal(page.viewLoaded(),false);
 await data.see(page.farView().ids);page.changed();
 assert.deepEqual(s.made,[27,28,35,36].map(id=>`/api/wall/ov/1/${id}?v=3&m=e5f6a7b8`),'The two that are not listed are empty wall: nothing to fetch');
 assert.equal(page.viewLoaded(),true);page.ensureTiles();
 // Tiles of 5120: 2..3 by 2..3. Each is whole, painted from the pictures under it and from no sticker.
 assert.deepEqual(plain(page.bakeQueue.map(job=>[job.key,job.part,job.list.length,job.ground.soft,job.ground.pics.map(pic=>pic[0].name+' at '+pic[1]+','+pic[2])])),[
  ['2:2',null,0,false,['pic 27?v=3&m=e5f6a7b8 at 12000,12000']],
  ['3:2',null,0,false,['pic 27?v=3&m=e5f6a7b8 at 12000,12000','pic 28?v=3&m=e5f6a7b8 at 16000,12000']],
  ['2:3',null,0,false,['pic 27?v=3&m=e5f6a7b8 at 12000,12000','pic 35?v=3&m=e5f6a7b8 at 12000,16000']],
  ['3:3',null,0,false,['pic 27?v=3&m=e5f6a7b8 at 12000,12000','pic 28?v=3&m=e5f6a7b8 at 16000,12000','pic 35?v=3&m=e5f6a7b8 at 12000,16000','pic 36?v=3&m=e5f6a7b8 at 16000,16000']]]);
 paint();page.ensureTiles();assert.equal(page.bakeQueue.length,0);
 // A picture is drawn again by the server: only the tiles over it are painted again, when the new one has come.
 s.ov={m:'e5f6a7b8',t:[[27,3,9],[28,9,9],[35,3,9],[36,3,9]]};s.p=2;s.pass(7000);await data.poll();page.changed();page.ensureTiles();
 assert.equal(page.bakeQueue.length,0,'The old picture stays up meanwhile');
 await data.see(page.farView().ids);page.changed();page.ensureTiles();
 assert.deepEqual(plain(page.bakeQueue.map(job=>job.key)),['3:2','3:3']);paint();
 // This page's own paste of a moment ago, which the picture under it does not show yet (it was checked at 9, the
 // sticker's layer is 12): painted over the picture. When the picture has been checked past it, no more.
 const mine={id:'mine',stickerId:'cat',owner:'me',x:17000,y:17000,size:92,w:92,h:92,ox:0,oy:0,rotation:0,hp:30,maxHp:30,shieldUntil:0,placedAt:0,layer:12,extensions:0};
 data.pasted({placement:mine});page.changed();page.ensureTiles();
 assert.deepEqual(plain(page.bakeQueue.map(job=>[job.key,job.list.map(p=>p.id)])),[['3:3',['mine']]]);paint();
 s.ov={m:'e5f6a7b8',t:[[27,3,9],[28,9,9],[35,3,9],[36,12,12]]};s.p=3;s.pass(7000);await data.poll();await data.see(page.farView().ids);page.changed();page.ensureTiles();
 assert.deepEqual(plain(page.bakeQueue.map(job=>[job.key,job.list.length])),[['3:3',0]]);
 // Without an overview (switched off, as it ships): the same zoom is read the old way, and until its answer comes
 // the stickers the squares hold are shown where they are complete, as after any zoom out.
 const plainWall=squares().put('a',16000,16000,5),b=near(plainWall);
 await b.data.poll();await b.data.load(VIEW);b.page.changed();b.paint();
 b.page.zoomTo(.1);b.settle();
 assert.equal(b.page.mode,'old');assert.deepEqual(plain(b.page.placements.map(p=>p.id)),['a']);assert.ok(b.page.kept);
 assert.deepEqual(plain(b.page.loaded),{x0:15264,y0:15264,x1:16736,y1:16736,serial:b.page.loaded.serial});assert.deepEqual(b.calls.asked,[false],'And the old read is asked for');
 b.page.reading=1;b.page.ensureTiles();assert.equal(b.page.bakeQueue.length,0,'A piece of a tile is not started while the read that will complete it is on its way');
 b.page.reading=0;b.page.ensureTiles();assert.deepEqual(plain(b.page.bakeQueue.map(job=>[job.key,job.part])),[['2:2',[503,503,512,512]],['3:2',[0,503,137,512]],['2:3',[503,0,512,137]],['3:3',[0,0,137,137]]]);
 // Back in: squares again, from what the page already holds, with nothing asked of the old read.
 b.page.zoomTo(1);assert.deepEqual(b.calls.asked,[false,false],'The step back over the edge asks for the squares at once');
 b.settle();assert.equal(b.page.mode,'near');assert.equal(b.page.loaded,null);assert.equal(b.page.viewLoaded(),true);
 b.page.ensureTiles();assert.equal(b.page.bakeQueue.length,6);
});

test('brought near out of a far view read the old way, the tiles stay on the old read, sharp at once, until the squares of the view have come',async()=>{
 const s=squares().put('a',16000,16000,5).put('e',18500,18500,6),{page,data,calls,settle,paint}=near(s);
 await data.poll();await data.load(VIEW);page.changed();paint();
 page.zoomTo(.1);settle();assert.equal(page.mode,'old');
 // The old read of the far view has come: every sticker from wall 10240 to 20480, with its owner's nick.
 page.loaded={x0:10240,y0:10240,x1:20480,y1:20480,serial:9,revs:2};page.placements=[{id:'a',x:16000,y:16000,size:92,layer:5,ownerNick:'Пепе'},{id:'e',x:18500,y:18500,size:92,layer:6,ownerNick:'Доге'}];
 // Brought near at a place whose squares the page does not hold.
 calls.asked.length=0;page.camera={x:18500,y:18500,zoom:.1};page.zoomTo(1);
 assert.deepEqual(calls.asked,[false],'They are asked for at the step that crossed the edge');
 settle();
 assert.equal(page.mode,'old','The stickers of the place are here by the old read: painted from them');assert.equal(page.bakedZoom,1);assert.deepEqual(calls.asked,[false,false]);
 page.ensureTiles();
 assert.equal(page.bakeQueue.length,4);assert.ok(page.bakeQueue.every(job=>job.part===null),'Each tile whole, at once');
 assert.deepEqual(plain([...new Set(page.bakeQueue.flatMap(job=>job.list.map(p=>p.ownerNick)))]),['Доге']);paint();
 // The squares come: now the tiles are made from them, and what the old ones show is kept on screen meanwhile.
 await data.load([594,595,626,627]);page.changed();
 assert.equal(page.mode,'near');assert.equal(page.loaded,null);assert.ok(page.kept);assert.deepEqual(plain(page.placements.map(p=>p.id)),['a','e']);
 page.ensureTiles();assert.equal(page.bakeQueue.length,4);assert.deepEqual(plain([...new Set(page.bakeQueue.flatMap(job=>job.list.map(p=>p.id)))]),['e']);
 // Dragged beyond what the old read covers before the squares have come: the old read has nothing more to give, the squares take over at once.
 const t=squares().put('a',16000,16000,5).put('e',18500,18500,6),c=near(t);
 await c.data.poll();c.page.changed();c.page.zoomTo(.1);c.settle();
 c.page.loaded={x0:10240,y0:10240,x1:20480,y1:20480,serial:9,revs:2};c.page.camera={x:18500,y:18500,zoom:.1};c.page.zoomTo(1);c.settle();assert.equal(c.page.mode,'old');
 c.page.camera={x:20400,y:18500,zoom:1};c.page.setMode();assert.equal(c.page.mode,'near');
});

test('far: a picture is laid on whole pixels so that two of them leave no seam; more pictures in view than are kept are painted from the small copy of the wall',async()=>{
 const s=squares();s.ov={m:'e5f6a7b8',t:Array.from({length:64},(_,id)=>[id,3,5])};s.p=1;
 const {page,data,drawn,surface,settle}=near(s);
 await data.poll();page.changed();
 page.zoomTo(.1073);settle();assert.equal(page.mode,'far');
 await data.see(page.farView().ids);page.changed();page.ensureTiles();
 // Tile 3:3 begins 1536 pixels into the wall; the pictures 35 and 36 meet at wall 16000, which is 1716.8 pixels in.
 const job=page.bakeQueue.find(j=>j.key==='3:3');assert.ok(job.ground.pics.length>=4);
 job.canvas=surface('tile');job.t=job.canvas.getContext();drawn.length=0;page.paintGround(job);
 const laid=drawn.filter(d=>d.on==='tile');assert.equal(laid.length,job.ground.pics.length);
 for(const d of laid){assert.ok(d.at.every(Number.isInteger),'Whole pixels: '+d.at);assert.equal(d.how,'source-over');}
 const left=laid.find(d=>d.from.startsWith('pic 35')),right=laid.find(d=>d.from.startsWith('pic 36')),above=laid.find(d=>d.from.startsWith('pic 28'));
 assert.equal(right.at[0],181);assert.equal(left.at[0]+left.at[2],right.at[0],'Where one picture ends the next begins');assert.equal(above.at[1]+above.at[3],right.at[1],'and the one above ends where this one starts');
 assert.ok(left.at[2]===429||left.at[2]===430,'4000 of wall is 429.2 pixels at this zoom');
 // Every picture that came was stamped into memo at half its size, on white: the picture is see-through where the wall is bare.
 const stamp=drawn=>drawn.filter(d=>d.on.startsWith('made')&&d.from?.startsWith('pic '));
 // As far out as the wall goes: the view is its whole width and rows 1..7 of its pictures, 56 of them, more than the
 // 24 that are kept. Each is fetched once, stamped and let go; the tiles are painted from memo, darker over
 // lighter, so that their own grid stays under it.
 page.zoomTo(.025);settle();
 assert.deepEqual([page.farView().ids.length,page.farView().soft],[56,true]);
 page.ensureTiles();assert.equal(page.bakeQueue.length,0,'Nothing to paint from until the pictures have been stamped');
 drawn.length=0;const before=s.made.length;await data.see(page.farView().ids);page.changed();
 assert.equal(data.kept,24);assert.ok(s.made.length>before);assert.ok(page.farView().ids.every(id=>data.seen(id)==='e5f6a7b8.3'));
 const one=stamp(drawn).find(d=>d.from.startsWith('pic 9?'));assert.deepEqual(plain(one.at),[256,256,256,256],'Picture 9 is the second of the second row: a 256th of memo each way');
 assert.deepEqual(plain(drawn[drawn.indexOf(one)-1]),{on:one.on,fill:'#fff',at:[256,256,256,256]});
 page.ensureTiles();
 // Two tiles by two of 20480. The upper ones reach over the first row of pictures, which the view does not: they show the piece below it.
 assert.deepEqual(plain(page.bakeQueue.map(j=>[j.key,j.part,j.ground.soft,j.ground.pics.length])),[['0:0',[0,100,512,512],true,0],['1:0',[0,100,512,512],true,0],['0:1',null,true,0],['1:1',null,true,0]]);
 const soft=page.bakeQueue[0];soft.canvas=surface('tile');soft.t=soft.canvas.getContext();drawn.length=0;page.paintGround(soft);
 assert.equal(drawn.length,1);assert.equal(drawn[0].how,'multiply');assert.equal(drawn[0].from,one.on,'From memo');
 // A picture drawn again by the server is fetched and stamped again, and the tiles over it are painted again.
 for(const j of page.bakeQueue.splice(0))page.tiles.set(j.key,{canvas:surface('tile '+j.key),sig:j.sig,pending:false,epoch:j.epoch,part:j.part});
 s.ov={m:'e5f6a7b8',t:Array.from({length:64},(_,id)=>[id,id===9?8:3,8])};s.p=2;s.pass(7000);await data.poll();page.changed();page.ensureTiles();assert.equal(page.bakeQueue.length,0);
 drawn.length=0;await data.see(page.farView().ids);page.changed();assert.deepEqual(stamp(drawn).map(d=>d.from),['pic 9?v=8&m=e5f6a7b8']);
 page.ensureTiles();assert.deepEqual(plain(page.bakeQueue.map(j=>j.key)),['0:0']);
});

test('with an overview the parts of the wall its list leaves out are white in memo at once, and painted so once',async()=>{
 const s=squares();s.ov={m:'e5f6a7b8',t:[[27,3,5],[36,3,5]]};s.p=1;
 const {page,data,drawn}=near(s);
 page.stampEmpties();assert.equal(page.memo,null,'No overview is known yet: memo is left as it is, places not seen keep their quiet colour');
 await data.poll();drawn.length=0;page.stampEmpties();
 const white=drawn.filter(d=>d.fill==='#fff');assert.equal(white.length,62);assert.ok(!white.some(d=>d.at[0]===3*256&&d.at[1]===3*256),'Not where a picture is listed: that place waits for its picture');
 drawn.length=0;page.stampEmpties();assert.equal(drawn.length,0);
 // A part that had a picture and is left out of the next list (its stickers are gone) turns white then.
 s.ov={m:'e5f6a7b8',t:[[36,3,9]]};s.p=2;s.pass(7000);await data.poll();drawn.length=0;page.stampEmpties();
 assert.deepEqual(plain(drawn.map(d=>d.at)),[[3*256,3*256,256,256]]);
});

test('a finished tile is stamped into memo whole; one that shows only its complete piece is stamped by that piece, on the memo pixels it fills',()=>{
 const {page,drawn,surface}=wall(),tile=surface('tile');tile.width=tile.height=512;
 // Tile 30:30 at zoom 1 is wall 15360..15872: memo pixels 983.04..1015.8. Whole, it covers every memo pixel it touches.
 page.memoTile(tile,15360,15360,512);
 assert.deepEqual(plain(drawn.at(-1)),{on:'made1',from:'tile',at:[983,983,33,33],how:'source-over'});
 // Its left 352 pixels only (the squares to the right have not come): memo pixels 984..1005 by 984..1015, cut out of the tile exactly.
 page.memoTile(tile,15360,15360,512,[0,0,352,512]);
 assert.deepEqual(plain(drawn.at(-1).at.slice(4)),[984,984,21,31]);assert.deepEqual(plain(drawn.at(-1).at.slice(0,4)),[15,15,328.125,484.375]);
 // A piece too thin to fill a memo pixel stamps nothing.
 const before=drawn.length;page.memoTile(tile,15360,15360,512,[0,0,10,512]);assert.equal(drawn.length,before);
 assert.match(app,/if\(!job\.ground\)memoTile\(job\.canvas,job\.wx,job\.wy,job\.span,job\.part\);/,'Every finished tile of real stickers is stamped; a far tile is not, its pictures already are');
});
