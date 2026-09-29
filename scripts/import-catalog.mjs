import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {RARITIES} from '../public/rules.js';
const dir=process.argv[2];if(!dir)throw Error('Provide catalog source directory');
const entries=JSON.parse(await readFile(dir+'/catalog.json','utf8'));
const groups=JSON.parse(await readFile(dir+'/collections.json','utf8'));
const original=execFileSync('git',['show','c79f6e2e345ae6b22de53b717bab9f11ce979206:dist/app.js'],{encoding:'utf8'});
const legacy=[...original.matchAll(/id: '([^']+)', name: '([^']+)', file: '([^']+)', rarity: '([^']+)'/g)].map(m=>({id:'legacy-'+m[1],name:m[2],url:'/assets/stickers/'+m[3],rarity:m[4],collectionId:'genesis',source:'SigStick',family:'genesis'}));
const familyStyles={pepe:['Pepe & Peepo','#79e79a',199,2],cats:['Internet Cats','#54c3ff',149,1.5],doge:['Doge & Cheems','#ffcd50',249,2.5],wojak:['Wojak & Chad','#bda9ff',299,3],troll:['Trollface & Rage','#ff877b',349,3.5],classics:['Internet Classics','#ff85d6',399,4]};
const collections=groups.map((c,i)=>{const style=familyStyles[c.family]||familyStyles.classics;return {...c,familyName:style[0],color:style[1],cost:style[2]+((Number(c.id.split('-').at(-1))||1)-1)*20,tier:style[3]+((Number(c.id.split('-').at(-1))||1)-1)*.2,number:i+2};});
collections.unshift({id:'genesis',name:'Genesis · Первая коллекция',family:'genesis',familyName:'Первая коллекция',count:legacy.length,cover:'/assets/stickers/peepo-4.webp',color:'#b17aff',cost:99,tier:1,number:1});
const stickers=[...legacy];
for(const c of collections.slice(1)){
 const list=entries.filter(s=>s.collectionId===c.id).sort((a,b)=>b.popularity-a.popularity);
 list.forEach((s,i)=>{const p=i/list.length;const rarity=p<.002?'mythic':p<.02?'legendary':p<.10?'epic':p<.30?'rare':'common';stickers.push({...s,rarity});});
}
for(const s of stickers){const c=collections.find(c=>c.id===s.collectionId),r=RARITIES[s.rarity];Object.assign(s,{value:Math.round(r.value*c.tier),hp:Math.round(r.value*c.tier),damage:Math.round(r.damage*c.tier),shieldHours:r.shieldHours,size:r.size,collectionName:c.name});}
for(const c of collections){const ss=stickers.filter(s=>s.collectionId===c.id);c.count=ss.length;c.preview=ss.slice(0,5);c.rarityCounts=Object.fromEntries(Object.keys(RARITIES).map(r=>[r,ss.filter(s=>s.rarity===r).length]));const denom=Object.entries(c.rarityCounts).reduce((sum,[r,n])=>sum+(n?RARITIES[r].weight:0),0);c.odds=Object.fromEntries(Object.entries(c.rarityCounts).filter(([,n])=>n).map(([r])=>[r,+(RARITIES[r].weight/denom*100).toFixed(4)]));}
if(new Set(stickers.map(s=>s.id)).size!==stickers.length)throw Error('Duplicate source IDs');
if(entries.length<25000)throw Error('Incomplete catalog');
await mkdir('public',{recursive:true});await mkdir('docs',{recursive:true});
await writeFile('public/catalog.json',JSON.stringify(stickers));await writeFile('public/collections.json',JSON.stringify(collections));
await writeFile('docs/catalog-provenance.json',await readFile(dir+'/catalog-report.json'));
await writeFile('docs/catalog-samples.json',await readFile(dir+'/sample-verification.json'));
console.log(JSON.stringify({stickers:stickers.length,collections:collections.length,families:[...new Set(collections.map(c=>c.family))]}));
