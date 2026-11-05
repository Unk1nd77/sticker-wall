import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {crc32 as zlibCrc,inflateSync} from 'node:zlib';
import worker from '../worker/index.js';
import {TILE_PX,TILE_WORLD,TILE_SPAN,TILE_COUNT,OVERVIEW_SCALE,OVERVIEW_LEVEL,MISSING,RUN_TILES,RUN_MS,LOCK_MS,DEAD_MS,ATLAS_FOLDER,ATLAS_FORMAT,ATLAS_PER_FILE,crc32,pngOf,drawTile,tileStickers,tileFiles,tileSquares,overviewTick,overviewTile,overviewList,overviewForget,overviewOn,overviewPixels,atlasShape} from '../worker/overview.js';
import {readSquares,unionAll,forgetWall,SQUARE_FALLEN,SNAPSHOT_MS,BATCH_MAX,SQUARES} from '../worker/wall-read.js';
import {WORLD_SIZE,REGION_SPAN,stickerImageRect,footprintSize,regionOf} from '../public/rules.js';
import {checkAtlas,makeAtlas,wallStickers,coveredBy,atlasMark,download,COVERS,PARALLEL,PARALLEL_MAX,PER_SECOND,AGENT} from '../scripts/build-overview-atlas.mjs';

// The overview: the far view of the wall as 64 pictures the server draws on its schedule (worker/overview.js), and the
// atlas of tiny sticker pictures it draws them from (scripts/build-overview-atlas.mjs).
// The real code and SQL on one SQLite with every migration applied, in D1's shape: each call yields, a batch is one
// transaction that answers with one result per statement. The folder is either a hand-made atlas whose every pixel
// the test knows, or the files of public/ as they are. The clock is the test's: the module reads Date.now().
//
// SQLite in Node takes what D1 refuses: D1 joins five parts in one UNION and no more, binds a hundred values to a
// statement and no more, and takes a statement of 100 000 characters at most. (Measured on the local D1 of wrangler
// 4.143 and on the live one: the first version of the wall's reader joined up to thirty squares, passed every test
// here and answered 503 for six squares there.) SQLite's own limits cannot be lowered from here, so the stand-in
// reads the text of every statement it is sent and refuses, in D1's words, what D1 would refuse.
// The widest UNION of a statement: its parts are counted at each depth of brackets apart, as SQLite counts them.
function widest(sql){
 let depth=0,most=1;const count=[0];
 for(const token of sql.replace(/'(?:[^']|'')*'/g,"''").match(/\(|\)|\b(?:UNION(?:\s+ALL)?|INTERSECT|EXCEPT)\b/gi)||[]){if(token==='(')count[++depth]=0;else if(token===')')depth--;else most=Math.max(most,++count[depth]+1);}
 return most;
}
const D1={parts:5,values:100,characters:100000};
function asD1(sql,args){
 if(widest(sql)>D1.parts)throw Error('D1_ERROR: too many terms in compound SELECT: SQLITE_ERROR');
 if((sql.match(/\?/g)||[]).length>D1.values||args.length>D1.values)throw Error('D1_ERROR: too many SQL variables: SQLITE_ERROR');
 if(sql.length>D1.characters)throw Error('D1_ERROR: statement too long: SQLITE_TOOBIG');
}
const migrations=await Promise.all((await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort().map(async f=>[f,(await readFile('drizzle/'+f,'utf8')).replaceAll('--> statement-breakpoint','')]));
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
const realNow=Date.now;let clock=null;
Date.now=()=>clock??realNow();
test.after(()=>{Date.now=realNow;});
const T0=1790000000000,MINUTE=60000;
// files: what the folder holds, address → bytes; left out, the folder is public/. upTo: only the migrations before
// this one; without: these left out. onBatch: called before every batch, for a clock that moves while the run works.
async function wall({files=null,upTo='9999',without=[],onBatch=null,...extra}={}){
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:'),sqls=[],batches=[],asked=[];
 for(const [file,sql] of migrations)if(file<upTo&&!without.includes(file))db.exec(sql);
 const pause=()=>new Promise(r=>setTimeout(r,Math.random()*2));
 const sent=(sql,args)=>{sqls.push(sql);asD1(sql,args);};
 const one=(sql,args)=>/^\s*SELECT|RETURNING/i.test(sql)?{results:db.prepare(sql).all(...args),meta:{}}:{results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}};
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){sent(sql,args);await pause();return db.prepare(sql).get(...args)??null;},async all(){sent(sql,args);await pause();return {results:db.prepare(sql).all(...args)};},async run(){sent(sql,args);await pause();return one(sql,args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){onBatch?.();await pause();batches.push(list.map(s=>s.sql));for(const s of list)sent(s.sql,s.args);db.exec('BEGIN');try{const out=list.map(s=>one(s.sql,s.args));db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const asset=async request=>{const name=new URL(request.url).pathname;asked.push(name);const body=files?files.get(name):await readFile('public'+name).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
 overviewForget();forgetWall();clock=T0;
 return {db,sqls,batches,asked,ctx:{waitUntil(){}},env:{OVERVIEW:'on',WALL_EPOCH:'1',ASSETS:{fetch:asset},DB,...extra}};
}
// A hand-made atlas in the real one's format. A sticker is a block of one colour, or the pixels given; the colours
// are already multiplied by opacity, as the real atlas keeps them. sw, sh: the size of the picture it was made from.
function atlasOf(cells,mark='00000000000000aa'){
 const s={},parts=[];let at=0;
 for(const [id,c] of Object.entries(cells)){const bytes=c.pixels??Uint8Array.from({length:c.w*c.h*4},(_,i)=>c.rgba[i%4]);s[id]=[0,at,c.w,c.h,c.sw??c.w*8,c.sh??c.h*8];parts.push(bytes);at+=bytes.length;}
 const sheet=Buffer.concat(parts),index={format:ATLAS_FORMAT,scale:OVERVIEW_SCALE,per:ATLAS_PER_FILE,cover:'all',mark,stickers:Object.keys(s).length,files:['000.bin'],bytes:[sheet.length],absent:{},s};
 return {index,sheet,files:new Map([[`/${ATLAS_FOLDER}/index.json`,Buffer.from(JSON.stringify(index))],[`/${ATLAS_FOLDER}/000.bin`,sheet]])};
}
const RED=[255,0,0,255],GREEN=[0,255,0,255],HALF_BLUE=[0,0,128,128],BLANK=[0,0,0,0];
// Sixteen different pixels, so a picture laid on its side or mirrored would show.
const PATCH=Uint8Array.from({length:64},(_,i)=>[(i>>2)%4*60,(i>>4)*60,7,255][i%4]);
const CELLS={red:{w:4,h:4,rgba:RED},blue:{w:4,h:4,rgba:HALF_BLUE},green:{w:8,h:4,rgba:GREEN},patch:{w:4,h:4,pixels:PATCH}};
// The size on the wall that is exactly n pixels of the picture, and the wall place whose pixel is n.
const S=OVERVIEW_SCALE,px=n=>n*S;
// What every change of the wall does in the game: the square's revision and the world's move together.
function bump(w,x,y){
 w.db.prepare('INSERT INTO regions (id,revision) VALUES (?,1) ON CONFLICT(id) DO UPDATE SET revision=revision+1').run(regionOf(x,y));
 w.db.prepare('INSERT INTO world (id,revision) VALUES (1,1) ON CONFLICT(id) DO UPDATE SET revision=revision+1').run();
 return w.db.prepare('SELECT revision FROM world WHERE id=1').get().revision;
}
// A sticker put on the wall by hand, with its centre at x, y. Its layer is world.revision, as the game gives it.
let serial=0;
function put(w,sticker,x,y,{size=px(4),hp=10,rotation=0}={}){
 const id='p'+String(++serial).padStart(6,'0'),layer=bump(w,x,y);
 w.db.prepare('INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) VALUES (?,?,?,?,?,?,?,?,?,1,1,?)').run(id,sticker,'someone',x,y,size,rotation,hp,10,layer);
 return id;
}
const take=(w,id)=>{const p=w.db.prepare('SELECT x,y FROM placements WHERE id=?').get(id);w.db.prepare('DELETE FROM placements WHERE id=?').run(id);bump(w,p.x,p.y);};
const tileLeft=id=>id%TILE_SPAN*TILE_WORLD,tileTop=id=>Math.floor(id/TILE_SPAN)*TILE_WORLD;
// A sticker of `size` whose picture's left top pixel is (col, row) of picture `tile`.
const at=(tile,col,row,size=px(4),tall=size)=>[tileLeft(tile)+px(col)+size/2,tileTop(tile)+px(row)+tall/2];
const rowsOf=w=>w.db.prepare('SELECT * FROM overview_tiles ORDER BY id').all().map(r=>({...r}));
const rowOf=(w,id)=>rowsOf(w).find(r=>r.id===id)??null;
const stateOf=w=>({...w.db.prepare('SELECT * FROM overview_state WHERE id=1').get()});
// The list as the poll's reader makes it (wall-read.js): the rows of overview_tiles by id, the time, the state's row.
const listOf=w=>overviewList(rowsOf(w),Date.now(),w.db.prepare('SELECT * FROM overview_state WHERE id=1').get()??null,w.env);
// The snapshot the reader hands to the picture's address, in its shape; only `ov` is read there.
const snapshotOf=(w,ov=listOf(w))=>({at:Date.now(),w:w.db.prepare('SELECT revision FROM world WHERE id=1').get()?.revision||0,r:[],revOf:new Float64Array(SQUARES),rText:'[]',state:stateOf(w),tiles:rowsOf(w),pass:stateOf(w).pass||0,ov,p:ov?stateOf(w).pass:0,ovText:JSON.stringify(ov)});
const kept=(w,id)=>{const row=w.db.prepare('SELECT png FROM overview_png WHERE id=?').get(id);return row?Buffer.from(row.png,'base64'):null;};
const address=(id,v,m,more='')=>`https://wall.example/api/wall/ov/${OVERVIEW_LEVEL}/${id}?v=${v}&m=${m}${more}`;
const ask=(w,url,snapshot,init)=>overviewTile(new Request(url,init),w.env,{waitUntil(){}},snapshot);
async function logged(run){const real=console.error,lines=[];console.error=(...parts)=>lines.push(parts.join(' '));try{await run();}finally{console.error=real;}return lines;}
// A PNG read back the way a browser reads it, with a decoder that is not the module's: the eight bytes it starts
// with, three chunks with their checksums, eight bits each of red, green, blue and opacity, no interlace, every row
// with filter 0. Returns the pixels.
function readPng(bytes){
 const file=Buffer.from(bytes),chunks=[];
 assert.deepEqual([...file.subarray(0,8)],[137,80,78,71,13,10,26,10]);
 for(let o=8;o<file.length;){const length=file.readUInt32BE(o),name=file.toString('latin1',o+4,o+8);assert.equal(file.readUInt32BE(o+8+length),zlibCrc(file.subarray(o+4,o+8+length)),name+': the checksum');chunks.push([name,file.subarray(o+8,o+8+length)]);o+=12+length;}
 assert.deepEqual(chunks.map(c=>c[0]),['IHDR','IDAT','IEND']);
 const head=chunks[0][1],width=head.readUInt32BE(0),height=head.readUInt32BE(4),raw=inflateSync(chunks[1][1]),line=width*4+1,rgba=new Uint8Array(width*height*4);
 assert.equal(head.length,13);assert.deepEqual([...head.subarray(8)],[8,6,0,0,0]);assert.equal(chunks[2][1].length,0);assert.equal(raw.length,line*height);
 for(let y=0;y<height;y++){assert.equal(raw[y*line],0,'filter 0 on row '+y);rgba.set(raw.subarray(y*line+1,(y+1)*line),y*width*4);}
 return {width,height,rgba};
}
// The picture a test expects, painted block by block.
const canvas=()=>new Uint8Array(TILE_PX*TILE_PX*4);
function fill(c,x0,y0,w,h,rgba){for(let y=Math.max(0,y0);y<Math.min(TILE_PX,y0+h);y++)for(let x=Math.max(0,x0);x<Math.min(TILE_PX,x0+w);x++)c.set(typeof rgba==='function'?rgba(x-x0,y-y0):rgba,(y*TILE_PX+x)*4);return c;}
const pixel=(c,x,y)=>[...c.subarray((y*TILE_PX+x)*4,(y*TILE_PX+x)*4+4)];
// Where two pictures differ, in words a person can read.
function same(got,want,what=''){
 assert.equal(got.length,want.length,what);
 for(let i=0;i<got.length;i+=4)if(got[i]!==want[i]||got[i+1]!==want[i+1]||got[i+2]!==want[i+2]||got[i+3]!==want[i+3]){const n=i/4;assert.fail(`${what} pixel (${n%TILE_PX}, ${Math.floor(n/TILE_PX)}) is ${[...got.subarray(i,i+4)]}, expected ${[...want.subarray(i,i+4)]}`);}
}

test('the numbers of the design: 64 pictures of 4 000 points at 512 pixels, the squares each is drawn from',()=>{
 assert.deepEqual([OVERVIEW_LEVEL,TILE_WORLD,TILE_PX,OVERVIEW_SCALE,TILE_SPAN,TILE_COUNT],[1,4000,512,7.8125,8,64]);
 assert.equal(TILE_SPAN*TILE_WORLD,WORLD_SIZE);
 assert.deepEqual([RUN_TILES,RUN_MS,LOCK_MS,DEAD_MS,SQUARE_FALLEN,ATLAS_PER_FILE],[40,12000,50000,600000,300,256]);
 // A common sticker is 12 pixels, a mythic 34; nothing is ever less than one.
 assert.deepEqual([92,124,172,220,264,1].map(overviewPixels),[12,16,22,28,34,1]);
 // A picture in the middle: its own sixteen squares and the ring of twenty. One in a corner has no ring outside the wall.
 const middle=tileSquares(9),corner=tileSquares(0),last=tileSquares(63);
 assert.equal(middle.length,36);assert.equal(corner.length,25);assert.equal(last.length,25);
 assert.deepEqual([middle[0],middle.at(-1)],[3*REGION_SPAN+3,8*REGION_SPAN+8]);assert.deepEqual([corner[0],corner.at(-1)],[0,4*REGION_SPAN+4]);assert.equal(last.at(-1),REGION_SPAN*REGION_SPAN-1);
 // Every square of the wall is among the own sixteen of exactly one picture.
 const own=new Map();for(let id=0;id<TILE_COUNT;id++)for(const s of tileSquares(id)){const r=Math.floor(s/REGION_SPAN),c=s%REGION_SPAN;if(Math.floor(r/4)===Math.floor(id/TILE_SPAN)&&Math.floor(c/4)===id%TILE_SPAN)own.set(s,(own.get(s)||0)+1);}
 assert.equal(own.size,REGION_SPAN*REGION_SPAN);assert.ok([...own.values()].every(n=>n===1));
 // The switch is "on" and nothing else.
 for(const value of [undefined,'','off','ON','true','1',true])assert.equal(overviewOn({OVERVIEW:value}),false,String(value));
 assert.equal(overviewOn({OVERVIEW:'on'}),true);assert.equal(overviewOn(undefined),false);
});

test('the PNG is a file any decoder reads: the pixels it was given, checksums right, and the same file for the same pixels',async()=>{
 // The module's CRC-32 is the standard one.
 for(const text of ['','a','123456789','IEND'])assert.equal(crc32(Buffer.from(text)),zlibCrc(Buffer.from(text)),text);
 assert.equal(crc32(Buffer.from('123456789')),0xcbf43926);
 const noise=Uint8Array.from({length:TILE_PX*TILE_PX*4},(_,i)=>(i*2654435761>>>(i%13))&255),file=await pngOf(noise),read=readPng(file);
 assert.deepEqual([read.width,read.height],[TILE_PX,TILE_PX]);same(read.rgba,noise);
 assert.deepEqual(await pngOf(noise),file);
 // Another size, as the tool's tests use it to make source pictures.
 const small=Uint8Array.from({length:3*2*4},(_,i)=>i*9),back=readPng(await pngOf(small,3,2));
 assert.deepEqual([back.width,back.height],[3,2]);assert.deepEqual(back.rgba,small);
 // An empty picture packs to almost nothing.
 assert.ok((await pngOf(canvas())).length<2500);
});

test('the drawing: layers in order, cut at the edge, a sticker of the ring reaching in, destroyed and turned ones drawn, a grey box for a missing picture, nothing where the wall is empty',{skip:!sqlite},async()=>{
 const atlas=atlasOf(CELLS),w=await wall({files:atlas.files}),T=9,want=canvas();
 // Opaque red, and half-clear blue over its corner: where they meet the blue lets half of the red through.
 put(w,'red',...at(T,10,10));put(w,'blue',...at(T,12,12));
 fill(want,10,10,4,4,RED);fill(want,12,12,4,4,[0,0,255,128]);fill(want,12,12,2,2,[127,0,128,255]);
 // The other way round: red pasted later lies on top and hides what it covers.
 put(w,'blue',...at(T,30,10));put(w,'red',...at(T,32,12));
 fill(want,30,10,4,4,[0,0,255,128]);fill(want,32,12,4,4,RED);
 // Pixels come out as they lie in the atlas: not mirrored, not on their side.
 put(w,'patch',...at(T,50,50));fill(want,50,50,4,4,(x,y)=>[x*60,y*60,7,255]);
 // On the picture's edges: only the part inside is drawn. The left edge, the top left corner, the bottom right corner.
 put(w,'green',tileLeft(T),tileTop(T)+px(102),{size:px(8)});fill(want,-4,100,8,4,GREEN);
 put(w,'red',tileLeft(T),tileTop(T));fill(want,-2,-2,4,4,RED);
 put(w,'red',...at(T,509,510));fill(want,509,510,4,4,RED);
 // Its centre is in a square of the neighbour picture (the ring), and its last column of pixels reaches into this one.
 const reaching=put(w,'patch',...at(T,-3,70));fill(want,-3,70,4,4,(x,y)=>[x*60,y*60,7,255]);
 assert.ok(w.db.prepare('SELECT x FROM placements WHERE id=?').get(reaching).x<tileLeft(T));
 // A destroyed sticker is drawn like a standing one; a sticker turned long ago is drawn straight.
 put(w,'red',...at(T,100,200),{hp:0});fill(want,100,200,4,4,RED);
 put(w,'green',...at(T,200,100,px(8),px(4)),{size:px(8),rotation:45});fill(want,200,100,8,4,GREEN);
 // No picture in the atlas: a grey box as large as the sticker.
 put(w,'nobody-has-this-one',...at(T,300,300));fill(want,300,300,4,4,MISSING);
 put(w,'nobody-has-this-one',...at(T,320,300,px(34)),{size:px(34)});fill(want,320,300,34,34,MISSING);
 // Half-clear on the bare wall: the colour itself, at half opacity.
 put(w,'blue',...at(T,400,400));fill(want,400,400,4,4,[0,0,255,128]);
 // Pasted at twice the size its picture was made for: each pixel becomes four.
 put(w,'patch',...at(T,420,420,px(8)),{size:px(8)});fill(want,420,420,8,8,(x,y)=>[(x>>1)*60,(y>>1)*60,7,255]);
 // In the ring but not reaching in: not in the picture. (In the neighbour's it is at pixel 446, 62.)
 put(w,'red',tileLeft(T)-500,tileTop(T)+500);
 const done=await overviewTick(w.env);
 assert.equal(done.ran,true);
 const got=readPng(kept(w,T));
 assert.deepEqual([got.width,got.height],[TILE_PX,TILE_PX]);same(got.rgba,want,'picture 9:');
 // Spelled out, so the expectation above is not only the helper's word.
 assert.deepEqual(pixel(got.rgba,10,10),RED);assert.deepEqual(pixel(got.rgba,13,13),[127,0,128,255]);assert.deepEqual(pixel(got.rgba,14,14),[0,0,255,128]);
 assert.deepEqual(pixel(got.rgba,32,12),RED);assert.deepEqual(pixel(got.rgba,31,11),[0,0,255,128]);
 assert.deepEqual(pixel(got.rgba,0,0),RED);assert.deepEqual(pixel(got.rgba,2,2),BLANK);assert.deepEqual(pixel(got.rgba,511,511),RED);
 assert.deepEqual(pixel(got.rgba,0,71),[180,60,7,255]);assert.deepEqual(pixel(got.rgba,1,71),BLANK);
 assert.deepEqual(pixel(got.rgba,301,301),[200,204,212,255]);assert.deepEqual(pixel(got.rgba,256,256),BLANK);
 // The wall is empty almost everywhere, and there the picture is clear.
 let clear=0;for(let i=3;i<got.rgba.length;i+=4)if(!got.rgba[i])clear++;assert.ok(clear>TILE_PX*TILE_PX-2000);
 // The neighbours got what reaches into them and nothing else: the left one the other three columns of the patch.
 const left=readPng(kept(w,8)),expected=canvas();
 fill(expected,TILE_PX-3,70,4,4,(x,y)=>[x*60,y*60,7,255]);fill(expected,TILE_PX-4,100,8,4,GREEN);fill(expected,TILE_PX-2,-2,4,4,RED);fill(expected,446,62,4,4,RED);
 same(left.rgba,expected,'picture 8:');
 // The address gives the same file the database keeps.
 const list=await listOf(w),entry=list.t.find(t=>t[0]===T),answer=await ask(w,address(T,entry[1],list.m),{ov:list});
 assert.equal(answer.status,200);assert.deepEqual(Buffer.from(await answer.arrayBuffer()),kept(w,T));
});

test('laying one picture over another rounds as the arithmetic says, for every opacity and colour',()=>{
 for(let v=0;v<=255*255;v++){const t=v+128;if(((t+(t>>8))>>8)!==Math.round(v/255))assert.fail('v='+v);}
 // A random pile against a painter written the slow, plain way: each pixel on its own, in real numbers.
 const cells={},random=(()=>{let s=12345;return()=>(s=(s*1103515245+12345)&0x7fffffff)/0x7fffffff;})();
 for(let n=0;n<12;n++){const w=2+Math.floor(random()*30),h=2+Math.floor(random()*30);cells['s'+n]={w,h,sw:w*7+n,sh:h*7+n,pixels:Uint8Array.from({length:w*h*4},(_,i)=>i%4===3?[0,90,200,255,255][(i>>2)%5]:0)};}
 for(const c of Object.values(cells))for(let i=0;i<c.pixels.length;i+=4)for(let k=0;k<3;k++)c.pixels[i+k]=Math.floor(random()*(c.pixels[i+3]+1));
 const atlas=atlasOf(cells),T=27,rows=[];
 for(let n=0;n<600;n++){const id='s'+n%12,c=cells[id],made=Math.max(c.sw,c.sh)/7*S;rows.push({id:'r'+n,sticker_id:n%50?id:'gone',x:tileLeft(T)-200+random()*(TILE_WORLD+400),y:tileTop(T)-200+random()*(TILE_WORLD+400),size:n%9?made:made*(.5+random()),layer:Math.floor(random()*300)});}
 const list=tileStickers(T,rows),got=drawTile(T,list,atlas.index,[atlas.sheet]),slow=new Float64Array(TILE_PX*TILE_PX*4);
 assert.deepEqual(tileFiles(list,atlas.index),[0]);assert.ok(list.length>500);
 for(const p of [...rows].sort((a,b)=>a.layer-b.layer||(a.id<b.id?-1:1))){
  const e=atlas.index.s[p.sticker_id],[,,,,dx,dy,dw,dh]=e?stickerImageRect(null,e[4],e[5],p.size):[0,0,0,0,-p.size/2,-p.size/2,p.size,p.size];
  const x0=Math.round((p.x+dx-tileLeft(T))/S),y0=Math.round((p.y+dy-tileTop(T))/S),tw=Math.max(1,Math.round(dw/S)),th=Math.max(1,Math.round(dh/S));
  for(let y=Math.max(0,y0);y<Math.min(TILE_PX,y0+th);y++)for(let x=Math.max(0,x0);x<Math.min(TILE_PX,x0+tw);x++){
   const o=(y*TILE_PX+x)*4,src=e?(()=>{const sx=Math.min(e[2]-1,Math.floor((x-x0+.5)*e[2]/tw)),sy=Math.min(e[3]-1,Math.floor((y-y0+.5)*e[3]/th)),i=e[1]+(sy*e[2]+sx)*4;return atlas.sheet.subarray(i,i+4);})():MISSING;
   for(let k=0;k<4;k++)slow[o+k]=src[k]+Math.round(slow[o+k]*(255-src[3])/255);
  }
 }
 const want=canvas();for(let o=0;o<slow.length;o+=4){const a=slow[o+3];if(a)want.set([0,1,2].map(k=>Math.min(255,Math.round(slow[o+k]*255/a))).concat(a),o);}
 same(got,want,'the pile:');
 // No sticker in sight: no picture at all.
 assert.equal(drawTile(T,tileStickers(T,[{id:'far',sticker_id:'s0',x:100,y:100,size:92,layer:1}]),atlas.index,[atlas.sheet]),null);
 // A sticker that is all clear pixels paints nothing either.
 const ghost=atlasOf({ghost:{w:4,h:4,rgba:BLANK}});assert.equal(drawTile(T,[{id:'g',sticker_id:'ghost',x:tileLeft(T)+500,y:tileTop(T)+500,size:px(4),layer:1}],ghost.index,[ghost.sheet]),null);
});

const catalog=JSON.parse(await readFile('public/catalog.json','utf8')),retired=JSON.parse(await readFile('public/retired-catalog.json','utf8'));
const committed=JSON.parse(await readFile(`public/${ATLAS_FOLDER}/index.json`,'utf8'));

test('a sticker with a hit box is drawn where the page draws it: by stickerImageRect, around its centre, not around its hit box',{skip:!sqlite},async()=>{
 // A real sticker from the real atlas: its picture is not square, and its hit box sits well off the picture's middle.
 const off=s=>{const f=footprintSize(s,s.size);return Math.hypot(f.ox,f.oy);};
 const sticker=catalog.filter(s=>s.url.startsWith('/')&&s.hitBounds&&committed.s[s.id]&&s.width!==s.height&&off(s)>=2*S).sort((a,b)=>off(b)-off(a))[0];
 assert.ok(sticker,'the catalog has such a sticker');
 const e=committed.s[sticker.id],w=await wall(),T=27,x=tileLeft(T)+1234.56,y=tileTop(T)+2345.67;
 // The atlas was made from the picture the catalog describes.
 assert.deepEqual([e[4],e[5]],[sticker.width,sticker.height]);
 const [sx,sy,sw,sh,dx,dy,dw,dh]=stickerImageRect(sticker,sticker.width,sticker.height,sticker.size);
 assert.deepEqual([sx,sy,sw,sh],[0,0,sticker.width,sticker.height]);assert.equal(Math.max(dw,dh),sticker.size);
 const col=Math.round((x-dw/2-tileLeft(T))/S),row=Math.round((y-dh/2-tileTop(T))/S),wide=Math.max(1,Math.round(dw/S)),tall=Math.max(1,Math.round(dh/S));
 assert.deepEqual([dx,dy],[-dw/2,-dh/2]);assert.deepEqual([e[2],e[3]],[wide,tall]);assert.deepEqual(atlasShape(sticker,sticker.width,sticker.height),{x:0,y:0,w:sticker.width,h:sticker.height,pw:wide,ph:tall});
 put(w,sticker.id,x,y,{size:sticker.size});
 assert.equal((await overviewTick(w.env)).drawn,1);
 // The atlas's own pixels, their colours divided back by opacity, at that place and nowhere else.
 const sheet=await readFile(`public/${ATLAS_FOLDER}/${committed.files[e[0]]}`),want=canvas();
 fill(want,col,row,wide,tall,(i,j)=>{const o=e[1]+(j*wide+i)*4,a=sheet[o+3];return a?[0,1,2].map(k=>Math.min(255,Math.round(sheet[o+k]*255/a))).concat(a):BLANK;});
 same(readPng(kept(w,T)).rgba,want,sticker.id+':');
 // Drawn around the hit box it would lie at least two pixels away.
 const f=footprintSize(sticker,sticker.size);assert.ok(Math.hypot(Math.round((x+f.ox-dw/2-tileLeft(T))/S)-col,Math.round((y+f.oy-dh/2-tileTop(T))/S)-row)>=1);
 // Only the index and the one file this sticker lies in were asked of the folder.
 assert.deepEqual(w.asked,[`/${ATLAS_FOLDER}/index.json`,`/${ATLAS_FOLDER}/${committed.files[e[0]]}`]);
});

test('reading the wall for a picture: the pages\' own reader, one batch, every standing sticker and the 300 freshest destroyed of each square',{skip:!sqlite},async()=>{
 const w=await wall({files:atlasOf(CELLS).files}),squares=tileSquares(9);
 // A pile of destroyed stickers in one square with three standing ones under it, and a few elsewhere.
 const live=[put(w,'red',4500,4500),put(w,'red',4510,4500),put(w,'red',4520,4500)];
 const insert=w.db.prepare("INSERT INTO placements (id,sticker_id,owner,x,y,size,rotation,hp,max_hp,shield_until,placed_at,layer) VALUES (?,'red','someone',4505,4505,31.25,0,0,10,1,1,?)");
 for(let n=0;n<5000;n++)insert.run('pile'+n,1000+n);
 w.db.prepare("UPDATE world SET revision=6000 WHERE id=1").run();
 const far=put(w,'red',8500,8500,{hp:0}),outside=put(w,'red',9500,4500),before=w.sqls.length,batches=w.batches.length;
 const read=await readSquares(w.env.DB,squares),rows=read.squares.flatMap(sq=>sq.rows),ids=rows.map(r=>r.id);
 // 36 squares: the wall's counter, and two statements each (thirty squares, then six) for the squares' revisions,
 // the standing stickers and the destroyed ones. One batch, so all of it is of one moment.
 assert.equal(w.batches.length-batches,1);assert.equal(w.sqls.length-before,7);
 for(const id of live)assert.ok(ids.includes(id),'a standing sticker is never left out');
 assert.ok(ids.includes(far));assert.ok(!ids.includes(outside));
 const pile=rows.filter(r=>r.id.startsWith('pile'));
 assert.equal(pile.length,SQUARE_FALLEN);assert.equal(SQUARE_FALLEN,300);assert.equal(Math.min(...pile.map(r=>r.layer)),1000+5000-SQUARE_FALLEN);
 assert.equal(read.w,6002);assert.deepEqual(read.squares.map(sq=>sq.id),squares);
 // What the run keeps as the picture's sum is the squares' revisions as read with their stickers.
 assert.equal(read.squares.reduce((sum,sq)=>sum+sq.v,0),w.db.prepare(`SELECT sum(revision) AS n FROM regions WHERE id IN (${squares.join(',')})`).get().n);
 // The run draws from exactly these rows: the pile's freshest, the three under it, and nothing from outside.
 assert.equal(tileStickers(9,rows).length,3+SQUARE_FALLEN);
 // On a database without the two indexes of migration 0016 the same rows come from the reader's second try.
 const old=await wall({files:atlasOf(CELLS).files,without:['0016_paste_sight.sql']});
 const a=put(old,'red',5500,5500),b=put(old,'red',5600,5500,{hp:0});
 assert.deepEqual((await readSquares(old.env.DB,squares)).squares.flatMap(sq=>sq.rows).map(r=>r.id).sort(),[a,b]);
 assert.equal((await overviewTick(old.env)).drawn,1);assert.ok(kept(old,9));
});

test('nothing the wall\'s readers or the overview send is more than D1 takes: no UNION of more than five parts, no statement with more than a hundred values',{skip:!sqlite},async()=>{
 // The stand-in refuses what D1 refuses (see the top of this file), so every other test here and every request
 // below would fail with D1's own words. This test asks for the most each address accepts, and looks at what was sent.
 assert.deepEqual(D1,{parts:5,values:100,characters:100000});
 assert.equal(widest('SELECT 1'),1);assert.equal(widest(Array.from({length:5},(_,i)=>`SELECT ${i}`).join(' UNION ALL ')),5);
 assert.equal(widest(Array.from({length:6},(_,i)=>`SELECT ${i}`).join(' UNION ALL ')),6);
 assert.equal(widest("SELECT * FROM (SELECT 1 UNION ALL SELECT 2) UNION ALL SELECT * FROM (SELECT 3 UNION SELECT 4 UNION SELECT 5 EXCEPT SELECT 6) WHERE x<>'a UNION b UNION c UNION d UNION e UNION f'"),4);
 assert.throws(()=>asD1(Array.from({length:6},(_,i)=>`SELECT ${i}`).join(' UNION ALL '),[]),/too many terms in compound SELECT/);
 assert.throws(()=>asD1('SELECT '+Array(101).fill('?').join(','),Array(101).fill(1)),/too many SQL variables/);
 // The reader as it first was: up to thirty squares joined in a row. The stand-in refuses the sixth, as D1 did.
 const term='SELECT * FROM placements WHERE x>=? AND x<?',row=n=>Array(n).fill(term).join(' UNION ALL ');
 assert.equal(widest(row(30)),30);assert.throws(()=>asD1(row(6),Array(12).fill(0)),/too many terms/);
 // Joined five at a time, and the groups five at a time again: the same rows in the same order, never wider than five.
 for(const n of [1,2,5,6,20,25,26,30,36,125,126,1024]){
  const sql=unionAll(Array.from({length:n},(_,i)=>`SELECT ${i} AS n`));
  assert.ok(widest(sql)<=5,n+' parts');assert.deepEqual(new DatabaseSync(':memory:').prepare(sql).all().map(r=>r.n),Array.from({length:n},(_,i)=>i),n+' parts');
 }
 // Values written as ? keep their places: the fifth part gets the fifth value.
 assert.deepEqual(new DatabaseSync(':memory:').prepare(unionAll(Array.from({length:12},()=>'SELECT ? AS n'))).all(...Array.from({length:12},(_,i)=>i*3)).map(r=>r.n),Array.from({length:12},(_,i)=>i*3));
 // The real server, a wall with stickers in a block of thirty-six squares, the overview switched on.
 const w=await wall({LOCAL_PREVIEW:'true'}),some=catalog.filter(s=>committed.s[s.id]).slice(0,40);
 for(let n=0;n<600;n++)put(w,some[n%40].id,3050+(n%60)*98,3050+Math.floor(n/60)*590+(n%7)*11,{size:some[n%40].size,hp:n%3?10:0});
 const get=route=>worker.fetch(new Request('http://127.0.0.1/'+route),w.env,w.ctx);
 // The reader itself, for every count up to a picture's 36 and for every square of the wall at once.
 for(const n of [1,5,6,BATCH_MAX,30,31,36])assert.equal((await readSquares(w.env.DB,tileSquares(9).slice(0,n))).squares.length,n);
 assert.equal((await readSquares(w.env.DB,range(0,SQUARES))).squares.length,SQUARES);
 // The poll, then the most squares one request may name, then the most owners.
 let from=w.sqls.length,first=w.batches.length;
 const rev=await (await get('api/wall/rev')).json();assert.ok(rev.r.length>=BATCH_MAX);
 const squares=await get('api/wall/sq?q='+rev.r.slice(0,BATCH_MAX).map(([id,v])=>id+'.'+v).join(','));
 assert.equal(squares.status,200);assert.equal((await squares.json()).sq.length,BATCH_MAX);assert.equal(BATCH_MAX,20);
 assert.deepEqual(w.batches.slice(first).map(b=>b.length),[4,4],'the poll\'s batch and one batch of four statements for twenty squares');
 assert.equal((await get('api/wall/who?o='+Array.from({length:BATCH_MAX},(_,i)=>'owner-'+i).join(','))).status,200);
 // The overview's run over all of it, the poll again with its list, and one picture by its address.
 assert.equal(await worker.scheduled({cron:'* * * * *'},w.env,w.ctx),undefined);
 clock+=SNAPSHOT_MS;
 const again=await (await get('api/wall/rev')).json();assert.ok(again.ov.t.length>=4);
 const [tile,v]=again.ov.t.find(t=>t[0]===9),picture=await get(`api/wall/ov/1/${tile}?v=${v}&m=${again.ov.m}`);
 assert.equal(picture.status,200);assert.equal(picture.headers.get('Content-Type'),'image/png');
 // A picture in the middle of the wall is read as seven statements in one batch, written as three.
 assert.ok(w.batches.some(b=>b.length===7&&b[0]==='SELECT revision FROM world WHERE id=1'));
 // No batch is long: the longest is the read of a picture's squares.
 assert.equal(Math.max(...w.batches.slice(first).map(b=>b.length)),7);
 // A paste where four squares meet: the game's own reader of the wall joins four squares, its most.
 await get('api/state');w.db.prepare('UPDATE accounts SET inventory=?,revision=revision+1 WHERE id=?').run(JSON.stringify({[some[0].id]:1}),'preview-player');
 const paste=await worker.fetch(new Request('http://127.0.0.1/api/place',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId:crypto.randomUUID(),stickerId:some[0].id,x:20000,y:20000,rotation:0})}),w.env,w.ctx);
 assert.equal(paste.status,200,await paste.clone().text());
 // Everything that was sent, statement by statement.
 const sent=w.sqls.slice(from);let most=1,values=0;
 for(const sql of sent){most=Math.max(most,widest(sql));values=Math.max(values,(sql.match(/\?/g)||[]).length);assert.ok(widest(sql)<=D1.parts,sql.slice(0,120));assert.ok((sql.match(/\?/g)||[]).length<=D1.values,sql.slice(0,120));assert.ok(sql.length<=D1.characters);}
 // The limits were really approached: a UNION of five was sent, a statement of ninety values, and nothing above.
 assert.equal(most,5);assert.equal(values,90);assert.ok(sent.length>100);
 assert.ok(sent.some(sql=>sql.includes('placements_fallen')&&sql.includes('ORDER BY (x-?)*(x-?)')&&widest(sql)===4),'the paste read four squares');
});

