/* Réglages du journal : clé Gemini, sauvegarde / restauration, mise à jour, diagnostic micro */
(function(){
'use strict';
var st=document.createElement('style');
st.textContent='#jset{position:fixed;inset:0;z-index:80;background:rgba(40,20,26,.45);display:flex;align-items:flex-end;justify-content:center;padding:0}#jset[hidden]{display:none}#jset .jp{background:var(--surface);color:var(--ink);width:100%;max-width:560px;max-height:92vh;overflow:auto;border-radius:24px 24px 0 0;padding:20px 18px calc(24px + env(safe-area-inset-bottom));box-shadow:var(--shadow);border:1px solid var(--line)}@media(min-width:700px){#jset{align-items:center}#jset .jp{border-radius:24px}}#jset h2{font-family:var(--f-display);font-style:italic;font-size:28px;margin:0 0 4px;color:var(--sage)}#jset h3{font-size:14px;margin:18px 0 6px}#jset p{margin:4px 0 8px;font-size:13.5px;color:var(--muted)}#jset input[type=password],#jset input[type=text]{width:100%;padding:11px 12px;border-radius:12px;border:1px solid var(--line);background:var(--bg);font-size:15px}#jset .jr{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}#jset .jm{font-size:13px;margin-top:6px;min-height:18px}#jset .jm.bad{color:#B3414F}#jset .jm.ok{color:#2F8F66}#jset .jx{float:right}';
document.head.appendChild(st);
var el=document.createElement('div');el.id='jset';el.hidden=true;document.body.appendChild(el);
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function render(){
  var key=MEGemini.getKey(),d=window.MEDiag;
  el.innerHTML='<div class="jp" role="dialog" aria-modal="true" aria-label="Settings"><button class="iconbtn jx" id="jclose" aria-label="Close">✕</button><h2>Settings</h2>'+
  '<p>Your journal lives on this phone. Nothing is sent anywhere except the text you ask to correct and your voice recordings, which go to Google Gemini.</p>'+
  '<h3>🔑 Gemini key (free)</h3><p>'+(key?'A key is saved on this phone.':'Needed for corrections and for voice typing. Create one for free at aistudio.google.com/apikey, then paste it here.')+'</p>'+
  '<input type="password" id="jkey" placeholder="'+(key?'••••••• (saved) — paste a new one to replace it':'Paste your Gemini key')+'" autocomplete="off">'+
  '<div class="jr"><button class="primary" id="jsave">Save and test</button>'+(key?'<button class="ghost" id="jrm">Remove</button>':'')+'</div><div class="jm" id="jmsg"></div>'+
  '<h3>💾 Backup</h3><p>Entries now saved: <b>'+MEStore.count()+'</b>. Send a copy to Google Drive (or anywhere) from the share menu, and keep it safe.</p>'+
  '<div class="jr"><button class="ghost" id="jexp">Back up my journal</button><button class="ghost" id="jimp">Restore from a backup</button></div><input type="file" id="jfile" accept=".json,application/json" hidden><div class="jm" id="jbm"></div>'+
  '<h3>🔄 App</h3><p>Version '+esc(window.ME_VERSION)+'. If the app looks old after an update, refresh it.</p><div class="jr"><button class="ghost" id="jref">Refresh the app</button></div>'+
  '<h3>🎙 Last voice recording</h3><p>'+(d?esc(d.at)+' · '+d.sec+' s · sound level '+d.peak+' · '+d.segments+' part(s)'+(d.model?' · '+esc(d.model):'')+(d.error?'<br>⚠ '+esc(d.error):''):'No recording yet.')+'</p></div>';
  var $=function(i){return document.getElementById(i)};
  $('jclose').onclick=close;
  $('jsave').onclick=function(){var k=$('jkey').value.trim(),m=$('jmsg');if(!k){m.className='jm bad';m.textContent='Paste your key first.';return}
    m.className='jm';m.textContent='Testing…';$('jsave').disabled=true;
    MEGemini.test(k).then(function(model){MEGemini.setKey(k);m.className='jm ok';m.textContent='✓ Key works ('+model+').';setTimeout(render,1200)}).catch(function(e){m.className='jm bad';m.textContent=e.message||'This key does not work.';$('jsave').disabled=false})};
  if($('jrm'))$('jrm').onclick=function(){MEGemini.setKey('');render()};
  $('jexp').onclick=function(){MEStore.exportAll().then(function(d){
    var name='INO-Journal-sauvegarde-'+new Date().toISOString().slice(0,10)+'.json';
    return window.claude.use('downloads').then(function(dl){return dl.save({filename:name,data:new Blob([JSON.stringify(d,null,1)],{type:'application/json'})})}).then(function(){$('jbm').className='jm ok';$('jbm').textContent='✓ Backup ready.'})
  }).catch(function(e){if(e&&e.code==='declined')return;$('jbm').className='jm bad';$('jbm').textContent='Backup failed: '+(e&&e.message||e)})};
  $('jimp').onclick=function(){$('jfile').click()};
  $('jfile').onchange=function(){var f=this.files&&this.files[0];if(!f)return;f.text().then(function(t){return MEStore.importAll(JSON.parse(t))}).then(function(n){
    window.dispatchEvent(new Event('journal-imported'));$('jbm').className='jm ok';$('jbm').textContent='✓ '+n+' day(s) added or updated. Nothing was erased.';setTimeout(render,1500)}).catch(function(e){$('jbm').className='jm bad';$('jbm').textContent=(e&&e.message)||'This file could not be read.'})};
  $('jref').onclick=function(){var b=$('jref');b.disabled=true;b.textContent='Refreshing…';
    var files=['./','index.html','shim.js','journal-settings.js','manifest.webmanifest'];
    Promise.all(files.map(function(u){return fetch(u,{cache:'reload'}).catch(function(){})})).then(function(){return caches.keys()}).then(function(ks){return Promise.all(ks.filter(function(k){return /^inojournal/.test(k)}).map(function(k){return caches.delete(k)}))})
    .then(function(){return navigator.serviceWorker.getRegistrations()}).then(function(rs){return Promise.all(rs.filter(function(r){return /\/journal\//.test(r.scope)}).map(function(r){return r.unregister()}))}).catch(function(){}).then(function(){location.reload()})};
}
function open(){render();el.hidden=false}
function close(){el.hidden=true}
el.addEventListener('click',function(e){if(e.target===el)close()});
document.getElementById('setBtn').addEventListener('click',open);
if(MEStore.count()===0){var bn=document.getElementById('banner');if(bn){bn.textContent='Your journal is empty here. To bring back your old days: ⚙ Settings → Restore from a backup, and pick the INO-Journal backup file.';bn.hidden=false;window.addEventListener('journal-imported',function(){bn.hidden=true})}}
})();
