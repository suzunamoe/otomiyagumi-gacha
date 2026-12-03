export const VERSION = 1;
export const TARGET = 'lillil_0';
export const RARITIES = [
  {id:'normal', name:'ミルキー', chance:0.70, label:'70%'},
  {id:'rare', name:'ソーダ', chance:0.25, label:'25%'},
  {id:'super', name:'オーロラ', chance:0.05, label:'5%'}
];
const MAX_SUPPORTERS = 10000;
const badKey = new Set(['__proto__','prototype','constructor']);
function validCountKey(key){const [id,rarity,...extra]=key.split('~');return validId(id)&&!extra.length&&RARITIES.some(r=>r.id===rarity);}
function checkSafeTree(value,depth,context,collectionRoot=false) {
  if (depth>12) throw new Error('JSONの階層が深すぎます。');
  if (!value || typeof value!=='object') return;
  for (const key of Object.keys(value)) {
    if (badKey.has(key)) throw new Error('安全でないJSONです。');
    // Only root collection map keys are opaque IDs. Their values are schema
    // records again, so credential field names inside them remain forbidden.
    const identifier=context==='counts'?validCountKey(key):context==='people'&&validId(key)&&(value[key]?.user??value[key])?.id===key;
    if (!identifier&&/(?:token|password|secret|credential|private.?key|authorization)/i.test(key)) throw new Error('認証情報を含むJSONは読み込めません。公開用データを使用してください。');
    const next=collectionRoot&&(key==='counts'||key==='people')?key:'schema';
    checkSafeTree(value[key],depth+1,next);
  }
}
export function assertSafeTree(value,depth=0) {
  const collectionRoot=depth===0&&value&&value.version===VERSION&&validId(value.channel)&&value.counts&&typeof value.counts==='object'&&!Array.isArray(value.counts);
  checkSafeTree(value,depth,'schema',collectionRoot);
}
export function parseJSON(text) {
  if (typeof text!=='string'||text.length>8_000_000) throw new Error('ファイルが大きすぎます（8MBまで）。');
  let value;
  try { value=JSON.parse(text); } catch { throw new Error('JSONの形式を確認してください。'); }
  assertSafeTree(value); return value;
}
export function safeImage(value) {
  if (typeof value!=='string') return 'assets/avatars/fallback.svg';
  if (/^assets\/avatars\/[a-z0-9_-]+\.svg$/.test(value)) return value;
  try { const url=new URL(value); if(url.protocol==='https:'&&!url.username&&!url.password&&url.href.length<=2048) return url.href; } catch {}
  return 'assets/avatars/fallback.svg';
}
// Stable platform IDs may carry provider prefixes and dots. Keep them verbatim;
// exclude collection delimiters, paths, whitespace and object prototype keys.
export function validId(value) { return typeof value==='string'&&!badKey.has(value)&&value!=='.'&&value!=='..'&&/^[\p{L}\p{N}\p{M}_.:-]{1,256}$/u.test(value); }
const supporterErrors=new WeakMap();
function invalidSupporter(field,message){const error=new Error(message);supporterErrors.set(error,{field});return error;}
/** Only controlled field labels and numeric indices, never input values. */
export function supporterValidationDetails(error){const detail=supporterErrors.get(error);return detail?{...detail}:undefined;}
export function normalizeSupporter(row) {
  if (!row||typeof row!=='object'||Array.isArray(row)) throw invalidSupporter('row','サポーターの形式が正しくありません。');
  const user=row.user===undefined?row:row.user;
  if(!user||typeof user!=='object'||Array.isArray(user))throw invalidSupporter('row','サポーターの形式が正しくありません。');
  const id=typeof user.id==='number'&&Number.isSafeInteger(user.id)&&user.id>=0?String(user.id):user.id;
  if (!validId(id)) throw invalidSupporter('id','サポーターIDが正しくありません。');
  for(const value of [user.name,user.screen_id])if(value!=null&&(typeof value!=='string'||[...value].length>256))throw invalidSupporter('name','表示名が正しくありません。');
  const name=user.name?.trim()||user.screen_id?.trim()||id;
  return {id,name:name.trim(),image:safeImage(user.image??user.image_url??user.profile_image_url)};
}
export function normalizeCache(input,{expectedChannel,allowDemo=false}={}) {
  assertSafeTree(input);
  if (!input||typeof input!=='object'||Array.isArray(input)) throw new Error('キャッシュの形式を確認してください。');
  const channel=String(input.channel??expectedChannel??'');
  if (!validId(channel)|| (expectedChannel&&channel!==expectedChannel)) throw new Error('対象チャンネルが一致しません。');
  const demo=input.demo===true;
  if(demo&&!allowDemo) throw new Error('実チャンネルにデモデータは読み込めません。');
  const list=input.supporters;
  if(!Array.isArray(list)||list.length>MAX_SUPPORTERS) throw new Error('supporters配列が必要です（最大10,000件）。');
  const unique=new Map();
  for(const [rowIndex,row] of list.entries()){
    let item;
    try{item=normalizeSupporter(row);}catch(error){const detail=supporterErrors.get(error);if(detail)supporterErrors.set(error,{...detail,rowIndex});throw error;}
    unique.set(item.id,item);
  }
  const fetchedAt=typeof input.fetchedAt==='string'&&!Number.isNaN(Date.parse(input.fetchedAt))?new Date(input.fetchedAt).toISOString():null;
  return {version:VERSION,channel,demo,fetchedAt,partial:input.partial===true,supporters:[...unique.values()]};
}
export function importSupporters(input,channel) {
  // An API response has no channel field. Explicitly bind it to the selected channel.
  return normalizeCache(input.channel?input:{...input,channel,fetchedAt:new Date().toISOString(),partial:true},{expectedChannel:channel});
}
export function rarityAt(n) { if(!Number.isFinite(n)||n<0||n>=1) throw new Error('乱数が範囲外です。'); return n<0.70?'normal':n<0.95?'rare':'super'; }
export function emptyCollection(channel) { return {version:VERSION,channel,counts:{},people:{},total:0}; }
const keyFor=(id,rarity)=>`${id}~${rarity}`;
export function validateCollection(input,channel) {
  assertSafeTree(input);
  if(!input||input.version!==VERSION||input.channel!==channel||!input.counts||typeof input.counts!=='object'||Array.isArray(input.counts)) throw new Error('コレクションの形式またはチャンネルが違います。');
  const counts={}; const people={};let total=0;
  const entries=Object.entries(input.counts);
  if(entries.length>30000) throw new Error('コレクションが大きすぎます。');
  for(const [key,count] of entries) {
    if(!validCountKey(key)||!Number.isSafeInteger(count)||count<1||count>1000000) throw new Error('コレクションの内容が正しくありません。');
    counts[key]=count; total+=count;
  }
  if(!Number.isSafeInteger(total)||total>10000000) throw new Error('回数が上限を超えています。');
  if(input.people!==undefined){
    if(!input.people||typeof input.people!=='object'||Array.isArray(input.people)||Object.keys(input.people).length>10000)throw new Error('アイコンの保存形式が正しくありません。');
    for(const [id,row] of Object.entries(input.people)){const person=normalizeSupporter(row);if(id!==person.id)throw new Error('アイコンのIDが一致しません。');people[id]=person;}
  }
  return {version:VERSION,channel,counts,people,total};
}
export class CollectionStore {
  constructor(storage,channel){this.storage=storage;this.channel=channel;this.key=`caspon:collection:v1:${channel}`;this.value=emptyCollection(channel);this.warning='';}
  load(){try{const raw=this.storage.getItem(this.key);if(raw)this.value=validateCollection(parseJSON(raw),this.channel);}catch{this.warning='保存データを読めませんでした。新しい抽選は、保存できるときだけ記録します。';}return this.value;}
  save(value){const clean=validateCollection(value,this.channel);try{this.storage.setItem(this.key,JSON.stringify(clean));}catch{throw new Error('ブラウザーに保存できません。容量やプライベートモードを確認してください。抽選は記録されていません。');}this.value=clean;return clean;}
  reset(){this.save(emptyCollection(this.channel));}
  import(input){return this.save(validateCollection(input,this.channel));}
}
export class DrawEngine {
  constructor(store,supporters,random=Math.random){this.store=store;this.supporters=supporters;this.random=random;this.active=null;}
  draw(amount){
    if(this.active)return this.active;
    if(![1,10].includes(amount)||!this.supporters.length)throw new Error('抽選できるサポーターがいません。');
    const counts={...this.store.value.counts};const people={...this.store.value.people};const cards=[];
    for(let i=0;i<amount;i++){
      const n=this.random(); if(!Number.isFinite(n)||n<0||n>=1)throw new Error('乱数が範囲外です。');
      const person=this.supporters[Math.floor(n*this.supporters.length)];
      const rarity=rarityAt(this.random()); const key=keyFor(person.id,rarity);
      const isNew=!counts[key]; counts[key]=(counts[key]||0)+1;
      people[person.id]={...person};
      cards.push({...person,rarity,isNew,count:counts[key]});
    }
    this.store.save({...this.store.value,counts,people});
    this.active=cards;return cards;
  }
  finish(){this.active=null;}
}
export function personCount(collection,id){return RARITIES.reduce((sum,r)=>sum+(collection.counts[keyFor(id,r.id)]||0),0);}
export function collectionCards(collection,supporters){const people=new Map(supporters.map(p=>[p.id,p]));for(const person of Object.values(collection.people||{}))people.set(person.id,person);return [...people.values()].flatMap(p=>RARITIES.flatMap(r=>{const count=collection.counts[keyFor(p.id,r.id)]||0;return count?[{...p,rarity:r.id,count}]:[];}));}
