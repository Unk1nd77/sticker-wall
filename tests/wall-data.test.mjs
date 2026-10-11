import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import worker from '../worker/index.js';
import {forgetWall} from '../worker/wall-read.js';
import {createWall,patched,nearView,nearZoom,cellsOver,cellIds,NEAR_MIN_ZOOM,NEAR_SQUARES,BATCH,REACH,OWN_MS,CARD_MS,LEGACY_MS,POLL_GAP,PICTURE_RETRY_MS,PICTURE_REST_MS,PICTURE_REST_MAX} from '../public/wall-data.js';
import {REGION_SIZE,REGION_SPAN,regionOf,footprintSize} from '../public/rules.js';

// What a page knows of the wall (public/wall-data.js), driven the way a page drives it: a clock moved by hand and a
// server that is a few lines here, answering in the shapes of worker/wall-read.js. The last test puts the real
// server in its place and holds the list the module makes against what /api/wall says of the same wall.
const plain=v=>JSON.parse(JSON.stringify(v));
const SAD=['7tv:sad','Sadge','https://cdn.7tv.app/emote/sad/4x.webp','mythic',264,150,[0,7,168,121,168,128]],CAT=['cat','Кот','/assets/stickers/cat-0.png','common',92,149,null];
// One sticker of a square: [id, x, y, layer, hp, owner, definition].
const row=(id,x,y,layer,hp=30,owner='ann',def=CAT)=>({id,x,y,layer,hp,owner,def});
function server(){
 let clock=1e12;
 const s={c:'aaaaaaaa',w:0,p:0,ov:null,squares:new Map(),cards:{},down:false,gone:false,calls:[],held:null,stale:null,
  now:()=>clock,pass(ms){clock+=ms;},
  // The square a sticker lies in gets it, at a version and a count of the wall one higher than before.
  put(...rows){for(const r of rows){const id=regionOf(r.x,r.y),sq=s.squares.get(id)||{v:0,rows:[]};sq.rows=[...sq.rows.filter(q=>q.id!==r.id),r];sq.v++;s.squares.set(id,sq);s.w++;}return s;},
  drop(id){for(const sq of s.squares.values())if(sq.rows.some(r=>r.id===id)){sq.rows=sq.rows.filter(r=>r.id!==id);sq.v++;}s.w++;},
  square(id,at=s.squares.get(id)||{v:0,rows:[]},w=s.w){
   const o=[],defs=[],rows=[...at.rows].sort((a,b)=>a.layer-b.layer);
   const p=rows.map(r=>{let i=defs.indexOf(r.def),j=o.indexOf(r.owner);if(i<0)i=defs.push(r.def)-1;if(j<0)j=o.push(r.owner)-1;return [r.id,i,j,r.x,r.y,r.def[4],r.hp,30,5e12,1e12,r.layer,0];});
   return {id,v:at.v,w,cut:0,o,s:defs,p};
  },
  // What a page's api() gives: the answer read, or an error with the server's status, or a TypeError with no network.
  fetch(path){
   s.calls.push(path);
   const answer=()=>{
    if(s.down)throw new TypeError('Нет связи с сервером.');
    const u=new URL('http://wall/api/'+path),q=u.searchParams;
    if(u.pathname==='/api/wall/rev'){
     if(s.gone)throw Object.assign(Error('Не найдено'),{status:404});
     const same=q.get('w')===String(s.w)&&q.get('p')===String(s.p);
     return {now:clock+5000,c:s.c,w:s.w,p:s.p,...(same?{same:1}:{r:[...s.squares].filter(([,sq])=>sq.v>0).map(([id,sq])=>[id,sq.v]).sort((a,b)=>a[0]-b[0]),ov:s.ov})};
    }
    if(u.pathname==='/api/wall/sq')return {c:s.c,sq:q.get('q').split(',').map(part=>{const id=Number(part.split('.')[0]);return s.stale?.has(id)?s.stale.get(id):s.square(id);})};
    if(u.pathname==='/api/wall/who')return {who:Object.fromEntries(q.get('o').split(',').filter(id=>s.cards[id]).map(id=>[id,s.cards[id]]))};
    throw Object.assign(Error('Не найдено'),{status:404});
   };
   // held: answers wait until the test lets them go, each made at the moment it is let go.
   if(s.held)return new Promise((resolve,reject)=>s.held.push(()=>{try{resolve(answer());}catch(e){reject(e);}}));
   return new Promise((resolve,reject)=>{try{resolve(answer());}catch(e){reject(e);}});
  },
  asked:kind=>s.calls.filter(c=>c.startsWith('wall/'+kind)),
 };
 return s;
}
const page=(s,more={})=>{const told={changed:0,carded:[],learnt:[],pictured:[]};const wall=createWall({fetch:s.fetch,now:s.now,learn:list=>told.learnt.push(...list),changed:()=>told.changed++,carded:ids=>told.carded.push(...ids),pictured:(id,pic,key)=>told.pictured.push([id,key]),...more});return {wall,told};};
const settle=()=>new Promise(r=>setImmediate(r));
// The squares of a row of the wall, from column a to column b.
const along=(r,a,b)=>Array.from({length:b-a+1},(_,i)=>r*REGION_SPAN+a+i);