test('through the server itself: a paste, the next minute\'s run, the poll with the list, the picture by its address',{skip:!sqlite},async()=>{
 const w=await wall({LOCAL_PREVIEW:'true'}),sticker=catalog.find(s=>committed.s[s.id]&&!s.caseExcluded&&s.rarity==='common'),T=27,x=tileLeft(T)+2000,y=tileTop(T)+2000;
 const get=(route,player='ann')=>worker.fetch(new Request('http://127.0.0.1/'+route,{headers:{'x-preview-user':player}}),w.env,w.ctx);
 const post=(route,body,player='ann')=>worker.fetch(new Request('http://127.0.0.1/'+route,{method:'POST',headers:{'x-preview-user':player,'Content-Type':'application/json'},body:JSON.stringify(body)}),w.env,w.ctx);
 // Before any run: no list, and the counter the poll gives is 0.
 let rev=await (await get('api/wall/rev')).json();assert.deepEqual([rev.ov,rev.p],[null,0]);
 await get('api/state');w.db.prepare('UPDATE accounts SET inventory=?,revision=revision+1 WHERE id=?').run(JSON.stringify({[sticker.id]:1}),'ann');
 const pasted=await (await post('api/place',{requestId:crypto.randomUUID(),stickerId:sticker.id,x,y,rotation:0})).json();
 assert.equal(pasted.placement.stickerId,sticker.id,JSON.stringify(pasted).slice(0,200));
 // The schedule's minute comes: the server's own `scheduled`, which sets the clock and calls the run.
 clock+=MINUTE;assert.equal(await worker.scheduled({cron:'* * * * *',scheduledTime:clock},w.env,w.ctx),undefined);
 rev=await (await get('api/wall/rev')).json();
 assert.match(rev.ov.m,/^[0-9a-f]{8}$/);assert.equal(rev.ov.t.length,1);assert.ok(rev.p>0);assert.equal(rev.p,stateOf(w).pass);
 const [tile,v,checked]=rev.ov.t[0];
 // The picture was drawn from the wall the paste left: its number and its check are the paste's own layer, which is
 // what a page waits for before it stops painting its own fresh paste over the picture.
 assert.deepEqual([tile,v,checked],[T,pasted.placement.layer,pasted.placement.layer]);assert.equal(rev.w,pasted.placement.layer);
 const picture=await get(`api/wall/ov/1/${tile}?v=${v}&m=${rev.ov.m}`,'someone-else');
 assert.equal(picture.status,200);assert.equal(picture.headers.get('Content-Type'),'image/png');assert.equal(picture.headers.get('Cache-Control'),'public, max-age=31536000, immutable');
 assert.equal(picture.headers.get('X-Wall'),'db');assert.equal(picture.headers.get('Set-Cookie'),null);
 // The sticker is in the middle of it, as large as it is on the wall, and the rest of the picture is clear.
 const got=readPng(Buffer.from(await picture.arrayBuffer())).rgba,e=committed.s[sticker.id];let inside=0,outside=0;
 for(let j=0;j<TILE_PX;j++)for(let i=0;i<TILE_PX;i++)if(got[(j*TILE_PX+i)*4+3]){if(Math.abs(i-256)<=e[2]/2+1&&Math.abs(j-256)<=e[3]/2+1)inside++;else outside++;}
 assert.ok(inside>e[2]*e[3]/4,`${inside} pixels of the sticker`);assert.equal(outside,0);
 // Another number, another mark, a picture of an empty part: «не найдено», never kept by a browser.
 for(const route of [`api/wall/ov/1/${tile}?v=${v+1}&m=${rev.ov.m}`,`api/wall/ov/1/${tile}?v=${v}&m=00000000`,`api/wall/ov/1/0?v=${v}&m=${rev.ov.m}`]){const answer=await get(route);assert.equal(answer.status,404,route);assert.equal(answer.headers.get('Cache-Control'),'no-store');}
 // A page that sends back the counters it has is told «the same» in a few bytes, until the list changes.
 assert.equal((await (await get(`api/wall/rev?w=${rev.w}&p=${rev.p}`)).json()).same,1);
 // Switched off again (a rollback): the very next look of the poll says there is no list, and the address is shut.
 w.env.OVERVIEW='off';clock+=SNAPSHOT_MS;
 const off=await (await get(`api/wall/rev?w=${rev.w}&p=${rev.p}`)).json();assert.deepEqual([off.ov,off.p,off.same],[null,0,undefined]);
 assert.equal((await get(`api/wall/ov/1/${tile}?v=${v}&m=${rev.ov.m}`)).status,404);
});

