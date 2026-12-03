import http from 'node:http';
import {readFile,lstat,realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml'};
const allowed=/^(?:index\.html|oauth-callback\.html|style\.css|owner\.css|app\.mjs|owner-auth\.mjs|lib\/core\.mjs|data\/[a-z0-9_-]+\.json|assets\/mark\.svg|assets\/avatars\/[a-z0-9_-]+\.svg)$/;
const server=http.createServer(async(req,res)=>{
 const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
 try{
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,headers).end();return;}
  let raw=req.url.split('?')[0];raw=decodeURIComponent(raw);const relative=raw==='/'?'index.html':raw.slice(1);
  if(!raw.startsWith('/')||!allowed.test(relative)){res.writeHead(404,headers).end('Not found');return;}
  const absolute=path.join(root,...relative.split('/'));
  let segment=root;
  for(const part of relative.split('/')){segment=path.join(segment,part);if((await lstat(segment)).isSymbolicLink())throw new Error('symlink');}
  const resolved=await realpath(absolute);if(!resolved.startsWith(root))throw new Error('path');
  const body=await readFile(absolute);res.writeHead(200,{...headers,'Content-Type':types[path.extname(relative)]});res.end(req.method==='HEAD'?undefined:body);
 }catch{res.writeHead(404,headers).end('Not found');}
});
const port=Number(process.argv[2]||4173);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Port must be 1024–65535.');
server.listen(port,'127.0.0.1',()=>console.log(`CASPON preview: http://127.0.0.1:${port}`));