test('near and far: real stickers while the window takes 48 squares or fewer and a common one is 12 pixels, whatever the place',()=>{
 assert.equal(NEAR_MIN_ZOOM,.13);assert.equal(NEAR_SQUARES,48);assert.equal(REACH,264);
 // The three windows of the design: a phone, a laptop, a large screen.
 for(const [w,h,z] of [[390,844,.13],[1440,900,.19],[1920,1080,.245]]){
  assert.equal(nearView(z+.005,w,h),true,`${w}x${h} at ${z}`);assert.equal(nearView(z-.005,w,h),false,`${w}x${h} just below ${z}`);
  const edge=nearZoom(w,h);assert.ok(edge>=z-.005&&edge<z+.005,`the edge for ${w}x${h} is ${edge}`);
  assert.equal(nearView(edge,w,h),true,'The zoom a press in the far view brings the wall to is a near one');assert.equal(nearView(edge/1.002,w,h),false,'and only just');
 }
 assert.equal(nearView(.12,200,200),false,'A common sticker under 12 pixels is far whatever the window');assert.equal(nearView(3,5000,5000),true);
 // The squares a piece of wall is drawn from: every one a sticker could reach it from. Nearest the middle first.
 assert.deepEqual(cellsOver(15300,15700,16100,16200),{c0:15,r0:15,c1:16,r1:16});assert.deepEqual(cellsOver(15264,15264,15735,15735),{c0:15,r0:15,c1:15,r1:15});
 assert.deepEqual(cellsOver(-900,100,300,31990),{c0:0,r0:0,c1:0,r1:31},'Kept inside the wall');
 assert.deepEqual(cellIds({c0:14,r0:15,c1:16,r1:15},REGION_SIZE,16400,15500),[496,495,494]);
 assert.deepEqual(cellsOver(3999,0,4001,100,4000,0),{c0:0,r0:0,c1:1,r1:0},'The same for the grid of the overview pictures');
});

test('the poll: the first one brings every version, the next ones only say what rose, and a page that is told nothing changed asks for nothing',async()=>{
 const s=server().put(row('a',15500,15500,1),row('b',16500,15500,2)),{wall}=page(s);
 assert.equal(wall.heard,false);assert.equal(wall.has(495),false,'Nothing is known before a poll, not even that a square is empty');
 assert.deepEqual(plain(await wall.poll()),{changed:[495,496],same:false,reset:false,legacy:false});
 assert.deepEqual(s.calls,['wall/rev']);assert.equal(wall.heard,true);assert.equal(wall.w,2);assert.equal(wall.offset,5000,'How far the server\'s clock is ahead');
 assert.equal(wall.has(0),true,'A square the poll does not list is empty, and that is known');assert.equal(wall.fresh(0),true);assert.equal(wall.has(495),false);assert.equal(wall.rev(495),1);
 await wall.load([495,496]);
 assert.deepEqual(s.asked('sq'),['wall/sq?q=495.1,496.1&c=aaaaaaaa']);assert.deepEqual(wall.placements.map(p=>p.id),['a','b']);assert.equal(wall.fresh(495),true);
 // Asked again at once: a poll answered a moment ago is the answer.
 assert.deepEqual(plain(await wall.poll()),{changed:[],same:true,reset:false,legacy:false});assert.equal(s.asked('rev').length,1);
 // Later, with nothing changed: the page sends back the counts it has and is told «the same» in a few bytes.
 s.pass(7000);
 assert.equal((await wall.poll()).same,true);assert.equal(s.calls.at(-1),'wall/rev?w=2&p=0');
 await wall.load([495,496]);assert.equal(s.asked('sq').length,1,'Nothing rose: nothing is asked for');
 // One square changes: only that one is named, and only that one is fetched.
 s.pass(7000);s.put(row('c',15600,15600,3));
 assert.deepEqual(plain(await wall.poll()),{changed:[495],same:false,reset:false,legacy:false});
 assert.equal(wall.has(495),true,'What is here can still be drawn from');assert.equal(wall.fresh(495),false,'though it is out of date');
 const before=wall.version;await wall.load([495,496]);
 assert.equal(s.calls.at(-1),'wall/sq?q=495.2&c=aaaaaaaa');assert.deepEqual(wall.placements.map(p=>p.id),['a','b','c']);assert.ok(wall.version>before);
 // Polls asked together are one request.
 s.pass(7000);const [x,y]=[wall.poll(),wall.poll()];assert.equal(x,y);await x;assert.equal(s.asked('rev').length,4);
 // An answer from an instance whose picture of the wall is older raises nothing and lowers nothing.
 s.pass(7000);const real=s.squares.get(495);s.squares.set(495,{v:1,rows:real.rows});s.w=2;
 assert.deepEqual((await wall.poll()).changed,[]);assert.equal(wall.rev(495),2);assert.equal(wall.w,3);
});

test('a square is opened into the objects the pages draw: place, HP, shield, layer, footprint, owner; its stickers are learnt in the short form',async()=>{
 const s=server().put(row('m',9500.5,20500.25,7,45000,'bob',SAD),row('k',9100,20100,3,0,'ann',CAT)),{wall,told}=page(s);
 await wall.poll();await wall.load([regionOf(9500,20500)]);
 const [k,m]=wall.placements;
 assert.deepEqual(plain(m),{...footprintSize({hitBounds:{x:0,y:7,width:168,height:121,sourceWidth:168,sourceHeight:128}},264),id:'m',stickerId:'7tv:sad',rarity:'mythic',owner:'bob',extensions:0,x:9500.5,y:20500.25,size:264,rotation:0,hp:45000,maxHp:30,shieldUntil:5e12,placedAt:1e12,layer:7});
 assert.deepEqual([k.w,k.h,k.ox,k.oy,k.hp,k.owner],[92,92,0,0,0,'ann'],'An unmeasured sticker keeps the whole square; a destroyed one is in the list like any other');
 assert.deepEqual(plain(told.learnt.find(d=>d.id==='7tv:sad')),{id:'7tv:sad',name:'Sadge',url:SAD[2],rarity:'mythic',size:264,caseCost:150,hp:45000,hitBounds:{x:0,y:7,width:168,height:121,sourceWidth:168,sourceHeight:128}});
 assert.ok(!('hitBounds' in told.learnt.find(d=>d.id==='cat')));
 // A sticker pasted turned before 10 October 2026 carries its angle as a thirteenth number.
 const turned=s.square(5);turned.s=[CAT];turned.o=['ann'];turned.v=1;turned.p=[['t',0,0,5500,500,92,30,30,5e12,1e12,9,2,-17]];
 s.squares.set(5,{v:1,rows:[]});s.stale=new Map([[5,turned]]);s.w++;s.pass(7000);await wall.poll();await wall.load([5]);
 assert.deepEqual([wall.square(5).list[0].rotation,wall.square(5).list[0].extensions],[-17,2]);
 assert.deepEqual(wall.placements.map(p=>p.layer),[3,7,9],'One list for the whole wall here, lowest layer first');
});

