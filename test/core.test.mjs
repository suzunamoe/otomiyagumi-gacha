import test from 'node:test';import assert from 'node:assert/strict';
import {CollectionStore,DrawEngine,rarityAt,normalizeCache,normalizeSupporter,validId,parseJSON,importSupporters,safeImage,collectionCards,validateCollection} from '../lib/core.mjs';
const person={id:'a',name:'もち',image:'assets/avatars/avatar-01.svg'};
const memory=()=>{const map=new Map();return {getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};};
test('draw persists all ten results once; repeated activation reuses same committed result',()=>{
 const storage=memory(),store=new CollectionStore(storage,'demo');store.load();let calls=0;
 const engine=new DrawEngine(store,[person],()=>{calls++;return .1;});const first=engine.draw(10);
 assert.equal(first.length,10);assert.equal(first[0].isNew,true);assert.equal(first[1].isNew,false);
 assert.strictEqual(engine.draw(1),first);assert.equal(calls,20);assert.equal(store.value.total,10);
 const reloaded=new CollectionStore(storage,'demo');assert.equal(reloaded.load().total,10);
 engine.finish();engine.draw(1);assert.equal(store.value.total,11);
});
test('failed save does not publish counts, result or false progress',()=>{
 const store=new CollectionStore({getItem:()=>null,setItem(){throw Error('full');}},'demo');store.load();const engine=new DrawEngine(store,[person],()=>0);
 assert.throws(()=>engine.draw(10),/保存できません/);assert.equal(store.value.total,0);assert.equal(engine.active,null);
});
test('separate channel keys, scoped reset, exported metadata survives cache removal',()=>{
 const storage=memory(),demo=new CollectionStore(storage,'demo'),real=new CollectionStore(storage,'lillil_0');demo.load();real.load();
 new DrawEngine(demo,[person],()=>0).draw(1);new DrawEngine(real,[person],()=>0).draw(10);
 demo.reset();assert.equal(demo.value.total,0);assert.equal(real.value.total,10);
 const restored=validateCollection(parseJSON(JSON.stringify(real.value)),'lillil_0');
 assert.equal(collectionCards(restored,[])[0].name,'もち');assert.equal(collectionCards(restored,[])[0].count,10);
 assert.throws(()=>demo.import(restored),/チャンネル/);
});
test('rarity threshold boundaries and uniform person selection',()=>{
 assert.equal(rarityAt(0),'normal');assert.equal(rarityAt(.699999),'normal');assert.equal(rarityAt(.7),'rare');assert.equal(rarityAt(.949999),'rare');assert.equal(rarityAt(.95),'super');assert.equal(rarityAt(.999999),'super');assert.throws(()=>rarityAt(1));
 const store=new CollectionStore(memory(),'demo');store.load();const numbers=[.5,.96];const engine=new DrawEngine(store,[person,{...person,id:'b'}],()=>numbers.shift());assert.equal(engine.draw(1)[0].id,'b');assert.equal(engine.active[0].rarity,'super');
});
test('safe import strips unknown fields, deduplicates, binds API data and rejects dangerous inputs',()=>{
 const cache=importSupporters({supporters:[{...person,bio:'ignore'},{...person,name:'最新'}]},'lillil_0');assert.equal(cache.partial,true);assert.equal(cache.supporters.length,1);assert.equal(cache.supporters[0].bio,undefined);
 assert.throws(()=>parseJSON('{"__proto__":{"polluted":true}}'),/安全/);
 assert.throws(()=>parseJSON('{"access_token":"fake"}'),/認証/);
 assert.throws(()=>parseJSON('{broken'),/JSON/);
 assert.throws(()=>normalizeCache({...cache,channel:'another'},{expectedChannel:'lillil_0'}),/一致/);
 assert.throws(()=>normalizeCache({...cache,demo:true}),/デモ/);
 assert.throws(()=>normalizeCache({channel:'demo',supporters:[{id:'../escape',name:'x'}]}),/ID/);
 assert.throws(()=>normalizeCache({channel:'demo',supporters:[{id:'__proto__',name:'x'}]}),/ID/);
 for(const bad of ['javascript:alert(1)','data:image/svg+xml,x','http://example.test/a','assets/avatars/../../secret.svg','https://name:pass@example.test/a'])assert.equal(safeImage(bad),'assets/avatars/fallback.svg');
 assert.equal(safeImage('https://example.test/avatar.png'),'https://example.test/avatar.png');
});
test('malformed stored counts are not trusted, oversized counts are rejected',()=>{
 const store=new CollectionStore({getItem:()=>'{bad',setItem(){}},'demo');assert.equal(store.load().total,0);assert.ok(store.warning);
 assert.throws(()=>validateCollection({version:1,channel:'demo',counts:{'a~normal':-1}},'demo'));
});

