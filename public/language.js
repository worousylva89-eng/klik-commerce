(function(){
  'use strict';
  const KEY='klik-language';
  const RTL=new Set(['ara','heb','per','urd','pus','pnb','snd','uig','yid','div','ckb','nqo','syr','arc','azb','bal','bqi','mzn','sdh']);
  let catalogue=[];
  const style=document.createElement('style');
  style.textContent=`
  #klikLanguageLauncher{position:fixed;z-index:1200;right:14px;bottom:82px;border:0;border-radius:999px;background:#172b43;color:#fff;padding:12px 16px;font:700 14px system-ui;box-shadow:0 6px 24px #0003;cursor:pointer}
  #klikLanguageOverlay{position:fixed;z-index:1201;inset:0;background:#10182899;display:none;align-items:center;justify-content:center;padding:16px}
  #klikLanguagePanel{width:min(100%,520px);max-height:min(82vh,720px);overflow:hidden;background:#fff;color:#17253a;border-radius:20px;box-shadow:0 20px 70px #0004;display:flex;flex-direction:column;font-family:system-ui}
  #klikLanguagePanel header{padding:18px 20px 12px;border-bottom:1px solid #e8edf4}
  #klikLanguagePanel h2{font-size:20px;margin:0 0 5px}
  #klikLanguagePanel p{font-size:13px;color:#68778d;margin:0}
  #klikLanguageSearch{margin:14px 18px 8px;padding:13px;border:1px solid #d9e1ed;border-radius:12px;font:15px system-ui;outline-color:#315cf5}
  #klikLanguageResults{overflow:auto;padding:0 12px 12px}
  #klikLanguageResults button{width:100%;display:flex;justify-content:space-between;align-items:center;text-align:left;border:0;border-bottom:1px solid #eef1f5;background:#fff;padding:11px 8px;color:#17253a;cursor:pointer;font:14px system-ui}
  #klikLanguageResults button:active,#klikLanguageResults button:hover{background:#f2f5ff}
  #klikLanguageResults small{color:#718096}
  #klikLanguageClose{position:absolute;right:calc(50% - min(260px, 50vw - 16px) + 10px);margin-top:0;border:0;background:#eef2f8;border-radius:50%;width:34px;height:34px;font-size:20px;cursor:pointer}
  #klikLanguageStatus{padding:10px 18px 15px;color:#6b778c;font-size:12px;border-top:1px solid #e8edf4}
  @media(max-width:560px){#klikLanguageLauncher{right:12px;bottom:76px}#klikLanguagePanel{max-height:86vh}}
  `;
  document.head.appendChild(style);
  const launcher=document.createElement('button');
  launcher.id='klikLanguageLauncher';launcher.type='button';launcher.textContent='🌐 Langue';
  const overlay=document.createElement('div');overlay.id='klikLanguageOverlay';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','Choisir la langue');
  overlay.innerHTML='<section id="klikLanguagePanel"><header><h2>Langue de KLIK</h2><p>Recherchez une langue par son nom, son code ou son nom local.</p></header><input id="klikLanguageSearch" type="search" placeholder="Rechercher une langue…" autocomplete="off"><div id="klikLanguageResults"></div><div id="klikLanguageStatus">Catalogue ISO 639-3 : chargement…</div></section>';
  document.body.append(launcher,overlay);
  const results=overlay.querySelector('#klikLanguageResults'),search=overlay.querySelector('#klikLanguageSearch'),status=overlay.querySelector('#klikLanguageStatus');
  function current(){return localStorage.getItem(KEY)||'fra'}
  function open(){overlay.style.display='flex';search.value='';draw('');search.focus()}
  function close(){overlay.style.display='none'}
  function draw(query){
    const q=query.trim().toLocaleLowerCase();
    const found=catalogue.filter(x=>!q||x[0].includes(q)||x[1].toLocaleLowerCase().includes(q)||(x[2]||'').toLocaleLowerCase().includes(q)).slice(0,180);
    results.innerHTML='';
    if(!found.length){results.innerHTML='<p style="padding:18px;color:#718096">Aucune langue trouvée.</p>';return}
    const frag=document.createDocumentFragment();
    for(const item of found){
      const b=document.createElement('button');b.type='button';
      const left=document.createElement('span');left.textContent=item[1]+(item[2]&&item[2].toLowerCase()!==item[1].toLowerCase()?' · '+item[2]:'');
      const right=document.createElement('small');right.textContent=item[0].toUpperCase()+(item[0]===current()?' ✓':'');
      b.append(left,right);b.addEventListener('click',()=>choose(item));frag.appendChild(b);
    }
    results.appendChild(frag);
    status.textContent='Affichage de '+found.length+' résultat(s) · '+catalogue.length+' langues au catalogue';
  }
  function choose(item){
    localStorage.setItem(KEY,item[0]);
    document.documentElement.lang=item[0];
    document.documentElement.dir=RTL.has(item[0])?'rtl':'ltr';
    launcher.textContent='🌐 '+item[1];
    close();
    let note=document.getElementById('klikLanguageNotice');
    if(!note){note=document.createElement('div');note.id='klikLanguageNotice';note.style.cssText='position:fixed;z-index:1202;left:12px;right:12px;bottom:18px;max-width:520px;margin:auto;background:#172b43;color:#fff;padding:12px 15px;border-radius:12px;font:13px system-ui;box-shadow:0 6px 24px #0003';document.body.appendChild(note)}
    note.textContent='Langue enregistrée : '+item[1]+'. La traduction complète de tous les écrans sera activée progressivement.';
    setTimeout(()=>note.remove(),5500);
    document.dispatchEvent(new CustomEvent('klik:languagechange',{detail:{code:item[0],name:item[1]}}));
  }
  launcher.addEventListener('click',open);
  overlay.addEventListener('click',e=>{if(e.target===overlay)close()});
  search.addEventListener('input',()=>draw(search.value));
  document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
  const saved=current();
  fetch('/languages.json',{cache:'force-cache'}).then(r=>{if(!r.ok)throw new Error('catalogue indisponible');return r.json()}).then(data=>{
    catalogue=Array.isArray(data.languages)?data.languages:[];
    const selected=catalogue.find(x=>x[0]===saved);
    if(selected){launcher.textContent='🌐 '+selected[1];document.documentElement.lang=selected[0];document.documentElement.dir=RTL.has(selected[0])?'rtl':'ltr'}
    status.textContent=catalogue.length+' langues répertoriées · norme ISO 639-3';
  }).catch(()=>{status.textContent='Impossible de charger le catalogue. Vérifiez votre connexion.'});
})();