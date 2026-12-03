import test from 'node:test';import assert from 'node:assert/strict';
import {CollectionStore,DrawEngine,rarityAt,normalizeCache,parseJSON,importSupporters,safeImage,collectionCards,validateCollection} from '../lib/core.mjs';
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
