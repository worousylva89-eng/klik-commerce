(function(){
'use strict';
const KEY='klik-language';
const RTL=new Set(['ara','heb','per','urd','pus','pnb','snd','uig','yid','div','ckb','nqo','syr','arc','azb','bal','bqi','mzn','sdh','ar','he','fa','ur']);
const DICT_CODE={fra:'fr',fre:'fr',eng:'en',spa:'es',por:'pt',ara:'ar',zho:'zh',chi:'zh'};
let catalogue=[],activeCode='fra';
const BUILTIN_TRANSLATIONS={
 en:{
  'Déconnexion':'Log out','Bonjour, ':'Hello, ','Votre activité et vos outils essentiels, au même endroit.':'Your activity and essential tools, all in one place.',
  'Voir ma boutique ↗':'View my shop ↗','Accueil':'Home','Acheteurs':'Buyers','Boutiques':'Shops','Produits':'Products','Produit':'Product','Commandes':'Orders','Messages':'Messages','Discussions':'Chats','Archives':'Archives','Notifications':'Notifications','Statuts':'Status','Groupes':'Groups','Contacts':'Contacts','Vous':'You',
  'Votre boutique KLIK':'Your KLIK shop','Présentez vos articles, fixez vos prix et recevez des commandes directement.':'Showcase your items, set your prices and receive orders directly.',
  'Créer / personnaliser ma boutique':'Create / customize my shop','Nom, description, devise et partage':'Name, description, currency and sharing',
  'Gérer mes produits et mes prix':'Manage my products and prices','Ajouter, modifier ou supprimer':'Add, edit or delete',
  'Voir ma boutique en ligne':'View my online shop','Découvrir la vitrine comme un acheteur':'Preview your shop as a buyer',
  'Découvrir les acheteurs':'Discover buyers','Profils volontaires, ville et demandes de contact':'Opt-in profiles, city and contact requests',
  'Ajouter ma photo':'Add my photo','Annuler':'Cancel','Enregistrer':'Save','Rechercher une discussion':'Search a chat','Toutes':'All',
  'Choisissez la langue de l’interface KLIK.':'Choose the KLIK interface language.',
  'Rechercher une langue…':'Search for a language…','Langue de KLIK':'KLIK language','Fermer':'Close'
 },
 es:{
  'Déconnexion':'Cerrar sesión','Bonjour, ':'¡Hola, ','Votre activité et vos outils essentiels, au même endroit.':'Tu actividad y tus herramientas esenciales, en un solo lugar.',
  'Voir ma boutique ↗':'Ver mi tienda ↗','Accueil':'Inicio','Acheteurs':'Compradores','Boutiques':'Tiendas','Produits':'Productos','Produit':'Producto','Commandes':'Pedidos','Messages':'Mensajes','Discussions':'Chats','Archives':'Archivos','Notifications':'Notificaciones','Statuts':'Estados','Groupes':'Grupos','Contacts':'Contactos','Vous':'Tú',
  'Votre boutique KLIK':'Tu tienda KLIK','Présentez vos articles, fixez vos prix et recevez des commandes directement.':'Presenta tus artículos, fija tus precios y recibe pedidos directamente.',
  'Créer / personnaliser ma boutique':'Crear / personalizar mi tienda','Nom, description, devise et partage':'Nombre, descripción, moneda y compartir',
  'Gérer mes produits et mes prix':'Gestionar mis productos y precios','Ajouter, modifier ou supprimer':'Añadir, editar o eliminar',
  'Voir ma boutique en ligne':'Ver mi tienda en línea','Découvrir la vitrine comme un acheteur':'Ver la tienda como comprador',
  'Découvrir les acheteurs':'Descubrir compradores','Profils volontaires, ville et demandes de contact':'Perfiles voluntarios, ciudad y solicitudes de contacto',
  'Ajouter ma photo':'Añadir mi foto','Annuler':'Cancelar','Enregistrer':'Guardar','Rechercher une discussion':'Buscar un chat','Toutes':'Todas'
 },
 pt:{
  'Déconnexion':'Sair','Bonjour, ':'Olá, ','Votre activité et vos outils essentiels, au même endroit.':'A sua atividade e ferramentas essenciais, num só lugar.',
  'Voir ma boutique ↗':'Ver a minha loja ↗','Accueil':'Início','Acheteurs':'Compradores','Boutiques':'Lojas','Produits':'Produtos','Produit':'Produto','Commandes':'Pedidos','Messages':'Mensagens','Discussions':'Conversas','Archives':'Arquivos','Notifications':'Notificações','Statuts':'Estados','Groupes':'Grupos','Contacts':'Contatos','Vous':'Você',
  'Votre boutique KLIK':'A sua loja KLIK','Présentez vos articles, fixez vos prix et recevez des commandes directement.':'Apresente os seus artigos, defina os preços e receba pedidos diretamente.',
  'Créer / personnaliser ma boutique':'Criar / personalizar a minha loja','Nom, description, devise et partage':'Nome, descrição, moeda e partilha',
  'Gérer mes produits et mes prix':'Gerir os meus produtos e preços','Ajouter, modifier ou supprimer':'Adicionar, editar ou eliminar',
  'Voir ma boutique en ligne':'Ver a minha loja online','Découvrir la vitrine comme un acheteur':'Ver a loja como comprador',
  'Découvrir les acheteurs':'Descobrir compradores','Annuler':'Cancelar','Enregistrer':'Guardar','Rechercher une discussion':'Pesquisar conversa'
 }
};
const originalText=new WeakMap(),translatedText=new WeakMap(),originalAttrs=new WeakMap(),translatedAttrs=new WeakMap();
function translatePhrase(value,dict){
 let out=value;
 const keys=Object.keys(dict).sort((a,b)=>b.length-a.length);
 for(const key of keys){if(key&&out.includes(key))out=out.split(key).join(dict[key])}
 return out;
}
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
#klikLanguageResults button:focus-visible{outline:2px solid #315cf5;outline-offset:-2px}
#klikLanguageResults small{color:#718096;margin-left:8px;white-space:nowrap}
#klikLanguageClose{border:0;background:#eef2f8;border-radius:9px;padding:7px 11px;font-size:18px;cursor:pointer}
#klikLanguageStatus{padding:10px 18px 15px;color:#6b778c;font-size:12px;border-top:1px solid #e8edf4}
@media(max-width:560px){#klikLanguageLauncher{right:12px;bottom:76px}#klikLanguagePanel{max-height:86vh}}
`;
document.head.appendChild(style);
const launcher=document.createElement('button');launcher.id='klikLanguageLauncher';launcher.type='button';launcher.textContent='🌐 Langue';
const overlay=document.createElement('div');overlay.id='klikLanguageOverlay';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','Choisir la langue');
overlay.innerHTML='<section id="klikLanguagePanel"><header style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div><h2>Langue de KLIK</h2><p>Recherchez par nom, code ou nom local.</p></div><button id="klikLanguageClose" type="button" aria-label="Fermer">✕</button></header><input id="klikLanguageSearch" type="search" placeholder="Rechercher une langue…" autocomplete="off"><div id="klikLanguageResults"></div><div id="klikLanguageStatus">Chargement du catalogue…</div></section>';
document.body.append(launcher,overlay);
const results=overlay.querySelector('#klikLanguageResults'),search=overlay.querySelector('#klikLanguageSearch'),status=overlay.querySelector('#klikLanguageStatus');
function saved(){return localStorage.getItem(KEY)||'fra'}
function open(){overlay.style.display='flex';search.value='';draw('');setTimeout(()=>search.focus(),30)}
function close(){overlay.style.display='none'}
function applyTranslation(){
 const dictCode=DICT_CODE[activeCode]||activeCode;
 const dictionaries=typeof KLIK_TRANSLATIONS!=='undefined'?KLIK_TRANSLATIONS:{};
 const dict=Object.assign({},BUILTIN_TRANSLATIONS[dictCode]||{},dictionaries[dictCode]||{});
 const root=document.body;
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;
 while((node=walker.nextNode())){
  if(!node.nodeValue.trim()||node.parentElement?.closest('input,textarea,[contenteditable="true"],.message,.chat-message,.bubble,.product-description,.user-content,[data-user-content="true"]'))continue;
  const current=node.nodeValue;
  const original=originalText.has(node)&&current===translatedText.get(node)?originalText.get(node):current;
  originalText.set(node,original);
  const translated=translatePhrase(original,dict);
  translatedText.set(node,translated);
  if(current!==translated)node.nodeValue=translated;
 }
 root.querySelectorAll('[placeholder],[title],[aria-label]').forEach(el=>{
  if(el.closest('input,textarea,[contenteditable="true"],.message,.chat-message,.user-content,[data-user-content="true"]')&&el.tagName!=='INPUT'&&el.tagName!=='TEXTAREA')return;
  ['placeholder','title','aria-label'].forEach(attr=>{
   if(!el.hasAttribute(attr))return;
   let map=originalAttrs.get(el);if(!map){map={};originalAttrs.set(el,map)}
   let translatedMap=translatedAttrs.get(el);if(!translatedMap){translatedMap={};translatedAttrs.set(el,translatedMap)}
   const current=el.getAttribute(attr);
   const original=map[attr]!==undefined&&current===translatedMap[attr]?map[attr]:current;
   map[attr]=original;
   const translated=translatePhrase(original,dict);
   translatedMap[attr]=translated;
   if(current!==translated)el.setAttribute(attr,translated);
  });
 });
}
function draw(query){
 const q=query.trim().toLocaleLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g,'');
 const aliases={
  'anglais':'eng','english':'eng','inglish':'eng','englais':'eng','eng':'eng',
  'francais':'fra','french':'fra','espanol':'spa','español':'spa','spanish':'spa',
  'portugais':'por','portuguese':'por','arabe':'ara','arabic':'ara',
  'chinois':'zho','chinese':'zho'
 };
 const alias=aliases[q];
 const found=catalogue.filter(x=>{
  const fields=[x[0],x[1],x[2]||''].map(v=>String(v).toLocaleLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g,''));
  return !q||x[0]===alias||fields.some(v=>v.includes(q));
 }).slice(0,250);
 results.innerHTML='';
 if(!found.length){results.innerHTML='<p style="padding:18px;color:#718096">Aucune langue trouvée.</p>';return}
 const frag=document.createDocumentFragment();
 for(const item of found){
  const b=document.createElement('button');b.type='button';
  const left=document.createElement('span');left.textContent=item[1]+(item[2]&&item[2].toLowerCase()!==item[1].toLowerCase()?' · '+item[2]:'');
  const right=document.createElement('small');right.textContent=item[0].toUpperCase()+(item[0]===activeCode?' ✓':'');
  b.append(left,right);b.addEventListener('click',()=>choose(item));frag.appendChild(b);
 }
 results.appendChild(frag);status.textContent=found.length+' résultat(s) affiché(s) · '+catalogue.length.toLocaleString('fr-FR')+' langues au catalogue. Toutes les langues sont sélectionnables.';
}
function choose(item){
 activeCode=item[0];localStorage.setItem(KEY,activeCode);
 document.documentElement.lang=activeCode;document.documentElement.dir=RTL.has(activeCode)?'rtl':'ltr';
 launcher.textContent='🌐 '+item[1];applyTranslation();close();
 const dictionaries=typeof KLIK_TRANSLATIONS!=='undefined'?KLIK_TRANSLATIONS:{};
 const chosenCode=DICT_CODE[activeCode]||activeCode;
 const supported=!!(BUILTIN_TRANSLATIONS[chosenCode]||dictionaries[chosenCode]);
 let note=document.getElementById('klikLanguageNotice');
 if(!note){note=document.createElement('div');note.id='klikLanguageNotice';note.style.cssText='position:fixed;z-index:1202;left:12px;right:12px;bottom:18px;max-width:520px;margin:auto;background:#172b43;color:#fff;padding:12px 15px;border-radius:12px;font:13px system-ui;box-shadow:0 6px 24px #0003';document.body.appendChild(note)}
 note.textContent=supported?'Langue sélectionnée : '+item[1]+'. Les textes disponibles sont traduits; la couverture des autres écrans continue.':'Langue sélectionnée : '+item[1]+'. Elle est activée dans vos préférences; sa traduction complète des écrans KLIK est encore en cours.';
 setTimeout(()=>note.remove(),6500);
 document.dispatchEvent(new CustomEvent('klik:languagechange',{detail:{code:activeCode,name:item[1]}}));
}
launcher.addEventListener('click',open);overlay.querySelector('#klikLanguageClose').addEventListener('click',close);
overlay.addEventListener('click',e=>{if(e.target===overlay)close()});search.addEventListener('input',()=>draw(search.value));
document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
let translationQueued=false;
const observer=new MutationObserver(()=>{if(activeCode==='fra'||translationQueued)return;translationQueued=true;queueMicrotask(()=>{translationQueued=false;applyTranslation()})});
observer.observe(document.body,{childList:true,subtree:true,characterData:true});
fetch('/languages.json',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('catalogue indisponible');return r.json()}).then(data=>{
 catalogue=Array.isArray(data.languages)?data.languages:[];
 const code=saved(),selected=catalogue.find(x=>x[0]===code);activeCode=selected?code:'fra';
 if(selected){launcher.textContent='🌐 '+selected[1];document.documentElement.lang=selected[0];document.documentElement.dir=RTL.has(selected[0])?'rtl':'ltr';applyTranslation()}
 status.textContent=catalogue.length.toLocaleString('fr-FR')+' langues répertoriées · recherche instantanée disponible.';
}).catch(()=>{status.textContent='Impossible de charger les langues. Vérifiez votre connexion.'});
})();