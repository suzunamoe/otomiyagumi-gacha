import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../owner-auth.mjs',import.meta.url),'utf8');
// Public example from the TwitCasting documentation; no real account credentials.
const publicClientId='182224938.d37f58350925d568e2db24719fe86f11c4d14e0461429e8b5da732fcb1917b6e';
const stateKey='caspon:oauth-state:v1';
function page({hash='',search=''}={}){
 const elements=new Map(),stored=new Map(),navigations=[],history=[];
 const element=id=>{
  if(!elements.has(id))elements.set(id,{value:'',textContent:'',hidden:false,listeners:new Map(),addEventListener(event,handler){this.listeners.set(event,handler);}});
  return elements.get(id);
 };
 runInNewContext(source,{
  document:{getElementById:element},
  window:{location:{hash,search,pathname:'/owner-auth.html',assign:url=>navigations.push(url)},history:{replaceState:(_state,_title,url)=>history.push(url)},addEventListener(){}},
  sessionStorage:{getItem:key=>stored.get(key)??null,setItem:(key,value)=>stored.set(key,value),removeItem:key=>stored.delete(key)},
  crypto:{getRandomValues:bytes=>bytes.fill(17)},
  navigator:{clipboard:{writeText(){throw Error('Clipboard must not be used in these tests');}}},
  URL,URLSearchParams,setTimeout(){},
 },{filename:'owner-auth.mjs'});
 return {element,stored,navigations,history,fire:(id,event)=>element(id).listeners.get(event)()};
}

test('owner authorization accepts the documented dotted public Client ID and preserves the complete value',()=>{
 const view=page();view.element('client-id').value=publicClientId;view.fire('authorize','click');
 assert.equal(view.navigations.length,1);
 const url=new URL(view.navigations[0]);
 assert.equal(url.origin,'https://apiv2.twitcasting.tv');assert.equal(url.pathname,'/oauth2/authorize');
 assert.equal(url.searchParams.get('client_id'),publicClientId);assert.equal(url.searchParams.get('response_type'),'token');
 const saved=JSON.parse(view.stored.get(stateKey));
 assert.equal(saved.value,'11'.repeat(32));assert.equal(url.searchParams.get('state'),saved.value);assert.equal(typeof saved.createdAt,'number');
});

test('owner authorization normalizes surrounding copy whitespace',()=>{
 const view=page();view.element('client-id').value=` \n${publicClientId}\t `;view.fire('authorize','click');
 assert.equal(view.navigations.length,1);assert.equal(new URL(view.navigations[0]).searchParams.get('client_id'),publicClientId);
});

test('owner authorization rejects embedded whitespace, controls and URLs without navigation or saved state',()=>{
 for(const id of [' \n\t ','abc def','abc\ndef','abc\rdef','abc\tdef','abc\u0000def','https://example.test/client']){
  const view=page();view.element('client-id').value=id;view.fire('authorize','click');
  assert.match(view.element('status').textContent,/公開 Client ID を確認/);assert.equal(view.navigations.length,0);assert.equal(view.stored.size,0);
 }
});

test('editing the Client ID clears a stale validation error',()=>{
 const view=page();view.fire('authorize','click');assert.match(view.element('status').textContent,/公開 Client ID を確認/);
 view.element('client-id').value=publicClientId;view.fire('client-id','input');assert.equal(view.element('status').textContent,'');
});

test('fragment and query cancellation display feedback and remove the returned parameters',()=>{
 for(const returned of [{hash:'#result=denied'},{search:'?result=denied'},{hash:'#error=access_denied'},{search:'?error=access_denied'}]){
  const view=page(returned);assert.match(view.element('status').textContent,/認証がキャンセル/);assert.deepEqual(view.history,['/owner-auth.html']);assert.equal(view.navigations.length,0);
 }
});
