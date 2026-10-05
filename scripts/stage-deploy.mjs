// Copy deployment inputs outside the cloud-synced Documents folder.
// Buffered reads/writes avoid macOS copyFile calls hanging on hydrated assets.
// Only public assets, Worker source and the existing Wrangler config are copied.
import {mkdtemp,mkdir,readdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dest=await mkdtemp(join(tmpdir(),'sticker-wall-deploy-'));
const tasks=[];
async function collect(dir){
 for(const e of await readdir(dir,{withFileTypes:true})){
  const path=join(dir,e.name);
  if(e.isDirectory()){await mkdir(join(dest,path),{recursive:true});await collect(path);}
  else if(e.isFile())tasks.push(path);
  else throw Error('Unexpected non-file deployment input: '+path);
 }
}
for(const dir of ['public','worker']){await mkdir(join(dest,dir),{recursive:true});await collect(dir);}
tasks.push('wrangler.jsonc');
let next=0,done=0;
await Promise.all(Array.from({length:12},async()=>{
 while(next<tasks.length){
  const file=tasks[next++];let bytes;
  for(let attempt=0;attempt<3;attempt++){
   try{bytes=await readFile(file);break;}catch(e){if(e.code!=='ETIMEDOUT'||attempt===2)throw e;}
  }
  await writeFile(join(dest,file),bytes);done++;
  if(done%250===0)console.log('Staged '+done+'/'+tasks.length);
 }
}));
console.log(JSON.stringify({directory:dest,files:done,config:join(dest,'wrangler.jsonc')}));
