export const WORLD_SIZE = 32000;
export const RARITIES = {
 common:{label:'Common',color:'#8491a6',weight:70,shieldHours:.25,value:10,damage:10,size:92},
 rare:{label:'Rare',color:'#479dff',weight:20,shieldHours:6,value:200,damage:40,size:124},
 epic:{label:'Epic',color:'#b663ff',weight:8,shieldHours:24,value:1000,damage:100,size:172},
 legendary:{label:'Legendary',color:'#ffc745',weight:1.8,shieldHours:72,value:5000,damage:250,size:220},
 mythic:{label:'Mythic',color:'#ff5fba',weight:.2,shieldHours:168,value:15000,damage:500,size:264}
};
export function corners(p){const a=(p.rotation||0)*Math.PI/180,c=Math.cos(a),s=Math.sin(a),h=p.size/2;return [[-h,-h],[h,-h],[h,h],[-h,h]].map(([x,y])=>[p.x+x*c-y*s,p.y+x*s+y*c]);}
// Separating-axis test: the visible rotated sticker footprint, not its bounding circle.
export function overlaps(a,b){const aa=corners(a),bb=corners(b);for(const poly of [aa,bb])for(let i=0;i<4;i++){const p=poly[i],q=poly[(i+1)%4],axis=[q[1]-p[1],p[0]-q[0]],project=v=>v[0]*axis[0]+v[1]*axis[1],av=aa.map(project),bv=bb.map(project);if(Math.max(...av)<=Math.min(...bv)||Math.max(...bv)<=Math.min(...av))return false;}return true;}
export function placementOutcome(proposal,placed,sticker,now){
 const hits=placed.filter(p=>overlaps(proposal,p));
 const shielded=hits.filter(p=>p.shieldUntil>now).sort((a,b)=>b.layer-a.layer)[0];
 if(shielded)return {kind:'shield',target:shielded,remaining:shielded.shieldUntil-now};
 const target=hits.filter(p=>p.hp>0).sort((a,b)=>b.layer-a.layer)[0];
 if(target)return {kind:'attack',target,damage:Math.min(target.hp,sticker.damage),hp:Math.max(0,target.hp-sticker.damage)};
 return {kind:'place'};
}
export function weightedPick(pool,random=Math.random){
 const groups=Object.entries(RARITIES).map(([r,m])=>({items:pool.filter(s=>s.rarity===r),weight:m.weight})).filter(g=>g.items.length);
 let roll=random()*groups.reduce((sum,g)=>sum+g.weight,0);
 for(const g of groups){roll-=g.weight;if(roll<0)return g.items[Math.min(g.items.length-1,Math.floor(random()*g.items.length))];}
 return groups.at(-1).items.at(-1);
}
