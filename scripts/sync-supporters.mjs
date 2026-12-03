import {readFile,writeFile,rename,unlink,mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {normalizeCache,parseJSON,TARGET,supporterValidationDetails} from '../lib/core.mjs';
const API=`https://apiv2.twitcasting.tv/users/${TARGET}/supporters`;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const diagnostics=new WeakMap();
const collectionSummaries=new WeakMap();
const fallback='Sync failed [unknown/UNKNOWN phase=unknown]. Existing published data was not intentionally replaced. Check authorization, API availability and local file permissions.';
function failure(category,code,phase,message,offset,detail){
  const error=new Error(message);
  const field=['id','name','row'].includes(detail?.field)?detail.field:null;
  const row=Number.isInteger(detail?.rowIndex)&&detail.rowIndex>=0?detail.rowIndex:null;
  diagnostics.set(error,`Sync failed [${category}/${code} phase=${phase}${Number.isInteger(offset)?` offset=${offset}`:''}${field?` field=${field}`:''}${row!==null?` row=${row}`:''}]. ${message}`);
  return error;
}
export function formatSyncError(error){return diagnostics.get(error)||fallback;}
const tlsCodes=new Set(['UNABLE_TO_VERIFY_LEAF_SIGNATURE','DEPTH_ZERO_SELF_SIGNED_CERT','SELF_SIGNED_CERT_IN_CHAIN','CERT_HAS_EXPIRED','ERR_TLS_CERT_ALTNAME_INVALID','UNABLE_TO_GET_ISSUER_CERT_LOCALLY']);
const networkCodes=new Set(['ETIMEDOUT','ECONNRESET','ECONNREFUSED','ENOTFOUND','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT']);
const fsCodes=new Set(['EACCES','EPERM','ENOENT','ENOSPC','EEXIST','EROFS','EMFILE','ENFILE','ENOTDIR','EISDIR','EBUSY','EDQUOT']);
function networkFailure(error,offset){
  const code=[error?.code,error?.cause?.code].find(value=>tlsCodes.has(value)||networkCodes.has(value));
  if(tlsCodes.has(code))return failure('tls',code,'fetch','TLS certificate verification failed; check the certificate chain, system clock and network proxy settings. No cache changed.',offset);
  return failure('network',code||(error?.name==='TimeoutError'?'TIMEOUT':'NETWORK_FAILED'),'fetch','Network request failed; check connectivity, DNS and proxy settings, then retry. No cache changed.',offset);
}
function filesystemFailure(error,phase){return failure('filesystem',fsCodes.has(error?.code)?error.code:'FS_FAILED',phase,'Public cache operation failed; check local paths, file access, free space and file locks; previous manifest preserved.');}
/** Operator-only. Importing this module performs no network or environment access. */
export async function fetchSupporters({token,limit=10000,fetchImpl=fetch,sleepImpl=sleep,now=Date.now,onProgress=()=>{}}={}){
  if(typeof token!=='string'||!token.trim())throw failure('input','TOKEN_REQUIRED','configuration','TWITCASTING_ACCESS_TOKEN is required.');
  token=token.trim();
  if(token.length>4096||/[\s\u0000-\u001f\u007f]/.test(token))throw failure('input','TOKEN_FORMAT_INVALID','configuration','Access token format is invalid; copy only the token value, without a Bearer prefix or embedded whitespace.');
  if(!Number.isInteger(limit)||limit<1||limit>10000)throw failure('input','INVALID_LIMIT','configuration','Limit must be 1–10000.');
  let lastRequest=null;const unique=new Map();let offset=0,reportedTotal=null,endConfirmed=false,pages=0;
  const pageBudget=Math.min(500,Math.ceil(limit/20)+2);
  async function request(url){
    for(let attempt=0;attempt<3;attempt++){
      const clock=now();if(lastRequest!==null)await sleepImpl(Math.max(2100-(clock-lastRequest),0));
      lastRequest=now();let response;
      try{response=await fetchImpl(url,{headers:{'X-Api-Version':'2.0',Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(20000)});}catch(error){if(attempt===2)throw networkFailure(error,offset);await sleepImpl(2100*(attempt+1));continue;}
      if(response.status===401)throw failure('http','HTTP_401','fetch','API authorization denied; renew the access token and retry. No cache changed.',offset);
      if(response.status===403)throw failure('http','HTTP_403','fetch','API authorization denied; check the registered app Read Only permission and account access. No cache changed.',offset);
      if(response.status===429||(Number.isInteger(response.status)&&response.status>=500&&response.status<=599)){if(attempt===2)throw failure('http',`HTTP_${response.status}`,'fetch','API temporarily unavailable; retry later. No cache changed.',offset);await sleepImpl(2100*(attempt+1));continue;}
      if(!response.ok)throw failure('http',Number.isInteger(response.status)&&response.status>=100&&response.status<=599?`HTTP_${response.status}`:'HTTP_REJECTED','fetch','API request rejected; check API request requirements. No cache changed.',offset);
      let payload;try{payload=await response.json();}catch{throw failure('schema','INVALID_JSON','response','API returned invalid JSON; retry later or check API compatibility. No cache changed.',offset);}
      return payload;
    }
  }
  while(offset<limit&&pages<pageBudget){
    const pageSize=Math.min(20,limit-offset);
    const url=new URL(API);url.searchParams.set('offset',String(offset));url.searchParams.set('limit',String(pageSize));url.searchParams.set('sort','new');
    const payload=await request(url.href);
    pages++;
    if(!Array.isArray(payload?.supporters)||payload.supporters.length>pageSize)throw failure('schema','INVALID_RESPONSE','response','Unexpected API response schema; check API compatibility. No cache changed.',offset);
    let cache;try{cache=normalizeCache({channel:TARGET,supporters:payload.supporters});}catch(error){throw failure('schema','INVALID_SUPPORTERS','response','Invalid supporter schema or ID; check API compatibility. No cache changed.',offset,supporterValidationDetails(error));}
    for(const person of cache.supporters)unique.set(person.id,person);
    if(Number.isSafeInteger(payload.total)&&payload.total>=0)reportedTotal=Math.max(reportedTotal??0,payload.total);
    onProgress({offset,requested:pageSize,returned:payload.supporters.length,unique:unique.size,reportedTotal});
    // A short page is not EOF. Advance by visible rows to avoid skipping
    // records under variable-page semantics; dedupe any overlap from filtering.
    // Empty gaps still advance by the requested span. Total is only a hint.
    if(payload.supporters.length===0&&(reportedTotal===null||offset>=reportedTotal)){endConfirmed=true;break;}
    offset+=payload.supporters.length||pageSize;
  }
  if(!unique.size)throw failure('schema','EMPTY_SUPPORTERS','response','API returned no supporters; existing cache preserved.',offset);
  const reportedTotalMismatch=reportedTotal!==null&&unique.size!==reportedTotal;
  const partial=!endConfirmed||reportedTotalMismatch;
  try{
    const cache=normalizeCache({version:1,channel:TARGET,demo:false,fetchedAt:new Date(now()).toISOString(),partial,supporters:[...unique.values()]});
    collectionSummaries.set(cache,{endConfirmed,reportedTotal,reportedTotalMismatch});
    return cache;
  }catch{throw failure('schema','INVALID_CACHE','response','Invalid collected cache schema; existing cache preserved.',offset);}
}
export async function writePublicCache(cache,{directory=new URL('../data/',import.meta.url),io={readFile,writeFile,rename,unlink,mkdir},nonce=String(Date.now())}={}){
  let clean;try{clean=normalizeCache(cache,{expectedChannel:TARGET});}catch{throw failure('schema','INVALID_CACHE','cache-validation','Invalid cache schema; existing cache preserved.');}
  if(!clean.supporters.length)throw failure('schema','EMPTY_CACHE','cache-validation','Empty cache is not publishable; existing cache preserved.');
  if(!/^[a-z0-9-]+$/.test(nonce))throw failure('input','INVALID_IDENTIFIER','configuration','Invalid output identifier.');
  const filename=`${TARGET}-${nonce}.json`;
  const manifestURL=new URL('channels.json',directory),cacheURL=new URL(filename,directory);
  const temporaryCache=new URL(`${filename}.tmp`,directory),temporaryManifest=new URL(`channels-${nonce}.tmp`,directory);
  let manifestText;try{manifestText=await io.readFile(manifestURL,'utf8');}catch(error){throw filesystemFailure(error,'manifest-read');}
  let manifest;try{manifest=parseJSON(manifestText);}catch{throw failure('schema','INVALID_MANIFEST','manifest-read','Invalid public manifest JSON; previous manifest preserved.');}
  if(!Array.isArray(manifest?.channels)||manifest.channels.some(item=>!item||typeof item!=='object')||!manifest.channels.some(item=>item.id===TARGET))throw failure('schema','INVALID_MANIFEST','manifest-read','Public manifest target missing or schema invalid; previous manifest preserved.');
  // Rebuild an allowlisted manifest. Do not pass unknown fields into static files.
  const next={version:1,channels:manifest.channels.map(item=>({id:item.id,name:item.name,demo:item.demo===true,cache:item.id===TARGET?`data/${filename}`:item.cache}))};
  let cacheCreated=false,phase='directory-create';
  try{
    await io.mkdir(directory,{recursive:true});
    phase='cache-write';
    await io.writeFile(temporaryCache,JSON.stringify(clean,null,2)+'\n',{flag:'wx'});
    phase='manifest-write';
    await io.writeFile(temporaryManifest,JSON.stringify(next,null,2)+'\n',{flag:'wx'});
    phase='cache-rename';
    await io.rename(temporaryCache,cacheURL);cacheCreated=true;
    // The old manifest remains valid until the new complete cache exists.
    phase='manifest-rename';
    await io.rename(temporaryManifest,manifestURL);
  }catch(error){
    for(const item of [temporaryCache,temporaryManifest,...(cacheCreated?[cacheURL]:[])]){try{await io.unlink(item);}catch{}}
    throw filesystemFailure(error,phase);
  }
  return filename;
}
export async function syncSupporters(options={}){const cache=await fetchSupporters(options);const filename=await writePublicCache(cache,options);return {filename,count:cache.supporters.length,partial:cache.partial,...collectionSummaries.get(cache)};}
export async function runSync({options={},syncImpl=syncSupporters,log=console.log,errorLog=console.error}={}){
  try{
    const result=await syncImpl({...options,onProgress:progress=>{
      log(`Sync page: offset=${progress.offset} requested=${progress.requested} returned=${progress.returned} unique=${progress.unique} reportedTotal=${progress.reportedTotal??'UNKNOWN'}`);
      options.onProgress?.(progress);
    }});
    const status=result.endConfirmed?'API_END_CONFIRMED':result.endConfirmed===false?'CAP_REACHED':'COVERAGE_UNCONFIRMED';
    log(`Public cache ready: ${result.count} supporters; ${result.partial?'PARTIAL':'API_END_ONLY'}; ${status}; reportedTotal=${result.reportedTotal??'UNKNOWN'}; ${result.reportedTotalMismatch?'REPORTED_TOTAL_MISMATCH':'REPORTED_TOTAL_NO_MISMATCH'}; data/${result.filename}`);
    return 0;
  }
  catch(error){errorLog(formatSyncError(error));return 1;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const limitArg=process.argv.slice(2).find(arg=>arg.startsWith('--limit='));const limit=limitArg?Number(limitArg.slice(8)):10000;
  // Never put this environment variable in frontend code or commit its value.
  process.exitCode=await runSync({options:{token:process.env.TWITCASTING_ACCESS_TOKEN,limit}});
}
