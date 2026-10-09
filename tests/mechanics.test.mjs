import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {WORLD_SIZE,placementOutcome,overlaps,weightedPick,RARITIES} from '../public/rules.js';
const basic={x:1000,y:1000,size:90,rotation:0};
const defender={...basic,id:'epic',size:172,hp:1000,maxHp:1000,shieldUntil:1000,layer:1};
test('active shield blocks even a powerful attack, exact expiry unlocks HP',()=>{
 assert.equal(placementOutcome(basic,[defender],{hp:15000},999).kind,'shield');
 assert.equal(placementOutcome(basic,[defender],{hp:10},1000).hp,990);
});
test('100 common stickers burn through epic; 101st can stick',()=>{
 let p={...defender};for(let i=1;i<=100;i++){const r=placementOutcome(basic,[p],{hp:10},2000);assert.equal(r.kind,'attack');assert.equal(r.hp,1000-i*10);p={...p,hp:r.hp};}
 assert.equal(placementOutcome(basic,[p],{hp:10},2000).kind,'place');
});
test('strong attacker survives with the defender HP subtracted',()=>{
 const weak={...basic,id:'weak',hp:10,maxHp:10,shieldUntil:0,layer:1};
 const result=placementOutcome({...basic,size:172},[weak],{hp:1000},2000);
 assert.equal(result.kind,'conquer');
 assert.equal(result.hp,0);
 assert.equal(result.attackerHp,990);
 assert.equal(result.damage,10);
 assert.equal(placementOutcome(basic,[weak],{hp:10},2000).attackerHp,0);
});
test('a shield on a lower layer refuses the paste; without it the freshest sticker is fought first, and a spent sticker reaches no further',()=>{
 const low={...defender,shieldUntil:3000},high={...defender,id:'top',shieldUntil:0,layer:2};
 const refused=placementOutcome(basic,[low,high],{hp:10},2000);
 assert.equal(refused.kind,'shield');assert.equal(refused.target.id,'epic');assert.equal(refused.remaining,1000);assert.ok(!('fights' in refused));
 const spent=placementOutcome(basic,[{...low,shieldUntil:0},high],{hp:10},2000);
 assert.equal(spent.kind,'attack');assert.equal(spent.target.id,'top');assert.deepEqual(spent.fights.map(f=>[f.target.id,f.damage,f.hp,f.attackerHp]),[['top',10,990,0]]);
 assert.deepEqual(spent.untouched.map(t=>t.id),['epic']);
 // The order is by layer, whatever the order the stickers are listed in.
 assert.equal(placementOutcome(basic,[high,{...low,shieldUntil:0}],{hp:10},2000).target.id,'top');
});
// The owner's rule of 9 October 2026 and the examples he approved with it, number for number.
test('a new sticker fights every live sticker it touches, the freshest first, with the HP the fight before left it',()=>{
 const spot={x:500,y:500,size:100,rotation:0};
 const on=(id,rarity,layer,hp=RARITIES[rarity].hp,extra={})=>({...spot,id,rarity,layer,hp,maxHp:RARITIES[rarity].hp,shieldUntil:0,...extra});
 const paste=(rarity,placed,now=10)=>placementOutcome(spot,placed,{rarity,hp:RARITIES[rarity].hp},now);
 const told=o=>o.fights.map(f=>[f.target.id,f.damage,f.hp,f.attackerHp]);
 // An epic over four commons: all four destroyed, the epic is pasted with 2 880 HP.
 const epic=paste('epic',[1,2,3,4].map(i=>on('c'+i,'common',i)));
 assert.equal(epic.kind,'conquer');assert.equal(epic.attackerHp,2880);
 assert.deepEqual(told(epic),[['c4',30,0,2970],['c3',30,0,2940],['c2',30,0,2910],['c1',30,0,2880]]);assert.deepEqual(epic.untouched,[]);
 // A common over two commons: the new one and the fresher of the two both burn, the older one is not touched.
 const common=paste('common',[on('older','common',1),on('fresher','common',2)]);
 assert.equal(common.kind,'attack');assert.equal(common.attackerHp,0);assert.deepEqual(told(common),[['fresher',30,0,0]]);assert.deepEqual(common.untouched.map(t=>t.id),['older']);
 // A rare over a fresh common and an older rare: the common is destroyed, the rare is hit for 570 and left with 30,
 // the new rare burns.
 const rare=paste('rare',[on('rare','rare',1),on('common','common',2)]);
 assert.equal(rare.kind,'attack');assert.deepEqual(told(rare),[['common',30,0,570],['rare',570,30,0]]);
 assert.deepEqual([rare.target.id,rare.damage,rare.hp,rare.attackerHp],['rare',570,30,0]);assert.deepEqual(rare.untouched,[]);
 // A legendary over ten rares: all ten destroyed, pasted with 9 000 HP.
 const legendary=paste('legendary',Array.from({length:10},(_,i)=>on('r'+i,'rare',i+1)));
 assert.equal(legendary.kind,'conquer');assert.equal(legendary.attackerHp,9000);assert.equal(legendary.fights.length,10);
 assert.ok(legendary.fights.every((f,i)=>f.target.id==='r'+(9-i)&&f.damage===600&&f.hp===0&&f.attackerHp===15000-600*(i+1)));
 // target, damage and hp speak of the last fight; with one sticker under it the answer is what it always was.
 assert.deepEqual([legendary.target.id,legendary.damage,legendary.hp],['r0',600,0]);
 const one=paste('rare',[on('only','common',1)]);assert.deepEqual([one.kind,one.target.id,one.damage,one.hp,one.attackerHp,one.fights.length],['conquer','only',30,0,570,1]);
 // No live sticker under it: no fight, the sticker goes up whole.
 const free=paste('rare',[on('far','common',1,30,{x:5000})]);assert.deepEqual([free.kind,free.attackerHp,free.fights.length,free.untouched.length],['place',600,0,0]);assert.ok(!('target' in free));
});
test('what the approved rule leaves to arithmetic: weaker blows partway, the 1 HP minimum, destroyed stickers, own stickers, shields',()=>{
 const spot={x:500,y:500,size:100,rotation:0};
 const on=(id,rarity,layer,hp=RARITIES[rarity].hp,extra={})=>({...spot,id,rarity,layer,hp,maxHp:RARITIES[rarity].hp,shieldUntil:0,...extra});
 const paste=(rarity,placed,now=10)=>placementOutcome(spot,placed,{rarity,hp:RARITIES[rarity].hp},now);
 const told=o=>o.fights.map(f=>[f.target.id,f.damage,f.hp,f.attackerHp]);
 // A rare works down through a common, then a wounded epic, legendary and mythic. Each win costs it the target's HP
 // divided by its share against that rarity: 30, then 100, then 10×4, then 3×16; the damage it can still do is what it
 // has left times the share, rounded down (470/4=117 against the legendary, 430/16=26 against the mythic).
 const chain=paste('rare',[on('m','mythic',1,3),on('l','legendary',2,10),on('e','epic',3,100),on('c','common',4)]);
 assert.equal(chain.kind,'conquer');assert.deepEqual(told(chain),[['c',30,0,570],['e',100,0,470],['l',10,0,430],['m',3,0,382]]);assert.equal(chain.attackerHp,382);
 // The same chain against a legendary with more HP than the rare can still take off: 117 of its 200 go, the rare is
 // spent there and the mythic under it is not touched.
 const stopped=paste('rare',[on('m','mythic',1,3),on('l','legendary',2,200),on('e','epic',3,100),on('c','common',4)]);
 assert.equal(stopped.kind,'attack');assert.deepEqual(told(stopped),[['c',30,0,570],['e',100,0,470],['l',117,83,0]]);assert.deepEqual(stopped.untouched.map(t=>t.id),['m']);
 // Exactly as much as the target has is a draw, as in a single fight: both burn. One more HP is a win that leaves 4.
 assert.deepEqual(told(paste('rare',[on('l','legendary',1,142),on('e','epic',2,30)])),[['e',30,0,570],['l',142,0,0]]);
 assert.deepEqual(told(paste('rare',[on('l','legendary',1,141),on('e','epic',2,30)])),[['e',30,0,570],['l',141,0,6]]);
 // What is left of a sticker always takes at least 1 HP off: a common with 7 HP left against an epic deals 7/4, one
 // whole HP; with 1 HP left against a legendary it still deals 1.
 assert.deepEqual(told(paste('common',[on('e','epic',1,7),on('c','common',2,23)])),[['c',23,0,7],['e',1,6,0]]);
 assert.deepEqual(told(paste('common',[on('l','legendary',1,5),on('c','common',2,29)])),[['c',29,0,1],['l',1,4,0]]);
 assert.deepEqual(told(paste('common',[on('l','legendary',1,1),on('c','common',2,29)])),[['c',29,0,1],['l',1,0,0]]);
 // HP is whole at every step, and a sticker that wins keeps at least 1.
 for(const a of ['common','rare','epic','legendary','mythic'])for(const t of ['common','rare','epic','legendary','mythic'])for(const hp of [1,2,3,29,30,31,599,600]){
  const o=paste(a,[on('second',t,1,hp),on('first','common',2,29)]);
  for(const f of o.fights){assert.ok(Number.isInteger(f.hp)&&f.hp>=0&&Number.isInteger(f.attackerHp)&&f.attackerHp>=0&&f.damage>=1,`${a} over ${t} ${hp}`);}
  assert.equal(o.kind==='conquer',o.attackerHp>0);assert.equal(o.fights.at(-1).attackerHp,o.attackerHp);
 }
 // A destroyed sticker is not fought, wherever it lies in the pile: it is only covered.
 const pile=paste('rare',[on('dead-low','rare',1,0),on('live','common',2),on('dead-top','epic',3,0)]);
 assert.deepEqual(told(pile),[['live',30,0,570]]);assert.equal(pile.kind,'conquer');
 assert.equal(paste('common',[on('dead','mythic',1,0)]).kind,'place');
 // The player's own stickers are fought like anyone's: the rule does not look at the owner.
 assert.deepEqual(told(paste('rare',[on('mine','common',1,30,{owner:'me'}),on('theirs','common',2,30,{owner:'other'})])),[['theirs',30,0,570],['mine',30,0,540]]);
 // A shield on any sticker under the footprint refuses the whole paste, the oldest and a destroyed one's neighbour
 // included; the moment it ends, the fights go ahead.
 const guarded=[on('old','common',1,30,{shieldUntil:100}),on('mid','common',2),on('new','common',3)];
 assert.equal(paste('legendary',guarded,99).kind,'shield');assert.equal(paste('legendary',guarded,99).target.id,'old');assert.equal(paste('legendary',guarded,100).fights.length,3);
 // Two shields: the answer names the fresher one, as before.
 assert.equal(paste('legendary',[on('a','common',1,30,{shieldUntil:500}),on('b','common',2,30,{shieldUntil:300})],99).target.id,'b');
 // A sticker that only touches the edge of the footprint is fought like one covered whole; one a pixel away is not.
 assert.equal(paste('rare',[on('edge','common',1,30,{x:599})]).fights.length,1);assert.equal(paste('rare',[on('edge','common',1,30,{x:600})]).kind,'place');
});
test('rotated footprints, edge contact, and distant stickers',()=>{
 assert.equal(overlaps(basic,{...basic,x:1090}),false);
 assert.equal(overlaps(basic,{...basic,x:1089}),true);
 assert.equal(overlaps(basic,{...basic,x:1095,rotation:45}),true);
 assert.equal(overlaps(basic,{...basic,x:20000}),false);assert.ok(WORLD_SIZE>=32000);
});
test('curated assets: rejected excluded, families consistent, each image in one case',async()=>{
 const stickers=JSON.parse(await readFile('public/catalog.json'));
 const collections=JSON.parse(await readFile('public/collections.json'));
 const report=JSON.parse(await readFile('public/curation-report.json'));
 const rejected=JSON.parse(await readFile('public/retired-catalog.json'));
 const added=report.iconicExpansion?.added||0;
 assert.equal(stickers.length,report.retained+added);
 assert.equal(stickers.length+rejected.length,(report.iconicExpansion?.originalImportTotal||25025)+added);
 assert.equal(new Set(stickers.map(s=>s.id)).size,stickers.length);assert.equal(new Set(stickers.map(s=>s.url)).size,stickers.length);
 const excluded=new Set(rejected.map(s=>s.id));assert.ok(stickers.every(s=>!excluded.has(s.id)));
 const available=stickers.filter(s=>!s.caseExcluded);
 assert.equal(collections.reduce((n,c)=>n+c.count,0),available.length);
 const identities=available.map(s=>s.visualIdentity||s.id);
 assert.equal(new Set(identities).size,identities.length,'Known visual duplicates cannot appear in multiple cases');
 for(const c of collections){const pool=available.filter(s=>s.collectionId===c.id);assert.equal(pool.length,c.count);assert.ok(pool.every(s=>s.family===c.family));assert.ok(c.cost>0);assert.ok(c.count>0&&c.count<=900);for(let i=0;i<100;i++)assert.equal(weightedPick(pool).collectionId,c.id);for(const s of c.preview)assert.ok(pool.some(x=>x.id===s.id));}
 for(const s of stickers){assert.ok(collections.some(c=>c.id===s.collectionId));assert.ok(RARITIES[s.rarity].hp>0&&RARITIES[s.rarity].shieldHours>0);for(const k of ['value','hp','damage','shieldHours'])assert.ok(!(k in s),k);}
 // Strength and shield are not stored with a sticker: the server sets them from its rarity and the price of its case.
 for(const s of rejected)for(const k of ['value','hp','damage','shieldHours'])assert.ok(!(k in s),k);
 assert.equal(RARITIES.epic.shieldHours,24);for(const c of collections)assert.ok(!('tier' in c));
});