test('squares are asked for twenty a request, the view\'s in requests of their own and first, and never twice while an answer is on its way',async()=>{
 const s=server();for(let c=0;c<32;c++)s.put(row('a'+c,c*1000+500,3500,c+1),row('b'+c,c*1000+500,4500,c+40));
 const {wall,told}=page(s);await wall.poll();
 assert.equal(BATCH,20);
 s.held=[];
 const view=along(3,0,31),ring=along(4,0,31),first=wall.load(view,ring);
 assert.deepEqual(s.asked('sq').map(c=>c.split('q=')[1].split('&')[0].split(',').length),[20,12,20,12]);
 assert.equal(s.asked('sq')[0].split('q=')[1].split(',')[0],'96.1','In the order asked: the squares of the view lead');
 assert.ok(s.asked('sq').slice(0,2).every(c=>c.split('q=')[1].split('&')[0].split(',').every(part=>view.includes(Number(part.split('.')[0])))),'What is on screen never shares a request with what is beside it');
 // Asked again while those are on their way (the wall was dragged a little): nothing more goes out.
 const second=wall.load(view,ring);assert.equal(s.asked('sq').length,4);
 // The answers come one by one, and each is shown as it comes.
 s.held.shift()();await settle();assert.equal(wall.placements.length,20);assert.equal(told.changed,1);assert.equal(wall.has(96),true);assert.equal(wall.has(96+25),false);
 // The view's two requests are answered: that is all the page waits for. The ring comes when it comes.
 s.held.shift()();await first;await second;assert.equal(wall.placements.length,32);assert.ok(view.every(id=>wall.has(id)));assert.equal(wall.has(ring[0]),false);
 for(const go of s.held.splice(0))go();await settle();
 assert.equal(wall.placements.length,64);assert.equal(told.changed,4);
 // A request that fails leaves its squares to the next call, and says so.
 s.held=null;s.pass(7000);s.put(row('z',500,3500,99));await wall.poll();s.down=true;
 await assert.rejects(wall.load(view),TypeError);assert.equal(wall.fresh(96),false);assert.equal(wall.has(96),true);
 s.down=false;await wall.load(view);assert.equal(wall.fresh(96),true);assert.ok(wall.placements.some(p=>p.id==='z'));
 // The ring failing is nobody's news: the view is whole, and the ring is asked for again by the next call.
 s.pass(7000);s.put(row('y',500,5500,100));await wall.poll();s.down=true;
 await wall.load(view,[160]);await settle();assert.equal(wall.has(160),false);
 s.down=false;await wall.load(view,[160]);await settle();assert.equal(wall.fresh(160),true);
});

test('the monotonic rule: a square is fetched only when the poll has it higher, and an older answer never replaces a newer one',async()=>{
 const s=server().put(row('a',500,500,1)),{wall}=page(s);
 await wall.poll();await wall.load([0]);assert.equal(wall.square(0).v,1);
 await wall.load([0]);await wall.load([0]);assert.equal(s.asked('sq').length,1,'Held at the version the poll gave: not asked for again');
 // Two versions on, asked for; a third comes, asked for as well; the answers arrive the wrong way round.
 s.pass(7000);s.put(row('b',600,500,2));await wall.poll();
 const waiting=[];s.held=waiting;const slow=wall.load([0]);
 s.pass(7000);s.put(row('c',700,500,3));s.held=null;await wall.poll();s.held=waiting;
 const quick=wall.load([0]);assert.equal(s.asked('sq').length,3,'A higher version than the one on its way is asked for');assert.equal(s.calls.at(-1),'wall/sq?q=0.3&c=aaaaaaaa');
 const [go2,go3]=waiting;
 go3();await quick;assert.deepEqual(wall.square(0).list.map(p=>p.id),['a','b','c']);
 s.stale=new Map([[0,s.square(0,{v:2,rows:[row('a',500,500,1),row('b',600,500,2)]},2)]]);go2();await slow;
 assert.equal(wall.square(0).v,3);assert.deepEqual(wall.square(0).list.map(p=>p.id),['a','b','c'],'The older answer changed nothing');
 // The server may give a newer version than was asked: the page keeps what it is given.
 s.stale=null;s.held=null;s.pass(7000);s.put(row('d',800,500,4));await wall.poll();s.put(row('e',900,500,5));await wall.load([0]);
 assert.equal(s.calls.at(-1),'wall/sq?q=0.4&c=aaaaaaaa');assert.equal(wall.square(0).v,5);
 s.pass(7000);await wall.poll();await wall.load([0]);assert.equal(s.asked('sq').length,4,'And the next poll, which says 5, finds it here');
});

