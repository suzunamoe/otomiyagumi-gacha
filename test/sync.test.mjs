import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,readFile,writeFile,readdir,rm} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {pathToFileURL} from 'node:url';
import {fetchSupporters,writePublicCache,syncSupporters} from '../scripts/sync-supporters.mjs';
const rows=(count,start=0)=>Array.from({length:count},(_,i)=>({id:`p${start+i}`,name:`架空${i}`,image:'https://example.test/a.png'}));
const response=(supporters,status=200)=>({ok:status>=200&&status<300,status,json:async()=>({supporters})});
test('mocked pagination uses official request shape, >=2100ms start spacing, dedupe',async()=>{
 let clock=0;const times=[],urls=[],queue=[response(rows(20)),response([rows(1)[0],...rows(2,20)])];
 const cache=await fetchSupporters({token:'FAKE_TEST_ONLY',limit:100,now:()=>clock,sleepImpl:async ms=>{clock+=ms;},fetchImpl:async(url,init)=>{times.push(clock);urls.push(new URL(url));assert.equal(init.headers['X-Api-Version'],'2.0');assert.equal(init.headers.Authorization,'Bearer FAKE_TEST_ONLY');return queue.shift();}});
 assert.equal(cache.supporters.length,22);assert.equal(cache.partial,false);assert.deepEqual(times,[0,2100]);assert.equal(urls[1].searchParams.get('offset'),'20');assert.equal(urls[0].searchParams.get('sort'),'new');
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