test('a run redraws only what changed: by the sum of the 36 squares, with the picture\'s number kept when the pixels are the same',{skip:!sqlite},async()=>{
 const w=await wall({files:atlasOf(CELLS).files}),T=9;
 // An untouched wall: the run looks, finds nothing, and from then on the list is offered, empty.
 assert.equal(await listOf(w),null);
 const looked=await overviewTick(w.env),mark=looked.mark;
 assert.deepEqual(looked,{ran:true,drawn:0,changed:0,left:0,mark});assert.match(mark,/^[0-9a-f]{8}$/);
 assert.deepEqual(await listOf(w),{m:mark,t:[]});assert.equal(stateOf(w).mark,mark);assert.deepEqual(rowsOf(w),[]);
 // A sticker in the middle of picture 9: only that one is drawn.
 clock+=MINUTE;const first=put(w,'red',...at(T,250,250)),pass=stateOf(w).pass,before=w.sqls.length;
 assert.deepEqual(await overviewTick(w.env),{ran:true,drawn:1,changed:1,left:0,mark});
 // The lock, the look at the squares and the rows, the wall for one picture, the picture written with the counter.
 assert.equal(w.sqls.length-before,1+2+7+3);
 const row=rowOf(w,T),world=w.db.prepare('SELECT revision FROM world WHERE id=1').get().revision;
 assert.deepEqual(rowsOf(w).map(r=>r.id),[T]);
 assert.deepEqual({sig:row.sig,v:row.v,w:row.w,mark:row.mark,drawn_at:row.drawn_at,bytes:row.bytes},{sig:1,v:world,w:world,mark,drawn_at:clock,bytes:kept(w,T).length});
 assert.equal(row.crc,crc32(readPng(kept(w,T)).rgba));assert.equal(stateOf(w).pass,pass+1);
 assert.deepEqual(await listOf(w),{m:mark,t:[[T,world,world]]});
 // Nothing changed: the next run reads the squares and the rows and writes nothing but its own time.
 clock+=MINUTE;let mark2=w.sqls.length;
 assert.deepEqual(await overviewTick(w.env),{ran:true,drawn:0,changed:0,left:0,mark});
 assert.equal(w.sqls.length-mark2,3);assert.equal(stateOf(w).pass,pass+1);assert.equal(stateOf(w).started_at,clock);assert.deepEqual(rowOf(w,T),row);
 // A sticker in a square of the ring that does not reach in: the sum moved, so the picture is drawn again, comes out
 // the same, and keeps its number and its file. Only sig and w say it was checked, and the counter moves for the w.
 clock+=MINUTE;put(w,'red',tileLeft(T)-500,tileTop(T)+1500);const file=kept(w,T);mark2=w.sqls.length;
 const again=await overviewTick(w.env);
 // The neighbour picture got the new sticker; picture 9 was redrawn too.
 assert.equal(again.drawn,2);assert.equal(again.changed,2);
 const checked=rowOf(w,T);
 assert.deepEqual({v:checked.v,crc:checked.crc,bytes:checked.bytes,mark:checked.mark},{v:row.v,crc:row.crc,bytes:row.bytes,mark});
 assert.deepEqual({sig:checked.sig,w:checked.w,drawn_at:checked.drawn_at},{sig:2,w:world+1,drawn_at:clock});
 assert.deepEqual(kept(w,T),file);
 assert.equal(w.sqls.slice(mark2).filter(sql=>sql.startsWith('INSERT INTO overview_png')).length,1,'only the neighbour\'s file was written');
 assert.equal(stateOf(w).pass,pass+3);
 assert.deepEqual((await listOf(w)).t,[[8,world+1,world+1],[T,world,world+1]]);
 // A second sticker in sight: new pixels, a new number, the world's revision as read with the stickers.
 clock+=MINUTE;put(w,'blue',...at(T,260,250));
 assert.equal((await overviewTick(w.env)).changed,1);
 assert.equal(rowOf(w,T).v,world+2);assert.notEqual(rowOf(w,T).crc,row.crc);assert.notDeepEqual(kept(w,T),file);
 // Both taken off: nothing shows, so the picture's file goes, its row stays to say the place was looked at, and the
 // list no longer names it. The number it had is not given to another picture later.
 clock+=MINUTE;take(w,first);w.db.prepare("DELETE FROM placements WHERE sticker_id='blue'").run();bump(w,...at(T,260,250));
 const emptied=stateOf(w).pass;assert.equal((await overviewTick(w.env)).changed,1);
 assert.equal(kept(w,T),null);assert.deepEqual({bytes:rowOf(w,T).bytes,crc:rowOf(w,T).crc,v:rowOf(w,T).v},{bytes:0,crc:0,v:world+2});
 assert.deepEqual((await listOf(w)).t.map(t=>t[0]),[8]);assert.equal(stateOf(w).pass,emptied+1);
 // Still empty after another change there: looked at again, and the list (and so the counter) stays as it is.
 clock+=MINUTE;bump(w,...at(T,260,250));assert.deepEqual(await overviewTick(w.env),{ran:true,drawn:1,changed:0,left:0,mark});assert.equal(stateOf(w).pass,emptied+1);
 // The same sticker back where it was: the same pixels as at the start, and a number higher than any before.
 clock+=MINUTE;put(w,'red',...at(T,250,250));await overviewTick(w.env);
 assert.equal(rowOf(w,T).crc,row.crc);assert.ok(rowOf(w,T).v>world+2);assert.deepEqual(kept(w,T),file);
});

