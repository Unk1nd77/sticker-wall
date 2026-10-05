// User-approved ordinary compositing. AI generates only the empty housing;
// original meme pixels are perspective-mapped into its physical display.
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {createHash} from 'node:crypto';
const sharp=createRequire(import.meta.url)(`${homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp`);
const configs=JSON.parse(await readFile('docs/case-composites-v1-config.json'));
const outputDir='artwork-sources/case-composites-v1';
await mkdir(outputDir,{recursive:true});

function solve(matrix){
 for(let i=0;i<8;i++){
  let pivot=i;
  for(let j=i+1;j<8;j++)if(Math.abs(matrix[j][i])>Math.abs(matrix[pivot][i]))pivot=j;
  [matrix[i],matrix[pivot]]=[matrix[pivot],matrix[i]];
  const divisor=matrix[i][i];
  if(Math.abs(divisor)<1e-12)throw Error('Invalid display quadrilateral');
  for(let k=i;k<=8;k++)matrix[i][k]/=divisor;
  for(let j=0;j<8;j++)if(j!==i){
   const factor=matrix[j][i];
   for(let k=i;k<=8;k++)matrix[j][k]-=factor*matrix[i][k];
  }
 }
 return matrix.map(row=>row[8]);
}
function inside(x,y,polygon){
 let result=false;
 for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
  const [xi,yi]=polygon[i],[xj,yj]=polygon[j];
  if(((yi>y)!==(yj>y))&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)result=!result;
 }
 return result;
}

for(const c of configs){
 const basePath=`${outputDir}/${c.caseId}-body.png`,photoPath=`${outputDir}/${c.caseId}-original${c.photo.endsWith('.jpg')?'.jpg':'.png'}`;
 await copyFile(c.body,basePath);await copyFile(c.photo,photoPath);
 const {data:base,info}=await sharp(basePath).ensureAlpha().raw().toBuffer({resolveWithObject:true});
 const sw=1024,sh=640;
 const photo=await sharp(photoPath).resize(sw,sh,{fit:'contain',background:'#111112'}).ensureAlpha().raw().toBuffer();
 const scale=info.width/c.coordinateSize;
 const quad=c.screenQuad.map(([x,y])=>[x*scale,y*scale]);
 const target=[[0,0],[sw-1,0],[sw-1,sh-1],[0,sh-1]],equations=[];
 for(let i=0;i<4;i++){
  const [x,y]=quad[i],[u,v]=target[i];
  equations.push([x,y,1,0,0,0,-u*x,-u*y,u]);
  equations.push([0,0,0,x,y,1,-v*x,-v*y,v]);
 }
 const h=solve(equations),result=Buffer.from(base);
 const foreground=(c.foregroundPolygons||[]).map(p=>p.map(([x,y])=>[x*scale,y*scale]));
 const minX=Math.floor(Math.min(...quad.map(p=>p[0]))),maxX=Math.ceil(Math.max(...quad.map(p=>p[0])));
 const minY=Math.floor(Math.min(...quad.map(p=>p[1]))),maxY=Math.ceil(Math.max(...quad.map(p=>p[1])));
 for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
  const d=h[6]*x+h[7]*y+1,u=(h[0]*x+h[1]*y+h[2])/d,v=(h[3]*x+h[4]*y+h[5])/d;
  if(u<0||u>sw-1||v<0||v>sh-1||foreground.some(p=>inside(x,y,p)))continue;
  const sx=Math.floor(u),sy=Math.floor(v),tx=u-sx,ty=v-sy;
  const out=(y*info.width+x)*4;
  for(let channel=0;channel<3;channel++){
   const at=(px,py)=>photo[(Math.min(py,sh-1)*sw+Math.min(px,sw-1))*4+channel];
   result[out+channel]=Math.round(((at(sx,sy)*(1-tx)+at(sx+1,sy)*tx)*(1-ty)+(at(sx,sy+1)*(1-tx)+at(sx+1,sy+1)*tx)*ty)*.98);
  }
  result[out+3]=255;
 }
 const path=`${outputDir}/${c.caseId}.png`;
 await sharp(result,{raw:{width:info.width,height:info.height,channels:4}}).png().toFile(path);
 const provenance={caseId:c.caseId,method:'Original photographic pixels fitted without crop into generated display, perspective homography, bilinear sampling; housing pixels untouched outside screen',originalSha256:createHash('sha256').update(await readFile(photoPath)).digest('hex'),screenQuad:c.screenQuad,coordinateSize:c.coordinateSize,foregroundPolygons:c.foregroundPolygons||[],path};
 await writeFile(`${outputDir}/${c.caseId}-composition.json`,JSON.stringify(provenance,null,2)+'\n');
 console.log(path);
}