test('stable provider IDs survive cache, draw, reload and collection export/import without current supporters',()=>{
 for(const id of ['c:fake.user','f:123412341124','ig:fake.user','f:架空ユーザー','c:e\u0301','123456789','c:secret_cat','g:token_fan','c:password_fan']){
  const cache=normalizeCache({channel:'lillil_0',supporters:[{id,name:'架空',screen_id:'changing-screen-name'}]});
  assert.equal(cache.supporters[0].id,id);
  const storage=memory(),store=new CollectionStore(storage,'lillil_0');store.load();
  assert.equal(new DrawEngine(store,cache.supporters,()=>0).draw(1)[0].id,id);
  const reloaded=new CollectionStore(storage,'lillil_0');reloaded.load();
  const imported=new CollectionStore(memory(),'lillil_0');imported.import(parseJSON(JSON.stringify(reloaded.value)));
  assert.equal(imported.value.counts[`${id}~normal`],1);
  assert.equal(imported.value.people[id].id,id);
  assert.equal(collectionCards(imported.value,[])[0].id,id);
 }
 assert.equal(normalizeSupporter({id:123456789,name:'架空'}).id,'123456789');
});

test('opaque collection map keys never exempt schema fields or nested arbitrary maps',()=>{
 const collection={version:1,channel:'lillil_0',counts:{'c:secret_cat~normal':1},people:{'c:secret_cat':{id:'c:secret_cat',name:'架空'}}};
 const reject=input=>assert.throws(()=>validateCollection(parseJSON(JSON.stringify(input)),'lillil_0'));
 for(const field of ['access_token','client_secret','password']){
  reject({...collection,[field]:'FAKE_TEST_ONLY'});
  reject({...collection,people:{'c:secret_cat':{...collection.people['c:secret_cat'],[field]:'FAKE_TEST_ONLY'}}});
  reject({...collection,people:{'c:secret_cat':{...collection.people['c:secret_cat'],extra:{[field]:'FAKE_TEST_ONLY'}}}});
  reject({...collection,extra:{people:{[field]:'FAKE_TEST_ONLY'}}});
  reject({...collection,counts:{[field]:1}});
  reject({...collection,people:{[field]:'FAKE_TEST_ONLY'}});
 }
 for(const counts of [{'../secret~normal':1},{'c:secret~normal~rare':1},{'c:secret~unknown':1},{'c:secret~normal':-1},{'c:secret~normal':{password:'FAKE_TEST_ONLY'}}])reject({...collection,counts});
 for(const id of ['../secret','__proto__','prototype','constructor'])reject({...collection,people:{[id]:{id,name:'架空'}}});
 for(const field of ['counts','people'])for(const key of ['__proto__','prototype','constructor'])reject({...collection,[field]:{[key]:{id:key,name:'架空'}}});
 assert.throws(()=>parseJSON(JSON.stringify({nested:collection})),/認証/);
 assert.equal({}.polluted,undefined);
});

test('identifiers reject reserved keys, collection delimiters, whitespace, controls and paths',()=>{
 for(const id of ['__proto__','prototype','constructor','.','..','a~normal','../x','a/b','a\\b','a b','a\n','a\u0000','a\u007f','a\u200b','x'.repeat(257)]){
  assert.equal(validId(id),false);
  assert.throws(()=>normalizeCache({channel:'lillil_0',supporters:[{id,name:'架空'}]}),/ID/);
 }
 assert.equal({}.polluted,undefined);
});

test('cosmetic missing or blank names fall back without replacing stable identity',()=>{
 for(const name of [undefined,null,'','  '])assert.deepEqual(normalizeSupporter({id:'c:stable',name,screen_id:' visible '}),{id:'c:stable',name:'visible',image:'assets/avatars/fallback.svg'});
 for(const screen_id of [undefined,null,'','  '])assert.equal(normalizeSupporter({id:'f:架空',name:' ',screen_id}).name,'f:架空');
 for(const field of ['name','screen_id'])for(const value of [42,{},[],false])assert.throws(()=>normalizeSupporter({id:'c:stable',name:'valid',[field]:value}),/表示名/);
 const longId='c:'+ 'a'.repeat(254),fallback=normalizeSupporter({id:longId,name:null});
 assert.equal(normalizeSupporter(fallback).name,longId);
 for(const row of [null,[],{user:null},{user:[]},{user:'invalid'}])assert.throws(()=>normalizeSupporter(row),/形式/);
});
