/* INO Journal — couche "téléphone" : remplace Claude / Notion / Drive par des services gratuits locaux.
   - claude.use('sample')    -> Gemini (clé gratuite de l'utilisatrice, gardée sur le téléphone)
   - claude.use('mcp')       -> stockage local (IndexedDB) qui imite les bases Notion
   - claude.use('tts')       -> voix du téléphone (speechSynthesis)
   - claude.use('dictation') -> micro (Web Speech API de Chrome)
   - claude.use('downloads') -> partage / téléchargement de fichiers */
'use strict';
(function(){
const KEY_K='me_gemini_key',MODELS_K='me_gemini_models'; /* même clé que MyEnglish : déjà enregistrée si tu l'as mise là-bas */
const lg=(k,f)=>{try{const v=localStorage.getItem(k);return v?JSON.parse(v):f}catch(e){return f}};
const ls=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};

/* ---------- Journal : stockage sur le téléphone ---------- */
const LS_KEY='ino-journal-local',MIR='ino-journal-mirror';
/* copie de sécurité dans IndexedDB (au cas où le navigateur vide le localStorage) */
let dbp=null;
function db(){if(dbp)return dbp;dbp=new Promise((res,rej)=>{const r=indexedDB.open('inojournal',1);r.onupgradeneeded=()=>{r.result.createObjectStore('kv')};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});return dbp}
const idbSet=async(k,v)=>{try{const d=await db();await new Promise((res,rej)=>{const t=d.transaction('kv','readwrite');t.objectStore('kv').put(v,k);t.oncomplete=res;t.onerror=()=>rej(t.error)})}catch(e){}};
const idbGet=async k=>{try{const d=await db();return await new Promise((res,rej)=>{const q=d.transaction('kv').objectStore('kv').get(k);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})}catch(e){return null}};
const readEntries=()=>{try{const r=localStorage.getItem(LS_KEY);const o=r?JSON.parse(r):{};return o&&typeof o==='object'?o:{}}catch(e){return {}}};
const hasC=e=>e&&((e.text||'').trim()||(e.win||'').trim()||(e.grateful||'').trim()||e.emotion||(e.scores&&Object.keys(e.scores).length)||e.correction);
/* fusion : on n'écrase JAMAIS une page existante, on ajoute seulement les jours qui manquent
   (ou on prend la version la plus récente quand un jour existe des deux côtés) */
function mergeIn(into,from){let n=0;for(const d of Object.keys(from||{})){const e=from[d];if(!e||!e.date)continue;const c=into[d];
  if(!c||!hasC(c)){if(hasC(e)||!c){into[d]=e;n++}}else if((e.updatedAt||0)>(c.updatedAt||0)&&hasC(e)){into[d]=e;n++}}return n}
function writeEntries(o){try{localStorage.setItem(LS_KEY,JSON.stringify(o))}catch(e){}}
const store={
  async exportAll(){return {app:'INO Journal',v:1,at:new Date().toISOString(),entries:readEntries(),theme:(()=>{try{return localStorage.getItem('ino-theme')}catch(e){return null}})()}},
  async importAll(d){
    if(!d||d.app!=='INO Journal'||!d.entries||typeof d.entries!=='object')throw new Error('This is not an INO Journal backup.');
    const cur=readEntries();const n=mergeIn(cur,d.entries);writeEntries(cur);idbSet(MIR,cur);return n},
  count(){return Object.keys(readEntries()).filter(k=>hasC(readEntries()[k])).length}};
/* 1) anciens jours (fichier seed) 2) copie IndexedDB : fusionnés au démarrage, sans rien écraser */
(function boot(){
  const cur=readEntries();let changed=0;
  if(changed)writeEntries(cur);
  idbGet(MIR).then(m=>{
    if(m&&typeof m==='object'){const c2=readEntries();const n=mergeIn(c2,m);if(n){writeEntries(c2);window.dispatchEvent(new Event('journal-restored'))}}
    idbSet(MIR,readEntries())});
  /* chaque sauvegarde du journal est aussi copiée dans IndexedDB */
  const orig=Storage.prototype.setItem;
  Storage.prototype.setItem=function(k,v){orig.apply(this,arguments);if(k===LS_KEY){try{idbSet(MIR,JSON.parse(v))}catch(e){}}};
})();
const mcp={async callTool(){throw new Error('Not available in the app')}};

/* ---------- Gemini ---------- */
const API='https://generativelanguage.googleapis.com/v1beta';
const getKey=()=>{try{return (localStorage.getItem(KEY_K)||'').trim()}catch(e){return ''}};
const setKey=k=>{try{k?localStorage.setItem(KEY_K,k.trim()):localStorage.removeItem(KEY_K);localStorage.removeItem(MODELS_K)}catch(e){}};
function verOf(n){const m=n.match(/gemini-(\d+(?:\.\d+)?)/);return m?parseFloat(m[1]):0}
async function discoverModels(key){
  let r;try{r=await fetch(`${API}/models?pageSize=200&key=${encodeURIComponent(key)}`)}catch(e){throw new Error('No internet connection: the coach needs the network.')}
  if(!r.ok){const b=await r.text();throw new Error(nice(r.status,b))}
  const j=await r.json();
  const ok=(j.models||[]).filter(m=>(m.supportedGenerationMethods||[]).includes('generateContent')).map(m=>m.name.replace('models/',''))
    .filter(n=>/flash/.test(n)&&!/image|tts|live|audio|embed|robot|computer|native|exp|thinking|vision/.test(n));
  if(!ok.length)throw new Error('This key works, but Google shows no Gemini Flash model for it.');
  const rank=n=>(/preview/.test(n)?1:0)*100+(/latest/.test(n)?50:0);
  const by=lite=>ok.filter(n=>/lite/.test(n)===lite).sort((a,b)=>rank(a)-rank(b)||verOf(b)-verOf(a));
  const flash=by(false),lite=by(true);
  const out={default:[...flash,...lite].slice(0,6),quick:[...lite,...flash].slice(0,6)};ls(MODELS_K,out);return out}
async function models(key){return lg(MODELS_K,null)||await discoverModels(key)}
function gmsg(body){try{const j=JSON.parse(body);return String(j.error&&j.error.message||'').replace(/\s+/g,' ').slice(0,160)}catch(e){return String(body||'').slice(0,120)}}
function nice(status,body){
  const g=gmsg(body);
  if(/API key not valid|API_KEY_INVALID|API key expired/i.test(body))return 'Google says this key is not valid. Create a new one at aistudio.google.com/apikey and paste it again.';
  if(status===403)return 'Google refuses this key ('+(g||'403')+'). Is the Gemini API enabled for it?';
  if(status===429)return 'Free Gemini quota reached for now ('+(g||'429')+'). Wait a bit and try again.';
  if(status>=500)return 'Gemini is busy right now. Try again in a moment.';
  return 'Gemini error '+status+(g?': '+g:'')+'.'}
async function sample(prompt,o={}){
  const key=getKey();
  if(!key){const e=new Error('Add your free Gemini key in Settings (⚙) to get corrections.');e.code='no_key';throw e}
  const tier=o.modelTier==='quick'?'quick':'default';
  const ml=(await models(key))[tier];let lastErr=null;
  for(const m of ml){
    try{
      const r=await fetch(`${API}/models/${m}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contents:[{role:'user',parts:[{text:String(prompt)},...(o.audio?[{inlineData:{mimeType:o.audio.mime,data:o.audio.data}}]:[])]}],generationConfig:{temperature:o.audio?0:.7,...(o.json?{responseMimeType:'application/json'}:{})}})});
      if(!r.ok){const b=await r.text();const e=new Error(nice(r.status,b));
        if(/not valid|expired/i.test(b)||r.status===403){localStorage.removeItem(MODELS_K);throw e}
        lastErr=e;continue}
      const rd=r.body.getReader(),dec=new TextDecoder();let buf='',text='';
      for(;;){const {done,value}=await rd.read();if(done)break;buf+=dec.decode(value,{stream:true});
        let i;while((i=buf.indexOf('\n'))>=0){const line=buf.slice(0,i).trim();buf=buf.slice(i+1);
          if(!line.startsWith('data:'))continue;const d=line.slice(5).trim();if(!d||d==='[DONE]')continue;
          try{const j=JSON.parse(d);const t=(j.candidates?.[0]?.content?.parts||[]).map(p=>p.text||'').join('');if(t){text+=t;if(o.onText)try{o.onText({text})}catch(e){}}}catch(e){}}}
      if(!text.trim()){lastErr=new Error('Empty answer from Gemini, please try again.');continue}
      return {text,model:m}
    }catch(e){if(e instanceof TypeError)throw new Error('No internet connection: the coach needs the network.');throw e}}
  try{localStorage.removeItem(MODELS_K)}catch(e){}
  throw lastErr||new Error('No Gemini model available.')}
sample.json=async(prompt,o={})=>{
  const out=await sample(prompt+'\n\nReply with ONLY the JSON object, no markdown fences.',{...o,json:true});
  let t=String(out.text||'').trim().replace(/^```(?:json)?\s*/i,'').replace(/```\s*$/,'');
  const i=t.indexOf('{'),j=t.lastIndexOf('}');
  if(i<0||j<i){throw {code:'invalid_json'}}
  try{return JSON.parse(t.slice(i,j+1))}catch(e){throw {code:'invalid_json'}}};
sample.test=async key=>{const old=getKey();setKey(key);try{const out=await sample('Reply with the single word OK.',{modelTier:'quick'});return out.model}catch(e){setKey(old);throw e}};

/* ---------- Micro (dictée) : on enregistre la voix, Gemini la transcrit ---------- */
const MB={el:null,t0:0,iv:0,onStop:null,
  init(){if(this.el)return;
    const st=document.createElement('style');
    st.textContent=`#micbar{position:fixed;left:12px;right:12px;bottom:calc(18px + env(safe-area-inset-bottom));z-index:70;display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:22px;background:var(--surface,#fff);color:var(--ink,#4E3339);border:1.5px solid var(--line,#F0DCDC);box-shadow:0 18px 44px -12px rgba(11,31,68,.55);font:600 15px var(--f-body,system-ui);max-width:560px;margin:auto}
#micbar[hidden]{display:none}

#micbar.rec{border-color:#D93D4A}
#micbar .mb-dot{width:14px;height:14px;border-radius:50%;background:#D93D4A;flex:none;animation:mbp 1s ease-in-out infinite}
@keyframes mbp{50%{transform:scale(1.5);opacity:.55}}
#micbar .mb-tx{flex:1;min-width:0;line-height:1.25}
#micbar .mb-tx small{display:block;font-weight:500;color:var(--muted,#9C7F85);font-size:12.5px}
#micbar .mb-lv{display:flex;gap:3px;align-items:center;height:26px;flex:none}
#micbar .mb-lv i{width:4px;height:100%;border-radius:3px;background:#D93D4A;transform:scaleY(.15);transition:transform .08s}
#micbar .mb-stop{border:0;border-radius:16px;background:#D93D4A;color:#fff;font:700 15px var(--f-body,system-ui);padding:12px 16px;min-height:46px;flex:none}
#micbar .mb-x{border:0;background:none;font-size:20px;color:var(--muted,#9C7F85);padding:8px;flex:none}
#micbar .mb-sp{width:20px;height:20px;border:3px solid var(--line,#F0DCDC);border-top-color:var(--sage,#C8798B);border-radius:50%;animation:mbs .8s linear infinite;flex:none}
@keyframes mbs{to{transform:rotate(360deg)}}
#micbar .mb-ok{width:22px;height:22px;border-radius:50%;background:#0E9F6E;color:#fff;display:grid;place-items:center;font-size:14px;flex:none}
.mb-flash{box-shadow:0 0 0 3px #0E9F6E!important;transition:box-shadow .3s}`;
    document.head.appendChild(st);
    const e=document.createElement('div');e.id='micbar';e.hidden=true;e.setAttribute('role','status');e.setAttribute('aria-live','polite');document.body.appendChild(e);this.el=e;
    e.addEventListener('click',ev=>{if(ev.target.closest('.mb-stop')&&this.onStop)this.onStop();if(ev.target.closest('.mb-x'))this.hide()})},
  set(cls,html){this.init();clearTimeout(this.hideT);this.el.className=cls;this.el.innerHTML=html;this.el.hidden=false},
  fmt(sec){return Math.floor(sec/60)+':'+String(Math.floor(sec%60)).padStart(2,'0')},
  rec(){this.set('rec','<span class="mb-dot"></span><div class="mb-tx">Listening… speak <span id="mb-w"></span><small id="mb-live">Your words appear after each pause · <b id="mb-t">0:00</b> · tap Stop at the end</small></div><span class="mb-lv"><i></i><i></i><i></i><i></i><i></i></span><button class="mb-stop">⏹ Stop</button>');
    this.t0=Date.now();clearInterval(this.iv);this.iv=setInterval(()=>{const t=(Date.now()-this.t0)/1000,e=document.getElementById('mb-t');if(e)e.textContent=this.fmt(t);if(t>=120&&this.onStop)this.onStop()},250)},
  writing(f){const e=document.getElementById('mb-w');if(e)e.textContent=f?'✍️':''},
  live(t){const e=document.getElementById('mb-live');if(e){const x=String(t);e.textContent='“'+(x.length>70?'…'+x.slice(-70):x)+'”'}},
  level(v){if(!this.el||this.el.hidden)return;const b=this.el.querySelectorAll('.mb-lv i');b.forEach((x,k)=>{const f=Math.min(1,v*(7+k%3*2)*(0.6+0.2*Math.sin(Date.now()/90+k)));x.style.transform='scaleY('+Math.max(.15,f).toFixed(2)+')'})},
  busy(){clearInterval(this.iv);this.set('','<span class="mb-sp"></span><div class="mb-tx">Finishing the last words…<small>Recording stopped.</small></div>')},
  done(text,placed){clearInterval(this.iv);const t=String(text).replace(/</g,'&lt;').slice(0,160);this.set('','<span class="mb-ok">✓</span><div class="mb-tx">'+(placed?'Added to your text':'Heard (no text box found)')+'<small>“'+t+'”</small></div><button class="mb-x">✕</button>');this.hideT=setTimeout(()=>this.hide(),6000)},
  err(m){clearInterval(this.iv);this.set('','<div class="mb-tx">⚠ '+String(m).replace(/</g,'&lt;')+'</div><button class="mb-x">✕</button>');this.hideT=setTimeout(()=>this.hide(),15000)},
  hide(){clearInterval(this.iv);if(this.el)this.el.hidden=true}};

function makeDictation(){
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)return null;
  let cbF=()=>{},cbS=[],ctx=null,stream=null,proc=null,src=null,active=false,busy=false;
  let cur=[],curLen=0,voiced=false,silentMs=0,floor=0.003,queue=[],working=false,total='',peak=0,rate=48000,startAt=0,nSeg=0,errs=[],placedAny=false,diag=null;
  const state=s=>{cbS.forEach(f=>{try{f({state:s})}catch(e){}})};
  const vib=n=>{try{navigator.vibrate&&navigator.vibrate(n)}catch(e){}};
  const b64=u8=>{let s='';for(let i=0;i<u8.length;i+=0x8000)s+=String.fromCharCode.apply(null,u8.subarray(i,i+0x8000));return btoa(s)};
  const PAUSE=window.ME_PAUSE_MS||650,MAXSEG=window.ME_MAX_SEG||9;
  function wav(f32,inRate){
    const R=16000,ratio=inRate/R,n=Math.floor(f32.length/ratio),out=new Int16Array(n);
    for(let i=0;i<n;i++){let a=Math.floor(i*ratio),b=Math.min(f32.length,Math.floor((i+1)*ratio)),sum=0,c=0;for(let k=a;k<b;k++){sum+=f32[k];c++}const v=Math.max(-1,Math.min(1,c?sum/c:0));out[i]=v<0?v*0x8000:v*0x7FFF}
    const buf=new ArrayBuffer(44+out.length*2),dv=new DataView(buf),w=(o,t)=>{for(let i=0;i<t.length;i++)dv.setUint8(o+i,t.charCodeAt(i))};
    w(0,'RIFF');dv.setUint32(4,36+out.length*2,true);w(8,'WAVE');w(12,'fmt ');dv.setUint32(16,16,true);dv.setUint16(20,1,true);dv.setUint16(22,1,true);dv.setUint32(24,R,true);dv.setUint32(28,R*2,true);dv.setUint16(32,2,true);dv.setUint16(34,16,true);w(36,'data');dv.setUint32(40,out.length*2,true);
    new Int16Array(buf,44).set(out);return new Uint8Array(buf)}
  function cleanup(){try{proc&&(proc.onaudioprocess=null,proc.disconnect())}catch(e){}try{src&&src.disconnect()}catch(e){}try{stream&&stream.getTracks().forEach(t=>t.stop())}catch(e){}try{ctx&&ctx.close()}catch(e){}proc=src=stream=ctx=null}
  function target(){const t=document.getElementById('text');return t&&t.isConnected&&t.offsetParent!==null?t:null}
  function place(text){
    const t=target();if(!t)return false;
    {const v=t.value||'';cbF({text:(v&&!/\s$/.test(v)?' ':'')+text})}placedAny=true;
    try{t.classList.add('mb-flash');setTimeout(()=>t.classList.remove('mb-flash'),700);if(!place.scrolled){place.scrolled=1;t.scrollIntoView({block:'center',behavior:'smooth'})}}catch(e){}
    return true}
  function cut(){
    const chunks=cur,len=curLen,had=voiced;cur=[];curLen=0;voiced=false;silentMs=0;
    if(!had||len<rate*0.5)return;
    queue.push(chunks);pump()}
  async function pump(){
    if(working)return;working=true;MB.writing(true);
    while(queue.length){
      const chunks=queue.shift(),len=chunks.reduce((n,c)=>n+c.length,0),all=new Float32Array(len);let o=0;chunks.forEach(c=>{all.set(c,o);o+=c.length});
      try{
        const out=await sample('Transcribe this English speech (the speaker is a French native learning English) exactly as spoken, word for word (keep small mistakes, do not correct anything). It is one short part of a longer sentence, so do not add a final period unless it clearly ends a sentence. Output ONLY the transcript. If you hear no speech, output nothing.',{modelTier:'quick',audio:{mime:'audio/wav',data:b64(wav(all,rate))}});
        const text=String(out.text||'').replace(/^["“\s]+|["”\s]+$/g,'');nSeg++;diag.model=out.model||diag.model;
        if(text){total+=(total?' ':'')+text;diag.reply=total;place(text);MB.live(total)}
      }catch(e){errs.push((e&&e.message)||'error');diag.error=errs[errs.length-1];if(active)MB.live('⚠ '+diag.error)}}
    working=false;MB.writing(false);
    if(!active)finish()}
  function finish(){
    busy=false;diag.sec=Math.round((Date.now()-startAt)/100)/10;diag.peak=Math.round(peak*1000)/1000;diag.segments=nSeg;
    if(total)MB.done(total,placedAny);
    else if(errs.length)MB.err(errs[errs.length-1]);
    else if(peak<0.004)MB.err('The mic recorded only silence. Check that no other app is using the microphone, and that Chrome has the mic allowed for this app.');
    else MB.err("I didn't catch any words (sound level "+diag.peak+"). Speak a little closer to the mic.")}
  const api={
    active:()=>active,onFinal:f=>{cbF=f},onPartial:()=>{},onState:f=>{cbS.push(f)},
    async start(){
      if(active||busy)return;
      try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}})}
      catch(e){if(e&&(e.name==='NotAllowedError'||e.name==='SecurityError'||e.name==='PermissionDeniedError')){MB.err('Microphone refused. Allow it in Chrome (lock icon → Permissions), or type instead.');throw {code:'not_granted'}}MB.err('Microphone not available: '+((e&&(e.message||e.name))||'error'));throw e}
      ctx=new (window.AudioContext||window.webkitAudioContext)();if(ctx.state==='suspended')await ctx.resume();
      rate=ctx.sampleRate;cur=[];curLen=0;voiced=false;silentMs=0;floor=0.003;queue=[];total='';peak=0;nSeg=0;errs=[];placedAny=false;place.scrolled=0;startAt=Date.now();
      diag=window.MEDiag={at:new Date().toLocaleTimeString(),sec:0,peak:0,rate,model:'',reply:'',error:'',segments:0};
      src=ctx.createMediaStreamSource(stream);proc=ctx.createScriptProcessor(4096,1,1);
      proc.onaudioprocess=e=>{
        const d=e.inputBuffer.getChannelData(0);let sum=0,pk=0;for(let i=0;i<d.length;i+=8){const v=d[i];sum+=v*v;const a=Math.abs(v);if(a>pk)pk=a}
        const rms=Math.sqrt(sum/(d.length/8));if(pk>peak)peak=pk;MB.level(rms);
        if(rms<floor*1.6)floor=floor*0.9+rms*0.1;
        const thr=Math.max(0.008,floor*3.2),voice=rms>thr,ms=d.length/rate*1000;
        cur.push(new Float32Array(d));curLen+=d.length;
        if(voice){voiced=true;silentMs=0}else silentMs+=ms;
        if(!voiced){while(cur.length>6){curLen-=cur.shift().length}}
        else if(silentMs>=PAUSE&&curLen>=rate*1.0)cut();
        else if(curLen>=rate*MAXSEG)cut()};
      src.connect(proc);proc.connect(ctx.destination);active=true;busy=true;MB.onStop=()=>api.stop();MB.rec();vib(40);state('listening')},
    async stop(){
      if(!active)return;active=false;state('idle');vib([30,40,30]);
      cleanup();cut();
      if(working||queue.length){MB.busy();return}   // pump() finishes by itself
      finish()}};
  return api}

