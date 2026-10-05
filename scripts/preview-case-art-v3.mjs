// Read-only visual QA server: no account creation, database or opening writes.
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import worker from '../worker/index.js';
const root=resolve('public');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const assets={async fetch(request){
 const url=new URL(request.url),path=resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
 if(!path.startsWith(root+'/'))return new Response('Forbidden',{status:403});
 try{return new Response(await readFile(path),{headers:{'Content-Type':mime[extname(path)]||'application/octet-stream','Cache-Control':'no-store'}});}catch{return new Response('Not found',{status:404});}
}};
http.createServer(async(req,res)=>{
 try{
  const request=new Request('http://127.0.0.1:4183'+req.url),url=new URL(request.url);
  let response;
  if(req.method!=='GET')response=Response.json({error:'Read-only design preview'},{status:405});
  else if(url.pathname==='/api/state')response=Response.json({balance:10000,owner:'design-preview',inventory:{},stickers:[],total:0,mine:0,participants:0,serverNow:Date.now()});
  else if(url.pathname==='/api/wall')response=Response.json({placements:[],stickers:[],serverNow:Date.now(),revision:0});
  else response=await worker.fetch(request,{ASSETS:assets});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(error){res.writeHead(500);res.end(String(error));}
}).listen(4183,'127.0.0.1',()=>console.log('Read-only case-art preview: http://127.0.0.1:4183/case-art-v3-review.html'));