test('measured stickers collide by their visible box, unmeasured ones by the full square',async()=>{
 const {footprintSize,overlaps,corners}=await import('../public/rules.js');
 const wide={hitBounds:{x:0,y:20,width:100,height:40,sourceWidth:100,sourceHeight:100}};
 assert.deepEqual(footprintSize(wide,200),{w:200,h:80,ox:0,oy:-20});
 assert.deepEqual(footprintSize({},200),{w:200,h:200,ox:0,oy:0});
 const a={x:0,y:0,size:200,rotation:0,...footprintSize(wide,200)},above={x:0,y:-100,size:200,rotation:0,...footprintSize(wide,200)};
 assert.deepEqual(corners(a)[0],[-100,-60]);
 assert.equal(overlaps(a,above),false);
 assert.equal(overlaps({x:0,y:0,size:200,rotation:0},{x:0,y:-100,size:200,rotation:0}),true);
});
test('a destroyed sticker is hidden only when nothing of it can be seen',async()=>{
 const {hiddenUnder}=await import('../public/rules.js');
 const big={x:1000,y:1000,size:200,rotation:0},nick={x:1090,y:1000,size:40,rotation:0};
 // A small sticker that beat a big one by its edge hides nothing of it.
 assert.equal(hiddenUnder(big,[nick]),false);
 // One sticker of the same size on the same spot leaves the edges in doubt, two do not.
 assert.equal(hiddenUnder(big,[{...big}]),false);assert.equal(hiddenUnder(big,[{...big},{...big,rotation:0}]),true);
 // A clearly larger one hides it alone; a rotated one of the same size leaves corners out.
 assert.equal(hiddenUnder(big,[{...big,size:260}]),true);assert.equal(hiddenUnder(big,[{...big,size:200,rotation:45},{...big,rotation:45}]),false);
});
test('strength comes from rarity; a sticker two or more steps below hits four times weaker per step',async()=>{
 const {strikeShare,shieldHoursFor}=await import('../public/rules.js');
 assert.equal(strikeShare('common','common'),1);assert.equal(strikeShare('common','rare'),1);assert.equal(strikeShare('mythic','common'),1);
 assert.equal(strikeShare('common','epic'),1/4);assert.equal(strikeShare('epic','mythic'),1/4);assert.equal(strikeShare('rare','mythic'),1/16);assert.equal(strikeShare('common','mythic'),1/64);
 const on=(rarity,hp=RARITIES[rarity].hp)=>[{id:'t',x:500,y:500,size:100,rotation:0,hp,maxHp:RARITIES[rarity].hp,shieldUntil:0,layer:1,rarity}];
 const hit=(a,t,hp)=>placementOutcome({x:500,y:500,size:100,rotation:0},on(t,hp),{rarity:a,hp:RARITIES[a].hp},10);
 // Three legendaries bring a mythic down; an epic takes a sixtieth, a common next to nothing but never zero.
 assert.equal(hit('legendary','mythic').damage,15000);assert.equal(hit('epic','mythic').damage,750);assert.equal(hit('common','mythic').damage,1);
 // A win leaves the winner what it did not spend: a rare over an epic's last 100 HP pays 400 of its own.
 const win=hit('rare','epic',100);assert.equal(win.kind,'conquer');assert.equal(win.attackerHp,600-100);
 const far=hit('rare','legendary',10);assert.equal(far.kind,'conquer');assert.equal(far.attackerHp,600-40);
 // The shield follows the price of the case, the strength does not.
 assert.equal(shieldHoursFor('mythic',149,149),168);assert.equal(shieldHoursFor('mythic',298,149),336);assert.equal(shieldHoursFor('common',100,149),.25);
});

