import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,readFile,writeFile,readdir,rm} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {pathToFileURL} from 'node:url';
import {fetchSupporters,writePublicCache,syncSupporters,runSync} from '../scripts/sync-supporters.mjs';
const rows=(count,start=0)=>Array.from({length:count},(_,i)=>({id:`p${start+i}`,name:`架空${i}`,image:'https://example.test/a.png'}));
const response=(supporters,status=200,total)=>({ok:status>=200&&status<300,status,json:async()=>({supporters,...(total===undefined?{}:{total})})});
test('mocked pagination uses official request shape, >=2100ms start spacing, dedupe',async()=>{
 let clock=0;const times=[],urls=[],queue=[response(rows(20)),response([rows(1)[0],...rows(2,20)]),response([])];
 const cache=await fetchSupporters({token:'FAKE_TEST_ONLY',limit:100,now:()=>clock,sleepImpl:async ms=>{clock+=ms;},fetchImpl:async(url,init)=>{times.push(clock);urls.push(new URL(url));assert.equal(init.headers['X-Api-Version'],'2.0');assert.equal(init.headers.Authorization,'Bearer FAKE_TEST_ONLY');return queue.shift();}});
 assert.equal(cache.supporters.length,22);assert.equal(cache.partial,false);assert.deepEqual(times,[0,2100,4200]);assert.equal(urls[1].searchParams.get('offset'),'20');assert.equal(urls[2].searchParams.get('offset'),'23');assert.equal(urls[0].searchParams.get('sort'),'new');
});
test('cap is visibly partial; 429 retries bounded and auth failure never retries',async()=>{
 let clock=0,calls=0;const times=[];
 const cache=await fetchSupporters({token:'FAKE',limit:1,now:()=>clock,sleepImpl:async ms=>clock+=ms,fetchImpl:async()=>{times.push(clock);calls++;return calls===1?response([],429):response(rows(1));}});
 assert.equal(cache.partial,true);assert.ok(times[1]-times[0]>=2100);
 calls=0;await assert.rejects(fetchSupporters({token:'FAKE',fetchImpl:async()=>{calls++;return response([],401);},sleepImpl:async()=>{}}),/authorization/);assert.equal(calls,1);
 calls=0;await assert.rejects(fetchSupporters({token:'FAKE',fetchImpl:async()=>{calls++;return response([],503);},sleepImpl:async()=>{}}),/temporarily/);assert.equal(calls,3);
});
test('invalid/empty API never writes cache and rejects unsafe identity',async()=>{
 let wrote=false;
 await assert.rejects(syncSupporters({token:'FAKE',fetchImpl:async()=>response([]),io:{readFile:async()=>{wrote=true;}}}),/no supporters/);assert.equal(wrote,false);
 await assert.rejects(fetchSupporters({token:'FAKE',fetchImpl:async()=>response([{id:'../x',name:'bad'}])}),/ID/);
});
test('publishing points manifest only to complete sanitized file; failed manifest write preserves previous',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'caspon-test-'));const directory=pathToFileURL(dir+path.sep);
 try{
  const manifest={version:1,channels:[{id:'demo',name:'デモ',demo:true,cache:'data/demo.json'},{id:'lillil_0',name:'りる',cache:null}]};
  await writeFile(new URL('channels.json',directory),JSON.stringify(manifest));
  const cache={version:1,channel:'lillil_0',supporters:rows(2),partial:true};
  await writePublicCache(cache,{directory,nonce:'test-1'});const published=JSON.parse(await readFile(new URL('channels.json',directory),'utf8'));assert.equal(published.channels[1].cache,'data/lillil_0-test-1.json');
  const before=await readFile(new URL('channels.json',directory),'utf8');
  const fs=await import('node:fs/promises');const io={...fs,rename:async(from,to)=>{if(String(to).endsWith('channels.json'))throw Error('simulated');return fs.rename(from,to);}};
  await assert.rejects(writePublicCache(cache,{directory,nonce:'test-2',io}),/previous manifest preserved/);
  assert.equal(await readFile(new URL('channels.json',directory),'utf8'),before);assert.equal((await readdir(dir)).some(x=>x.includes('test-2')),false);
 }finally{await rm(dir,{recursive:true,force:true});}
});

