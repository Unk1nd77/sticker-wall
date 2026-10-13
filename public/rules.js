export const WORLD_SIZE = 32000;
// The wall is cut into fixed squares; each has its own version, so players far apart never make each
// other retry. NEIGHBOUR_REACH is how far around itself a placement looks for stickers it could touch.
// Smaller squares mean fewer needless retries in a crowded place (measured: 1000 gives about a quarter
// of the conflicts 2000 does); below twice the reach a placement would guard more than four of them.
export const REGION_SIZE = 1000, REGION_SPAN = Math.ceil(WORLD_SIZE/REGION_SIZE), NEIGHBOUR_REACH = 500;
const regionIndex=v=>Math.max(0,Math.min(REGION_SPAN-1,Math.floor(v/REGION_SIZE)));
export const regionOf=(x,y)=>regionIndex(y)*REGION_SPAN+regionIndex(x);
// Every region the box x±reach, y±reach touches: one to four of them, since the box is no wider than a region.
export function regionsAround(x,y,reach=NEIGHBOUR_REACH){
 const ids=[];
 for(let ry=regionIndex(y-reach);ry<=regionIndex(y+reach);ry++)for(let rx=regionIndex(x-reach);rx<=regionIndex(x+reach);rx++)ids.push(ry*REGION_SPAN+rx);
 return ids;
}
// Strength comes from rarity alone: hp is what a sticker has, takes and deals. shieldHours is the shield of a sticker
// from the cheapest case; a dearer case stretches it in proportion to its price (see shieldHoursFor).
export const RARITIES = {
 common:{label:'Common',color:'#8491a6',weight:70,shieldHours:.25,hp:30,size:92},
 rare:{label:'Rare',color:'#479dff',weight:20,shieldHours:6,hp:600,size:124},
 epic:{label:'Epic',color:'#b663ff',weight:8,shieldHours:24,hp:3000,size:172},
 legendary:{label:'Legendary',color:'#ffc745',weight:1.8,shieldHours:72,hp:15000,size:220},
 mythic:{label:'Mythic',color:'#ff5fba',weight:.2,shieldHours:168,hp:45000,size:264}
};
export const shieldHoursFor=(rarity,caseCost,cheapestCost)=>RARITIES[rarity].shieldHours*Math.max(1,caseCost/cheapestCost||1);
// How much of its HP a sticker turns into damage. Equal, weaker and the next rarity up take it in full; every
// further step up takes four times less, so a crowd of cheap stickers does not bring down a rare one.
const RANK=Object.keys(RARITIES);
export const STEP_WEAKER=4;
export const strikeShare=(attacker,target)=>STEP_WEAKER**-Math.max(0,RANK.indexOf(target||'common')-RANK.indexOf(attacker||'common')-1);
// Extending a shield adds the sticker's own shield length again. The first extension costs a tenth of what a sticker
// of this rarity costs to get from its case on average; each next one for the same sticker costs twice the last.
export const extendPrice=(rarity,caseCost,done)=>Math.round(caseCost/(RARITIES[rarity].weight/100)*.1*2**done);
// Coins bought with money (1 $ = 1000) that open the club, and the quarter of the wall only its members paste in.
// Everyone can look at it; inside, the usual rules apply. The club gives nothing in a fight.
export const COINS_PER_DOLLAR=1000,CLUB_COINS=100*COINS_PER_DOLLAR;
export const CLUB_ZONE={x0:14500,y0:11000,x1:17500,y1:14000};
// A sticker is in the quarter when any part of its turned footprint is: a corner inside is not needed, a side cut by a
// corner of the quarter is enough. Only touching the border from outside is not being in. Separating-axis test between
// the footprint and the quarter's rectangle: its own two axes first, then the footprint's two (a rectangle has no more).
const CLUB_EDGE=1e-6;
export function inClubZone(p){
 const c=corners(p),z=CLUB_ZONE,box=[[z.x0,z.y0],[z.x1,z.y0],[z.x1,z.y1],[z.x0,z.y1]],xs=c.map(q=>q[0]),ys=c.map(q=>q[1]);
 if(Math.max(...xs)<=z.x0+CLUB_EDGE||Math.min(...xs)>=z.x1-CLUB_EDGE||Math.max(...ys)<=z.y0+CLUB_EDGE||Math.min(...ys)>=z.y1-CLUB_EDGE)return false;
 for(let i=0;i<2;i++){const [px,py]=c[i],[qx,qy]=c[i+1],length=Math.hypot(qx-px,qy-py)||1,project=v=>(v[0]*(qy-py)-v[1]*(qx-px))/length,a=c.map(project),b=box.map(project);if(Math.max(...a)<=Math.min(...b)+CLUB_EDGE||Math.max(...b)<=Math.min(...a)+CLUB_EDGE)return false;}
 return true;
}
// The one-time starter pack: 2 $ of coins (thirteen cheapest cases) and one legendary for certain.
export const STARTER_COINS=2*COINS_PER_DOLLAR;
// Shielded stickers one account may have on the wall at once; one placed beyond that gets no shield.
export const SHIELDED_LIMIT=30;
// Preserve every owned copy while collapsing confirmed image aliases to one ID.
export function canonicalInventory(inventory,byId){
 const result={};
 for(const [id,count] of Object.entries(inventory)){
  const identity=byId.get(id)?.visualIdentity;
  const target=identity&&byId.has(identity)?identity:id;
  result[target]=(result[target]||0)+count;
 }
 return result;
}
export function stickerImageRect(sticker,width,height,size){
 const bounds=sticker?.renderBounds;
 let x=0,y=0,w=width,h=height;
 if(bounds&&bounds.sourceWidth>0&&bounds.sourceHeight>0){
  const sx=width/bounds.sourceWidth,sy=height/bounds.sourceHeight;
  const candidate=[bounds.x*sx,bounds.y*sy,bounds.width*sx,bounds.height*sy];
  if(candidate.every(Number.isFinite)&&candidate[0]>=0&&candidate[1]>=0&&candidate[2]>0&&candidate[3]>0&&candidate[0]+candidate[2]<=width&&candidate[1]+candidate[3]<=height)[x,y,w,h]=candidate;
 }
 const scale=size/Math.max(w,h),dw=w*scale,dh=h*scale;
 return [x,y,w,h,-dw/2,-dh/2,dw,dh];
}
// A measured sticker collides by its visible box, placed where it sits inside the drawn image;
// an unmeasured one keeps the full square. Drawing size is the same either way.
export function footprintSize(sticker,size){
 const b=sticker?.hitBounds;
 if(!(b&&b.width>0&&b.height>0&&b.sourceWidth>0&&b.sourceHeight>0))return {w:size,h:size,ox:0,oy:0};
 const scale=size/Math.max(b.sourceWidth,b.sourceHeight);
 return {w:b.width*scale,h:b.height*scale,ox:(b.x+b.width/2-b.sourceWidth/2)*scale,oy:(b.y+b.height/2-b.sourceHeight/2)*scale};
}
export function corners(p){const a=(p.rotation||0)*Math.PI/180,c=Math.cos(a),s=Math.sin(a),w=(p.w??p.size)/2,h=(p.h??p.size)/2,ox=p.ox||0,oy=p.oy||0;return [[ox-w,oy-h],[ox+w,oy-h],[ox+w,oy+h],[ox-w,oy+h]].map(([x,y])=>[p.x+x*c-y*s,p.y+x*s+y*c]);}
// Separating-axis test on the rotated footprint rectangles.
export function overlaps(a,b){const aa=corners(a),bb=corners(b);for(const poly of [aa,bb])for(let i=0;i<4;i++){const p=poly[i],q=poly[(i+1)%4],axis=[q[1]-p[1],p[0]-q[0]],project=v=>v[0]*axis[0]+v[1]*axis[1],av=aa.map(project),bv=bb.map(project);if(Math.max(...av)<=Math.min(...bv)||Math.max(...bv)<=Math.min(...av))return false;}return true;}
// True when nothing of the destroyed sticker `d` can still be seen: every point of a 6×6 grid over its footprint,
// edges included, lies under stickers from `covers`. The corners of a footprint are often transparent, so one cover
// hides a point only with the middle 80% of its footprint; near the edges it takes two covers on top of each other.
// A sticker peeking out from under another is therefore kept rather than erased.
// The work is in two steps so that a caller with many destroyed stickers under the same covers measures the covers
// once: coverFrames and hiddenAmong. hiddenUnder is the two together and answers as it always has.
export function hiddenUnder(d,covers,n=6,core=.8){return hiddenAmong(d,coverFrames(covers,core),null,n);}
// Ten numbers a cover: where it is, how it is turned, how far its core and its whole footprint (a hair wider) reach
// from its middle.
export function coverFrames(covers,core=.8){
 const f=new Float64Array(covers.length*10);
 for(let k=0,o=0;k<covers.length;k++,o+=10){const c=covers[k],a=-(c.rotation||0)*Math.PI/180,w=c.w??c.size,h=c.h??c.size;f[o]=c.x;f[o+1]=c.y;f[o+2]=Math.cos(a);f[o+3]=Math.sin(a);f[o+4]=c.ox||0;f[o+5]=c.oy||0;f[o+6]=w*core/2;f[o+7]=h*core/2;f[o+8]=w*1.0001/2;f[o+9]=h*1.0001/2;}
 return f;
}
// hiddenUnder over covers measured beforehand. picked: which of them to weigh, by their numbers in `frames`; all of
// them when it is left out. A point is done with at its first core or its second cover.
// work, when given, is {left}: how many more times a cover may be weighed against a point, in this call and in later
// calls handed the same object. When it runs out the answer is false: "not known to be hidden" keeps a sticker and
// never erases one.
export function hiddenAmong(d,frames,picked,n=6,work){
 const m=picked?picked.length:frames.length/10,a=(d.rotation||0)*Math.PI/180,cos=Math.cos(a),sin=Math.sin(a),w=d.w??d.size,h=d.h??d.size;
 for(let i=0;i<n;i++)for(let j=0;j<n;j++){
  const u=(d.ox||0)+w*(i/(n-1)-.5),v=(d.oy||0)+h*(j/(n-1)-.5),x=d.x+u*cos-v*sin,y=d.y+u*sin+v*cos;
  let over=0,hidden=false;
  for(let k=0;k<m&&!hidden;k++){
   if(work&&--work.left<0)return false;
   const o=(picked?picked[k]:k)*10,dx=x-frames[o],dy=y-frames[o+1],s=Math.abs(dx*frames[o+2]-dy*frames[o+3]-frames[o+4]),t=Math.abs(dx*frames[o+3]+dy*frames[o+2]-frames[o+5]);
   hidden=s<=frames[o+6]&&t<=frames[o+7]||s<=frames[o+8]&&t<=frames[o+9]&&++over>1;
  }
  if(!hidden)return false;
 }
 return true;
}
// What pasting `sticker` at `proposal` does. A shield on any sticker the footprint touches refuses the paste: nothing
// is spent, nobody is hit. Otherwise the new sticker fights every live sticker it touches, whole or by an edge, its
// own included: the freshest (highest layer) first, then the older ones, each fight with the HP the fight before left
// it. The moment its HP is gone it is spent: the sticker it was fighting keeps what that fight left it, the older ones
// are not touched, nothing is pasted. One that outlives every fight is pasted with the HP it has left. (The owner's
// rule of 9 October 2026. Before it only the top sticker was fought, and a live one under it was buried without a fight.)
// fights: every fight in order: the target, the damage it took, its HP after, the attacker's HP after.
// kind: 'place' without a fight, 'conquer' when the sticker is pasted after its fights, 'attack' when it was spent.
// attackerHp: what the new sticker has left in the end, 0 when spent. target, damage, hp: the last fight, the one
// that decided it; on 'attack' that target is the only one a fight can have left alive. untouched: the live stickers
// under the footprint a spent sticker never reached.
export function placementOutcome(proposal,placed,sticker,now){
 const hits=placed.filter(p=>overlaps(proposal,p)).sort((a,b)=>b.layer-a.layer);
 const shielded=hits.find(p=>p.shieldUntil>now);
 if(shielded)return {kind:'shield',target:shielded,remaining:shielded.shieldUntil-now};
 const live=hits.filter(p=>p.hp>0),fights=[];let left=sticker.hp;
 for(const target of live){
  if(!(left>0))break;
  // What is left of the sticker is worth left*share of damage, at least 1. What a win leaves it is in its own HP.
  const share=strikeShare(sticker.rarity,target.rarity),reach=Math.max(1,Math.floor(left*share)),damage=Math.min(target.hp,reach);
  left=reach>target.hp?Math.max(1,Math.floor(left-target.hp/share)):0;
  fights.push({target,damage,hp:target.hp-damage,attackerHp:left});
 }
 const last=fights.at(-1);
 if(!last)return {kind:'place',attackerHp:left,fights,untouched:[]};
 return {kind:left>0?'conquer':'attack',target:last.target,damage:last.damage,hp:last.hp,attackerHp:left,fights,untouched:live.slice(fights.length)};
}
// What the page foretells of a paste before it is sent, in the server's own order (/api/place): the club's quarter turns
// a non-member away before anything else is looked at ({kind:'club'}); everything after is placementOutcome.
// member: whether this player is in the club.
export function pasteOutcome(proposal,placed,sticker,now,member){return !member&&inClubZone(proposal)?{kind:'club'}:placementOutcome(proposal,placed,sticker,now);}
// How the sticker in hand looks over a place, from what a paste there would do. Three looks a newcomer has to tell
// apart: 'refused', the server will paste nothing and the sticker stays in the inventory (a shield, the club's
// quarter); 'lost', the paste is taken but the sticker burns in its fights; 'fine', it is pasted, after a fight or without one.
export const ghostLook=out=>out.kind==='shield'||out.kind==='club'?'refused':out.kind==='attack'?'lost':'fine';
// The free daily case: the two top rarities drop eight times more rarely than from a paid one.
export const DAILY_WEIGHTS={common:71.75,rare:20,epic:8,legendary:.225,mythic:.025};
// A rarity that has not dropped in this many paid cases of one price in a row drops in the next for certain. For a
// legendary this is where the ladder of the first ones ends (worker/luck.js): the first come sooner.
export const GUARANTEE={legendary:150,mythic:1000};
// All a player is shown about chances (the owner's decision of 12 October 2026): one bar, which fills with every paid
// case of one price and is full when the next such case gives a legendary for certain. It fills fast at first and then
// a little slower: x of the way fills (1−e^(−kx))/(1−e^(−k)) of the bar: nothing at the start, about 70% half-way, all
// of it at the end, and never less for a longer way. No number is written by it; how many cases are left is the bar's
// tooltip and what a screen reader says.
export const BAR_CURVE=1.7;
export const barFill=x=>Math.expm1(-BAR_CURVE*Math.min(1,Math.max(0,x||0)))/Math.expm1(-BAR_CURVE);
export const BAR_WORDS={title:'До гарантированного легендарного',left:n=>`До гарантированного легендарного осталось платных кейсов этой цены: ${n}. Бесплатные кейсы не считаются.`,next:'Полоска полная: следующий платный кейс этой цены даст легендарный. Бесплатные кейсы не считаются.',none:'Полоска растёт с каждым платным кейсом этой цены. Бесплатные кейсы не считаются.'};
// g: what the server says of a case price: {opened, needed}, the paid cases since the last legendary and which case
// in the row is the certain one. Nothing for a guest. fill: how much of the bar is filled, all of it after needed−1
// cases, when the next one is the certain one. left: how many paid cases are left, the certain one counted.
export const guaranteeBar=g=>{if(!(g?.needed>0))return {fill:0,left:0,hint:BAR_WORDS.none};const left=Math.max(1,g.needed-g.opened);return {fill:barFill(g.opened/Math.max(1,g.needed-1)),left,hint:left>1?BAR_WORDS.left(left):BAR_WORDS.next};};
export function weightedPick(pool,random=Math.random,weights){
 const groups=Object.entries(RARITIES).map(([r,m])=>({items:pool.filter(s=>s.rarity===r),weight:weights?.[r]??m.weight})).filter(g=>g.items.length);
 let roll=random()*groups.reduce((sum,g)=>sum+g.weight,0);
 for(const g of groups){roll-=g.weight;if(roll<0)return g.items[Math.min(g.items.length-1,Math.floor(random()*g.items.length))];}
 return groups.at(-1).items.at(-1);
}
// Nicknames are shown to other players, so the alphabet is narrow: nothing that could be markup.
export const NICK_WORDS=['Пепе','Доге','Кек','Лол','Жаба','Шлёпа','Сигма','Вжух','Котэ','Бобр','Чад','Думер','Нуб','Тролль','Хайп','Рофл','Краш','Чилл','Вайб','Борщ'];
export const NICK_RULE='Ник — от 3 до 20 символов: буквы, цифры, «_» и «-», без пробелов.';
export function generateNick(random=Math.random){return `${NICK_WORDS[Math.min(NICK_WORDS.length-1,Math.floor(random()*NICK_WORDS.length))]}_${1000+Math.min(8999,Math.floor(random()*9000))}`;}
// Returns the trimmed nickname, or null when it breaks the rule.
export function cleanNick(value){const nick=typeof value==='string'?value.normalize('NFC').trim():'';return /^[A-Za-zА-Яа-яЁё0-9_-]{3,20}$/.test(nick)?nick:null;}
