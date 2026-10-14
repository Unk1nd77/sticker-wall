// The last step of `npm run deploy`: publishes the game's worker with the files of dist/ (after the build and the
// migrations).
//
// The stickers' pictures live in an R2 bucket (r2_buckets in wrangler.jsonc, worker/pictures.js). wrangler refuses to
// publish a worker bound to a bucket that does not exist, and the bucket can only be made once the owner has switched
// R2 on in the Cloudflare dashboard. So the bucket is asked for first:
//  - it is there: the worker is published as wrangler.jsonc says;
//  - it is not there, R2 is not switched on, or the question failed: the worker is published WITHOUT the binding,
//    from a copy of the configuration that lives only while wrangler runs, and this says so. Such a worker takes
//    every picture from its original site through the edge cache, as before the bucket: players see no difference.
// Nothing else differs between the two.
import {spawnSync} from 'node:child_process';
import {readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT=fileURLToPath(new URL('..',import.meta.url));
// The copy lies next to wrangler.jsonc, so the paths in it (main, the migrations) mean what they mean there.
export const SPARE_CONFIG='wrangler.no-pictures.jsonc';

// The configuration (JSONC with comments on lines of their own, as build.mjs reads it) and its picture bucket.
export const readConfig=text=>JSON.parse(text.replace(/^\s*\/\/.*$/gm,''));
export const pictureBucket=config=>config.r2_buckets?.find(b=>b.binding==='PICTURES')?.bucket_name||null;
// The same configuration without the picture bucket, as the text of a file.
export function withoutPictures(text){
 const config=readConfig(text),rest=(config.r2_buckets||[]).filter(b=>b.binding!=='PICTURES');
 if(rest.length)config.r2_buckets=rest;else delete config.r2_buckets;
 return JSON.stringify(config,null,1)+'\n';
}
// Whether `wrangler r2 bucket info --json` said the bucket is there.
export function bucketThere(result,bucket){
 if(result.status!==0)return false;
 try{const info=JSON.parse(String(result.stdout).trim());return info?.name===bucket;}catch{return false;}
}

const wrangler=(args,options={})=>spawnSync('npx',['wrangler',...args],{cwd:ROOT,encoding:'utf8',...options});

if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
 const text=readFileSync(path.join(ROOT,'wrangler.jsonc'),'utf8'),bucket=pictureBucket(readConfig(text));
 const extra=process.argv.slice(2);
 let args=['deploy','--assets','./dist',...extra],spare=null;
 if(bucket&&!bucketThere(wrangler(['r2','bucket','info',bucket,'--json'],{stdio:['ignore','pipe','pipe']}),bucket)){
  console.warn(`\nThe R2 bucket "${bucket}" is not there (or R2 is not switched on, or Cloudflare did not answer).`+
   `\nThe worker is published WITHOUT it: the stickers' pictures come from their original site through the edge cache.`+
   `\nOnce R2 is switched on in the dashboard: npx wrangler r2 bucket create ${bucket}, then npm run deploy again.\n`);
  spare=path.join(ROOT,SPARE_CONFIG);writeFileSync(spare,withoutPictures(text));
  args=['deploy','-c',SPARE_CONFIG,'--assets','./dist',...extra];
 }
 let result;
 try{result=wrangler(args,{stdio:'inherit'});}finally{if(spare)rmSync(spare,{force:true});}
 process.exit(result.status??1);
}
