import {TARGET,RARITIES,CollectionStore,DrawEngine,parseJSON,normalizeCache,importSupporters,collectionCards,personCount,safeImage} from './lib/core.mjs';
const $=id=>document.getElementById(id);
const state={channel:'demo',cache:null,store:null,engine:null,filter:'all',sound:false,audio:null,timer:null,lastFocus:null};
let storage;
try{storage=window.localStorage;}catch{storage={getItem(){throw new Error('unavailable');},setItem(){throw new Error('unavailable');}};}
const unavailable={version:1,channel:TARGET,demo:false,fetchedAt:null,partial:false,supporters:[]};
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let channelGeneration=0;
function notice(message){$('notice').textContent=message;$('notice').hidden=!message;}
function announce(message){$('data-message').textContent=message;}
function image(src,name){const img=document.createElement('img');img.src=safeImage(src);img.alt=name;img.loading='lazy';img.referrerPolicy='no-referrer';img.addEventListener('error',()=>{if(!img.src.endsWith('/assets/avatars/fallback.svg'))img.src='assets/avatars/fallback.svg';},{once:true});return img;}
async function readPublic(path){const res=await fetch(path,{cache:'no-cache'});if(!res.ok)throw new Error('公開データを取得できません。');return parseJSON(await res.text());}
async function loadChannel(channel,publicManifest){
  const generation=++channelGeneration;
  state.channel=channel;$('draw-one').disabled=true;$('draw-ten').disabled=true;$('data-open').disabled=true;notice('');
  let cache=null;let warning='';
  try{const raw=storage.getItem(`caspon:cache:v1:${channel}`);if(raw)cache=normalizeCache(parseJSON(raw),{expectedChannel:channel,allowDemo:channel==='demo'});}catch{warning='保存した公開データを読めませんでした。';}
  if(!cache){
    try{
      const manifest=publicManifest||await readPublic('data/channels.json');
      const entry=manifest.channels?.find(x=>x.id===channel);
      if(entry?.cache){if(!/^data\/[a-z0-9_-]+\.json$/.test(entry.cache))throw new Error('公開キャッシュのパスが正しくありません。');cache=normalizeCache(await readPublic(entry.cache),{expectedChannel:channel,allowDemo:channel==='demo'});}
    }catch{warning='公開キャッシュを読み込めませんでした。ネットワークを確認して再読み込みしてください。';}
  }
  if(generation!==channelGeneration)return;
  state.cache=cache||(channel==='demo'?{...unavailable,channel:'demo',demo:true}:unavailable);
  state.store=new CollectionStore(storage,channel);state.store.load();
  state.engine=new DrawEngine(state.store,state.cache.supporters);
  notice([warning,state.store.warning].filter(Boolean).join(' '));render();
}
function render(){
  $('data-open').disabled=false;
  const demo=state.channel==='demo',cache=state.cache,people=cache.supporters;
  $('mode-badge').textContent=demo?'DEMO':'FAN TOOL';$('mode-badge').style.background=demo?'#f7eac9':'#d6efdf';
  $('draw-one').disabled=!people.length;$('draw-ten').disabled=!people.length;
  $('pool-label').textContent=people.length?`${people.length.toLocaleString()}人の${demo?'架空ユーザー':'サポーター'}が待ってる`:'公開サポーターデータの準備待ち';
  const date=cache.fetchedAt?new Date(cache.fetchedAt).toLocaleString('ja-JP'):null;
  $('data-status').textContent=demo?'架空ユーザーのデモでおためし中。実チャンネルとは別に保存されます。':people.length?`@${TARGET} · ${people.length.toLocaleString()}人 · ${cache.partial?'一部データ':'キャッシュ収録分'} · 更新 ${date||'日時不明'}`:'@lillil_0 の公開データはまだありません。データ管理から公開JSONを読み込むと遊べます。';
  $('collection-note').textContent=demo?'このデモの名前とアイコンはすべて架空です。':'非公式のファンツールです。本人・配信者・ツイキャス公式との提携はありません。';
  $('export-cache').disabled=!people.length;
  renderCapsules();renderCollection();
}
function renderCapsules(){
  const container=$('capsules');container.replaceChildren();
  // Machine decoration always uses original sample artwork, never fake real supporters.
  const positions=[[15,104,-22],[76,113,15],[135,110,-8],[191,110,27],[41,61,21],[102,65,-19],[164,60,13],[12,16,18],[74,10,-12],[136,8,23],[194,27,-20]];
  positions.forEach(([x,y,rot],i)=>{const el=document.createElement('div');el.className='capsule';el.style.left=`${x}px`;el.style.top=`${y}px`;el.style.setProperty('--rotation',`${rot}deg`);el.style.setProperty('--capsule-color',['#d8cef4','#f3b7a2','#e8e3a1','#c3dfed','#c9edc6'][i%5]);el.append(image(`assets/avatars/avatar-${String(i+1).padStart(2,'0')}.svg`,''));container.append(el);});
}
function makeCard(card,index=0){
  const rarity=RARITIES.find(r=>r.id===card.rarity),el=document.createElement('article');el.className=`card ${card.rarity}`;el.style.setProperty('--i',index);
  const wrap=document.createElement('div');wrap.className='card-image-wrap';wrap.append(image(card.image,card.name));
  if(card.rarity!=='normal'){const mark=document.createElement('span');mark.className='rarity-mark';mark.textContent=card.rarity==='super'?'✦':'✧';mark.setAttribute('aria-hidden','true');wrap.append(mark);}
  el.append(wrap);
  if(card.isNew){const badge=document.createElement('span');badge.className='new-badge';badge.textContent='NEW!';el.append(badge);}
  const name=document.createElement('h3');name.textContent=card.name;name.title=card.name;
  const meta=document.createElement('div');meta.className='card-meta';const label=document.createElement('span');label.textContent=rarity.name;const count=document.createElement('b');count.textContent=`×${card.count}`;meta.append(label,count);el.append(name,meta);return el;
}
function renderCollection(){
  if(!state.cache||!state.store)return;
  const cache=state.cache,collection=state.store.value;
  const known=cache.supporters.filter(p=>personCount(collection,p.id)>0).length;
  $('completion').replaceChildren(document.createTextNode(String(known)),Object.assign(document.createElement('span'),{textContent:`/${cache.supporters.length}`}));
  $('progress-fill').style.width=`${cache.supporters.length?known/cache.supporters.length*100:0}%`;
  const all=collectionCards(collection,cache.supporters);$('all-count').textContent=all.length;
  const query=$('search').value.trim().toLocaleLowerCase();
  const cards=all.filter(card=>(state.filter==='all'||card.rarity===state.filter)&&card.name.toLocaleLowerCase().includes(query));
  $('collection').replaceChildren(...cards.map((card,i)=>makeCard(card,i)));
  $('empty-collection').hidden=cards.length>0;
  $('empty-collection').querySelector('h3').textContent=all.length?'まだ見つかりませんでした。':'最初の「はじめまして」を。';
  $('empty-collection').querySelector('p').textContent=all.length?'名前やカードの種類を変えて、さがしてみてね。':'カプセルをまわすと、ここにアイコンが並びます。';
}
function openDialog(id){state.lastFocus=document.activeElement;$(id).showModal();$(id).scrollTop=0;}
function finishReveal(instant=false){
  clearTimeout(state.timer);state.timer=null;$('machine-scene').classList.remove('is-drawing');
  if(!$('results-dialog').open)return;
  $('reveal-intro').hidden=true;$('results-content').hidden=false;$('skip-reveal').hidden=true;$('results-done').hidden=false;
  $('results-grid').classList.toggle('instant',instant||reduced.matches);playSound('reveal');
  $('results-done').focus({preventScroll:true});$('results-dialog').scrollTop=0;
}
function closeDialog(id){
  if(id==='results-dialog'){clearTimeout(state.timer);state.timer=null;state.engine.finish();$('machine-scene').classList.remove('is-drawing');}
  $(id).close();state.lastFocus?.focus();
}
function playSound(kind){
  if(!state.sound)return;
  try{
    const ctx=state.audio||(state.audio=new (window.AudioContext||window.webkitAudioContext)());ctx.resume();
    const notes=kind==='reveal'?[523.25,659.25,783.99,1046.5]:[392,523.25];
    notes.forEach((hz,i)=>{const osc=ctx.createOscillator(),gain=ctx.createGain(),start=ctx.currentTime+i*.09;osc.type='sine';osc.frequency.value=hz;gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(.045,start+.015);gain.gain.exponentialRampToValueAtTime(.001,start+.3);osc.connect(gain);gain.connect(ctx.destination);osc.start(start);osc.stop(start+.31);});
  }catch{state.sound=false;$('sound').setAttribute('aria-pressed','false');$('sound').querySelector('span').textContent='OFF';}
}
function draw(amount){
  if(!state.engine||state.engine.active)return;
  try{
    const cards=state.engine.draw(amount);renderCollection();
    $('results-grid').className=`results-grid${amount===1?' single':''}`;
    $('results-grid').replaceChildren(...cards.map(makeCard));
    $('result-subtitle').textContent=`${amount}個のカプセルから、${cards.filter(c=>c.isNew).length}枚の新しいカードが仲間入り。${state.channel==='demo'?'（架空ユーザーのデモ）':''}`;
    $('reveal-intro').hidden=false;$('results-content').hidden=true;$('skip-reveal').hidden=false;$('results-done').hidden=true;
    openDialog('results-dialog');$('machine-scene').classList.add('is-drawing');playSound('draw');
    state.timer=setTimeout(()=>finishReveal(),reduced.matches?0:1650);
  }catch(error){notice(error.message);}
}
function download(value,filename){const blob=new Blob([JSON.stringify(value,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),500);}
async function importFile(input,kind){
  const file=input.files?.[0];if(!file)return;
  try{
    if(file.size>8_000_000)throw new Error('ファイルは8MBまでです。');
    const data=parseJSON(await file.text());
    if(kind==='collection'){
      // Validate before the confirmation so a malformed file cannot replace a collection.
      const {validateCollection}=await import('./lib/core.mjs');const clean=validateCollection(data,state.channel);
      if(!window.confirm('選択中のコレクションを、このファイルの内容で置き換えます。よろしいですか？'))return;
      state.store.import(clean);renderCollection();announce('コレクションを復元しました。');
    }else{
      const clean=state.channel==='demo'?normalizeCache(data,{expectedChannel:'demo',allowDemo:true}):importSupporters(data,state.channel);
      if(!clean.supporters.length)throw new Error('サポーターが0人のデータは読み込めません。');
      try{storage.setItem(`caspon:cache:v1:${state.channel}`,JSON.stringify(clean));}catch{throw new Error('公開データを保存できません。ブラウザーの保存容量を確認してください。');}
      state.cache=clean;state.engine=new DrawEngine(state.store,clean.supporters);render();announce(`${clean.supporters.length}人の公開データを読み込みました。${clean.partial?'一部データです。':''}`);
    }
  }catch(error){announce(error.message);}finally{input.value='';}
}
$('draw-one').addEventListener('click',()=>draw(1));$('draw-ten').addEventListener('click',()=>draw(10));
$('channel').addEventListener('change',()=>loadChannel($('channel').value));
$('skip-reveal').addEventListener('click',()=>finishReveal(true));$('results-done').addEventListener('click',()=>closeDialog('results-dialog'));
document.querySelectorAll('[data-close]').forEach(button=>button.addEventListener('click',()=>closeDialog(button.dataset.close)));
document.querySelectorAll('dialog').forEach(dialog=>{dialog.addEventListener('cancel',event=>{event.preventDefault();closeDialog(dialog.id);});dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)closeDialog(dialog.id);}});});
$('sound').addEventListener('click',()=>{state.sound=!state.sound;$('sound').setAttribute('aria-pressed',String(state.sound));$('sound').setAttribute('aria-label',`サウンドを${state.sound?'オフ':'オン'}にする`);$('sound').querySelector('span').textContent=state.sound?'ON':'OFF';if(state.sound)playSound('draw');});
$('help-open').addEventListener('click',()=>{ $('info-content').innerHTML='<h2>ひとまわしの、わくわく。</h2><p>「1回まわす」か「10回まわす」を押して、カプセルをひらこう。カードは自動でコレクションに保存されます。</p><ul><li>無料で何度でも。ログインもお支払いも不要です。</li><li>同じカードが出たら、枚数がふえます。</li><li>チャンネルごとに、別のコレクションになります。</li><li>保存はこのブラウザーだけ。データ管理からバックアップできます。</li></ul><p>公開サポーターデータがある場合は実チャンネルで始まります。架空ユーザーのデモにも切り替えられます。抽選の対象はキャッシュに収録されたサポーターです。</p>';openDialog('info-dialog');});
$('odds-open').addEventListener('click',()=>{$('info-content').innerHTML='<h2>きらめきは、3種類。</h2><p>アイコンは全員同じ確率で抽選。そのあと、独立にカードの見た目を抽選します。</p><table class="odds-table"><tbody><tr><td>○ ミルキー</td><td>70%</td></tr><tr><td>✧ ソーダ</td><td>25%</td></tr><tr><td>✦ オーロラ</td><td>5%</td></tr></tbody></table><p>レア度はカードの演出で、人の価値や人気を表すものではありません。10回も1回ずつと同じ確率。確定枠や天井はありません。毎回独立した抽選なので、同じカードも出ます。</p>';openDialog('info-dialog');});
$('data-open').addEventListener('click',()=>{announce('');openDialog('data-dialog');});
$('export-collection').addEventListener('click',()=>download(state.store.value,`caspon-${state.channel}-collection.json`));
$('export-cache').addEventListener('click',()=>download(state.cache,`caspon-${state.channel}-public.json`));
$('import-collection').addEventListener('change',event=>importFile(event.target,'collection'));$('import-cache').addEventListener('change',event=>importFile(event.target,'cache'));
$('reset-collection').addEventListener('click',()=>{if(!window.confirm(`「${state.channel==='demo'?'架空ユーザーのデモ':'@'+state.channel}」のコレクションだけをリセットします。元には戻せません。続けますか？`))return;try{state.store.reset();renderCollection();announce('選択中のコレクションをリセットしました。');}catch(error){announce(error.message);}});
document.querySelectorAll('.filter').forEach(button=>button.addEventListener('click',()=>{state.filter=button.dataset.filter;document.querySelectorAll('.filter').forEach(b=>{b.classList.toggle('active',b===button);b.setAttribute('aria-pressed',String(b===button));});renderCollection();}));
$('search').addEventListener('input',renderCollection);
$('draw-one').disabled=true;$('draw-ten').disabled=true;$('data-open').disabled=true;
let initialManifest;
try{initialManifest=await readPublic('data/channels.json');}catch{}
// A channel chosen while the manifest was loading takes precedence.
if(channelGeneration===0){
  const initialChannel=Array.isArray(initialManifest?.channels)&&initialManifest.channels.some(entry=>entry?.id===TARGET&&entry.cache)?TARGET:'demo';
  $('channel').value=initialChannel;
  await loadChannel(initialChannel,initialManifest);
}