test('the club quarter: a sticker is in it when any part of its footprint is, however it is turned; touching the border is not being in',async()=>{
 const {inClubZone,CLUB_ZONE:Z,corners,footprintSize}=await import('../public/rules.js');
 assert.deepEqual(Z,{x0:14500,y0:11000,x1:17500,y1:14000});
 const catalog=JSON.parse(await readFile('public/catalog.json','utf8')),sad=catalog.find(s=>s.id==='legacy-peepo-sad'),mythic=catalog.find(s=>s.rarity==='mythic'&&!s.caseExcluded);
 const at=(s,x,y,rotation=0)=>({x,y,size:s.size,...footprintSize(s,s.size),rotation}),box=(x,y,w,h,rotation=0)=>({x,y,size:Math.max(w,h),w,h,ox:0,oy:0,rotation});
 const cornerInside=p=>corners(p).some(([x,y])=>x>Z.x0&&x<Z.x1&&y>Z.y0&&y<Z.y1);
 // How much of a footprint lies inside the quarter, exactly: the turned rectangle cut by the four borders.
 const cut=(poly,inside,cross)=>{const out=[];for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length],ia=inside(a),ib=inside(b);if(ia)out.push(a);if(ia!==ib)out.push(cross(a,b));}return out;};
 const area=poly=>Math.abs(poly.reduce((sum,[x,y],i)=>{const [u,v]=poly[(i+1)%poly.length];return sum+x*v-u*y;},0))/2;
 const X=(a,b,x)=>[x,a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0])],Y=(a,b,y)=>[a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1]),y];
 const inside=p=>{let poly=corners(p);for(const [keep,cross] of [[q=>q[0]>=Z.x0,(a,b)=>X(a,b,Z.x0)],[q=>q[0]<=Z.x1,(a,b)=>X(a,b,Z.x1)],[q=>q[1]>=Z.y0,(a,b)=>Y(a,b,Z.y0)],[q=>q[1]<=Z.y1,(a,b)=>Y(a,b,Z.y1)]]){poly=cut(poly,keep,cross);if(!poly.length)return 0;}return area(poly);};
 // The plain cases.
 assert.equal(inClubZone(at(sad,16000,12500)),true);assert.equal(inClubZone(at(sad,16000,12500,33)),true);assert.equal(inClubZone(at(sad,3000,3000,33)),false);assert.equal(inClubZone(at(sad,Z.x0-20,12500)),true);
 // What the old rule let through: a turned sticker lying over a corner of the quarter with all four of its own corners
 // outside, a third of it inside. The review's best finds for a sticker of the first free kit and for a mythic.
 const common=catalog.find(s=>s.id==='7tv:01GAFPT5TR00093AHD0CWB4A5B');
 for(const p of [at(sad,14510,11010,135),at(common,14510,11010,-45),at(mythic,14530,11030,135)]){
  assert.equal(cornerInside(p),false);assert.ok(inside(p)>.3*p.w*p.h,String(inside(p)/(p.w*p.h)));assert.equal(inClubZone(p),true,JSON.stringify(p));
 }
 // The same at the other three corners of the quarter: the place the old rule allowed with the most of the sticker inside.
 for(const [cx,cy] of [[Z.x1,Z.y0],[Z.x1,Z.y1],[Z.x0,Z.y1]]){
  let best=null;for(const rotation of [45,135])for(let dx=-60;dx<=60;dx+=5)for(let dy=-60;dy<=60;dy+=5){const p=at(sad,cx+dx,cy+dy,rotation);if(!cornerInside(p)&&(!best||inside(p)>inside(best)))best=p;}
  assert.ok(inside(best)>.3*best.w*best.h,`${cx} ${cy}`);assert.equal(inClubZone(best),true,JSON.stringify(best));
 }
 // A long strip across the whole quarter, and one bigger than the quarter: no corner inside either.
 for(const p of [box(16000,12500,4000,40),box(16000,12500,40,4000,10),box(16000,12500,9000,9000,20)]){assert.equal(cornerInside(p),false);assert.equal(inClubZone(p),true);}
 // Flush against each side from outside is outside; one pixel further in is in.
 const f=footprintSize(sad,sad.size);
 for(const [x,y,dx,dy] of [[Z.x0-f.ox-f.w/2,12500,1,0],[Z.x1-f.ox+f.w/2,12500,-1,0],[16000,Z.y0-f.oy-f.h/2,0,1],[16000,Z.y1-f.oy+f.h/2,0,-1]]){assert.equal(inClubZone(at(sad,x,y)),false,x+' '+y);assert.equal(inClubZone(at(sad,x+dx,y+dy)),true,x+' '+y);}
 // Corner to corner, and a tip of a diamond on the border: a touch, not an overlap.
 assert.equal(inClubZone(box(Z.x0-50,Z.y0-50,100,100)),false);assert.equal(inClubZone(box(Z.x0-50+1,Z.y0-50+1,100,100)),true);
 assert.equal(inClubZone(box(Z.x0-Math.SQRT1_2*100,12500,100,100,45)),false);assert.equal(inClubZone(box(Z.x0-Math.SQRT1_2*100+1,12500,100,100,45)),true);
 // Just outside each side, at every turn: allowed. The same sticker a pixel over the border: not.
 for(let rotation=-360;rotation<=360;rotation+=15)for(const s of [sad,mythic]){
  const c=corners(at(s,0,0,rotation)),xs=c.map(q=>q[0]),ys=c.map(q=>q[1]);
  for(const [x,y,dx,dy] of [[Z.x0-Math.max(...xs)-1,12500,2,0],[Z.x1-Math.min(...xs)+1,12500,-2,0],[16000,Z.y0-Math.max(...ys)-1,0,2],[16000,Z.y1-Math.min(...ys)+1,0,-2]]){
   assert.equal(inClubZone(at(s,x,y,rotation)),false,`${s.id} ${rotation} ${x} ${y}`);assert.equal(inClubZone(at(s,x+dx,y+dy,rotation)),true,`${s.id} ${rotation} ${x+dx} ${y+dy}`);
  }
 }
 // The review's own search around a corner of the quarter, every turn it tried: the rule and the exact area agree
 // everywhere, so there is no place left where a sticker judged outside has anything inside.
 let checked=0;
 for(const rotation of [45,-45,135,-135,30,60,40,50])for(let dx=-200;dx<=200;dx+=5)for(let dy=-200;dy<=200;dy+=5){
  const p=at(sad,Z.x0+dx,Z.y0+dy,rotation),a=inside(p);checked++;
  if(inClubZone(p)!==a>1e-6)assert.fail(`${JSON.stringify(p)}: ${a} px² inside, judged ${inClubZone(p)?'in':'out'}`);
 }
 assert.ok(checked>50000);
});