const secretMarker='FAKE_SECRET_DO_NOT_LOG';
async function diagnostic(syncImpl){
 const logs=[];const exitCode=await runSync({syncImpl,log:message=>logs.push(message),errorLog:message=>logs.push(message)});
 assert.equal(exitCode,1);assert.equal(logs.length,1);assert.equal(logs[0].includes(secretMarker),false);return logs[0];
}
const noWait=async()=>{};
test('operator diagnostics distinguish HTTP statuses without exposing API details or writing files',async()=>{
 for(const [status,hint,attempts] of [[401,'renew the access token',1],[403,'Read Only permission',1],[429,'retry later',3],[503,'retry later',3],[400,'request requirements',1]]){
  let calls=0,writes=0;
  const output=await diagnostic(()=>syncSupporters({token:'FAKE',sleepImpl:noWait,fetchImpl:async()=>{calls++;return {...response([],status),statusText:secretMarker,body:secretMarker,json:async()=>{throw Error(secretMarker);}};},io:{readFile:async()=>{writes++;}}}));
  assert.match(output,new RegExp(`http/HTTP_${status} phase=fetch offset=0`));assert.ok(output.includes(hint));assert.equal(calls,attempts);assert.equal(writes,0);
 }
});

test('network and TLS diagnostics allowlist known codes and never emit raw exception details',async()=>{
 for(const [error,expected] of [
  [Object.assign(Error(secretMarker),{cause:{code:'ENOTFOUND',message:secretMarker}}),'network/ENOTFOUND'],
  [Object.assign(Error(secretMarker),{cause:{code:'CERT_HAS_EXPIRED',message:secretMarker}}),'tls/CERT_HAS_EXPIRED'],
  [Object.assign(Error(secretMarker),{code:secretMarker}),'network/NETWORK_FAILED'],
  [Object.assign(Error(secretMarker),{name:'TimeoutError'}),'network/TIMEOUT'],
 ]){
  let calls=0;const output=await diagnostic(()=>fetchSupporters({token:'FAKE',sleepImpl:noWait,fetchImpl:async()=>{calls++;throw error;}}));
  assert.ok(output.includes(expected));assert.match(output,/phase=fetch offset=0/);assert.equal(calls,3);
 }
});

test('response JSON, supporter normalization, empty results and late-page errors have safe diagnostics',async()=>{
 const cases=[
  [{ok:true,status:200,json:async()=>{throw Error(secretMarker);}},'INVALID_JSON'],
  [{ok:true,status:200,json:async()=>({supporters:secretMarker})},'INVALID_RESPONSE'],
  [response([{id:'../invalid',name:secretMarker}]),'INVALID_SUPPORTERS'],
  [response([]),'EMPTY_SUPPORTERS'],
 ];
 for(const [result,code] of cases){const output=await diagnostic(()=>fetchSupporters({token:'FAKE',fetchImpl:async()=>result}));assert.ok(output.includes(`schema/${code} phase=response offset=0`));}
 let calls=0,writes=0;const output=await diagnostic(()=>syncSupporters({token:'FAKE',sleepImpl:noWait,fetchImpl:async()=>++calls===1?response(rows(20)):response([],401),io:{readFile:async()=>{writes++;}}}));
 assert.match(output,/HTTP_401 phase=fetch offset=20/);assert.equal(writes,0);
});

test('filesystem diagnostics identify read and write phases using only known codes',async()=>{
 const manifest=JSON.stringify({version:1,channels:[{id:'lillil_0',name:'test',cache:null}]}),cache={channel:'lillil_0',supporters:rows(1)};
 for(const [phase,code] of [['manifest-read','ENOENT'],['directory-create','EACCES'],['cache-write','ENOSPC'],['manifest-write','EROFS'],['cache-rename','EBUSY'],['manifest-rename','EPERM'],['cache-write',secretMarker]]){
  let writes=0,renames=0;const injected=()=>{throw Object.assign(Error(secretMarker),{code,path:secretMarker});};
  const io={readFile:async()=>phase==='manifest-read'?injected():manifest,mkdir:async()=>{if(phase==='directory-create')injected();},writeFile:async()=>{writes++;if((phase==='cache-write'&&writes===1)||(phase==='manifest-write'&&writes===2))injected();},rename:async()=>{renames++;if((phase==='cache-rename'&&renames===1)||(phase==='manifest-rename'&&renames===2))injected();},unlink:async()=>{}};
  const output=await diagnostic(()=>writePublicCache(cache,{io,nonce:'test'}));
  assert.ok(output.includes(`filesystem/${code===secretMarker?'FS_FAILED':code} phase=${phase}`));assert.match(output,/previous manifest preserved/);
 }
 for(const text of [secretMarker,JSON.stringify({channels:null}),JSON.stringify({channels:[null]})]){
  const output=await diagnostic(()=>writePublicCache(cache,{io:{readFile:async()=>text},nonce:'test'}));assert.match(output,/schema\/INVALID_MANIFEST phase=manifest-read/);
 }
 const output=await diagnostic(()=>writePublicCache({channel:'lillil_0',supporters:[]},{nonce:'test'}));assert.match(output,/schema\/EMPTY_CACHE phase=cache-validation/);
});

