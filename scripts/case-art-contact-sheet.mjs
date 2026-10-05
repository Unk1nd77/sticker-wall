import {createRequire} from 'node:module';
import {homedir} from 'node:os';
const sharp=createRequire(import.meta.url)(`${homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp`);
import {readFile,mkdir} from 'node:fs/promises';
const plan=JSON.parse(await readFile('docs/case-art-v3-plan.json'));
const ids=process.argv.slice(2);
const cases=plan.cases.filter(c=>!ids.length||ids.includes(c.caseId));
const tile=360,header=36,cols=4,rows=Math.ceil(cases.length/cols);
const layers=[];
for(let i=0;i<cases.length;i++){
 const c=cases[i],left=(i%cols)*tile,top=Math.floor(i/cols)*(tile+header);
 try{
  const art=await sharp(`artwork-sources/cases-v3/${c.caseId}.png`).resize(tile-16,tile-16,{fit:'contain',background:'#000'}).flatten({background:'#000'}).png().toBuffer();
  layers.push({input:art,left:left+8,top:top+header+8});
 }catch{}
 const title=Buffer.from(`<svg width="${tile}" height="${header}"><text x="10" y="25" fill="white" font-size="17" font-family="sans-serif">${c.number}. ${c.caseId} / ${c.label}</text></svg>`);
 layers.push({input:title,left,top});
}
await mkdir('docs',{recursive:true});
await sharp({create:{width:cols*tile,height:rows*(tile+header),channels:3,background:'#000'}}).composite(layers).jpeg({quality:92}).toFile('docs/case-art-contact-sheet.jpg');
console.log('docs/case-art-contact-sheet.jpg');