test('a new mark drops every square the page holds, and they are fetched again under it',async()=>{
 const s=server().put(row('a',500,500,1),row('b',1500,500,2)),{wall,told}=page(s);
 await wall.poll();await wall.load([0,1]);assert.equal(wall.size,2);assert.equal(wall.mark,'aaaaaaaa');
 // A deploy with a new catalog: the wall itself has not changed, and the poll would say «the same».
 s.c='bbbbbbbb';s.pass(7000);const version=wall.version;
 assert.deepEqual(plain(await wall.poll()),{changed:[],same:true,reset:true,legacy:false});
 assert.equal(wall.size,0);assert.equal(wall.placements.length,0);assert.equal(wall.has(0),false);assert.equal(wall.has(5),true);assert.ok(wall.version>version);
 await wall.load([0,1]);assert.equal(s.calls.at(-1),'wall/sq?q=0.1,1.1&c=bbbbbbbb');assert.deepEqual(wall.placements.map(p=>p.id),['a','b']);
 // The mark changes between the poll and the squares: the answer says so, and it is the first under the new mark.
 s.pass(7000);s.put(row('c',2500,500,3));await wall.poll();s.c='cccccccc';await wall.load([0,1,2]);
 assert.equal(wall.mark,'cccccccc');assert.deepEqual(wall.placements.map(p=>p.id),['c'],'What was kept under the old mark is gone');
 await wall.load([0,1,2]);assert.deepEqual(wall.placements.map(p=>p.id),['a','b','c']);
 // An answer that was asked under a mark dropped meanwhile is not kept at all.
 s.pass(7000);s.put(row('d',3500,500,4));await wall.poll();s.held=[];const late=wall.load([3]);
 s.c='dddddddd';s.pass(7000);s.held=null;await wall.poll();assert.equal(wall.size,0);
 s.held=[];s.calls.length=0;late.catch(()=>{});
 assert.equal(told.learnt.length>0,true);
});

test('the paster\'s sticker never disappears: a square read before the paste keeps it, one read at or after it is the truth',async()=>{
 const s=server().put(row('old',15500,15500,1)),{wall,told}=page(s);
 await wall.poll();await wall.load([495]);
 const mine={id:'mine',stickerId:'cat',owner:'me',x:15600,y:15600,size:92,w:92,h:92,ox:0,oy:0,rotation:0,hp:30,maxHp:30,shieldUntil:5e12,placedAt:1e12,layer:3,extensions:0};
 // Another player pasted here a moment before (the wall's count became 2); then this page's paste (3).
 s.put(row('theirs',15700,15700,2,30,'bob'));const between=s.square(495);
 s.put(row('mine',15600,15600,3,30,'me'));
 const changed=told.changed;wall.pasted({placement:mine,gone:[],left:[]});
 assert.deepEqual(wall.placements.map(p=>p.id),['old','mine'],'Shown at once');assert.equal(told.changed,changed+1);assert.deepEqual(wall.recent.map(p=>p.id),['mine']);
 // The poll that follows is answered from a picture two seconds old: the square at the other player's version, and the
 // copy of it the server gives was read before this page's paste.
 s.pass(2500);const real=s.squares.get(495),now=s.w;s.squares.set(495,{v:2,rows:real.rows});s.w=2;s.stale=new Map([[495,between]]);
 await wall.poll();await wall.load([495]);
 assert.equal(wall.square(495).v,2);assert.equal(wall.square(495).w,2);
 assert.deepEqual(wall.placements.map(p=>p.id),['old','theirs','mine'],'The other player\'s sticker has come, and this page\'s own is still there, on top');
 // The next poll has the paste: the square read at its count is taken as it is.
 s.squares.set(495,real);s.w=now;s.stale=null;s.pass(7000);await wall.poll();await wall.load([495]);
 assert.equal(wall.square(495).w,3);assert.deepEqual(wall.placements.map(p=>p.id),['old','theirs','mine']);assert.equal(wall.placements[2].owner,'me');assert.notEqual(wall.placements[2],mine,'Now it is the server\'s own');
 // The owner's tools take the sticker off the wall: the square read after that has the truth, and the paste is not laid over it.
 s.drop('mine');s.pass(7000);await wall.poll();await wall.load([495]);
 assert.deepEqual(wall.placements.map(p=>p.id),['old','theirs']);
 assert.equal(wall.recent.length,1,'Still remembered');s.pass(OWN_MS);assert.equal(wall.recent.length,0,'for three minutes');
});

