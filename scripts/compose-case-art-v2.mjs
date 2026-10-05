// Ordinary, explicitly approved compositing of the original meme pixels.
// Cutouts are physical die-cut inserts in the case, never pictures on screens.
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {createHash} from 'node:crypto';
const sharp=createRequire(import.meta.url)(`${homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp`);
const configs=JSON.parse(await readFile('docs/case-composites-v2-config.json'));
const dir='artwork-sources/case-composites-v2';
await mkdir(dir,{recursive:true});
// Some source PNGs contain a baked-in grey transparency checkerboard.
// Remove only neutral pixels connected to the image perimeter, not highlights
// inside the subject. Both tones of the checkerboard satisfy this predicate.
async function removeCheckerboard(path){
 const {data,info}=await sharp(path).ensureAlpha().raw().toBuffer({resolveWithObject:true});
 const seen=new Uint8Array(info.width*info.height),queue=[];
 const visit=(x,y)=>{
  if(x<0||y<0||x>=info.width||y>=info.height)return;
  const p=y*info.width+x,i=p*4;
  if(seen[p])return;
  const lo=Math.min(data[i],data[i+1],data[i+2]),hi=Math.max(data[i],data[i+1],data[i+2]);
  if(lo<150||hi-lo>12)return;
  seen[p]=1;queue.push(p);
 };
 for(let x=0;x<info.width;x++){visit(x,0);visit(x,info.height-1);}
 for(let y=0;y<info.height;y++){visit(0,y);visit(info.width-1,y);}
 for(let n=0;n<queue.length;n++){
  const p=queue[n],x=p%info.width,y=Math.floor(p/info.width);
  data[p*4+3]=0;
  visit(x-1,y);visit(x+1,y);visit(x,y-1);visit(x,y+1);
 }
 return sharp(data,{raw:info}).png().toBuffer();
}
for(const c of configs){
 const bodyPath=`${dir}/${c.caseId}-body.png`;
 const ext=c.photo.endsWith('.jpg')?'.jpg':'.png',photoPath=`${dir}/${c.caseId}-original${ext}`;
 if(c.body!==bodyPath)await copyFile(c.body,bodyPath);
 if(c.photo!==photoPath)await copyFile(c.photo,photoPath);
 const meta=await sharp(photoPath).metadata(),baseMeta=await sharp(bodyPath).metadata();
 const mask=Buffer.from(`<svg width="${meta.width}" height="${meta.height}"><path d="${c.maskPath}" fill="white"/></svg>`);
 const source=c.removeNeutralChecker?await removeCheckerboard(photoPath):photoPath;
 const masked=await sharp(source).ensureAlpha().composite([{input:mask,blend:'dest-in'}]).png().toBuffer();
 const cutout=await sharp(masked).trim({background:'#00000000'}).resize(c.maxWidth,c.maxHeight,{fit:'inside',withoutEnlargement:false}).png().toBuffer();
 const cm=await sharp(cutout).metadata(),padding=12;
 const pw=cm.width+padding*2,ph=cm.height+padding*2;
 const padded=await sharp({create:{width:pw,height:ph,channels:4,background:'#00000000'}}).composite([{input:cutout,left:padding,top:padding}]).png().toBuffer();
 const alpha=await sharp(padded).extractChannel(3).dilate(3).toBuffer();
 const edge=await sharp({create:{width:pw,height:ph,channels:3,background:c.edgeColor}}).joinChannel(alpha).png().toBuffer();
 const castAlpha=await sharp(padded).extractChannel(3).blur(5).linear(.55,0).toBuffer();
 const shadow=await sharp({create:{width:pw,height:ph,channels:3,background:'#100c08'}}).joinChannel(castAlpha).png().toBuffer();
 let composed=await sharp(bodyPath).composite([
  {input:shadow,left:c.left-padding+9,top:c.top-padding+8},
  {input:edge,left:c.left-padding,top:c.top-padding},
  {input:padded,left:c.left-padding,top:c.top-padding}
 ]).png().toBuffer();
 // Restore the physical front lip in front of the torso; never hide a face.
 if(c.frontLipPath){
  const lipMask=Buffer.from(`<svg width="${baseMeta.width}" height="${baseMeta.height}"><path d="${c.frontLipPath}" fill="white"/></svg>`);
  const lip=await sharp(bodyPath).composite([{input:lipMask,blend:'dest-in'}]).png().toBuffer();
  composed=await sharp(composed).composite([{input:lip,left:0,top:0}]).png().toBuffer();
 }
 const path=`${dir}/${c.caseId}.png`;
 await writeFile(path,composed);
 const provenance={caseId:c.caseId,method:'Original meme silhouette, manually traced alpha mask, proportion-preserving fit, thin die-cut edge and contact shadow, physical front-lip occlusion; no screen or rectangular photo',checkerboardRemoved:!!c.removeNeutralChecker,originalSha256:createHash('sha256').update(await readFile(photoPath)).digest('hex'),maskPath:c.maskPath,placement:{left:c.left,top:c.top,width:cm.width,height:cm.height},frontLipPath:c.frontLipPath,path};
 await writeFile(`${dir}/${c.caseId}-composition.json`,JSON.stringify(provenance,null,2)+'\n');
 console.log(path);
}
