(function(){
'use strict';
const KEY='klik-language';
const RTL=new Set(['ara','heb','fas','per','urd','pus','pnb','snd','uig','yid','div','ckb','nqo','syr','arc','azb','bal','bqi','mzn','sdh','ar','he','fa','ur']);
const DICT_CODE={fra:'fr',fre:'fr',eng:'en',spa:'es',por:'pt',ara:'ar',zho:'zh',chi:'zh'};
const GOOGLE_CODE={eng:'en',fra:'fr',fre:'fr',spa:'es',por:'pt',ara:'ar',zho:'zh-CN',chi:'zh-CN',deu:'de',ger:'de',ita:'it',nld:'nl',dut:'nl',rus:'ru',hin:'hi',jpn:'ja',kor:'ko',tur:'tr',swa:'sw',yor:'yo',hau:'ha',afr:'af',amh:'am',ben:'bn',fas:'fa',per:'fa',urd:'ur',vie:'vi',tha:'th',ind:'id',msa:'ms',may:'ms',pol:'pl',ukr:'uk',ron:'ro',rum:'ro',ell:'el',gre:'el',swe:'sv',nor:'no',dan:'da',fin:'fi',ces:'cs',cze:'cs',hun:'hu',heb:'he'};
const GOOGLE_TO_ISO={en:'eng',fr:'fra',es:'spa',pt:'por',ar:'ara','zh-CN':'zho',de:'deu',it:'ita',nl:'nld',ru:'rus',hi:'hin',ja:'jpn',ko:'kor',tr:'tur',sw:'swa',yo:'yor',ha:'hau',af:'afr',am:'amh',bn:'ben',fa:'fas',ur:'urd',vi:'vie',th:'tha',id:'ind',ms:'msa',pl:'pol',uk:'ukr',ro:'ron',el:'ell',sv:'swe',no:'nor',da:'dan',fi:'fin',cs:'ces',hu:'hun',he:'heb'};
const COUNTRY_TARGET={BJ:'fr',TG:'fr',CI:'fr',SN:'fr',BF:'fr',NE:'fr',ML:'fr',GN:'fr',CD:'fr',CG:'fr',GA:'fr',CM:'fr',FR:'fr',BE:'fr',CH:'fr',CA:'fr',ES:'es',MX:'es',AR:'es',CO:'es',PE:'es',CL:'es',PT:'pt',BR:'pt',AO:'pt',MZ:'pt',GB:'en',US:'en',NG:'en',GH:'en',KE:'en',ZA:'en',DE:'de',AT:'de',IT:'it',NL:'nl',RU:'ru',IN:'hi',CN:'zh-CN',TW:'zh-CN',JP:'ja',KR:'ko',TR:'tr',TH:'th',VN:'vi',ID:'id',MY:'ms',PL:'pl',UA:'uk',RO:'ro',GR:'el',SE:'sv',NO:'no',DK:'da',FI:'fi',IL:'he',PH:'en',NZ:'en',AU:'en',IE:'en',SG:'en',AE:'ar',SA:'ar',EG:'ar',MA:'ar',PK:'ur',BD:'bn'};
const ZONE_COUNTRY={'Africa/Porto-Novo':'BJ','Africa/Lome':'TG','Africa/Abidjan':'CI','Africa/Dakar':'SN','Africa/Ouagadougou':'BF','Africa/Niamey':'NE','Africa/Bamako':'ML','Africa/Conakry':'GN','Africa/Kinshasa':'CD','Africa/Brazzaville':'CG','Africa/Libreville':'GA','Africa/Douala':'CM','Europe/Paris':'FR','Europe/Madrid':'ES','Europe/Lisbon':'PT','Europe/London':'GB','Europe/Berlin':'DE','Europe/Rome':'IT','Europe/Amsterdam':'NL','America/New_York':'US','America/Toronto':'CA','America/Mexico_City':'MX','America/Sao_Paulo':'BR','Africa/Lagos':'NG','Africa/Accra':'GH','Africa/Nairobi':'KE','Africa/Johannesburg':'ZA','Asia/Kolkata':'IN','Asia/Shanghai':'CN','Asia/Taipei':'TW','Asia/Tokyo':'JP','Asia/Seoul':'KR','Europe/Moscow':'RU','Europe/Istanbul':'TR','Asia/Manila':'PH','Pacific/Auckland':'NZ','Australia/Sydney':'AU','Europe/Dublin':'IE','Asia/Singapore':'SG','Asia/Dubai':'AE','Asia/Riyadh':'SA','Africa/Cairo':'EG','Africa/Casablanca':'MA','Asia/Karachi':'PK','Asia/Dhaka':'BD'};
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

const COMMON_TRANSLATIONS={
 en:{
 'Rechercher':'Search','Recherche':'Search','Ajouter':'Add','Modifier':'Edit','Supprimer':'Delete','Valider':'Confirm','Confirmer':'Confirm','Continuer':'Continue','Retour':'Back','Suivant':'Next','Précédent':'Previous','Envoyer':'Send','Partager':'Share','Fermer':'Close','Ouvrir':'Open','Créer':'Create','Créer un compte':'Create an account','Se connecter':'Sign in','Inscription':'Sign up','Connexion':'Login','Mot de passe':'Password','Email':'Email','Téléphone':'Phone','Nom':'Name','Prénom':'First name','Description':'Description','Prix':'Price','Devise':'Currency','Quantité':'Quantity','Disponibilité':'Availability','Enregistrer les modifications':'Save changes','Aucune donnée':'No data','Aucun résultat':'No results','Chargement…':'Loading…','Chargement...':'Loading...','Une erreur est survenue.':'An error occurred.','Réessayer':'Try again','Oui':'Yes','Non':'No','Annuler':'Cancel','Enregistrer':'Save','Toutes':'All','Tous':'All','Accueil':'Home','Boutique':'Shop','Boutiques':'Shops','Acheteur':'Buyer','Acheteurs':'Buyers','Vendeur':'Seller','Vendeurs':'Sellers','Produits':'Products','Produit':'Product','Commandes':'Orders','Commande':'Order','Messages':'Messages','Discussions':'Chats','Notifications':'Notifications','Paramètres':'Settings','Profil':'Profile','Vous':'You','Déconnexion':'Log out','Déconnecter':'Log out','Langue':'Language','Rechercher une langue…':'Search for a language…','Langue de KLIK':'KLIK language','Choisissez la langue de l’interface KLIK.':'Choose the KLIK interface language.','Rechercher une discussion':'Search a conversation','Voir ma boutique ↗':'View my shop ↗','Ajouter ma photo':'Add my photo','Créer / personnaliser ma boutique':'Create / customize my shop','Gérer mes produits et mes prix':'Manage my products and prices','Voir ma boutique en ligne':'View my online shop','Découvrir les acheteurs':'Discover buyers','Message enregistré.':'Message saved.','Message épinglé.':'Message pinned.','Discussion privée':'Private chat','Répondre':'Reply','Réagir':'React','Appel vidéo':'Video call','Appel terminé.':'Call ended.','Appel manqué.':'Missed call.','Appel refusé.':'Call declined.','Prénom':'First name','Numéro de téléphone':'Phone number','Paramètres':'Settings','Enregistrés':'Saved','Archives':'Archives','Statuts':'Status','Groupes':'Groups','Chaînes':'Channels','Communautés':'Communities','Contacts':'Contacts','À traiter':'To process','Confirmée':'Confirmed','Terminée':'Completed','Annulée':'Cancelled','Aperçu':'Preview','Déconnexion…':'Logging out…'
 },
 es:{
 'Rechercher':'Buscar','Recherche':'Búsqueda','Ajouter':'Añadir','Modifier':'Editar','Supprimer':'Eliminar','Valider':'Validar','Confirmer':'Confirmar','Continuer':'Continuar','Retour':'Volver','Suivant':'Siguiente','Précédent':'Anterior','Envoyer':'Enviar','Partager':'Compartir','Fermer':'Cerrar','Ouvrir':'Abrir','Créer':'Crear','Créer un compte':'Crear una cuenta','Se connecter':'Iniciar sesión','Inscription':'Registro','Connexion':'Acceso','Mot de passe':'Contraseña','Email':'Correo electrónico','Téléphone':'Teléfono','Nom':'Nombre','Prénom':'Nombre','Description':'Descripción','Prix':'Precio','Devise':'Moneda','Quantité':'Cantidad','Disponibilité':'Disponibilidad','Enregistrer les modifications':'Guardar cambios','Aucune donnée':'Sin datos','Aucun résultat':'Sin resultados','Chargement…':'Cargando…','Chargement...':'Cargando...','Une erreur est survenue.':'Se ha producido un error.','Réessayer':'Intentar de nuevo','Oui':'Sí','Non':'No','Annuler':'Cancelar','Enregistrer':'Guardar','Toutes':'Todas','Tous':'Todos','Accueil':'Inicio','Boutique':'Tienda','Boutiques':'Tiendas','Acheteur':'Comprador','Acheteurs':'Compradores','Vendeur':'Vendedor','Vendeurs':'Vendedores','Produits':'Productos','Produit':'Producto','Commandes':'Pedidos','Commande':'Pedido','Messages':'Mensajes','Discussions':'Chats','Notifications':'Notificaciones','Paramètres':'Configuración','Profil':'Perfil','Vous':'Tú','Déconnexion':'Cerrar sesión','Langue':'Idioma','Rechercher une langue…':'Buscar un idioma…','Langue de KLIK':'Idioma de KLIK','Choisissez la langue de l’interface KLIK.':'Elige el idioma de la interfaz de KLIK.','Rechercher une discussion':'Buscar una conversación','Voir ma boutique ↗':'Ver mi tienda ↗','Ajouter ma photo':'Añadir mi foto','Créer / personnaliser ma boutique':'Crear / personalizar mi tienda','Gérer mes produits et mes prix':'Gestionar mis productos y precios','Voir ma boutique en ligne':'Ver mi tienda en línea','Découvrir les acheteurs':'Descubrir compradores','Message enregistré.':'Mensaje guardado.','Message épinglé.':'Mensaje fijado.','Discussion privée':'Chat privado','Répondre':'Responder','Réagir':'Reaccionar','Appel vidéo':'Videollamada','Appel terminé.':'Llamada finalizada.','Appel manqué.':'Llamada perdida.','Appel refusé.':'Llamada rechazada.','Numéro de téléphone':'Número de teléfono','Paramètres':'Configuración','Enregistrés':'Guardados','Archives':'Archivos','Statuts':'Estados','Groupes':'Grupos','Chaînes':'Canales','Communautés':'Comunidades','Contacts':'Contactos','À traiter':'Pendiente','Confirmée':'Confirmada','Terminée':'Completada','Annulée':'Cancelada','Aperçu':'Vista previa','Déconnexion…':'Cerrando sesión…'
 },
 pt:{
 'Rechercher':'Pesquisar','Recherche':'Pesquisa','Ajouter':'Adicionar','Modifier':'Editar','Supprimer':'Excluir','Valider':'Validar','Confirmer':'Confirmar','Continuer':'Continuar','Retour':'Voltar','Suivant':'Seguinte','Précédent':'Anterior','Envoyer':'Enviar','Partager':'Partilhar','Fermer':'Fechar','Ouvrir':'Abrir','Créer':'Criar','Créer un compte':'Criar uma conta','Se connecter':'Entrar','Inscription':'Registo','Connexion':'Iniciar sessão','Mot de passe':'Palavra-passe','Email':'Email','Téléphone':'Telefone','Nom':'Nome','Prénom':'Primeiro nome','Description':'Descrição','Prix':'Preço','Devise':'Moeda','Quantité':'Quantidade','Disponibilité':'Disponibilidade','Enregistrer les modifications':'Guardar alterações','Aucune donnée':'Sem dados','Aucun résultat':'Nenhum resultado','Chargement…':'A carregar…','Chargement...':'A carregar...','Une erreur est survenue.':'Ocorreu um erro.','Réessayer':'Tentar novamente','Oui':'Sim','Non':'Não','Annuler':'Cancelar','Enregistrer':'Guardar','Toutes':'Todas','Tous':'Todos','Accueil':'Início','Boutique':'Loja','Boutiques':'Lojas','Acheteur':'Comprador','Acheteurs':'Compradores','Vendeur':'Vendedor','Vendeurs':'Vendedores','Produits':'Produtos','Produit':'Produto','Commandes':'Encomendas','Commande':'Encomenda','Messages':'Mensagens','Discussions':'Conversas','Notifications':'Notificações','Paramètres':'Definições','Profil':'Perfil','Vous':'Você','Déconnexion':'Sair','Langue':'Idioma','Rechercher une langue…':'Pesquisar um idioma…','Langue de KLIK':'Idioma do KLIK','Choisissez la langue de l’interface KLIK.':'Escolha o idioma da interface KLIK.','Rechercher une discussion':'Pesquisar conversa','Voir ma boutique ↗':'Ver a minha loja ↗','Ajouter ma photo':'Adicionar a minha foto','Créer / personnaliser ma boutique':'Criar / personalizar a minha loja','Gérer mes produits et mes prix':'Gerir os meus produtos e preços','Voir ma boutique en ligne':'Ver a minha loja online','Découvrir les acheteurs':'Descobrir compradores','Message enregistré.':'Mensagem guardada.','Message épinglé.':'Mensagem fixada.','Discussion privée':'Conversa privada','Répondre':'Responder','Réagir':'Reagir','Appel vidéo':'Videochamada','Appel terminé.':'Chamada terminada.','Appel manqué.':'Chamada perdida.','Appel refusé.':'Chamada recusada.','Numéro de téléphone':'Número de telefone','Enregistrés':'Guardados','Archives':'Arquivos','Statuts':'Estados','Groupes':'Grupos','Chaînes':'Canais','Communautés':'Comunidades','Contacts':'Contactos','À traiter':'Por tratar','Confirmée':'Confirmada','Terminée':'Concluída','Annulée':'Cancelada','Aperçu':'Pré-visualização','Déconnexion…':'A terminar sessão…'
 },
 ar:{
 'Accueil':'الرئيسية','Boutiques':'المتاجر','Produits':'المنتجات','Commandes':'الطلبات','Messages':'الرسائل','Discussions':'المحادثات','Notifications':'الإشعارات','Paramètres':'الإعدادات','Profil':'الملف الشخصي','Vous':'أنت','Déconnexion':'تسجيل الخروج','Annuler':'إلغاء','Enregistrer':'حفظ','Rechercher':'بحث','Ajouter':'إضافة','Modifier':'تعديل','Supprimer':'حذف','Envoyer':'إرسال','Fermer':'إغلاق','Retour':'رجوع','Créer':'إنشاء','Prix':'السعر','Devise':'العملة','Quantité':'الكمية','Description':'الوصف','Téléphone':'الهاتف','Mot de passe':'كلمة المرور','Se connecter':'تسجيل الدخول','Créer un compte':'إنشاء حساب','Acheteurs':'المشترون','Vendeurs':'البائعون','Boutique':'المتجر','Produit':'المنتج','Message enregistré.':'تم حفظ الرسالة.','Discussion privée':'محادثة خاصة','Répondre':'رد','Appel vidéo':'مكالمة فيديو','Langue':'اللغة','Enregistrés':'المحفوظات','Archives':'الأرشيف','Groupes':'المجموعات','Communautés':'المجتمعات','Contacts':'جهات الاتصال'
 },
 zh:{
 'Accueil':'首页','Boutiques':'商店','Produits':'商品','Commandes':'订单','Messages':'消息','Discussions':'聊天','Notifications':'通知','Paramètres':'设置','Profil':'个人资料','Vous':'你','Déconnexion':'退出登录','Annuler':'取消','Enregistrer':'保存','Rechercher':'搜索','Ajouter':'添加','Modifier':'编辑','Supprimer':'删除','Envoyer':'发送','Fermer':'关闭','Retour':'返回','Créer':'创建','Prix':'价格','Devise':'货币','Quantité':'数量','Description':'描述','Téléphone':'电话','Mot de passe':'密码','Se connecter':'登录','Créer un compte':'创建账户','Acheteurs':'买家','Vendeurs':'卖家','Boutique':'商店','Produit':'商品','Discussion privée':'私人聊天','Répondre':'回复','Langue':'语言','Enregistrés':'已保存','Archives':'归档','Groupes':'群组','Communautés':'社区','Contacts':'联系人'
 }
};

const originalText=new WeakMap(),translatedText=new WeakMap(),originalAttrs=new WeakMap(),translatedAttrs=new WeakMap();
const externalCache=new Map();let translating=false,translationRun=0;
const CACHE_KEY='klik-ui-translation-cache-v1';
try{const savedCache=JSON.parse(localStorage.getItem(CACHE_KEY)||'{}');Object.keys(savedCache).slice(-500).forEach(k=>externalCache.set(k,savedCache[k]))}catch{}
const PRIVATE_SELECTOR='input,textarea,select,[contenteditable="true"],[data-user-content="true"],[data-private="true"],.message,.chat-message,.bubble,.product-description,.user-content,.profile-name,.shop-name,.product-title,.customer-name,.buyer-name,.seller-name,.conversation,.chat-thread,.message-list,.messages-list,.product h3,.product p,.product-card h3,.product-card p,.shophero h1,.shophero p,.shopitem h3,.shopitem p,.order h3,.order p,.contact-info b,.contact-info small,.notification-copy b,.notification-copy small,.buyer-shop-card h3,.buyer-shop-card p,.seller-buyer-card h3,.seller-buyer-card p,.price,.chat-messages,.profile-page,.profile-details,.shop-card,.store-card,.listing-card,.profile-card,.user-card,.order-card,.notification-item,.notification-body,.status-card,.feed-item,.post-card,.review-card,.comment,.description,[data-message],[data-product-description],[data-profile-field],script,style,noscript,svg,#klikLanguageOverlay,#klikLanguageLauncher,#klikLanguageNotice';
function translatePhrase(value,dict){let out=value;const keys=Object.keys(dict).sort((a,b)=>b.length-a.length);for(const key of keys){if(key&&out.includes(key))out=out.split(key).join(dict[key])}return out}
function googleTarget(){return GOOGLE_CODE[activeCode]||null}
function persistTranslationCache(){try{const o={};for(const [k,v] of [...externalCache.entries()].slice(-500))o[k]=v;localStorage.setItem(CACHE_KEY,JSON.stringify(o))}catch{}}
async function translateBatch(target,items,run){
 const unique=[...new Set(items.map(x=>x.value).filter(x=>x&&x.length<=1000))];if(!unique.length)return;
 const missing=unique.filter(v=>!externalCache.has(target+'|'+v));
 for(let i=0;i<missing.length;i+=40){
  const batch=missing.slice(i,i+40);if(batch.reduce((n,x)=>n+x.length,0)>12000)continue;
  try{const r=await fetch('/api/translate/ui',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({target,texts:batch})});if(!r.ok)throw Error(r.status===503?'API_KEY_MISSING':'TRANSLATION_UNAVAILABLE');const data=await r.json();if(!Array.isArray(data.translations)||data.translations.length!==batch.length)throw Error('BAD_TRANSLATION_RESPONSE');batch.forEach((v,j)=>externalCache.set(target+'|'+v,data.translations[j]));persistTranslationCache()}catch(e){if(e.message==='API_KEY_MISSING')showTranslationSetupNotice();else console.warn('KLIK UI translation unavailable',e.message);return}
 }
 if(target!==googleTarget())return;
 items.forEach(item=>{const translated=externalCache.get(target+'|'+item.value);if(!translated)return;try{if(item.kind==='text'){if(item.node.isConnected&&item.node.nodeValue===item.expected){translating=true;item.node.nodeValue=translated;translatedText.set(item.node,translated);queueMicrotask(()=>{translating=false})}}else if(item.node.isConnected&&item.node.getAttribute(item.attr)===item.expected){translating=true;item.node.setAttribute(item.attr,translated);translatedAttrs.get(item.node)[item.attr]=translated;queueMicrotask(()=>{translating=false})}}catch{}});
}
let setupNoticeShown=false;
function showTranslationSetupNotice(){if(setupNoticeShown)return;setupNoticeShown=true;let n=document.getElementById('klikLanguageNotice');if(!n){n=document.createElement('div');n.id='klikLanguageNotice';n.style.cssText='position:fixed;z-index:1202;left:12px;right:12px;bottom:18px;max-width:520px;margin:auto;background:#172b43;color:#fff;padding:12px 15px;border-radius:12px;font:13px system-ui;box-shadow:0 6px 24px #0003';document.body.appendChild(n)}n.textContent='La langue est sélectionnée, mais la traduction automatique doit encore être activée par KLIK. Les conversations privées restent exclues.'}
function applyTranslation(){
 const target=googleTarget();const run=++translationRun;
 const dictCode=DICT_CODE[activeCode]||activeCode,dictionaries=typeof KLIK_TRANSLATIONS!=='undefined'?KLIK_TRANSLATIONS:{},dict=Object.assign({},BUILTIN_TRANSLATIONS[dictCode]||{},dictionaries[dictCode]||{});
 const pending=[],root=document.body,walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;
 while((node=walker.nextNode())){
  if(!node.nodeValue.trim()||node.parentElement?.closest(PRIVATE_SELECTOR))continue;
  const current=node.nodeValue,original=originalText.has(node)&&current===translatedText.get(node)?originalText.get(node):current;
  if(original.length>1000)continue;originalText.set(node,original);
  const built=translatePhrase(original,dict);
  if(built!==original){translatedText.set(node,built);if(current!==built){translating=true;node.nodeValue=built;queueMicrotask(()=>{translating=false})}}
  else if(target&&target!=='fr'){
   const key=target+'|'+original,cached=externalCache.get(key);
   if(cached){translatedText.set(node,cached);if(current!==cached){translating=true;node.nodeValue=cached;queueMicrotask(()=>{translating=false})}}
   else pending.push({kind:'text',node,value:original,expected:current});
  }else{translatedText.set(node,original);if(current!==original){translating=true;node.nodeValue=original;queueMicrotask(()=>{translating=false})}}
 }
 root.querySelectorAll('[placeholder],[title],[aria-label]').forEach(el=>{
  if(el.closest('[contenteditable="true"],[data-user-content="true"],[data-private="true"],.message,.chat-message,.bubble,.product-description,.user-content,.profile-name,.shop-name,.product-title,.customer-name,.buyer-name,.seller-name,.conversation,.chat-thread,.message-list,.messages-list,.product h3,.product p,.product-card h3,.product-card p,.shophero h1,.shophero p,.shopitem h3,.shopitem p,.order h3,.order p,.contact-info b,.contact-info small,.notification-copy b,.notification-copy small,.buyer-shop-card h3,.buyer-shop-card p,.seller-buyer-card h3,.seller-buyer-card p,.price,.chat-messages,.profile-page,.profile-details,.shop-card,.store-card,.listing-card,.profile-card,.user-card,.order-card,.notification-item,.notification-body,.status-card,.feed-item,.post-card,.review-card,.comment,.description,[data-message],[data-product-description],[data-profile-field]'))return;
  ['placeholder','title','aria-label'].forEach(attr=>{if(!el.hasAttribute(attr))return;let map=originalAttrs.get(el);if(!map){map={};originalAttrs.set(el,map)}let tm=translatedAttrs.get(el);if(!tm){tm={};translatedAttrs.set(el,tm)}const current=el.getAttribute(attr),original=map[attr]!==undefined&&current===tm[attr]?map[attr]:current;map[attr]=original;if(original.length>1000)return;const built=translatePhrase(original,dict);if(built!==original){tm[attr]=built;if(current!==built)el.setAttribute(attr,built)}else if(target&&target!=='fr'){const cached=externalCache.get(target+'|'+original);if(cached){tm[attr]=cached;if(current!==cached)el.setAttribute(attr,cached)}else pending.push({kind:'attr',node:el,attr,value:original,expected:current})}else{tm[attr]=original;if(current!==original)el.setAttribute(attr,original)}});
 });
 // Les traductions intégrées sont appliquées localement. Aucun texte de l'utilisateur n'est envoyé à un service tiers.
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
 activeCode=item[0];localStorage.setItem(KEY,activeCode);localStorage.setItem('klik-language-choice','manual');fetch('/api/preferences/language',{method:'PUT',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({language:activeCode})}).catch(()=>{});
 document.documentElement.lang=GOOGLE_CODE[activeCode]||activeCode;document.documentElement.dir=RTL.has(activeCode)?'rtl':'ltr';
 launcher.textContent='🌐 '+item[1];close();applyTranslation();
 let note=document.getElementById('klikLanguageNotice');if(!note){note=document.createElement('div');note.id='klikLanguageNotice';note.style.cssText='position:fixed;z-index:1202;left:12px;right:12px;max-width:520px;margin:auto;bottom:18px;left:12px;right:12px;background:#172b43;color:#fff;padding:12px 15px;border-radius:12px;font:13px system-ui;box-shadow:0 6px 24px #0003';document.body.appendChild(note)}
 const provider=COMMON_TRANSLATIONS[DICT_CODE[activeCode]||activeCode]||BUILTIN_TRANSLATIONS[DICT_CODE[activeCode]||activeCode];note.textContent=provider?'Langue choisie : '+item[1]+'. Les traductions intégrées disponibles sont appliquées directement sur cet appareil. Certaines rubriques peuvent encore apparaître en français. Aucun message privé n’est envoyé pour traduction.':'Langue choisie : '+item[1]+'. Cette langue est au catalogue, mais ses traductions intégrées ne sont pas encore disponibles. L’interface reste partiellement en français.';
 setTimeout(()=>note.remove(),6500);document.dispatchEvent(new CustomEvent('klik:languagechange',{detail:{code:activeCode,name:item[1]}}));
}
launcher.addEventListener('click',open);overlay.querySelector('#klikLanguageClose').addEventListener('click',close);
overlay.addEventListener('click',e=>{if(e.target===overlay)close()});search.addEventListener('input',()=>draw(search.value));
document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
let translationQueued=false;
const observer=new MutationObserver(()=>{if(translating||activeCode==='fra'||translationQueued)return;translationQueued=true;queueMicrotask(()=>{translationQueued=false;applyTranslation()})});
observer.observe(document.body,{childList:true,subtree:true,characterData:true});
function inferDeviceTarget(){
 const locales=Array.isArray(navigator.languages)?navigator.languages:[navigator.language||''];for(const tag of locales){const base=String(tag).split('-')[0].toLowerCase();const target=({en:'en',es:'es',pt:'pt',fr:'fr',ar:'ar',zh:'zh-CN',de:'de',it:'it',nl:'nl',ru:'ru',hi:'hi',ja:'ja',ko:'ko',tr:'tr',sw:'sw',yo:'yo',ha:'ha',af:'af',am:'am',bn:'bn',fa:'fa',ur:'ur',vi:'vi',th:'th',id:'id',ms:'ms',pl:'pl',uk:'uk',ro:'ro',el:'el',sv:'sv',no:'no',da:'da',fi:'fi',cs:'cs',hu:'hu',he:'he'})[base];if(target&&target!=='fr')return target;if(target==='fr')return 'fr'}
 const zone=Intl.DateTimeFormat().resolvedOptions().timeZone||'',country=ZONE_COUNTRY[zone],target=COUNTRY_TARGET[country];return target||'fr';
}
fetch('/languages.json',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('catalogue indisponible');return r.json()}).then(async data=>{
 catalogue=Array.isArray(data.languages)?data.languages:[];
 let accountLanguage=null;try{const p=await fetch('/api/preferences/language',{cache:'no-store',credentials:'same-origin'});if(p.ok){const j=await p.json();accountLanguage=j.language||null}}catch{}
 if(accountLanguage&&catalogue.some(x=>x[0]===accountLanguage)){localStorage.setItem(KEY,accountLanguage);localStorage.setItem('klik-language-choice','manual')}
 const manual=localStorage.getItem('klik-language-choice')==='manual',code=saved();if(!accountLanguage&&manual&&catalogue.some(x=>x[0]===code)){fetch('/api/preferences/language',{method:'PUT',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({language:code})}).catch(()=>{})}let selected=catalogue.find(x=>x[0]===code);
 if(!accountLanguage&&!manual&&!localStorage.getItem(KEY)){const target=inferDeviceTarget(),iso=GOOGLE_TO_ISO[target]||'fra';selected=catalogue.find(x=>x[0]===iso)||catalogue.find(x=>x[0]==='fra');if(selected){activeCode=selected[0];localStorage.setItem(KEY,activeCode);fetch('/api/preferences/language',{method:'PUT',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({language:activeCode})}).catch(()=>{})}}
 else{activeCode=selected?code:'fra'}
 if(selected){activeCode=selected[0];launcher.textContent='🌐 '+selected[1];document.documentElement.lang=GOOGLE_CODE[selected[0]]||selected[0];document.documentElement.dir=RTL.has(selected[0])?'rtl':'ltr';applyTranslation()}
 status.textContent=catalogue.length.toLocaleString('fr-FR')+' langues au catalogue · traductions intégrées actuellement disponibles : français, anglais, espagnol, portugais, arabe et chinois. Préférence du compte prioritaire, sinon langue de l’appareil.';
}).catch(()=>{status.textContent='Impossible de charger les langues. Vérifiez votre connexion.'});
})();