test('invalid token input fails before fetch and unknown runner errors use a fixed fallback',async()=>{
 for(const token of ['',`Bearer ${secretMarker}`,`abc\n${secretMarker}`,`abc\u0000${secretMarker}`,'a'.repeat(4097)]){
  let calls=0;const output=await diagnostic(()=>fetchSupporters({token,fetchImpl:async()=>{calls++;throw Error(secretMarker);}}));
  assert.match(output,/input\/TOKEN_(REQUIRED|FORMAT_INVALID) phase=configuration/);assert.equal(calls,0);
 }
 const output=await diagnostic(async()=>{throw Object.assign(Error(`TWITCASTING_ACCESS_TOKEN ${secretMarker}`),{code:secretMarker,category:secretMarker});});
 assert.match(output,/unknown\/UNKNOWN phase=unknown/);
 let received;await fetchSupporters({token:' FAKE \n',limit:1,fetchImpl:async(_url,init)=>{received=init.headers.Authorization;return response(rows(1));}});assert.equal(received,'Bearer FAKE');
});

test('mocked provider-prefixed supporters produce an exact sanitized public cache',async()=>{
 const writes=new Map(),manifest=JSON.stringify({version:1,channels:[{id:'lillil_0',name:'架空',cache:null}]});
 let calls=0;
 const io={readFile:async()=>manifest,mkdir:async()=>{},writeFile:async(url,text)=>writes.set(String(url),text),rename:async(from,to)=>{writes.set(String(to),writes.get(String(from)));writes.delete(String(from));},unlink:async()=>{}};
 const supporters=[{id:'c:fake.user',name:'',screen_id:'display'},{id:'f:架空ユーザー',name:null}];
 const result=await syncSupporters({token:'FAKE',nonce:'prefixed-test',io,sleepImpl:noWait,fetchImpl:async()=>{calls++;return response(calls===1?supporters:[]);}});
 assert.equal(calls,2);assert.equal(result.count,2);
 const published=JSON.parse([...writes.entries()].find(([url])=>url.endsWith('/lillil_0-prefixed-test.json'))[1]);
 assert.deepEqual(published.supporters.map(({id,name})=>({id,name})),[{id:'c:fake.user',name:'display'},{id:'f:架空ユーザー',name:'f:架空ユーザー'}]);
});

test('short interior pages preserve every ID under visible-list and filtered-position semantics',async()=>{
 for(const mode of ['visible','filtered']){
  const offsets=[],progress=[],source=rows(mode==='visible'?78:80);
  const expected=mode==='visible'?source:source.filter((_,i)=>i!==42&&i!==43);
  const cache=await fetchSupporters({token:secretMarker,limit:100,sleepImpl:noWait,onProgress:page=>progress.push(page),fetchImpl:async url=>{
   const params=new URL(url).searchParams,offset=Number(params.get('offset')),requested=Number(params.get('limit'));offsets.push(offset);
   const page=mode==='visible'?source.slice(offset,offset+Math.min(requested,offset===40?18:20)):source.slice(offset,offset+requested).filter(person=>person.id!=='p42'&&person.id!=='p43');
   return response(page,200,source.length);
  }});
  assert.deepEqual(offsets,mode==='visible'?[0,20,40,58,78]:[0,20,40,58,78,80]);
  assert.deepEqual(cache.supporters.map(person=>person.id),expected.map(person=>person.id));assert.equal(cache.partial,mode==='filtered');
  assert.deepEqual(progress[2],{offset:40,requested:20,returned:18,unique:58,reportedTotal:source.length});
  assert.equal(JSON.stringify(progress).includes(secretMarker),false);
 }
});

test('empty interior gaps continue to the largest safe reported total',async()=>{
 const offsets=[],queue=[response(rows(20),200,60),response([],200,20),response(rows(20,20),200,40),response([],200,60)];
 const cache=await fetchSupporters({token:'FAKE',limit:100,sleepImpl:noWait,fetchImpl:async url=>{offsets.push(Number(new URL(url).searchParams.get('offset')));return queue.shift();}});
 assert.deepEqual(offsets,[0,20,40,60]);assert.equal(cache.supporters.length,40);assert.equal(cache.partial,true);
});