/* ---------- Fichiers (partage vers Drive ou téléchargement) ---------- */
const downloads={async save({filename,data}){
  const blob=data instanceof Blob?data:new Blob([data]);
  try{const f=new File([blob],filename,{type:blob.type});
    if(navigator.canShare&&navigator.canShare({files:[f]})){await navigator.share({files:[f],title:filename});return}}
  catch(e){if(e&&e.name==='AbortError'){const x=new Error('declined');x.code='declined';throw x}}
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=filename;document.body.appendChild(a);a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},4000)}};

let dict;
window.claude={async use(name){
  if(name==='sample')return sample;
  if(name==='mcp')return mcp;
  if(name==='db'||name==='user')return null;
  
  if(name==='dictation'){if(dict===undefined)dict=makeDictation();return dict}
  if(name==='downloads')return downloads;
  return null}};
window.ME_VERSION='J1 · journal, live writing';window.MEStore=store;
window.MEGemini={getKey,setKey,test:sample.test,models:()=>lg(MODELS_K,null)};

/* Garder les données sur le téléphone (pas d'effacement automatique) */
try{navigator.storage&&navigator.storage.persist&&navigator.storage.persist()}catch(e){}

/* Appli installable : service worker */
if('serviceWorker' in navigator&&location.protocol!=='file:'){
  window.addEventListener('load',()=>{navigator.serviceWorker.register('sw.js').catch(()=>{})})}
})();
