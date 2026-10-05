// User-requested raster finishing of an openly sourced existing Pikachu image.
// No character generation: preserve the source artwork as a dimensional relief.
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {createHash} from 'node:crypto';
const sharp=createRequire(import.meta.url)(`${homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp`);
const config=JSON.parse(await readFile('docs/case-composites-v2-config.json')).find(c=>c.caseId==='classic-9');
const dir='artwork-sources/pikachu-case-v4';
await mkdir(dir,{recursive:true});
const photoPath=`${dir}/classic-9-original.png`,bodyPath=`${dir}/classic-9-body.png`;
await copyFile(config.photo,photoPath);
await copyFile('artwork-sources/case-composites-v2/classic-9-body.png',bodyPath);
const meta=await sharp(photoPath).metadata();
const mask=Buffer.from(`<svg width="${meta.width}" height="${meta.height}"><path d="${config.maskPath}" fill="white"/></svg>`);
const masked=await sharp(photoPath).ensureAlpha().composite([{input:mask,blend:'dest-in'}]).png().toBuffer();
const source=await sharp(masked).trim({background:'#00000000'}).resize(700,610,{fit:'inside'}).png().toBuffer();
const {data,info}=await sharp(source).ensureAlpha().raw().toBuffer({resolveWithObject:true});
const w=info.width,h=info.height,distance=new Float32Array(w*h);
for(let p=0;p<distance.length;p++)distance[p]=data[p*4+3]>127?1e4:0;
// Chamfer distance gives a round bevel without replacing source facial details.
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
 const p=y*w+x;
 distance[p]=Math.min(distance[p],x?distance[p-1]+1:1,y?distance[p-w]+1:1,x&&y?distance[p-w-1]+1.414:1e4);
}
for(let y=h-1;y>=0;y--)for(let x=w-1;x>=0;x--){
 const p=y*w+x;
 distance[p]=Math.min(distance[p],x<w-1?distance[p+1]+1:1,y<h-1?distance[p+w]+1:1,x<w-1&&y<h-1?distance[p+w+1]+1.414:1e4);
}
const height=new Float32Array(w*h);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
 const p=y*w+x,bevel=Math.sin(Math.min(1,distance[p]/20)*Math.PI/2);
 const dx=(x-w*.50)/(w*.53),dy=(y-h*.67)/(h*.69);
 const dome=Math.sqrt(Math.max(0,1-dx*dx-dy*dy));
 height[p]=bevel*(7+65*dome);
}
// Float smoothing avoids 8-bit contour bands in normals on the broad face.
for(let pass=0;pass<3;pass++){
 const horizontal=new Float32Array(w*h),vertical=new Float32Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let sum=0;for(let n=-4;n<=4;n++)sum+=height[y*w+Math.max(0,Math.min(w-1,x+n))];
  horizontal[y*w+x]=sum/9;
 }
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let sum=0;for(let n=-4;n<=4;n++)sum+=horizontal[Math.max(0,Math.min(h-1,y+n))*w+x];
  vertical[y*w+x]=sum/9;
 }
 height.set(vertical);
}
const out=Buffer.from(data);
for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
 const p=y*w+x,i=p*4;if(!data[i+3])continue;
 const nx=(height[p-1]-height[p+1])*.50,ny=(height[p-w]-height[p+w])*.50;
 const normal=Math.sqrt(nx*nx+ny*ny+1);
 const lambert=Math.max(0,(-nx*.45-ny*.48+.76)/normal);
 const shade=.67+.42*lambert;
 const rim=Math.max(0,1-distance[p]/7)*Math.max(0,lambert-.35)*20;
 for(let k=0;k<3;k++)out[i+k]=Math.min(255,Math.max(0,data[i+k]*shade+rim*(k===2?.5:1)));
}
const front=await sharp(out,{raw:info}).png().toBuffer();
await writeFile(`${dir}/pikachu-relief.png`,front);
const alpha=await sharp(front).extractChannel(3).toBuffer();
const side=await sharp({create:{width:w,height:h,channels:3,background:'#956817'}}).joinChannel(alpha).png().toBuffer();
const shadowAlpha=await sharp(front).extractChannel(3).blur(12).linear(.45,0).toBuffer();
const shadow=await sharp({create:{width:w,height:h,channels:3,background:'#1b2410'}}).joinChannel(shadowAlpha).png().toBuffer();
const left=316,top=344,layers=[{input:shadow,left:left+32,top:top+18}];
// Visible 16px resin thickness, projected toward the case's right side.
for(let n=16;n>=1;n-=2)layers.push({input:side,left:left+n,top:top+Math.round(n*.28)});
layers.push({input:front,left,top});
let composed=await sharp(bodyPath).composite(layers).png().toBuffer();
const bm=await sharp(bodyPath).metadata();
const lipMask=Buffer.from(`<svg width="${bm.width}" height="${bm.height}"><path d="${config.frontLipPath}" fill="white"/></svg>`);
const lip=await sharp(bodyPath).composite([{input:lipMask,blend:'dest-in'}]).png().toBuffer();
composed=await sharp(composed).composite([{input:lip,left:0,top:0}]).png().toBuffer();
const path=`${dir}/classic-9.png`;
await writeFile(path,composed);
const provenance={caseId:'classic-9',method:'Existing source meme silhouette finished as a dimensional resin relief: smooth rounded bevel, dome illumination, 16px side extrusion and forest contact shadow; no screen or rectangular photo',originalSha256:createHash('sha256').update(await readFile(photoPath)).digest('hex'),maskPath:config.maskPath,placement:{left,top,width:w,height:h},frontLipPath:config.frontLipPath,sourcePage:'https://toppng.com/show_download/162591/meme-sticker-memes-para-stickers',path};
await writeFile(`${dir}/classic-9-composition.json`,JSON.stringify(provenance,null,2)+'\n');
console.log(path);