test('cap, repeated pages and gaps remain bounded and partial',async()=>{
 for(const mode of ['short','repeat','gap']){
  const offsets=[];
  const cache=await fetchSupporters({token:'FAKE',limit:100,sleepImpl:noWait,fetchImpl:async url=>{
   const params=new URL(url).searchParams,offset=Number(params.get('offset')),requested=Number(params.get('limit'));offsets.push(offset);
   return response(mode==='gap'&&offset>0?[]:rows(Math.min(requested,mode==='short'&&offset===40?18:20),mode==='repeat'?0:offset),200,5200);
  }});
  assert.deepEqual(offsets,mode==='short'?[0,20,40,58,78,98]:[0,20,40,60,80]);assert.equal(cache.partial,true);
 }
 let calls=0;
 const cache=await fetchSupporters({token:'FAKE',sleepImpl:noWait,fetchImpl:async()=>{calls++;return response(rows(1),200,Number.MAX_SAFE_INTEGER);}});
 assert.equal(calls,500);assert.equal(cache.supporters.length,1);assert.equal(cache.partial,true);
 calls=0;
 const small=await fetchSupporters({token:'FAKE',limit:100,sleepImpl:noWait,fetchImpl:async()=>{calls++;return response(rows(1),200,5200);}});
 assert.equal(calls,7);assert.equal(small.partial,true);
});

test('unsafe or absent reported totals cannot prevent empty-page termination',async()=>{
 for(const total of [undefined,-1,1.5,'5200',Number.MAX_SAFE_INTEGER+1,secretMarker]){
  let calls=0;
  const cache=await fetchSupporters({token:'FAKE',sleepImpl:noWait,fetchImpl:async()=>response(++calls===1?rows(2):[],200,total)});
  assert.equal(calls,2);assert.equal(cache.partial,false);
 }
});

test('operator progress and end summaries distinguish cap and reported-total mismatch safely',async()=>{
 for(const [total,limit,expected] of [[2,100,'API_END_CONFIRMED'],[40,100,'API_END_CONFIRMED'],[5200,100,'CAP_REACHED']]){
  const logs=[],writes=new Map();let calls=0;
  const io={readFile:async()=>JSON.stringify({channels:[{id:'lillil_0',name:'test',cache:null}]}),mkdir:async()=>{},writeFile:async(url,text)=>writes.set(String(url),text),rename:async()=>{},unlink:async()=>{}};
  const exitCode=await runSync({options:{token:secretMarker,nonce:'summary-test',limit,io,sleepImpl:noWait,fetchImpl:async()=>response(++calls===1?rows(2):[],200,total)},log:line=>logs.push(line)});
  assert.equal(exitCode,0);assert.equal(logs.join('\n').includes(secretMarker),false);assert.equal(logs.join('\n').includes('complete response'),false);
  const summary=logs.at(-1);assert.ok(summary.includes(expected));assert.ok(summary.includes(`reportedTotal=${total}`));
  assert.ok(summary.includes(total===2?'API_END_ONLY':'PARTIAL'));
  assert.ok(summary.includes(total===2?'REPORTED_TOTAL_NO_MISMATCH':'REPORTED_TOTAL_MISMATCH'));
  assert.ok(logs[0].includes('offset=0 requested=20 returned=2 unique=2'));
  const published=JSON.parse([...writes.entries()].find(([url])=>url.endsWith('/lillil_0-summary-test.json.tmp'))[1]);
  assert.equal(published.partial,total!==2);assert.equal('reportedTotal' in published,false);
 }
});

test('schema diagnostics report only a fixed field and page-relative row number',async()=>{
 for(const [bad,field] of [[{id:`../${secretMarker}`,name:'架空'},'id'],[{id:'c:fake',name:{value:secretMarker}},'name'],[{user:secretMarker},'row']]){
  let calls=0,writes=0;
  const output=await diagnostic(()=>syncSupporters({token:'FAKE',sleepImpl:noWait,fetchImpl:async()=>++calls===1?response(rows(20)):response([rows(1)[0],bad]),io:{readFile:async()=>{writes++;}}}));
  assert.match(output,new RegExp(`schema/INVALID_SUPPORTERS phase=response offset=20 field=${field} row=1`));
  assert.equal(writes,0);
 }
 const output=await diagnostic(()=>fetchSupporters({token:'FAKE',fetchImpl:async()=>response([{id:'c:fake',name:'架空',access_token:secretMarker}])}));
 assert.match(output,/INVALID_SUPPORTERS/);assert.doesNotMatch(output,/field=|row=/);
});