test('the mark: a new epoch or a new atlas redraws every picture; the same pixels keep their number, new pixels get the next',{skip:!sqlite},async()=>{
 const first=atlasOf(CELLS),w=await wall({files:first.files}),T=9;
 put(w,'red',...at(T,250,250));put(w,'green',...at(42,250,250,px(8),px(4)),{size:px(8)});
 await overviewTick(w.env);
 const old=stateOf(w).mark,rows=rowsOf(w),pass=stateOf(w).pass,world=rows[0].w;
 assert.deepEqual(rows.map(r=>[r.id,r.mark]),[[T,old],[42,old]]);
 // The same wall and the same atlas under a new epoch (the launch wipe raises it): every picture is out of date by
 // its mark, is drawn again, and comes out the same. The addresses change by the mark only.
 clock+=MINUTE;overviewForget();w.env.WALL_EPOCH='2';
 const run=await overviewTick(w.env);
 assert.equal(run.drawn,2);assert.notEqual(run.mark,old);assert.match(run.mark,/^[0-9a-f]{8}$/);
 assert.deepEqual(rowsOf(w).map(r=>[r.id,r.mark,r.v,r.crc]),rows.map(r=>[r.id,run.mark,r.v,r.crc]));
 assert.deepEqual(await listOf(w),{m:run.mark,t:[[T,world,world],[42,world,world]]});assert.ok(stateOf(w).pass>pass);
 // The mark is the same in every instance and after every restart: nothing random, nothing of the clock in it.
 clock+=MINUTE;overviewForget();assert.equal((await overviewTick(w.env)).mark,run.mark);
 // A new atlas in which red is drawn otherwise, the wall untouched: picture 9 changes and takes the next number
 // (world.revision has not moved, and a number must never name two pictures); picture 42 is the same and keeps its own.
 clock+=MINUTE;overviewForget();
 const second=atlasOf({...CELLS,red:{w:4,h:4,rgba:[200,0,0,255]}},'00000000000000bb');for(const [name,bytes] of second.files)first.files.set(name,bytes);
 const redrawn=await overviewTick(w.env);
 assert.equal(redrawn.drawn,2);assert.equal(redrawn.changed,1);assert.notEqual(redrawn.mark,run.mark);
 assert.deepEqual(rowsOf(w).map(r=>[r.id,r.mark,r.v,r.w]),[[T,redrawn.mark,world+1,world],[42,redrawn.mark,world,world]]);
 assert.deepEqual(pixel(readPng(kept(w,T)).rgba,250,250),[200,0,0,255]);
 assert.deepEqual(await listOf(w),{m:redrawn.mark,t:[[T,world+1,world],[42,world,world]]});
 // An atlas of another format, or none: the run stops before the database is touched, and says so once.
 clock+=MINUTE;overviewForget();const state=stateOf(w),count=w.sqls.length;
 first.files.set(`/${ATLAS_FOLDER}/index.json`,Buffer.from(JSON.stringify({...second.index,format:ATLAS_FORMAT+1})));
 const lines=await logged(async()=>{assert.deepEqual(await overviewTick(w.env),{ran:false,failed:true});clock+=MINUTE;assert.deepEqual(await overviewTick(w.env),{ran:false,failed:true});});
 assert.equal(lines.length,1);assert.match(lines[0],/StickerWall overview the run: the overview atlas is not of the format/);
 assert.equal(w.sqls.length,count);assert.deepEqual(stateOf(w),state);
 first.files.delete(`/${ATLAS_FOLDER}/index.json`);overviewForget();
 assert.match((await logged(async()=>{await overviewTick(w.env);}))[0],/the overview atlas has no index\.json \(404\)/);assert.equal(w.sqls.length,count);
});