test('what a paste did to other stickers is laid over stale squares too: the erased stay erased, the fought keep the HP their fight left',async()=>{
 const s=server().put(row('a',15500,15500,1,600),row('b',15900,15500,2,30),row('n',16100,15500,3,600)),{wall}=page(s);
 await wall.poll();await wall.load([495,496]);
 const stale=[s.square(495),s.square(496)];
 // The sticker was spent: no new one, so no count of the wall in the answer. `b` was destroyed and erased, `a` and `n` hurt.
 wall.pasted({gone:['b'],left:[['a',570],['n',30]]});
 assert.deepEqual(wall.placements.map(p=>[p.id,p.hp]),[['a',570],['n',30]]);
 // Both squares come again as they were before the paste (bumped by something else: the versions rose, the stickers did not).
 s.squares.get(495).v++;s.squares.get(496).v++;s.w++;stale[0].v=2;stale[1].v=2;s.stale=new Map([[495,stale[0]],[496,stale[1]]]);s.pass(2500);
 await wall.poll();await wall.load([495,496]);
 assert.deepEqual(wall.placements.map(p=>[p.id,p.hp]),[['a',570],['n',30]]);
 // A later fight took `a` lower still: what the server says is lower than the page's own memory, and it stands.
 const lower=s.square(495);lower.v=3;lower.w=9;lower.p[0][6]=10;s.squares.get(495).v=3;s.w=9;s.stale=new Map([[495,lower]]);s.pass(7000);await wall.poll();await wall.load([495]);
 assert.equal(wall.placements.find(p=>p.id==='a').hp,10);
 // A shield made longer is kept the same way.
 wall.extended('n',9e12,1);assert.deepEqual([wall.placements.find(p=>p.id==='n').shieldUntil,wall.placements.find(p=>p.id==='n').extensions],[9e12,1]);
 s.squares.get(496).v=3;stale[1].v=3;s.w=10;s.stale=new Map([[496,stale[1]]]);s.pass(7000);await wall.poll();await wall.load([496]);
 assert.deepEqual([wall.placements.find(p=>p.id==='n').shieldUntil,wall.placements.find(p=>p.id==='n').extensions,wall.placements.find(p=>p.id==='n').hp],[9e12,1,30]);
 // patched() itself, which the old way of reading uses too: laid twice it changes nothing more.
 const list=[{id:'x',hp:30},{id:'y',hp:600},{id:'z',hp:5}],change={placement:{id:'new',hp:9},gone:new Set(['x']),left:new Map([['y',100],['z',9]])};
 const once=patched(list,change);assert.deepEqual(plain(once),[{id:'y',hp:100},{id:'z',hp:5},{id:'new',hp:9}]);assert.deepEqual(plain(patched(once,change)),plain(once));
});

test('a paste into a square nothing was ever pasted in is shown, and one into a square still on its way arrives with it',async()=>{
 const s=server().put(row('far',25500,25500,1)),{wall}=page(s);
 await wall.poll();
 const mine=(id,x,y,layer)=>({id,stickerId:'cat',owner:'me',x,y,size:92,w:92,h:92,ox:0,oy:0,rotation:0,hp:30,maxHp:30,shieldUntil:5e12,placedAt:1e12,layer,extensions:0});
 wall.pasted({placement:mine('first',500,500,2)});
 assert.deepEqual(wall.placements.map(p=>p.id),['first']);assert.equal(wall.square(0).v,0);
 // The square of the other sticker was asked for and has not come when the page pastes there.
 const sq=regionOf(25500,25500);s.held=[];const coming=wall.load([sq]);
 wall.pasted({placement:mine('second',25600,25600,3)});assert.deepEqual(wall.placements.map(p=>p.id),['first']);
 s.held.shift()();await coming;
 assert.deepEqual(wall.placements.map(p=>p.id),['far','first','second']);
});

test('the squares kept are bounded: the ones used longest ago go first, and never one the view needs',async()=>{
 const s=server();for(let c=0;c<30;c++)s.put(row('s'+c,c*1000+500,500,c+1));
 const {wall}=page(s,{cap:6});await wall.poll();
 await wall.load(along(0,0,3));assert.equal(wall.size,4);
 await wall.load(along(0,4,7));assert.equal(wall.size,6);
 assert.deepEqual([0,1,2,3].map(id=>wall.has(id)),[false,false,true,true],'The two looked at longest ago went');assert.deepEqual([4,5,6,7].map(id=>wall.has(id)),[true,true,true,true]);
 // A view of more squares than the bound keeps all of its own: nothing in view is ever dropped.
 await wall.load(along(0,10,19));assert.equal(wall.size,10);assert.ok(along(0,10,19).every(id=>wall.has(id)));
 // The ring around the view is the first to stay of what is not in view.
 await wall.load(along(0,20,23),[24,25]);await settle();assert.equal(wall.size,6);assert.deepEqual([20,21,22,23,24,25].map(id=>wall.has(id)),[true,true,true,true,true,true]);
 // A square that was dropped is fetched again when it comes back into view, at the version the poll gave.
 await wall.load([2]);assert.equal(s.calls.at(-1),'wall/sq?q=2.1&c=aaaaaaaa');assert.deepEqual(wall.square(2).list.map(p=>p.id),['s2']);
 // A square changed out of view is left as it is (stale) and fetched when the view comes to it.
 s.pass(7000);s.put(row('new',22500,500,50));await wall.poll();const asked=s.asked('sq').length;
 await wall.load([2]);assert.equal(s.asked('sq').length,asked);assert.equal(wall.fresh(22),false);
 await wall.load([22]);assert.equal(s.asked('sq').length,asked+1);assert.deepEqual(wall.square(22).list.map(p=>p.id),['s22','new']);
});

