// This page is separate from the game. It never stores access tokens or makes API requests.
const $=id=>document.getElementById(id),stateKey='caspon:oauth-state:v1';
let accessToken=null;
let originalHash=window.location.hash;
let originalSearch=window.location.search;
// Remove both implicit token fragments and authorization codes before any UI work.
if(originalHash||originalSearch)window.history.replaceState(null,'',window.location.pathname);
function status(message){$('status').textContent=message;}
function forget(){accessToken=null;$('received').hidden=true;$('start').hidden=false;status('認証情報の一時保持を終了しました。');}
const params=new URLSearchParams(originalHash.slice(1));
if(params.has('access_token')){
  let saved;
  try{saved=JSON.parse(sessionStorage.getItem(stateKey)||'null');sessionStorage.removeItem(stateKey);}catch{}
  const token=params.get('access_token');
  const validState=saved&&typeof saved.value==='string'&&saved.value===params.get('state')&&Date.now()-saved.createdAt>=0&&Date.now()-saved.createdAt<15*60*1000;
  if(!validState){status('認証を開始した状態と一致しません。下のボタンから認証をやり直してください。');}
  else if(params.get('token_type')?.toLowerCase()!=='bearer'||!token||token.length>4096||/\s/.test(token)){status('認証応答を確認できませんでした。もう一度認証してください。');}
  else{accessToken=token;$('start').hidden=true;$('received').hidden=false;status('認証が完了しました。トークンは表示しません。');setTimeout(()=>{if(accessToken)forget();},Math.min(Math.max(Number(params.get('expires_in'))||300,1),300)*1000);}
}else if(params.has('error')||params.get('result')==='denied'||new URLSearchParams(originalSearch).has('error')||new URLSearchParams(originalSearch).get('result')==='denied'){status('認証がキャンセルされたか、許可されませんでした。設定を確認してもう一度お試しください。');}
else if(new URLSearchParams(originalSearch).has('code')){status('認可コード方式の応答を受け取りました。このページはトークン直接取得方式専用です。登録アプリと認証方式を確認してください。コードは保存していません。');}
// Drop the parameter container's copy too. Only the in-memory token above is retained.
params.delete('access_token');params.delete('code');
originalHash='';originalSearch='';
$('client-id').addEventListener('input',()=>status(''));
$('authorize').addEventListener('click',()=>{
 const id=$('client-id').value.trim();if(!/^[a-zA-Z0-9._-]{5,200}$/.test(id)){status('公開 Client ID を確認してください。Client Secret は入力しないでください。');return;}
 try{
  const bytes=crypto.getRandomValues(new Uint8Array(32));const value=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');sessionStorage.setItem(stateKey,JSON.stringify({value,createdAt:Date.now()}));
  const url=new URL('https://apiv2.twitcasting.tv/oauth2/authorize');url.searchParams.set('client_id',id);url.searchParams.set('response_type','token');url.searchParams.set('state',value);window.location.assign(url.href);
 }catch{status('認証用の一時状態を保存できません。セッションストレージが使えるブラウザーで開いてください。');}
});
$('copy').addEventListener('click',async()=>{if(!accessToken){status('認証情報が期限切れです。再度認証してください。');return;}try{await navigator.clipboard.writeText(accessToken);status('コピーしました。ご自身の端末で環境変数に設定してください。');}catch{status('コピーが許可されませんでした。ブラウザーのクリップボード権限を確認してください。');}});
$('forget').addEventListener('click',forget);window.addEventListener('pagehide',()=>{accessToken=null;});