const range=(from,to)=>Array.from({length:to-from},(_,i)=>from+i);
test('a run draws 40 pictures at most and starts none after 12 seconds; the rest come next minute, the longest waiting first, and the list is offered once the wall has been seen whole',{skip:!sqlite},async()=>{
 const w=await wall({files:atlasOf(CELLS).files});
 // Every picture gets one more sticker in sight, so every one of the 64 has new pixels to draw.
 const touch=()=>{for(let id=0;id<TILE_COUNT;id++)put(w,'red',...at(id,100+Math.floor(Math.random()*300),100+Math.floor(Math.random()*300)));};
 const drawnNow=()=>rowsOf(w).filter(r=>r.drawn_at===clock).map(r=>r.id);
 touch();
 const first=await overviewTick(w.env),mark=first.mark;
 assert.deepEqual(first,{ran:true,drawn:RUN_TILES,changed:RUN_TILES,left:TILE_COUNT-RUN_TILES,mark});
 assert.deepEqual(drawnNow(),range(0,40));
 // 24 parts of the wall have stickers and no picture yet: the half-drawn wall is not offered as the wall.
 assert.equal(stateOf(w).mark,'');assert.equal(await listOf(w),null);
 clock+=MINUTE;
 assert.deepEqual(await overviewTick(w.env),{ran:true,drawn:24,changed:24,left:0,mark});
 assert.deepEqual(drawnNow(),range(40,64));
 const list=await listOf(w);assert.equal(list.m,mark);assert.deepEqual(list.t.map(t=>t[0]),range(0,64));
 // 64 entries are a small answer.
 assert.ok(JSON.stringify(list).length<1600);
 // Everything changes again. The 40 drawn first have waited longest and go first; the 24 behind them keep the
 // pictures they have, a minute old, and the list stays.
 clock+=MINUTE;touch();
 assert.deepEqual(await overviewTick(w.env),{ran:true,drawn:40,changed:40,left:24,mark});
 assert.deepEqual(drawnNow(),range(0,40));assert.equal((await listOf(w)).t.length,64);
 // And again before the 24 had their turn: now they are the oldest, so nothing is passed over twice in a row.
 clock+=MINUTE;touch();
 assert.equal((await overviewTick(w.env)).drawn,40);
 assert.deepEqual(drawnNow(),[...range(0,16),...range(40,64)]);
 // Twelve seconds: here every batch takes a second and a half of the clock. The look at the squares is one, a
 // picture is two (the wall read, the row written): four pictures are started before the twelfth second, no fifth.
 const slow=await wall({files:atlasOf(CELLS).files,onBatch(){clock+=1500;}});
 for(let id=0;id<10;id++)put(slow,'red',...at(id,250,250));
 const began=clock,run=await overviewTick(slow.env);
 assert.deepEqual({drawn:run.drawn,left:run.left},{drawn:4,left:6});assert.equal(clock-began,13500);assert.ok(clock-began>RUN_MS);
 assert.deepEqual(rowsOf(slow).map(r=>r.id),range(0,4));
 clock+=MINUTE;
 assert.deepEqual({drawn:(await overviewTick(slow.env)).drawn,ids:rowsOf(slow).map(r=>r.id)},{drawn:4,ids:range(0,8)});
});

test('two runs at once: one works and the others leave; a run that died does not hold up the next minute',{skip:!sqlite},async()=>{
 const w=await wall({files:atlasOf(CELLS).files});
 put(w,'red',...at(9,250,250));
 const runs=await Promise.all([overviewTick(w.env),overviewTick(w.env),overviewTick(w.env)]);
 assert.equal(runs.filter(r=>r.ran).length,1);assert.deepEqual(runs.filter(r=>!r.ran),[{ran:false,busy:true},{ran:false,busy:true}]);
 assert.equal(w.sqls.filter(sql=>sql.startsWith('INSERT INTO overview_png')).length,1);
 // The ones that left asked for the lock and nothing else.
 assert.equal(w.sqls.filter(sql=>sql.startsWith('INSERT INTO overview_state')).length,3);assert.equal(w.sqls.filter(sql=>sql.includes('FROM regions WHERE revision>0')).length,1);
 // Fifty seconds the lock holds, to the millisecond; the schedule's next minute is past it.
 const pass=stateOf(w).pass;
 clock+=LOCK_MS;assert.deepEqual(await overviewTick(w.env),{ran:false,busy:true});assert.equal(stateOf(w).started_at,T0);
 clock+=1;assert.equal((await overviewTick(w.env)).ran,true);assert.equal(stateOf(w).started_at,T0+LOCK_MS+1);
 // A run that took the lock and never finished (the platform stopped it): its picture is drawn by the next one.
 put(w,'red',...at(30,250,250));
 clock+=MINUTE;w.db.prepare('UPDATE overview_state SET started_at=? WHERE id=1').run(clock);
 clock+=MINUTE;assert.equal((await overviewTick(w.env)).drawn,1);assert.ok(kept(w,30));
 // The counter moved once for each picture written and for nothing else.
 assert.equal(stateOf(w).pass,pass+1);
});

test('switched off: the schedule asks nothing of the database or of the folder, and no picture is given out',{skip:!sqlite},async()=>{
 const w=await wall({files:atlasOf(CELLS).files});
 put(w,'red',...at(9,250,250));await overviewTick(w.env);
 const list=await listOf(w),url=address(9,list.t[0][1],list.m);
 assert.equal((await ask(w,url,{ov:list})).status,200);
 put(w,'red',...at(9,300,250));
 for(const value of ['off',undefined,'','ON','true']){
  w.env.OVERVIEW=value;overviewForget();clock+=MINUTE;
  const before=[w.sqls.length,w.asked.length];
  assert.equal(await overviewTick(w.env),undefined);
  const answer=await ask(w,url,{ov:list});
  assert.equal(answer.status,404);assert.equal(answer.headers.get('Cache-Control'),'no-store');
  assert.deepEqual([w.sqls.length,w.asked.length],before,String(value));
 }
 // The list is not offered either, at once: the reader hands it the settings, and it looks at the switch itself.
 w.env.OVERVIEW='off';assert.equal(listOf(w),null);assert.equal(overviewList(rowsOf(w),Date.now(),stateOf(w)),null);
 w.env.OVERVIEW='on';assert.equal(listOf(w).t.length,1);
 // Without the heartbeat it is gone after ten minutes whatever the switch says.
 clock=T0+DEAD_MS+1;assert.equal(listOf(w),null);
 // No database at all (a broken deploy): nothing is asked, nothing is thrown.
 assert.equal(await overviewTick({OVERVIEW:'on'}),undefined);assert.equal((await overviewTile(new Request(url),{OVERVIEW:'on'},null,{ov:list})).status,404);
});