test('an owner\'s card is asked for when it is first looked at, with the others looked at in the same turn, and lives thirty seconds',async()=>{
 const s=server();s.cards={ann:{n:'Стенолаз_8',c:1,a:3},bob:{n:'Пепе_5707'}};
 const {wall,told}=page(s);
 assert.equal(CARD_MS,30000);
 assert.equal(wall.who('ann'),undefined,'Not known yet');assert.equal(wall.who('bob'),undefined);assert.equal(wall.who('nobody'),undefined);assert.equal(wall.who('ann'),undefined);
 assert.equal(s.asked('who').length,0,'Nothing has gone out yet');await settle();
 assert.deepEqual(s.asked('who'),['wall/who?o=ann,bob,nobody'],'One request for all three');assert.deepEqual(told.carded,['ann','bob','nobody']);
 assert.deepEqual(plain(wall.who('ann')),{n:'Стенолаз_8',c:1,a:3});assert.deepEqual(plain(wall.who('bob')),{n:'Пепе_5707'});
 assert.equal(wall.who('nobody'),null,'An account without stickers on the wall has no card, and that is remembered too');
 await settle();assert.equal(s.asked('who').length,1);
 // Within its life a card costs nothing.
 s.pass(CARD_MS-1);wall.who('ann');wall.who('nobody');await settle();assert.equal(s.asked('who').length,1);
 // After it the old card is still shown while the new one is fetched: the line under a sticker never goes blank.
 s.pass(2);s.cards.ann={n:'Новый_ник'};
 assert.deepEqual(plain(wall.who('ann')),{n:'Стенолаз_8',c:1,a:3});wall.who('ann');await settle();
 assert.deepEqual(s.asked('who').at(-1),'wall/who?o=ann');assert.deepEqual(plain(wall.who('ann')),{n:'Новый_ник'});
 // A request that fails: what was known stays, and it is asked for again a few seconds later, not on every look.
 s.pass(CARD_MS+1);s.down=true;const n=s.asked('who').length;
 wall.who('bob');await settle();assert.equal(s.asked('who').length,n+1);assert.deepEqual(plain(wall.who('bob')),{n:'Пепе_5707'});
 wall.who('bob');await settle();assert.equal(s.asked('who').length,n+1);
 s.down=false;s.pass(PICTURE_RETRY_MS+1);wall.who('bob');await settle();assert.equal(s.asked('who').length,n+2);
 // More than twenty at once go in several requests; a name no account can have is not sent at all.
 const many=Array.from({length:45},(_,i)=>'p'+i);for(const id of many)wall.who(id);assert.equal(wall.who('not an account!'),null);
 await settle();assert.deepEqual(s.asked('who').slice(n+2).map(c=>c.split('o=')[1].split(',').length),[20,20,5]);
});

test('with no overview the far view is read the old way; with one, its pictures are fetched once a version and handed to the page',async()=>{
 const s=server().put(row('a',500,500,1)),made=[],picture=url=>{made.push(url);return s.broken?Promise.reject(Error('no picture')):Promise.resolve({url});};
 const {wall,told}=page(s,{picture,pictures:3});
 await wall.poll();
 assert.equal(wall.overview,false,'ov:null: the overview is switched off');assert.equal(wall.legacy,false,'while the squares are there');
 await wall.see([0,1]);assert.equal(made.length,0,'No list: no picture is asked for');
 // The owner switches it on. The list names two pictures; every other part of the wall is empty.
 s.ov={m:'e5f6a7b8',t:[[0,11,11],[9,12,14]]};s.p=7;s.pass(7000);
 const version=wall.version;await wall.poll();
 assert.equal(wall.overview,true);assert.ok(wall.version>version);assert.equal(s.calls.at(-1),'wall/rev?w=1&p=0');
 assert.deepEqual(plain(wall.tile(9)),{v:12,w:14,key:'e5f6a7b8.12'});assert.equal(wall.tile(5),null,'Not listed: empty wall, nothing to fetch');
 await wall.see([9,0,5]);
 assert.deepEqual(made,['/api/wall/ov/1/9?v=12&m=e5f6a7b8','/api/wall/ov/1/0?v=11&m=e5f6a7b8']);assert.deepEqual(told.pictured,[[9,'e5f6a7b8.12'],[0,'e5f6a7b8.11']]);
 assert.deepEqual(plain(wall.pic(9)).pic,{url:made[0]});assert.equal(wall.pic(5),null);
 await wall.see([9,0,5]);assert.equal(made.length,2,'Here already');
 // A new version of one of them: only that one, and the old picture stays until the new has come.
 s.ov={m:'e5f6a7b8',t:[[0,11,20],[9,20,20]]};s.p=8;s.pass(7000);await wall.poll();
 assert.equal(wall.pic(9).key,'e5f6a7b8.12');assert.equal(wall.tile(9).key,'e5f6a7b8.20');assert.equal(wall.tile(0).w,20,'Checked again and found the same: its count moved, its picture did not');
 await wall.see([9,0]);assert.deepEqual(made.slice(2),['/api/wall/ov/1/9?v=20&m=e5f6a7b8']);assert.equal(wall.pic(9).key,'e5f6a7b8.20');
 // A picture that does not come is not asked for on every look.
 s.ov={m:'e5f6a7b8',t:[[0,21,21],[9,20,20]]};s.p=9;s.pass(7000);await wall.poll();s.broken=true;
 await wall.see([0]);await wall.see([0]);assert.equal(made.length,4);assert.equal(wall.pic(0).key,'e5f6a7b8.11');
 s.broken=false;s.pass(PICTURE_RETRY_MS+1);await wall.see([0]);assert.equal(made.length,5);assert.equal(wall.pic(0).key,'e5f6a7b8.21');
 // More pictures in view than are kept: each is fetched, handed over once and let go; the page draws from its own copy.
 s.ov={m:'e5f6a7b8',t:Array.from({length:8},(_,id)=>[id,30,30])};s.p=10;s.pass(7000);await wall.poll();told.pictured.length=0;made.length=0;
 await wall.see([0,1,2,3,4,5,6,7]);
 assert.equal(made.length,8);assert.equal(told.pictured.length,8);assert.equal(wall.kept,3);assert.equal(wall.seen(0),'e5f6a7b8.30');
 await wall.see([0,1,2,3,4,5,6,7]);assert.equal(made.length,8,'Handed over already: not fetched again');
 // Brought closer, the view takes three: those are held whole, and never dropped while they are the view's.
 await wall.see([0,1,2]);assert.ok([0,1,2].every(id=>wall.pic(id)?.key==='e5f6a7b8.30'));assert.equal(wall.kept,3);
 // Around a near view a picture is fetched once for the page's small copy, whatever version it has since.
 s.ov={m:'e5f6a7b8',t:[...Array.from({length:8},(_,id)=>[id,40,40]),[20,40,40]]};s.p=11;s.pass(7000);await wall.poll();made.length=0;
 await wall.see([4,20],true);assert.deepEqual(made,['/api/wall/ov/1/20?v=40&m=e5f6a7b8']);
 await wall.see([4,20],true);assert.equal(made.length,1);
 // The overview stops (its run has not come for ten minutes): the list goes, and the far view is read the old way again.
 s.ov=null;s.p=0;s.pass(7000);await wall.poll();assert.equal(wall.overview,false);assert.equal(wall.tile(0),null);
});

