import {readFile,writeFile,rename,unlink,mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {normalizeCache,parseJSON,TARGET} from '../lib/core.mjs';
const API=`https://apiv2.twitcasting.tv/users/${TARGET}/supporters`;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
/** Operator-only. Importing this module performs no network or environment access. */
export async function fetchSupporters({token,limit=10000,fetchImpl=fetch,sleepImpl=sleep,now=Date.now}={}){
  if(typeof token!=='string'||!token.trim())throw new Error('TWITCASTING_ACCESS_TOKEN is required.');
  if(!Number.isInteger(limit)||limit<1||limit>10000)throw new Error('Limit must be 1–10000.');
  let lastRequest=null;const unique=new Map();let offset=0;let partial=true;
  async function request(url){
    for(let attempt=0;attempt<3;attempt++){
      const clock=now();if(lastRequest!==null)await sleepImpl(Math.max(2100-(clock-lastRequest),0));
      lastRequest=now();let response;
      try{response=await fetchImpl(url,{headers:{'X-Api-Version':'2.0',Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(20000)});}catch{if(attempt===2)throw new Error('Network request failed; no cache changed.');await sleepImpl(2100*(attempt+1));continue;}
      if(response.status===401||response.status===403)throw new Error('API authorization denied; no cache changed.');
      if(response.status===429||response.status>=500){if(attempt===2)throw new Error('API temporarily unavailable; no cache changed.');await sleepImpl(2100*(attempt+1));continue;}
      if(!response.ok)throw new Error('API request rejected; no cache changed.');
      let payload;try{payload=await response.json();}catch{throw new Error('API returned invalid JSON; no cache changed.');}
      return payload;
    }
  }
  while(offset<limit){
    const pageSize=Math.min(20,limit-offset);
    const url=new URL(API);url.searchParams.set('offset',String(offset));url.searchParams.set('limit',String(pageSize));url.searchParams.set('sort','new');
    const payload=await request(url.href);
    if(!Array.isArray(payload?.supporters)||payload.supporters.length>pageSize)throw new Error('Unexpected API response; no cache changed.');
    const cache=normalizeCache({channel:TARGET,supporters:payload.supporters});
    for(const person of cache.supporters)unique.set(person.id,person);
    offset+=payload.supporters.length;
    if(payload.supporters.length<pageSize){partial=false;break;}
  }
  if(!unique.size)throw new Error('API returned no supporters; existing cache preserved.');
  return normalizeCache({version:1,channel:TARGET,demo:false,fetchedAt:new Date(now()).toISOString(),partial,supporters:[...unique.values()]});
}
export async function writePublicCache(cache,{directory=new URL('../data/',import.meta.url),io={readFile,writeFile,rename,unlink,mkdir},nonce=String(Date.now())}={}){
  const clean=normalizeCache(cache,{expectedChannel:TARGET});
  if(!clean.supporters.length)throw new Error('Empty cache is not publishable.');
  if(!/^[a-z0-9-]+$/.test(nonce))throw new Error('Invalid output identifier.');
  const filename=`${TARGET}-${nonce}.json`;
  const manifestURL=new URL('channels.json',directory),cacheURL=new URL(filename,directory);
  const temporaryCache=new URL(`${filename}.tmp`,directory),temporaryManifest=new URL(`channels-${nonce}.tmp`,directory);
  const manifest=parseJSON(await io.readFile(manifestURL,'utf8'));
  if(!Array.isArray(manifest.channels)||!manifest.channels.some(item=>item.id===TARGET))throw new Error('Public manifest target missing.');
  // Rebuild an allowlisted manifest. Do not pass unknown fields into static files.
  const next={version:1,channels:manifest.channels.map(item=>({id:item.id,name:item.name,demo:item.demo===true,cache:item.id===TARGET?`data/${filename}`:item.cache}))};
  let cacheCreated=false;
  try{
    await io.mkdir(directory,{recursive:true});
    await io.writeFile(temporaryCache,JSON.stringify(clean,null,2)+'\n',{flag:'wx'});
    await io.writeFile(temporaryManifest,JSON.stringify(next,null,2)+'\n',{flag:'wx'});
    await io.rename(temporaryCache,cacheURL);cacheCreated=true;
    // The old manifest remains valid until the new complete cache exists.
    await io.rename(temporaryManifest,manifestURL);
  }catch{
    for(const item of [temporaryCache,temporaryManifest,...(cacheCreated?[cacheURL]:[])]){try{await io.unlink(item);}catch{}}
    throw new Error('Public cache write failed; previous manifest preserved.');
  }
  return filename;
}
export async function syncSupporters(options={}){const cache=await fetchSupporters(options);const filename=await writePublicCache(cache,options);return {filename,count:cache.supporters.length,partial:cache.partial};}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const limitArg=process.argv.slice(2).find(arg=>arg.startsWith('--limit='));const limit=limitArg?Number(limitArg.slice(8)):10000;
  try{
    // Never put this environment variable in frontend code or commit its value.
    const result=await syncSupporters({token:process.env.TWITCASTING_ACCESS_TOKEN,limit});
    console.log(`Public cache ready: ${result.count} supporters; ${result.partial?'PARTIAL':'complete response'}; data/${result.filename}`);
  }catch(error){
    // Errors are our own fixed descriptions; never emit response bodies, headers, or token values.
    console.error(error.message?.includes('TWITCASTING_ACCESS_TOKEN')?'TWITCASTING_ACCESS_TOKEN is required.':'Sync failed. Existing published data was not intentionally replaced. Check authorization, API availability and local file permissions.');process.exitCode=1;
  }
}