test('a database without the migration: there are no pictures, nothing throws, one line in the log',{skip:!sqlite},async()=>{
 const w=await wall({LOCAL_PREVIEW:'true',files:null,upTo:'0018'});
 put(w,catalog[0].id,...at(9,250,250),{size:catalog[0].size});
 const get=route=>worker.fetch(new Request('http://127.0.0.1/'+route),w.env,w.ctx);
 const lines=await logged(async()=>{
  assert.deepEqual(await overviewTick(w.env),{ran:false,failed:true});
  clock+=MINUTE;assert.deepEqual(await overviewTick(w.env),{ran:false,failed:true});
  // The server's own schedule and its poll, the overview switched on: the wall is read, the list is null.
  clock+=MINUTE;assert.equal(await worker.scheduled({cron:'* * * * *'},w.env,w.ctx),undefined);
  const rev=await (await get('api/wall/rev')).json();
  assert.deepEqual([rev.ov,rev.p,rev.r.length],[null,0,1]);
  // The reader hands the list no rows and no state.
  assert.equal(overviewList([],Date.now(),null,w.env),null);assert.equal(overviewList([],Date.now(),undefined,w.env),null);assert.equal(overviewList(undefined,Date.now(),null,w.env),null);
  for(const route of ['api/wall/ov/1/9?v=2&m=0123abcd','api/wall/ov/1/9','api/wall/ov/1/64?v=2&m=0123abcd']){const answer=await get(route);assert.equal(answer.status,404,route);assert.equal(answer.headers.get('Cache-Control'),'no-store');assert.equal(answer.headers.get('Set-Cookie'),null);}
 });
 assert.equal(lines.length,1);assert.match(lines[0],/^StickerWall overview the run: no such table: overview_state$/);
 // Even a snapshot that names a picture (the real one cannot) is answered «не найдено», not with a fault.
 const forged=await logged(async()=>{const answer=await ask(w,address(9,2,'0123abcd'),{ov:{m:'0123abcd',t:[[9,2,2]]}});assert.equal(answer.status,404);assert.deepEqual(await answer.json(),{error:'Не найдено'});});
 assert.equal(forged.length,1);assert.match(forged[0],/a picture: no such table/);
 // The game's own tables are as they were.
 assert.equal(w.db.prepare('SELECT count(*) AS n FROM placements').get().n,1);
 assert.deepEqual(w.db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'overview%'").all(),[]);
});

test('the list for the poll: pictures by number, nothing while it is switched off, while there is no whole pass or after ten minutes without a run',()=>{
 // The rows as the reader hands them: every column of overview_tiles, by id. A row with no bytes is a part of the
 // wall that was looked at and found empty: it is not a picture.
 const row=(id,v,w,bytes=100)=>({id,sig:1,v,w,crc:5,mark:'0123abcd',drawn_at:T0,bytes}),rows=[row(3,10,12),row(7,4,12,0),row(9,20,20)];
 const state={id:1,pass:5,started_at:T0,mark:'0123abcd'},on={OVERVIEW:'on'};
 assert.deepEqual(overviewList(rows,T0+1000,state,on),{m:'0123abcd',t:[[3,10,12],[9,20,20]]});
 // No picture anywhere: an empty wall, truthfully.
 assert.deepEqual(overviewList([],T0,state,on),{m:'0123abcd',t:[]});assert.deepEqual(overviewList([row(7,4,12,0)],T0,state,on),{m:'0123abcd',t:[]});
 // Switched off, or no settings at all.
 for(const env of [{OVERVIEW:'off'},{},undefined,null,{OVERVIEW:'ON'}])assert.equal(overviewList(rows,T0,state,env),null);
 // No state: no run yet, or the database has not had the migration.
 for(const nothing of [null,undefined,{}])assert.equal(overviewList(rows,T0,nothing,on),null);
 // No mark: no run has seen the whole wall. (A state row from a table made without the column has none either.)
 assert.equal(overviewList(rows,T0,{...state,mark:''},on),null);assert.equal(overviewList(rows,T0,{id:1,pass:5,started_at:T0},on),null);
 // The dead-man rule, to the millisecond. A reader whose clock is a little behind the schedule's still lists.
 assert.ok(overviewList(rows,T0+DEAD_MS,state,on));assert.equal(overviewList(rows,T0+DEAD_MS+1,state,on),null);assert.ok(overviewList(rows,T0-3000,state,on));
 assert.equal(overviewList(rows,T0,{...state,started_at:0},on),null);assert.equal(overviewList(rows,NaN,state,on),null);assert.equal(overviewList(rows,undefined,state,on),null);
});

test('one picture by its address: only what the list names now is answered, with the headers of a file that never changes; anything else is «не найдено» before the database is asked',{skip:!sqlite},async()=>{
 const w=await wall({files:atlasOf(CELLS).files}),T=9;
 put(w,'red',...at(T,250,250));put(w,'red',...at(20,5,5));
 await overviewTick(w.env);
 const list=listOf(w),snapshot=snapshotOf(w),v=list.t.find(t=>t[0]===T)[1],m=list.m;
 assert.deepEqual(Object.keys(snapshot),['at','w','r','revOf','rText','state','tiles','pass','ov','p','ovText']);
 assert.deepEqual(list.t.map(t=>t[0]),[T,20]);
 let before=w.sqls.length;
 const good=await ask(w,address(T,v,m),snapshot),bytes=Buffer.from(await good.arrayBuffer());
 assert.equal(good.status,200);
 assert.deepEqual(Object.fromEntries(good.headers),{'cache-control':'public, max-age=31536000, immutable','content-security-policy':"default-src 'none'; sandbox",'content-type':'image/png','cross-origin-resource-policy':'same-origin','x-content-type-options':'nosniff','x-wall':'db'});
 assert.deepEqual(bytes,kept(w,T));assert.deepEqual(pixel(readPng(bytes).rgba,250,250),RED);
 assert.equal(w.sqls.length-before,1,'one read');
 // The list itself in place of the snapshot is understood as well.
 assert.equal((await ask(w,address(T,v,m),list)).status,200);
 before=w.sqls.length;
 const base=`https://wall.example/api/wall/ov`,query=`?v=${v}&m=${m}`;
 const wrong=[address(T,v+1,m),address(T,v-1,m),address(T,v,'00000000'),address(T,v,m.slice(0,7)),address(T,v,m+'0'),address(T,v,m.replace(/[a-f]/,c=>c.toUpperCase())+(/[a-f]/.test(m)?'':'x')),
  address(21,v,m),address(63,v,m),address(64,v,m),address(100,v,m),address('09',v,m),address('-1',v,m),address('9x',v,m),address('9.0',v,m),address('%39',v,m),
  address(T,'0'+v,m),address(T,v+'.0',m),address(T,v+'e0',m),address(T,' '+v,m),address(T,'',m),address(T,v,''),address(T,'9'.repeat(17),m),
  `${base}/1/${T}`,`${base}/1/${T}?m=${m}`,`${base}/1/${T}?v=${v}`,`${base}/2/${T}${query}`,`${base}/0/${T}${query}`,`${base}/1/${T}/${query}`,`${base}/1/${query}`,`${base}/${T}${query}`,`${base}/1/${T}/x${query}`,`https://wall.example/api/wall/ov/1/${T}?v=999&v=${v}&m=${m}`];
 for(const url of wrong){
  const answer=await ask(w,url,snapshot);
  assert.equal(answer.status,404,url);assert.equal(answer.headers.get('Cache-Control'),'no-store',url);assert.equal(answer.headers.get('X-Content-Type-Options'),'nosniff');assert.deepEqual(await answer.json(),{error:'Не найдено'});
 }
 for(const method of ['POST','PUT','DELETE','HEAD'])assert.equal((await ask(w,address(T,v,m),snapshot,{method})).status,404,method);
 // A snapshot that offers nothing, or not this picture, or another mark.
 for(const nothing of [null,undefined,{},{ov:null},{ov:{m,t:[]}},{ov:{m,t:[[20,v,v]]}},{ov:{m:'ffffffff',t:list.t}},{ov:{m}},'text',7])assert.equal((await ask(w,address(T,v,m),nothing)).status,404,JSON.stringify(nothing));
 assert.equal(w.sqls.length,before,'none of these reached the database');
 // The picture was redrawn since the snapshot was read: its old address is not answered, and not kept by anyone.
 clock+=MINUTE;put(w,'blue',...at(T,260,250));await overviewTick(w.env);
 before=w.sqls.length;
 const stale=await ask(w,address(T,v,m),snapshot);
 assert.equal(stale.status,404);assert.equal(stale.headers.get('Cache-Control'),'no-store');assert.equal(w.sqls.length-before,1);
 // Many pages ask for the new one in the same moment: one read serves them all.
 const fresh=await listOf(w),v2=fresh.t.find(t=>t[0]===T)[1];assert.ok(v2>v);
 before=w.sqls.length;
 const crowd=await Promise.all(Array.from({length:60},()=>ask(w,address(T,v2,m),{ov:fresh})));
 assert.ok(crowd.every(r=>r.status===200));assert.equal(w.sqls.length-before,1);
 for(const r of crowd.slice(0,3))assert.deepEqual(Buffer.from(await r.arrayBuffer()),kept(w,T));
 // A row that is not a picture written by this code is not handed out.
 w.db.prepare("UPDATE overview_png SET png='PHNjcmlwdD4=' WHERE id=?").run(T);assert.equal((await ask(w,address(T,v2,m),{ov:fresh})).status,404);
});

test('the edge\'s store: a picture is kept under an address made from the three checked values and from nothing else',{skip:!sqlite},async()=>{
 const w=await wall({files:atlasOf(CELLS).files}),T=9,store=new Map(),waits=[],ctx={waitUntil:p=>waits.push(p)};
 put(w,'red',...at(T,250,250));await overviewTick(w.env);
 const list=await listOf(w),v=list.t[0][1],m=list.m,url=address(T,v,m),go=(u,snapshot={ov:list},c=ctx)=>overviewTile(new Request(u),w.env,c,snapshot);
 globalThis.caches={default:{async match(request){const hit=store.get(request.url);return hit?new Response(hit.body,{headers:hit.headers}):undefined;},async put(request,response){store.set(request.url,{body:Buffer.from(await response.arrayBuffer()),headers:[...response.headers]});}}};
 try{
  // Wrong addresses and junk leave nothing behind.
  for(const bad of [address(T,v+1,m),address(T,v,'00000000'),address(64,v,m)])assert.equal((await go(bad)).status,404);
  await Promise.all(waits);assert.equal(store.size,0);
  let before=w.sqls.length;
  const first=await go(url+'&junk=1&m=zzzz&utm=x');await Promise.all(waits);
  assert.equal(first.status,200);assert.equal(first.headers.get('X-Wall'),'db');assert.equal(w.sqls.length-before,1);
  assert.deepEqual([...store.keys()],[url]);
  assert.deepEqual(Object.fromEntries(store.get(url).headers),{'cache-control':'public, max-age=31536000, immutable','content-security-policy':"default-src 'none'; sandbox",'content-type':'image/png','cross-origin-resource-policy':'same-origin','x-content-type-options':'nosniff'});
  // From now on this data centre answers without the database, whatever is added to the address.
  before=w.sqls.length;
  for(const again of [url,url+'&x=1',url+'&v=5']){const answer=await go(again);assert.equal(answer.status,200);assert.equal(answer.headers.get('X-Wall'),'edge');assert.equal(answer.headers.get('Cache-Control'),'public, max-age=31536000, immutable');assert.deepEqual(Buffer.from(await answer.arrayBuffer()),kept(w,T));}
  // A picture cannot have changed under its address, so a kept one is good even when the list has moved on.
  assert.equal((await go(url,{ov:null})).status,200);
  assert.equal(w.sqls.length,before);assert.equal(store.size,1);
  // Switched off, nothing is given out, kept or not.
  w.env.OVERVIEW='off';assert.equal((await go(url)).status,404);w.env.OVERVIEW='on';
  // A store that fails is no reason not to answer; neither is the lack of a place to finish the keeping in.
  store.clear();globalThis.caches={default:{async match(){throw Error('down');},async put(){throw Error('down');}}};
  assert.equal((await go(url,{ov:list},null)).status,200);assert.equal((await go(url,{ov:list},undefined)).status,200);
 }finally{delete globalThis.caches;}
 // And with no store at all (a test, a local run) it is the database every time.
 const before=w.sqls.length;assert.equal((await go(url)).headers.get('X-Wall'),'db');assert.equal(w.sqls.length-before,1);
});

test('ten minutes without a run: the pictures are not offered, and come back only when a run has seen the wall whole again',{skip:!sqlite},async()=>{
 const w=await wall({files:atlasOf(CELLS).files});
 const touch=()=>{for(let id=0;id<TILE_COUNT;id++)put(w,'red',...at(id,100+Math.floor(Math.random()*300),100+Math.floor(Math.random()*300)));};
 touch();await overviewTick(w.env);clock+=MINUTE;const mark=(await overviewTick(w.env)).mark;
 assert.equal((await listOf(w)).t.length,64);
 // Quiet minutes: the heartbeat moves, the counter and the list do not.
 const pass=stateOf(w).pass,list=await listOf(w);
 for(let n=0;n<3;n++){clock+=MINUTE;assert.deepEqual(await overviewTick(w.env),{ran:true,drawn:0,changed:0,left:0,mark});}
 assert.equal(stateOf(w).pass,pass);assert.deepEqual(await listOf(w),list);
 // The schedule stops. Ten minutes later, to the millisecond, the list is withdrawn.
 clock+=DEAD_MS;assert.deepEqual(await listOf(w),list);clock+=1;assert.equal(await listOf(w),null);
 // Meanwhile the whole wall has changed. The first run back draws 40; the 24 it leaves were last looked at before
 // the silence, so the wall is still not offered. The counter has moved: the poll will read the state again.
 touch();
 assert.deepEqual(await overviewTick(w.env),{ran:true,drawn:40,changed:40,left:24,mark});
 assert.equal(stateOf(w).mark,'');assert.equal(await listOf(w),null);assert.ok(stateOf(w).pass>pass);
 clock+=MINUTE;assert.equal((await overviewTick(w.env)).left,0);
 assert.equal(stateOf(w).mark,mark);assert.equal((await listOf(w)).t.length,64);
 // A silence over a wall nobody touched: the first run back finds nothing to draw, the same pictures are offered
 // again at once, and the counter moves so that every reader learns of it.
 const quiet=stateOf(w).pass,same=await listOf(w);
 clock+=DEAD_MS+5;assert.equal(await listOf(w),null);
 assert.deepEqual(await overviewTick(w.env),{ran:true,drawn:0,changed:0,left:0,mark});
 assert.deepEqual(await listOf(w),same);assert.ok(stateOf(w).pass>quiet);
});

test('the migration adds three tables and nothing else; the switch is on (the paid plan since 12 October 2026); the wipe is a file nobody runs',{skip:!sqlite},async()=>{
 const sql=await readFile('drizzle/0018_overview.sql','utf8'),bare=sql.replace(/^--.*$/gm,'');
 assert.equal((bare.match(/\bCREATE TABLE\b/g)||[]).length,3);assert.equal((bare.match(/\bCREATE\b/g)||[]).length,3);assert.ok(!/\b(UPDATE|DELETE|DROP|ALTER|INSERT|INDEX|TRIGGER)\b/i.test(bare));
 const w=await wall({files:atlasOf(CELLS).files}),columns=table=>w.db.prepare(`PRAGMA table_info(${table})`).all().map(c=>[c.name,c.type,c.notnull,c.dflt_value,c.pk]);
 assert.deepEqual(columns('overview_tiles'),[['id','INTEGER',1,null,1],['sig','INTEGER',1,null,0],['v','INTEGER',1,null,0],['w','INTEGER',1,null,0],['crc','INTEGER',1,'0',0],['mark','TEXT',1,null,0],['drawn_at','INTEGER',1,null,0],['bytes','INTEGER',1,'0',0]]);
 assert.deepEqual(columns('overview_png'),[['id','INTEGER',1,null,1],['png','TEXT',1,null,0]]);
 assert.deepEqual(columns('overview_state'),[['id','INTEGER',1,null,1],['pass','INTEGER',1,'0',0],['started_at','INTEGER',1,'0',0],['mark','TEXT',1,"''",0]]);
 const schema=await readFile('db/schema.ts','utf8');
 for(const piece of ["sqliteTable('overview_tiles'","sqliteTable('overview_png'","sqliteTable('overview_state'","integer('drawn_at')","integer('started_at')"])assert.ok(schema.includes(piece),piece);
 // The configuration: every minute, switched off, epoch one, the test period's balance left as it was, and the test cashier on until Robokassa (pay.js).
 const config=JSON.parse((await readFile('wrangler.jsonc','utf8')).replace(/^\s*\/\/.*$/gm,''));
 assert.deepEqual(config.vars,{START_BALANCE:'50000',OVERVIEW:'on',WALL_EPOCH:'1',PAY_TEST:'on'});assert.deepEqual(config.triggers,{crons:['* * * * *']});
 assert.equal(overviewOn(config.vars),true);
 // The wipe: the design's statements, a warning, and no command, script or test that runs the file on a real database.
 const wipe=await readFile('scripts/wipe-wall.sql','utf8'),statements=wipe.replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean);
 assert.match(wipe,/ONLY ON THE OWNER'S WORD/);
 assert.deepEqual(statements,['UPDATE regions SET revision=revision+1','INSERT INTO world (id,revision) VALUES (1,1) ON CONFLICT(id) DO UPDATE SET revision=revision+1','DELETE FROM placements','DELETE FROM overview_png','DELETE FROM overview_tiles','UPDATE overview_state SET pass=pass+1']);
 assert.ok(!/\b(BEGIN|COMMIT)\b/.test(wipe.replace(/^--.*$/gm,'')));
 assert.ok(!(await readFile('package.json','utf8')).includes('wipe'));
 for(const file of (await readdir('scripts')).filter(f=>f.endsWith('.mjs')))assert.ok(!(await readFile('scripts/'+file,'utf8')).includes('wipe-wall'),file);
 // What it does, on this test's own database in memory: the squares' revisions go up and never back to zero, the
 // stickers and the pictures go, the counter moves; the next run looks at every touched place and finds it empty.
 put(w,'red',...at(9,250,250));put(w,'red',...at(40,250,250));await overviewTick(w.env);
 const before={regions:w.db.prepare('SELECT id,revision FROM regions ORDER BY id').all().map(r=>[r.id,r.revision]),world:w.db.prepare('SELECT revision FROM world').get().revision,pass:stateOf(w).pass};
 assert.equal((await listOf(w)).t.length,2);
 w.db.exec(wipe);
 assert.deepEqual(w.db.prepare('SELECT id,revision FROM regions ORDER BY id').all().map(r=>[r.id,r.revision]),before.regions.map(([id,revision])=>[id,revision+1]));
 assert.equal(w.db.prepare('SELECT revision FROM world').get().revision,before.world+1);assert.equal(stateOf(w).pass,before.pass+1);
 for(const table of ['placements','overview_png','overview_tiles'])assert.equal(w.db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n,0,table);
 assert.deepEqual((await listOf(w)).t,[]);
 clock+=MINUTE;const after=await overviewTick(w.env);
 assert.deepEqual({drawn:after.drawn,changed:after.changed},{drawn:2,changed:0});assert.deepEqual(rowsOf(w).map(r=>[r.id,r.bytes]),[[9,0],[40,0]]);assert.deepEqual((await listOf(w)).t,[]);
});

// --- the atlas ----------------------------------------------------------------------------------------------------
test('the committed atlas: every wall sticker is in it or listed as absent, every picture lies inside its file and is as large as the sticker',async()=>{
 const state=await checkAtlas('public'),stickers=[...catalog,...retired];
 assert.deepEqual(COVERS,['all','local']);
 assert.equal(state.cover,'all');assert.equal(state.partial,false);assert.equal(state.of,stickers.length);assert.equal(state.mark,committed.mark);
 assert.equal(state.stickers+state.absent,stickers.length);assert.equal(new Set(stickers.map(s=>s.id)).size,stickers.length);
 assert.deepEqual([committed.format,committed.scale,committed.per],[ATLAS_FORMAT,OVERVIEW_SCALE,ATLAS_PER_FILE]);assert.match(committed.mark,/^[0-9a-f]{16}$/);
 const used=committed.files.map(()=>[]);
 for(const s of stickers){
  const e=committed.s[s.id];
  assert.equal(!!e,!(s.id in committed.absent),s.id);
  if(!e)continue;
  const [file,offset,w,h,sw,sh]=e;
  // The longer side is the sticker's size in pixels; the shorter follows the picture's own shape.
  assert.equal(Math.max(w,h),overviewPixels(s.size),s.id);
  assert.deepEqual([w,h],[overviewPixels(sw*s.size/Math.max(sw,sh)),overviewPixels(sh*s.size/Math.max(sw,sh))],s.id);
  assert.ok(Number.isInteger(offset)&&offset>=0&&offset%4===0&&offset+w*h*4<=committed.bytes[file],s.id);
  used[file].push([offset,offset+w*h*4]);
 }
 // No two pictures share a byte, no byte is nobody's, and the files are as long as the index says.
 for(const [n,spans] of used.entries()){
  spans.sort((a,b)=>a[0]-b[0]);let end=0;
  for(const [from,to] of spans){assert.equal(from,end,committed.files[n]);end=to;}
  assert.equal(end,committed.bytes[n]);assert.equal((await readFile(`public/${ATLAS_FOLDER}/${committed.files[n]}`)).length,end,committed.files[n]);
  assert.ok(spans.length<=ATLAS_PER_FILE);assert.ok(end<25*1024*1024,'under the static asset limit');
 }
 assert.equal(committed.files.length,Math.ceil(state.stickers/ATLAS_PER_FILE));
 assert.deepEqual((await readdir(`public/${ATLAS_FOLDER}`)).filter(f=>f!=='.DS_Store').sort(),[...committed.files,'index.json'].sort());
 // Colours are kept multiplied by opacity: none exceeds its pixel's opacity.
 const sheet=await readFile(`public/${ATLAS_FOLDER}/${committed.files[0]}`);
 for(let o=0;o<sheet.length;o+=4)if(sheet[o]>sheet[o+3]||sheet[o+1]>sheet[o+3]||sheet[o+2]>sheet[o+3])assert.fail('byte '+o);
 // The stickers without a picture are few, each with its reason.
 assert.ok(state.absent<stickers.length/50,`${state.absent} absent`);
 for(const reason of Object.values(committed.absent))assert.match(reason,/^(gone 4\d\d|answer \d+|no connection|no answer in 30 s|cannot be read: .+|the file is not there|no size|not four channels|\d+ bytes)$/);
 // The mark is made from the catalog and the local pictures alone: the same on any machine.
 assert.equal(await atlasMark(path.resolve('public'),coveredBy(await wallStickers('public'),'all'),'all'),committed.mark);
});

const tmp=await mkdtemp(path.join(tmpdir(),'sticker-atlas-'));
test.after(()=>rm(tmp,{recursive:true,force:true}));
// A small site of its own. Its pictures are written by the module's own PNG encoder, so the tool's decoder (the same
// one a browser's is built on) reads what the server writes.
const block=(w,h,paint)=>pngOf(Uint8Array.from({length:w*h*4},(_,i)=>paint(Math.floor(i/4)%w,Math.floor(i/4/w))[i%4]),w,h);
const sticker=(id,url,size,more={})=>({id,name:id,url,rarity:'common',size,...more});
async function mini(name){
 const root=path.join(tmp,name),from=path.join(root,'public');
 await mkdir(path.join(from,'assets'),{recursive:true});
 await writeFile(path.join(from,'assets/a.png'),await block(32,32,()=>RED));
 await writeFile(path.join(from,'assets/b.png'),await block(64,32,x=>x<32?GREEN:BLANK));
 await writeFile(path.join(from,'assets/c.png'),await block(32,32,()=>[0,0,255,128]));
 await writeFile(path.join(from,'assets/e.png'),'not a picture at all');
 const stickers=[sticker('a','/assets/a.png',92),sticker('b','/assets/b.png',124),sticker('c','/assets/c.png?v=2',172),sticker('d','/assets/d.png',92),sticker('e','/assets/e.png',92),sticker('r','https://pictures.example/r/4x.webp',92),sticker('q','https://pictures.example/q/4x.webp',92)];
 await writeFile(path.join(from,'catalog.json'),JSON.stringify(stickers));
 await writeFile(path.join(from,'retired-catalog.json'),JSON.stringify([sticker('z','/assets/a.png',264),sticker('a','/assets/c.png',92)]));
 return {root,from,cache:path.join(root,'cache'),stickers,index:async()=>JSON.parse(await readFile(path.join(from,ATLAS_FOLDER,'index.json'),'utf8')),sheet:n=>readFile(path.join(from,ATLAS_FOLDER,String(n).padStart(3,'0')+'.bin'))};
}

test('the tool on local pictures: an atlas honestly marked partial, checked against the catalog and against itself',async()=>{
 const site=await mini('local'),made=await makeAtlas({from:site.from,cover:'local',cache:site.cache,log(){}}),index=await site.index(),sheet=await site.sheet(0);
 assert.deepEqual({cover:made.cover,partial:made.partial,stickers:made.stickers,absent:made.absent,of:made.of,files:made.files},{cover:'local',partial:true,stickers:4,absent:2,of:8,files:1});
 // The catalog's order, then the retired ones; an id listed twice is the first one. The two on another site are
 // not this atlas's business: neither in it nor absent from it.
 assert.deepEqual(Object.keys(index.s),['a','b','c','z']);assert.deepEqual(index.absent,{d:'the file is not there',e:index.absent.e});assert.match(index.absent.e,/^cannot be read: /);
 assert.deepEqual(index.s.a,[0,0,12,12,32,32]);assert.deepEqual(index.s.b,[0,576,16,8,64,32]);assert.deepEqual(index.s.c,[0,1088,22,22,32,32]);assert.deepEqual(index.s.z,[0,3024,34,34,32,32]);
 assert.equal(sheet.length,3024+34*34*4);assert.deepEqual(index.bytes,[sheet.length]);
 // Opaque red stays red; the picture that is green on the left and clear on the right is still that way round;
 // half-clear blue is kept multiplied by its opacity.
 for(let o=0;o<576;o+=4)assert.deepEqual([...sheet.subarray(o,o+4)],RED);
 const b=(x,y)=>[...sheet.subarray(576+(y*16+x)*4,576+(y*16+x)*4+4)];
 // (Shrinking blurs the border between the halves a little, so the columns next to it are left alone.)
 for(let y=0;y<8;y++){for(let x=0;x<4;x++)assert.deepEqual(b(x,y),GREEN);for(let x=12;x<16;x++)assert.deepEqual(b(x,y),BLANK);assert.ok(b(6,y)[1]>200&&b(9,y)[3]<60);}
 for(let o=1088;o<3024;o+=4)assert.deepEqual([...sheet.subarray(o,o+4)],HALF_BLUE);
 // The server draws from it.
 const picture=drawTile(0,[{id:'p',sticker_id:'z',x:2000,y:2000,size:264,layer:1}],index,[sheet]);
 assert.deepEqual(pixel(picture,256,256),RED);assert.deepEqual(pixel(picture,256-17,256-17),RED);assert.deepEqual(pixel(picture,256+17,256),BLANK);
 // The check passes, and says the atlas is partial. Nothing is left beside the sources.
 assert.deepEqual(await checkAtlas(site.from),{cover:'local',partial:true,mark:index.mark,stickers:4,absent:2,of:8,files:1,bytes:sheet.length});
 assert.deepEqual((await readdir(site.root)).sort(),['public']);
 // Made again from the same sources it is the same, byte for byte.
 const text=await readFile(path.join(site.from,ATLAS_FOLDER,'index.json'));await makeAtlas({from:site.from,cover:'local',cache:site.cache,log(){}});
 assert.deepEqual(await readFile(path.join(site.from,ATLAS_FOLDER,'index.json')),text);assert.deepEqual(await site.sheet(0),sheet);
 // A change among the stickers it does not cover leaves it good: that is what "partial" says.
 const write=list=>writeFile(path.join(site.from,'catalog.json'),JSON.stringify(list));
 await write([...site.stickers,sticker('n','https://pictures.example/n/4x.webp',92)]);assert.equal((await checkAtlas(site.from)).of,9);
 // Anything it does cover: a size, an address, a cut, a new sticker, one removed, a picture redrawn under its name.
 const stale=/does not match the catalog it claims to cover \("local"\)[^]*npm run atlas/;
 await write(site.stickers.map(s=>s.id==='a'?{...s,size:124}:s));await assert.rejects(checkAtlas(site.from),stale);
 await write(site.stickers.map(s=>s.id==='c'?{...s,url:'/assets/c.png?v=3'}:s));await assert.rejects(checkAtlas(site.from),stale);
 await write(site.stickers.map(s=>s.id==='b'?{...s,renderBounds:{x:0,y:0,width:32,height:32,sourceWidth:64,sourceHeight:32}}:s));await assert.rejects(checkAtlas(site.from),stale);
 await write([...site.stickers,sticker('new','/assets/a.png',92)]);await assert.rejects(checkAtlas(site.from),stale);
 await write(site.stickers.filter(s=>s.id!=='b'));await assert.rejects(checkAtlas(site.from),stale);
 await write(site.stickers);await checkAtlas(site.from);
 await writeFile(path.join(site.from,'assets/a.png'),await block(32,32,()=>GREEN));await assert.rejects(checkAtlas(site.from),stale);
 await writeFile(path.join(site.from,'assets/a.png'),await block(32,32,()=>RED));await checkAtlas(site.from);
 // The picture that was missing turns up: the atlas listed it as absent, and is stale now.
 await writeFile(path.join(site.from,'assets/d.png'),await block(8,8,()=>RED));await assert.rejects(checkAtlas(site.from),stale);await rm(path.join(site.from,'assets/d.png'));
 // The atlas against itself: a file cut short, a file too many, an index edited by hand.
 const folder=path.join(site.from,ATLAS_FOLDER),save=name=>readFile(path.join(folder,name)),put=(name,bytes)=>writeFile(path.join(folder,name),bytes),good=await save('index.json');
 await put('000.bin',sheet.subarray(0,sheet.length-4));await assert.rejects(checkAtlas(site.from),/000\.bin is \d+ bytes, its pictures add up to/);await put('000.bin',sheet);
 await put('notes.txt','x');await assert.rejects(checkAtlas(site.from),/notes\.txt is not a file of the atlas/);await rm(path.join(folder,'notes.txt'));
 const edit=async(change,message)=>{const index=JSON.parse(good);change(index);await put('index.json',JSON.stringify(index));await assert.rejects(checkAtlas(site.from),message);};
 await edit(i=>{delete i.s.z;},/z is neither in the atlas nor listed as absent/);
 await edit(i=>{i.absent.a='gone 404';},/a is both in the atlas and listed as absent/);
 await edit(i=>{i.s.r=[0,0,1,1,1,1];},/holds r, which is not a sticker it covers/);
 await edit(i=>{i.s.b[1]+=4;},/entry of b makes no sense/);
 await edit(i=>{i.s.b[2]=0;},/entry of b makes no sense/);
 await edit(i=>{i.cover='all';},/does not match the catalog it claims to cover \("all"\)/);
 await edit(i=>{i.cover='most';},/another format/);
 await edit(i=>{i.format++;},/another format/);
 await edit(i=>{i.mark='0'.repeat(16);},stale);
 await put('index.json',good);await checkAtlas(site.from);
 await rm(folder,{recursive:true});await assert.rejects(checkAtlas(site.from),/overview-atlas\/index\.json is not there[^]*npm run atlas/);
});

test('the tool with pictures from another site: asked for only with the flag, kept, never asked for twice; a refusing site stops the run',async()=>{
 const site=await mini('all'),a=await readFile(path.join(site.from,'assets/a.png')),asked=[];
 // Without the flag it does not touch the network, says what to do, and writes nothing.
 await assert.rejects(makeAtlas({from:site.from,cover:'all',cache:site.cache,fetcher(){assert.fail('the network was touched');},log(){}}),/2 pictures are neither in public\/ nor in cache\/[^]*--download[^]*--local/);
 await assert.rejects(readFile(path.join(site.from,ATLAS_FOLDER,'index.json')));
 await assert.rejects(makeAtlas({from:site.from,cover:'most',cache:site.cache}),/cover is "all" or "local"/);
 // r is there at the second asking, q is gone at its source.
 const fetcher=async(url,init)=>{
  asked.push(url);assert.equal(init.headers['User-Agent'],AGENT);assert.equal(init.redirect,'follow');assert.ok(init.signal);
  if(url.includes('/q/'))return new Response('',{status:404});
  return asked.filter(u=>u===url).length<2?new Response('',{status:502}):new Response(a,{headers:{'Content-Type':'image/webp'}});
 };
 const made=await makeAtlas({from:site.from,cover:'all',cache:site.cache,fetchMissing:true,pause:1,fetcher,log(){}}),index=await site.index();
 assert.deepEqual({cover:made.cover,partial:made.partial,stickers:made.stickers,absent:made.absent,of:made.of},{cover:'all',partial:false,stickers:5,absent:3,of:8});
 assert.deepEqual(made.fetched,{got:1,bytes:a.length,missed:1});
 assert.deepEqual(asked.sort(),['https://pictures.example/q/4x.webp','https://pictures.example/r/4x.webp','https://pictures.example/r/4x.webp']);
 assert.deepEqual(Object.keys(index.s),['a','b','c','r','z']);assert.deepEqual(index.absent,{q:'gone 404',d:'the file is not there',e:index.absent.e});assert.deepEqual(index.s.r.slice(2),[12,12,32,32]);
 assert.deepEqual((await readdir(site.cache)).sort(),['gone.json','r.webp']);assert.deepEqual(await readFile(path.join(site.cache,'r.webp')),a);
 assert.deepEqual(JSON.parse(await readFile(path.join(site.cache,'gone.json'),'utf8')),{q:'gone 404'});
 await checkAtlas(site.from);
 // Again: r comes from the cache; only the one that could not be had is asked for anew.
 const text=await readFile(path.join(site.from,ATLAS_FOLDER,'index.json'));
 asked.length=0;await makeAtlas({from:site.from,cover:'all',cache:site.cache,fetchMissing:true,pause:1,fetcher,log(){}});
 assert.deepEqual(asked,['https://pictures.example/q/4x.webp']);
 // Without the flag the network is not touched at all: what the site said it does not have is remembered as gone,
 // and the atlas comes out the same, byte for byte. A picture nobody has asked for yet still stops the run.
 const quiet=await makeAtlas({from:site.from,cover:'all',cache:site.cache,fetcher(){assert.fail('the network was touched');},log(){}});
 assert.equal(quiet.fetched,null);assert.deepEqual(await readFile(path.join(site.from,ATLAS_FOLDER,'index.json')),text);assert.equal((await site.index()).absent.q,'gone 404');
 await writeFile(path.join(site.from,'catalog.json'),JSON.stringify([...site.stickers,sticker('fresh','https://pictures.example/fresh/4x.webp',92)]));
 await assert.rejects(makeAtlas({from:site.from,cover:'all',cache:site.cache,fetcher(){assert.fail('the network was touched');},log(){}}),/1 pictures are neither[^]*fresh\/4x\.webp/);
 await writeFile(path.join(site.from,'catalog.json'),JSON.stringify(site.stickers));await makeAtlas({from:site.from,cover:'all',cache:site.cache,log(){}});
 // A site that refuses everything: the run stops after a fixed number of refusals in a row, having asked no more
 // than that, and the atlas made before is still there, whole.
 const before=await readFile(path.join(site.from,ATLAS_FOLDER,'index.json'));let refused=0;
 await writeFile(path.join(site.from,'catalog.json'),JSON.stringify([...site.stickers,...Array.from({length:40},(_,i)=>sticker('m'+i,`https://pictures.example/m${i}/4x.webp`,92))]));
 await assert.rejects(makeAtlas({from:site.from,cover:'all',cache:site.cache,fetchMissing:true,pause:1,fetcher:async()=>{refused++;return new Response('',{status:429,headers:{'Retry-After':'0'}});},log(){}}),/keeps refusing[^]*nothing was written/);
 assert.equal(refused,25);assert.deepEqual(await readFile(path.join(site.from,ATLAS_FOLDER,'index.json')),before);
 assert.deepEqual((await readdir(site.root)).sort(),['cache','public']);
 // How it asks: a few at a time, not faster than a set pace, and under the project's name, nobody's own.
 assert.ok(PARALLEL<=PARALLEL_MAX&&PARALLEL_MAX===16);assert.equal(PER_SECOND,25);assert.ok(!/@|\d{3}/.test(AGENT));
 let flying=0,most=0;const many=Array.from({length:80},(_,i)=>sticker('k'+i,`https://pictures.example/k${i}/4x.webp`,92));
 const got=await download(many,path.join(site.root,'cache2'),{parallel:99,perSecond:2000,pause:1,fetcher:async()=>{most=Math.max(most,++flying);await new Promise(r=>setTimeout(r,3));flying--;return new Response(a);},log(){}});
 assert.equal(got.got,80);assert.equal(got.missed.size,0);assert.ok(most<=PARALLEL_MAX,`${most} at once`);
 const began=realNow();await download(many.slice(0,11),path.join(site.root,'cache3'),{perSecond:50,pause:1,fetcher:async()=>new Response(a),log(){}});assert.ok(realNow()-began>=180,'eleven requests at fifty a second take a fifth of a second');
});