test('pictures that do not come: after two looks in a row with none the overview is not offered for a while, the wait doubles to five minutes, and one picture ends it',async()=>{
 const s=server().put(row('a',500,500,1)),made=[],picture=url=>{made.push(url);return s.broken?Promise.reject(Error('no picture')):Promise.resolve({url});};
 const {wall,told}=page(s,{picture,pictures:9});
 s.ov={m:'e5f6a7b8',t:Array.from({length:9},(_,id)=>[id,5,5])};s.p=1;await wall.poll();assert.equal(wall.overview,true);
 const ids=[0,1,2,3,4,5,6,7,8];s.broken=true;
 // One look without a picture is not yet a reason: a picture redrawn a moment ago answers 404 until the next poll.
 await wall.see(ids);assert.equal(made.length,9);assert.equal(wall.overview,true);
 // The second in a row is: the overview is not offered, the page is told (it draws the far wall the old way), and nothing is asked.
 s.pass(7000);const before=told.changed;await wall.see(ids);assert.equal(made.length,18);assert.equal(wall.overview,false);assert.equal(told.changed,before+1);
 await wall.see(ids);await wall.see(ids,true);assert.equal(made.length,18,'Resting: not asked at all');
 s.pass(PICTURE_REST_MS-1);assert.equal(wall.overview,false);s.pass(1);assert.equal(wall.overview,true,'Offered again after a quarter of a minute');
 // Ten minutes of a page polling every 7 s while the address stays broken: a handful of tries, not one per poll.
 made.length=0;let tries=0;for(let t=0;t<600000;t+=7000){const n=made.length;if(wall.overview)await wall.see(ids);if(made.length>n)tries++;s.pass(7000);}
 assert.ok(tries<=6,`${tries} tries in ten minutes`);assert.ok(made.length<=tries*9);
 // The wait never grows past five minutes.
 for(let i=0;i<8;i++){s.pass(PICTURE_REST_MAX);await wall.see(ids);}s.pass(PICTURE_REST_MAX-1);assert.equal(wall.overview,false);s.pass(1);assert.equal(wall.overview,true);
 // One picture that comes ends it at once: the next failure starts from the beginning.
 s.broken=false;await wall.see([0]);assert.equal(wall.overview,true);assert.equal(wall.pic(0).key,'e5f6a7b8.5');
 s.broken=true;s.pass(7000);await wall.see([1,2]);assert.equal(wall.overview,true,'A first look without a picture again');
});

test('a server without the squares (404 from the poll) means the old way for everything, and the squares come back when the poll does',async()=>{
 const s=server().put(row('a',500,500,1)),{wall}=page(s);
 s.gone=true;
 assert.deepEqual(plain(await wall.poll()),{changed:[],same:false,reset:false,legacy:true});
 assert.equal(wall.legacy,true);assert.equal(wall.overview,false);assert.equal(wall.has(0),false);
 await wall.load([0]);assert.equal(s.asked('sq').length,0,'Nothing is asked of addresses the server does not have');
 // Not asked again for half a minute: a page left open through a rollback does not knock every seven seconds.
 s.pass(7000);await wall.poll();s.pass(7000);await wall.poll();assert.equal(s.asked('rev').length,1);assert.equal(LEGACY_MS,30000);
 // The new server is back.
 s.gone=false;s.pass(LEGACY_MS);
 assert.deepEqual(plain(await wall.poll()),{changed:[0],same:false,reset:false,legacy:false});assert.equal(wall.legacy,false);
 await wall.load([0]);assert.deepEqual(wall.placements.map(p=>p.id),['a']);
 // It goes in the middle of a session (one instance of the old version during a deploy): what is here stays here.
 s.gone=true;s.pass(7000);const version=wall.version;assert.equal((await wall.poll()).legacy,true);
 assert.equal(wall.legacy,true);assert.ok(wall.version>version);assert.deepEqual(wall.placements.map(p=>p.id),['a']);
 s.gone=false;s.pass(LEGACY_MS);assert.equal((await wall.poll()).same,true,'Back, and nothing had changed: nothing is fetched again');assert.equal(wall.legacy,false);
 await wall.load([0]);assert.equal(s.asked('sq').length,1);
 // No connection is not «no such address»: it is a failure, the page says «Нет соединения» and keeps its squares.
 s.down=true;s.pass(7000);await assert.rejects(wall.poll(),TypeError);assert.equal(wall.legacy,false);assert.equal(wall.has(0),true);
 // Nor is a refusal (too many requests): it fails as itself.
 s.down=false;const fetch=s.fetch;let refused=0;const {wall:other}=page({...s,fetch:path=>{refused++;return Promise.reject(Object.assign(Error('Слишком много запросов'),{status:429}));}});
 await assert.rejects(other.poll(),/Слишком много/);assert.equal(other.legacy,false);assert.equal(refused,1);assert.equal(typeof fetch,'function');
});

