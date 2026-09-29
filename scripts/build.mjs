import {build} from 'esbuild';
import {mkdir,cp,rm} from 'node:fs/promises';
await rm(new URL('../dist',import.meta.url),{recursive:true,force:true});
await mkdir('dist/server',{recursive:true});
await mkdir('dist/.openai',{recursive:true});
await cp('public','dist/client',{recursive:true});
await cp('.openai/hosting.json','dist/.openai/hosting.json');
await build({entryPoints:['worker/index.js'],outfile:'dist/server/index.js',bundle:true,format:'esm',platform:'browser',target:'es2022'});
console.log('Built Worker + static assets');
