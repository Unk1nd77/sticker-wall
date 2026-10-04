// Encode generated PNGs for delivery; measure framing without changing camera,
// source pixels, contents or proportions. CSS applies only uniform 2D fitting.
import {readFile,writeFile,readdir,mkdir,copyFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {createHash} from 'node:crypto';
const require=createRequire(import.meta.url);
let sharp;
try { sharp=require('sharp'); }
catch { sharp=require(`${homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp`); }
const plan=JSON.parse(await readFile('docs/case-art-v3-plan.json'));
const files=await readdir('docs/case-art-v3-results');
const results=new Map(await Promise.all(files.filter(n=>n.endsWith('.json')).map(async n=>{const r=JSON.parse(await readFile('docs/case-art-v3-results/'+n));return [r.caseId,r];})));
await mkdir('public/assets/cases/v3',{recursive:true});
await mkdir('artwork-sources/cases-v3',{recursive:true});
const manifest={},audit=[];
for(const t of plan.cases){
 const r=results.get(t.caseId);
 if(!r){
  if(!process.argv.includes('--partial'))throw Error('Missing case '+t.caseId);
  // A pending render must retain its previous family artwork, never advertise
  // another collection's meme as a placeholder.
  manifest[t.caseId]={url:`/assets/cases/${t.caseId.split('-')[0]}-premium-v2.webp`,heroId:t.heroId,accent:t.accent,number:t.number,label:t.label,status:'pending',frame:{size:100,left:0,top:0}};
  continue;
 }
 const source=await readFile(r.path);
 await copyFile(r.path,'artwork-sources/cases-v3/'+t.caseId+'.png');
 const {data,info}=await sharp(source).ensureAlpha().raw().toBuffer({resolveWithObject:true});
 const {width:w,height:h}=info;
 let transparent=false;
 for(let i=3;i<data.length;i+=4)if(data[i]<128){transparent=true;break;}
 const mask=new Uint8Array(w*h);
 for(let i=0;i<mask.length;i++)mask[i]=transparent?+(data[i*4+3]>=128):+(Math.max(data[i*4],data[i*4+1],data[i*4+2])>32);
 // Largest connected silhouette ignores stray specks in a generated cutout.
 const queue=new Int32Array(w*h);let best={count:0};
 for(let i=0;i<mask.length;i++){
  if(!mask[i])continue;
  let head=0,tail=1,count=0,minX=w,minY=h,maxX=0,maxY=0;queue[0]=i;mask[i]=0;
  while(head<tail){
   const p=queue[head++],x=p%w,y=Math.floor(p/w);count++;
   minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
    const nx=x+dx,ny=y+dy;if(nx<0||nx>=w||ny<0||ny>=h)continue;
    const n=ny*w+nx;if(mask[n]){mask[n]=0;queue[tail++]=n;}
   }
  }
  if(count>best.count)best={count,minX,minY,maxX,maxY};
 }
 if(best.count<w*h*.08)throw Error('Case silhouette too small '+t.caseId);
 const occupied=Math.max((best.maxX-best.minX+1)/w,(best.maxY-best.minY+1)/h);
 const fit=.90/occupied;
 const frame={size:+(fit*100).toFixed(4),left:+(50-fit*(best.minX+best.maxX+1)/w*50).toFixed(4),top:+(50-fit*(best.minY+best.maxY+1)/h*50).toFixed(4)};
 const url=`/assets/cases/v3/${t.caseId}.webp`;
 await sharp(source).webp({quality:88,alphaQuality:100,effort:5}).toFile('public'+url);
 const bytes=await readFile('public'+url);
 manifest[t.caseId]={url,heroId:t.heroId,accent:t.accent,number:t.number,label:t.label,status:'ready',frame};
 audit.push({caseId:t.caseId,width:w,height:h,transparent,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),bounds:best,frame,sourceKind:r.kind});
}
await writeFile('public/case-art-manifest.js','// Per-collection artwork and uniform framing. No gameplay values.\nexport const CASE_ARTWORKS = '+JSON.stringify(manifest,null,2)+';\n');
await writeFile('docs/case-art-v3-audit.json',JSON.stringify({background:plan.background,targetSilhouette:.9,sourcePixels:'No rotation, perspective change, crop, or stretching in delivery pipeline',assets:audit},null,2)+'\n');
console.log(JSON.stringify({ready:audit.length,total:plan.cases.length,bytes:audit.reduce((n,a)=>n+a.bytes,0)}));