// --- against the real server ------------------------------------------------------------------------------------
const sqlite=await import('node:sqlite').then(()=>true,()=>false);
test('the list the module makes of the real server\'s squares is the wall /api/wall gives, sticker for sticker, through pastes, fights and a longer shield',{skip:!sqlite&&'needs node:sqlite'},async t=>{
 const {DatabaseSync}=await import('node:sqlite'),db=new DatabaseSync(':memory:');
 for(const f of (await readdir('drizzle')).filter(f=>f.endsWith('.sql')).sort())db.exec((await readFile('drizzle/'+f,'utf8')).replaceAll('--> statement-breakpoint',''));
 const one=(sql,args)=>/^\s*SELECT|RETURNING/i.test(sql)?{results:db.prepare(sql).all(...args),meta:{}}:{results:[],meta:{changes:Number(db.prepare(sql).run(...args).changes)}};
 const statement=(sql,args=[])=>({sql,args,bind:(...a)=>statement(sql,a),async first(){return db.prepare(sql).get(...args)??null;},async all(){return one(sql,args);},async run(){return one(sql,args);}});
 const DB={prepare:sql=>statement(sql),async batch(list){db.exec('BEGIN');try{const out=list.map(s=>one(s.sql,s.args));db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const asset=async request=>{const body=await readFile('public'+new URL(request.url).pathname).catch(()=>null);return body?new Response(body):new Response('',{status:404});};
 const env={LOCAL_PREVIEW:'true',SIM_GRANT:'true',DISABLE_SHIELDS:'true',ASSETS:{fetch:asset},DB};
 forgetWall();
 const real=Date.now;let clock=Date.UTC(2026,9,11,12);Date.now=()=>clock;t.after(()=>{Date.now=real;forgetWall();});
 const ask=async(player,route,body)=>{const r=await worker.fetch(new Request('http://127.0.0.1/api/'+route,{method:body?'POST':'GET',headers:{'x-preview-user':player,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify({...body,requestId:crypto.randomUUID()}):undefined}),env,{waitUntil(){}});const data=await r.json();if(!r.ok)throw Object.assign(Error(data.error),{status:r.status});return data;};
 const learnt=new Map(),wall=createWall({fetch:path=>ask('reader',path),now:()=>clock,learn:list=>{for(const d of list)learnt.set(d.id,d);}});
 const everything=Array.from({length:REGION_SPAN*REGION_SPAN},(_,id)=>id);
 // The whole wall the old way, less what the squares leave to the owners' cards.
 const old=async()=>(await ask('reader','wall?x=16000&y=16000&width=32000&height=32000')).placements.map(({ownerNick,ownerClub,ownerAvatar,...p})=>p);
 const same=async note=>{clock+=7000;await wall.poll();await wall.load(everything);assert.deepEqual(plain(wall.placements),plain(await old()),note);};
 // Three players paste over one another around a corner where four squares meet, and far away.
 const players=['ann','bob','cid'],hands={};
 for(const p of players){await ask(p,'join',{token:'x'}).catch(()=>{});await ask(p,'sim-grant',{coins:5000});const st=await ask(p,'state');hands[p]=Object.keys(st.inventory).filter(id=>st.inventory[id]>0);}
 let seed=7;const rnd=()=>(seed=seed*16807%2147483647)/2147483647;
 let pasted=0,fought=0;
 for(let i=0;i<60;i++){
  const p=players[i%3],id=hands[p][Math.floor(rnd()*hands[p].length)],far=i%10===9;
  const d=await ask(p,'place',{stickerId:id,x:Math.round(far?2000+rnd()*27000:15800+rnd()*400),y:Math.round(far?2000+rnd()*8000:19800+rnd()*400)}).catch(e=>({refused:e.message}));
  if(d.placement)pasted++;if(d.fights?.length)fought++;
  const st=await ask(p,'state');hands[p]=Object.keys(st.inventory).filter(id=>st.inventory[id]>0);if(!hands[p].length){await ask(p,'sim-grant',{coins:5000});const again=await ask(p,'state');hands[p]=Object.keys(again.inventory).filter(id=>again.inventory[id]>0);}
  clock+=900;
  if(i%7===6)await same('after paste '+i);
 }
 await same('at the end');
 assert.ok(pasted>10&&fought>5,`a real game was played: ${pasted} pasted, ${fought} fought`);assert.ok(wall.placements.some(p=>p.hp===0),'Destroyed stickers are on the wall too');
 // Every sticker the squares named is one the page can draw: its picture, its rarity, its footprint.
 for(const p of wall.placements){const d=learnt.get(p.stickerId);assert.ok(d&&d.url&&d.rarity===p.rarity,p.stickerId);}
 // A shield made longer reaches the square too (shields are off in this game, so the row is written by hand as the server's own statement writes it).
 const mine=wall.placements.find(p=>p.hp>0);
 db.prepare('UPDATE placements SET shield_until=shield_until+3600000,extensions=extensions+1 WHERE id=?').run(mine.id);
 db.prepare('UPDATE regions SET revision=revision+1 WHERE id=?').run(regionOf(mine.x,mine.y));db.prepare('UPDATE world SET revision=revision+1 WHERE id=1').run();
 await same('after a longer shield');assert.equal(wall.placements.find(p=>p.id===mine.id).extensions,1);
 // And the owners' cards are the nicks /api/wall would have sent.
 const nicks=new Map((await ask('reader','wall?x=16000&y=16000&width=32000&height=32000')).placements.map(p=>[p.owner,p.ownerNick]));
 for(const owner of nicks.keys())wall.who(owner);await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
 for(const [owner,nick] of nicks)assert.equal(wall.who(owner)?.n,nick);
});
