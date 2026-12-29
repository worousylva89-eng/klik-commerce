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
  'Ajouter ma photo':'Añadir mi foto','Annuler':'Cancelar','Enregistrer':'Guardar','Rechercher une discussion':'Buscar un chat','Toutes':'Todas',
  '＋ Ajouter vos produits':'＋ Añadir tus productos','Ajouter vos produits':'Añadir tus productos','KLIK · Votre commerce, plus simple':'KLIK · Tu comercio, más fácil','Votre commerce, plus simple':'Tu comercio, más fácil',
  'Aucun produit.':'Ningún producto.','Editar':'Editar','Eliminar':'Eliminar',
  'Alertes':'Alertas','Diffusion':'Difusión','Votre commerce, plus simple':'Tu comercio, más fácil',
  'Ajouter':'Añadir','Modifier':'Editar','Supprimer':'Eliminar','Retour':'Volver','Rechercher':'Buscar'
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
 "Messages clients":"Customer messages","Répondre par texte ou audio":"Reply by text or audio","Suivre et traiter les achats":"Track and process purchases","Mes produits":"My products","Ajouter, modifier ou gérer":"Add, edit or manage","Catalogue":"Catalog","Tout voir":"View all","Ajoutez votre premier produit.":"Add your first product.","Aucune commande pour le moment.":"No orders yet.","reçues":"received","en attente":"pending","confirmées/terminées":"confirmed/completed","confirmées":"confirmed","terminées":"completed","ouvrir":"open","Ventes confirmées":"Confirmed sales","À traiter":"To process","Commandes récentes":"Recent orders","Produits":"Products","Votre commerce, plus simple":"Your business, made simpler","Alertes":"Alerts","Statuts":"Status","Diffusion":"Broadcast","Chaînes":"Channels","Communautés":"Communities","Enregistrés":"Saved","Boutique":"Shop","Créer / personnaliser ma boutique":"Create / customize my shop","Nom, description, devise et partage":"Name, description, currency and sharing","Présentez vos articles, fixez vos prix et recevez des commandes directement.":"Showcase your items, set prices and receive orders directly.","Votre boutique KLIK":"Your KLIK shop","Aucune commande":"No orders","produits":"products","confirmées/terminées · ouvrir →":"confirmed/completed · open →","reçues · ouvrir →":"received · open →","en attente · ouvrir →":"pending · open →",
 'Rechercher':'Search','Recherche':'Search','Ajouter':'Add','Modifier':'Edit','Supprimer':'Delete','Valider':'Confirm','Confirmer':'Confirm','Continuer':'Continue','Retour':'Back','Suivant':'Next','Précédent':'Previous','Envoyer':'Send','Partager':'Share','Fermer':'Close','Ouvrir':'Open','Créer':'Create','Créer un compte':'Create an account','Se connecter':'Sign in','Inscription':'Sign up','Connexion':'Login','Mot de passe':'Password','Email':'Email','Téléphone':'Phone','Nom':'Name','Prénom':'First name','Description':'Description','Prix':'Price','Devise':'Currency','Quantité':'Quantity','Disponibilité':'Availability','Enregistrer les modifications':'Save changes','Aucune donnée':'No data','Aucun résultat':'No results','Chargement…':'Loading…','Chargement...':'Loading...','Une erreur est survenue.':'An error occurred.','Réessayer':'Try again','Oui':'Yes','Non':'No','Annuler':'Cancel','Enregistrer':'Save','Toutes':'All','Tous':'All','Accueil':'Home','Boutique':'Shop','Boutiques':'Shops','Acheteur':'Buyer','Acheteurs':'Buyers','Vendeur':'Seller','Vendeurs':'Sellers','Produits':'Products','Produit':'Product','Commandes':'Orders','Commande':'Order','Messages':'Messages','Discussions':'Chats','Notifications':'Notifications','Paramètres':'Settings','Profil':'Profile','Vous':'You','Déconnexion':'Log out','Déconnecter':'Log out','Langue':'Language','Rechercher une langue…':'Search for a language…','Langue de KLIK':'KLIK language','Choisissez la langue de l’interface KLIK.':'Choose the KLIK interface language.','Rechercher une discussion':'Search a conversation','Voir ma boutique ↗':'View my shop ↗','Ajouter ma photo':'Add my photo','Créer / personnaliser ma boutique':'Create / customize my shop','Gérer mes produits et mes prix':'Manage my products and prices','Voir ma boutique en ligne':'View my online shop','Découvrir les acheteurs':'Discover buyers','Message enregistré.':'Message saved.','Message épinglé.':'Message pinned.','Discussion privée':'Private chat','Répondre':'Reply','Réagir':'React','Appel vidéo':'Video call','Appel terminé.':'Call ended.','Appel manqué.':'Missed call.','Appel refusé.':'Call declined.','Prénom':'First name','Numéro de téléphone':'Phone number','Paramètres':'Settings','Enregistrés':'Saved','Archives':'Archives','Statuts':'Status','Groupes':'Groups','Chaînes':'Channels','Communautés':'Communities','Contacts':'Contacts','À traiter':'To process','Confirmée':'Confirmed','Terminée':'Completed','Annulée':'Cancelled','Aperçu':'Preview','Déconnexion…':'Logging out…','Autorisation de notification non accordée.':'Notification permission not granted.','Notifications push momentanément indisponibles.':'Push notifications are temporarily unavailable.','Notifications activées sur cet appareil.':'Notifications enabled on this device.','Clé privée locale introuvable.':'Local private key not found.','Clé locale absente':'Local key missing','Clé privée locale indisponible sur cet appareil.':'Local private key unavailable on this device.','Clé de cet appareil introuvable. Actualisez KLIK.':'This device key was not found. Refresh KLIK.','Trop d’appareils liés à cette discussion.':'Too many devices linked to this chat.','Aucun autre appareil abonné pour le moment.':'No other subscribed devices yet.','Aucun compte KLIK trouvé':'No KLIK account found','Aucune invitation envoyée.':'No invitation sent.','Déjà dans vos contacts':'Already in your contacts','Invitation déjà envoyée':'Invitation already sent','Invitation envoyée.':'Invitation sent.','Demande de contact envoyée. Il devra l’accepter avant que vous puissiez discuter.':'Contact request sent. They must accept it before you can chat.','Réouvrir cette conversation ?':'Reopen this conversation?','Message enregistré.':'Message saved.','Message épinglé.':'Message pinned.','Discussion privée':'Private chat','Propriétaire':'Owner','Abonné':'Subscriber','Vérifier les clés':'Verify keys','Publier une actualité…':'Publish an update…','Gérer les membres':'Manage members','Créer un sondage':'Create a poll','Joindre un média ou PDF':'Attach media or PDF','Appel vidéo de groupe':'Group video call','Appel vidéo':'Video call','Appel terminé.':'Call ended.','Appel manqué.':'Missed call.','Appel refusé.':'Call declined.','Coordonnées GPS invalides.':'Invalid GPS coordinates.','La géolocalisation n’est pas disponible.':'Geolocation is unavailable.','Partage de position arrêté.':'Location sharing stopped.'
 },
 "Messages clients":"Mensajes de clientes","Répondre par texte ou audio":"Responder por texto o audio","Suivre et traiter les achats":"Seguir y gestionar las compras","Mes produits":"Mis productos","Ajouter, modifier ou gérer":"Añadir, editar o gestionar","Catalogue":"Catálogo","Tout voir":"Ver todo","Ajoutez votre premier produit.":"Añade tu primer producto.","Aucune commande pour le moment.":"Todavía no hay pedidos.","reçues":"recibidos","en attente":"pendientes","confirmées/terminées":"confirmadas/completadas","confirmées":"confirmadas","terminées":"completadas","ouvrir":"abrir","Ventes confirmées":"Ventas confirmadas","Commandes récentes":"Pedidos recientes","Votre commerce, plus simple":"Tu negocio, más sencillo","Alertes":"Alertas","Diffusion":"Difusión","Chaînes":"Canales","Communautés":"Comunidades","Enregistrés":"Guardados","produits":"productos",
 es:{
 "Messages clients":"Mensajes de clientes",
 "Répondre par texte ou audio":"Responder por texto o audio",
 "Suivre et traiter les achats":"Seguir y gestionar las compras",
 "Mes produits":"Mis productos",
 "Ajouter, modifier ou gérer":"Añadir, editar o gestionar",
 "Notifications":"Notificaciones",
 "Messages privés, groupes et appels":"Mensajes privados, grupos y llamadas",
 "Catalogue":"Catálogo",
 "produits · ouvrir →":"productos · abrir →",
 "reçues · ouvrir →":"recibidos · abrir →",
 "À traiter":"Pendientes",
 "en attente · ouvrir →":"pendientes · abrir →",
 "Ventes confirmées":"Ventas confirmadas",
 "confirmées/terminées · ouvrir →":"confirmadas/finalizadas · abrir →",
 "Produits":"Productos",
 "Commandes récentes":"Pedidos recientes",
 "Tout voir":"Ver todo",
 "Ajoutez votre premier produit.":"Añade tu primer producto.",
 "Aucun produit.":"Ningún producto.",
 "Aucune commande pour le moment.":"Todavía no hay pedidos.",
 "Votre boutique KLIK":"Tu tienda KLIK",
 "Présentez vos articles, fixez vos prix et recevez des commandes directement.":"Presenta tus artículos, establece tus precios y recibe pedidos directamente.",
 "Créer / personnaliser ma boutique":"Crear / personalizar mi tienda",
 "Nom, description, devise et partage":"Nombre, descripción, moneda y compartir",
 "Gérer mes produits et mes prix":"Gestionar mis productos y precios",
 "Ajouter, modifier ou supprimer":"Añadir, editar o eliminar",
 "Voir ma boutique en ligne":"Ver mi tienda en línea",
 "Découvrir la vitrine comme un acheteur":"Vista previa de la tienda como comprador",
 "Découvrir les acheteurs":"Descubrir compradores",
 "Profils volontaires, ville et demandes de contact":"Perfiles públicos voluntarios, ciudad y solicitudes de contacto",
 "Commandes":"Pedidos",
 "Accueil":"Inicio",
 "Acheteurs":"Compradores",
 "Vous":"Tú",
 "Profil":"Perfil",
 "Produits":"Productos",
 "Messages clients":"Mensajes de clientes",
 "Rechercher":"Buscar",
 "En attente":"Pendiente",
 "Fermer":"Cerrar",
 'Rechercher':'Buscar','Recherche':'Búsqueda','Ajouter':'Añadir','Modifier':'Editar','Supprimer':'Eliminar','Valider':'Validar','Confirmer':'Confirmar','Continuer':'Continuar','Retour':'Volver','Suivant':'Siguiente','Précédent':'Anterior','Envoyer':'Enviar','Partager':'Compartir','Fermer':'Cerrar','Ouvrir':'Abrir','Créer':'Crear','Créer un compte':'Crear una cuenta','Se connecter':'Iniciar sesión','Inscription':'Registro','Connexion':'Acceso','Mot de passe':'Contraseña','Email':'Correo electrónico','Téléphone':'Teléfono','Nom':'Nombre','Prénom':'Nombre','Description':'Descripción','Prix':'Precio','Devise':'Moneda','Quantité':'Cantidad','Disponibilité':'Disponibilidad','Enregistrer les modifications':'Guardar cambios','Aucune donnée':'Sin datos','Aucun résultat':'Sin resultados','Chargement…':'Cargando…','Chargement...':'Cargando...','Une erreur est survenue.':'Se ha producido un error.','Annuaire des acheteurs':'Directorio de compradores','Découvrez les acheteurs qui ont choisi de rendre leur profil visible aux vendeurs.':'Descubre a los compradores que han decidido mostrar su perfil a los vendedores.','Rechercher un acheteur ou une ville…':'Buscar un comprador o una ciudad…','Seuls les profils ayant activé leur visibilité apparaissent. La localisation affichée est une ville ou un quartier déclaré, jamais une position GPS exacte.':'Solo aparecen los perfiles que han activado su visibilidad. La ubicación mostrada es una ciudad o un barrio declarado, nunca una ubicación GPS exacta.',' acheteur(s) visible(s) · ordre alphabétique A à Z':' comprador(es) visible(s) · orden alfabético de la A a la Z','acheteur(s) visible(s) · ordre alphabétique A à Z':'comprador(es) visible(s) · orden alfabético de la A a la Z','Localisation non renseignée':'Ubicación no indicada','Photo de':'Foto de','Contacter':'Contactar','← Accueil':'← Inicio','Contact accepté':'Contacto aceptado','Demande envoyée':'Solicitud enviada','Demande reçue':'Solicitud recibida','Profil':'Perfil','Contacter':'Contactar','En attente':'Pendiente','Profil acheteur KLIK':'Perfil de comprador de KLIK','Compte Acheteur KLIK':'Cuenta de comprador de KLIK','Réessayer':'Intentar de nuevo','Oui':'Sí','Non':'No','Annuler':'Cancelar','Enregistrer':'Guardar','Toutes':'Todas','Tous':'Todos','Accueil':'Inicio','Boutique':'Tienda','Boutiques':'Tiendas','Acheteur':'Comprador','Acheteurs':'Compradores','Vendeur':'Vendedor','Vendeurs':'Vendedores','Produits':'Productos','Produit':'Producto','Commandes':'Pedidos','Commande':'Pedido','Messages':'Mensajes','Discussions':'Chats','Notifications':'Notificaciones','Paramètres':'Configuración','Profil':'Perfil','Vous':'Tú','Déconnexion':'Cerrar sesión','Langue':'Idioma','Rechercher une langue…':'Buscar un idioma…','Langue de KLIK':'Idioma de KLIK','Choisissez la langue de l’interface KLIK.':'Elige el idioma de la interfaz de KLIK.','Rechercher une discussion':'Buscar una conversación','Voir ma boutique ↗':'Ver mi tienda ↗','Ajouter ma photo':'Añadir mi foto','Créer / personnaliser ma boutique':'Crear / personalizar mi tienda','Gérer mes produits et mes prix':'Gestionar mis productos y precios','Voir ma boutique en ligne':'Ver mi tienda en línea','Découvrir les acheteurs':'Descubrir compradores','Message enregistré.':'Mensaje guardado.','Message épinglé.':'Mensaje fijado.','Discussion privée':'Chat privado','Répondre':'Responder','Réagir':'Reaccionar','Appel vidéo':'Videollamada','Appel terminé.':'Llamada finalizada.','Appel manqué.':'Llamada perdida.','Appel refusé.':'Llamada rechazada.','Numéro de téléphone':'Número de teléfono','Paramètres':'Configuración','Enregistrés':'Guardados','Archives':'Archivos','Statuts':'Estados','Groupes':'Grupos','Chaînes':'Canales','Communautés':'Comunidades','Contacts':'Contactos','À traiter':'Pendiente','Confirmée':'Confirmada','Terminée':'Completada','Annulée':'Cancelada','Aperçu':'Vista previa','Déconnexion…':'Cerrando sesión…','Autorisation de notification non accordée.':'Permiso de notificaciones no concedido.','Notifications push momentanément indisponibles.':'Las notificaciones push no están disponibles temporalmente.','Notifications activées sur cet appareil.':'Notificaciones activadas en este dispositivo.','Clé privée locale introuvable.':'No se encontró la clave privada local.','Clé locale absente':'Falta la clave local','Clé privée locale indisponible sur cet appareil.':'La clave privada local no está disponible en este dispositivo.','Clé de cet appareil introuvable. Actualisez KLIK.':'No se encontró la clave de este dispositivo. Actualiza KLIK.','Trop d’appareils liés à cette discussion.':'Demasiados dispositivos vinculados a este chat.','Aucun autre appareil abonné pour le moment.':'Todavía no hay otros dispositivos suscritos.','Aucun compte KLIK trouvé':'No se encontró ninguna cuenta de KLIK','Aucune invitation envoyée.':'No se ha enviado ninguna invitación.','Déjà dans vos contacts':'Ya está en tus contactos','Invitation déjà envoyée':'Invitación ya enviada','Invitation envoyée.':'Invitación enviada.','Demande de contact envoyée. Il devra l’accepter avant que vous puissiez discuter.':'Solicitud de contacto enviada. Debe aceptarla antes de que puedan chatear.','Réouvrir cette conversation ?':'¿Volver a abrir esta conversación?','Message enregistré.':'Mensaje guardado.','Message épinglé.':'Mensaje fijado.','Discussion privée':'Chat privado','Propriétaire':'Propietario','Abonné':'Suscriptor','Vérifier les clés':'Verificar claves','Publier une actualité…':'Publicar una actualización…','Gérer les membres':'Gestionar miembros','Créer un sondage':'Crear una encuesta','Joindre un média ou PDF':'Adjuntar archivo multimedia o PDF','Appel vidéo de groupe':'Videollamada grupal','Appel vidéo':'Videollamada','Appel terminé.':'Llamada finalizada.','Appel manqué.':'Llamada perdida.','Appel refusé.':'Llamada rechazada.','Coordonnées GPS invalides.':'Coordenadas GPS no válidas.','La géolocalisation n’est pas disponible.':'La geolocalización no está disponible.','Partage de position arrêté.':'Se detuvo el uso compartido de ubicación.'
 },
 "Messages clients":"Mensagens de clientes","Répondre par texte ou audio":"Responder por texto ou áudio","Suivre et traiter les achats":"Acompanhar e processar compras","Mes produits":"Os meus produtos","Ajouter, modifier ou gérer":"Adicionar, editar ou gerir","Catalogue":"Catálogo","Tout voir":"Ver tudo","Ajoutez votre premier produit.":"Adicione o seu primeiro produto.","Aucune commande pour le moment.":"Ainda não há encomendas.","reçues":"recebidas","en attente":"pendentes","confirmées/terminées":"confirmadas/concluídas","confirmées":"confirmadas","terminées":"concluídas","ouvrir":"abrir","Ventes confirmées":"Vendas confirmadas","Commandes récentes":"Encomendas recentes","Votre commerce, plus simple":"O seu negócio, mais simples","Alertes":"Alertas","Diffusion":"Transmissão","Chaînes":"Canais","Communautés":"Comunidades","Enregistrés":"Guardados","produits":"produtos",
 pt:{
 'Rechercher':'Pesquisar','Recherche':'Pesquisa','Ajouter':'Adicionar','Modifier':'Editar','Supprimer':'Excluir','Valider':'Validar','Confirmer':'Confirmar','Continuer':'Continuar','Retour':'Voltar','Suivant':'Seguinte','Précédent':'Anterior','Envoyer':'Enviar','Partager':'Partilhar','Fermer':'Fechar','Ouvrir':'Abrir','Créer':'Criar','Créer un compte':'Criar uma conta','Se connecter':'Entrar','Inscription':'Registo','Connexion':'Iniciar sessão','Mot de passe':'Palavra-passe','Email':'Email','Téléphone':'Telefone','Nom':'Nome','Prénom':'Primeiro nome','Description':'Descrição','Prix':'Preço','Devise':'Moeda','Quantité':'Quantidade','Disponibilité':'Disponibilidade','Enregistrer les modifications':'Guardar alterações','Aucune donnée':'Sem dados','Aucun résultat':'Nenhum resultado','Chargement…':'A carregar…','Chargement...':'A carregar...','Une erreur est survenue.':'Ocorreu um erro.','Réessayer':'Tentar novamente','Oui':'Sim','Non':'Não','Annuler':'Cancelar','Enregistrer':'Guardar','Toutes':'Todas','Tous':'Todos','Accueil':'Início','Boutique':'Loja','Boutiques':'Lojas','Acheteur':'Comprador','Acheteurs':'Compradores','Vendeur':'Vendedor','Vendeurs':'Vendedores','Produits':'Produtos','Produit':'Produto','Commandes':'Encomendas','Commande':'Encomenda','Messages':'Mensagens','Discussions':'Conversas','Notifications':'Notificações','Paramètres':'Definições','Profil':'Perfil','Vous':'Você','Déconnexion':'Sair','Langue':'Idioma','Rechercher une langue…':'Pesquisar um idioma…','Langue de KLIK':'Idioma do KLIK','Choisissez la langue de l’interface KLIK.':'Escolha o idioma da interface KLIK.','Rechercher une discussion':'Pesquisar conversa','Voir ma boutique ↗':'Ver a minha loja ↗','Ajouter ma photo':'Adicionar a minha foto','Créer / personnaliser ma boutique':'Criar / personalizar a minha loja','Gérer mes produits et mes prix':'Gerir os meus produtos e preços','Voir ma boutique en ligne':'Ver a minha loja online','Découvrir les acheteurs':'Descobrir compradores','Message enregistré.':'Mensagem guardada.','Message épinglé.':'Mensagem fixada.','Discussion privée':'Conversa privada','Répondre':'Responder','Réagir':'Reagir','Appel vidéo':'Videochamada','Appel terminé.':'Chamada terminada.','Appel manqué.':'Chamada perdida.','Appel refusé.':'Chamada recusada.','Numéro de téléphone':'Número de telefone','Enregistrés':'Guardados','Archives':'Arquivos','Statuts':'Estados','Groupes':'Grupos','Chaînes':'Canais','Communautés':'Comunidades','Contacts':'Contactos','À traiter':'Por tratar','Confirmée':'Confirmada','Terminée':'Concluída','Annulée':'Cancelada','Aperçu':'Pré-visualização','Déconnexion…':'A terminar sessão…','Autorisation de notification non accordée.':'Permissão de notificações não concedida.','Notifications push momentanément indisponibles.':'As notificações push estão temporariamente indisponíveis.','Notifications activées sur cet appareil.':'Notificações ativadas neste dispositivo.','Clé privée locale introuvable.':'Chave privada local não encontrada.','Clé locale absente':'Chave local em falta','Clé privée locale indisponible sur cet appareil.':'Chave privada local indisponível neste dispositivo.','Clé de cet appareil introuvable. Actualisez KLIK.':'Chave deste dispositivo não encontrada. Atualize o KLIK.','Trop d’appareils liés à cette discussion.':'Demasiados dispositivos associados a esta conversa.','Aucun autre appareil abonné pour le moment.':'Ainda não existem outros dispositivos subscritos.','Aucun compte KLIK trouvé':'Nenhuma conta KLIK encontrada','Aucune invitation envoyée.':'Nenhum convite enviado.','Déjà dans vos contacts':'Já está nos seus contactos','Invitation déjà envoyée':'Convite já enviado','Invitation envoyée.':'Convite enviado.','Demande de contact envoyée. Il devra l’accepter avant que vous puissiez discuter.':'Pedido de contacto enviado. A pessoa deve aceitá-lo antes de poderem conversar.','Réouvrir cette conversation ?':'Reabrir esta conversa?','Message enregistré.':'Mensagem guardada.','Message épinglé.':'Mensagem fixada.','Discussion privée':'Conversa privada','Propriétaire':'Proprietário','Abonné':'Subscritor','Vérifier les clés':'Verificar chaves','Publier une actualité…':'Publicar uma atualização…','Gérer les membres':'Gerir membros','Créer un sondage':'Criar uma sondagem','Joindre un média ou PDF':'Anexar multimédia ou PDF','Appel vidéo de groupe':'Videochamada de grupo','Appel vidéo':'Videochamada','Appel terminé.':'Chamada terminada.','Appel manqué.':'Chamada perdida.','Appel refusé.':'Chamada recusada.','Coordonnées GPS invalides.':'Coordenadas GPS inválidas.','La géolocalisation n’est pas disponible.':'A geolocalização não está disponível.','Partage de position arrêté.':'Partilha de localização interrompida.'
 },
 ar:{
 'Accueil':'الرئيسية','Boutiques':'المتاجر','Produits':'المنتجات','Commandes':'الطلبات','Messages':'الرسائل','Discussions':'المحادثات','Notifications':'الإشعارات','Paramètres':'الإعدادات','Profil':'الملف الشخصي','Vous':'أنت','Déconnexion':'تسجيل الخروج','Annuler':'إلغاء','Enregistrer':'حفظ','Rechercher':'بحث','Ajouter':'إضافة','Modifier':'تعديل','Supprimer':'حذف','Envoyer':'إرسال','Fermer':'إغلاق','Retour':'رجوع','Créer':'إنشاء','Prix':'السعر','Devise':'العملة','Quantité':'الكمية','Description':'الوصف','Téléphone':'الهاتف','Mot de passe':'كلمة المرور','Se connecter':'تسجيل الدخول','Créer un compte':'إنشاء حساب','Acheteurs':'المشترون','Vendeurs':'البائعون','Boutique':'المتجر','Produit':'المنتج','Message enregistré.':'تم حفظ الرسالة.','Discussion privée':'محادثة خاصة','Répondre':'رد','Appel vidéo':'مكالمة فيديو','Langue':'اللغة','Enregistrés':'المحفوظات','Archives':'الأرشيف','Groupes':'المجموعات','Communautés':'المجتمعات','Contacts':'جهات الاتصال'
 },
 zh:{
 'Accueil':'首页','Boutiques':'商店','Produits':'商品','Commandes':'订单','Messages':'消息','Discussions':'聊天','Notifications':'通知','Paramètres':'设置','Profil':'个人资料','Vous':'你','Déconnexion':'退出登录','Annuler':'取消','Enregistrer':'保存','Rechercher':'搜索','Ajouter':'添加','Modifier':'编辑','Supprimer':'删除','Envoyer':'发送','Fermer':'关闭','Retour':'返回','Créer':'创建','Prix':'价格','Devise':'货币','Quantité':'数量','Description':'描述','Téléphone':'电话','Mot de passe':'密码','Se connecter':'登录','Créer un compte':'创建账户','Acheteurs':'买家','Vendeurs':'卖家','Boutique':'商店','Produit':'商品','Discussion privée':'私人聊天','Répondre':'回复','Langue':'语言','Enregistrés':'已保存','Archives':'归档','Groupes':'群组','Communautés':'社区','Contacts':'联系人'
 }
};

// Couverture complémentaire des libellés et messages d'interface générés par les pages KLIK.
Object.assign(COMMON_TRANSLATIONS.es,{
 'Afficher le mot de passe':'Mostrar contraseña','Masquer le mot de passe':'Ocultar contraseña',
 'Veuillez remplir votre nom et votre contact avant l’envoi.':'Completa tu nombre y tus datos de contacto antes de enviar.',
 'Le formulaire de commande ne peut pas être envoyé. Rechargez la boutique.':'No se puede enviar el formulario del pedido. Recarga la tienda.',
 'Le service de commande est en cours de chargement. Réessayez.':'El servicio de pedidos se está cargando. Inténtalo de nuevo.',
 'Photo JPG, PNG ou WebP seulement.':'Solo se admiten fotos JPG, PNG o WebP.',
 'Lecture impossible':'No se puede reproducir','Photo trop lourde après compression. Choisissez-en une autre.':'La foto sigue siendo demasiado grande después de comprimirla. Elige otra.',
 'Enregistrer le produit':'Guardar producto','Supprimer ce produit ?':'¿Eliminar este producto?',
 'Produit supprimé.':'Producto eliminado.','Suppression impossible : ':'No se pudo eliminar: ',
 'Erreur inconnue':'Error desconocido','Impossible d’ouvrir la modification : ':'No se pudo abrir la edición: ',
 'Conversation acheteur non ouverte.':'La conversación con el comprador no está abierta.',
 'Créez une phrase secrète longue (au moins 12 caractères). KLIK ne peut pas la récupérer.':'Crea una frase secreta larga (al menos 12 caracteres). KLIK no puede recuperarla.',
 'La phrase secrète doit contenir au moins 12 caractères.':'La frase secreta debe tener al menos 12 caracteres.',
 'Confirmez la phrase secrète.':'Confirma la frase secreta.',
 'Les phrases secrètes ne correspondent pas.':'Las frases secretas no coinciden.',
 'Sauvegarde acheteur créée. Gardez le fichier et la phrase secrète séparément. Elle protégera les nouveaux messages après restauration, pas les messages antérieurs à cet appareil.':'Copia de seguridad del comprador creada. Guarda el archivo y la frase secreta por separado. Protegerá los mensajes nuevos después de restaurarla, no los mensajes anteriores a este dispositivo.',
 'Phrase secrète de la sauvegarde acheteur.':'Frase secreta de la copia de seguridad del comprador.',
 'Cette sauvegarde ne correspond pas à cette conversation.':'Esta copia de seguridad no corresponde a esta conversación.',
 'Clé acheteur restaurée. Rechargement de la conversation…':'Clave del comprador restaurada. Recargando la conversación…',
 'Restauration acheteur impossible : phrase secrète incorrecte, fichier endommagé ou mauvaise conversation.':'No se pudo restaurar la copia del comprador: frase secreta incorrecta, archivo dañado o conversación equivocada.',
 'Confirmez votre phrase secrète.':'Confirma tu frase secreta.',
 'Les deux phrases secrètes ne correspondent pas.':'Las dos frases secretas no coinciden.',
 'Appareil de récupération':'Dispositivo de recuperación',
 'Sauvegarde chiffrée créée. Conservez le fichier et la phrase secrète séparément. Ce nouvel appareil recevra les prochains messages, pas les anciens.':'Copia de seguridad cifrada creada. Conserva el archivo y la frase secreta por separado. Este nuevo dispositivo recibirá los próximos mensajes, no los anteriores.',
 'Création de la sauvegarde impossible : ':'No se pudo crear la copia de seguridad: ',
 'Saisissez la phrase secrète utilisée lors de la sauvegarde.':'Introduce la frase secreta utilizada para la copia de seguridad.',
 'Appareil restauré':'Dispositivo restaurado',
 'Clé restaurée et appareil enregistré. Les nouveaux messages chiffrés seront accessibles sur cet appareil.':'Clave restaurada y dispositivo registrado. Los nuevos mensajes cifrados estarán disponibles en este dispositivo.',
 'Restauration impossible : phrase secrète incorrecte ou fichier endommagé.':'No se pudo restaurar: frase secreta incorrecta o archivo dañado.',
 'Paramètres de confidentialité enregistrés.':'Configuración de privacidad guardada.',
 'Paramètres indisponibles : ':'Configuración no disponible: ',
 'Enregistré':'Guardado','Déconnexion…':'Cerrando sesión…','Déconnexion':'Cerrar sesión',
 'La déconnexion a échoué : ':'No se pudo cerrar la sesión: ',
 'Vérifiez votre connexion puis réessayez.':'Comprueba tu conexión e inténtalo de nuevo.',
 'Lien copié':'Enlace copiado',
 'Votre panier contient déjà une autre devise. Terminez cette commande avant d’ajouter ce produit.':'Tu carrito ya contiene otra moneda. Completa este pedido antes de añadir este producto.',
 'Taux indisponible':'Tipo de cambio no disponible','Aucun message':'No hay mensajes',
 'Coordonnées GPS invalides.':'Coordenadas GPS no válidas.',
 'La géolocalisation n’est pas disponible.':'La geolocalización no está disponible.',
 'Partager votre position en direct ? Votre position sera mise à jour tant que KLIK reste ouvert, puis expirera automatiquement.':'¿Compartir tu ubicación en directo? Se actualizará mientras KLIK esté abierto y caducará automáticamente.',
 'Mise à jour GPS impossible : ':'No se pudo actualizar el GPS: ',
 'Autorisez la localisation pour KLIK.':'Permite el acceso a la ubicación para KLIK.',
 'Position GPS indisponible.':'Ubicación GPS no disponible.',
 'Partage de position en direct démarré. Il s’arrêtera à la durée choisie ou lorsque vous l’arrêtez.':'Se ha iniciado el uso compartido de la ubicación en directo. Se detendrá al finalizar el tiempo elegido o cuando lo detengas.',
 'Partage de position arrêté.':'Se ha detenido el uso compartido de la ubicación.',
 'Arrêt du partage impossible : ':'No se pudo detener el uso compartido: ',
 '🧭 Position en direct':'🧭 Ubicación en directo',
 'Votre contact doit ouvrir KLIK sur son appareil pour enregistrer sa clé.':'Tu contacto debe abrir KLIK en su dispositivo para registrar su clave.',
 'DÉJÀ COMPARÉ':'YA COMPARADO','ALERTE : CLÉ MODIFIÉE':'ALERTA: CLAVE MODIFICADA','À COMPARER':'POR COMPARAR',
 'Empreintes des clés de ':'Huellas de las claves de ',
 'Comparez ces codes par un autre moyen (appel ou rencontre), jamais uniquement dans cette discussion.':'Compara estos códigos por otro medio (llamada o en persona), nunca únicamente en este chat.',
 'Avez-vous comparé chaque empreinte avec votre contact par un autre canal ?':'¿Has comparado cada huella con tu contacto por otro canal?',
 'Comparaison enregistrée sur cet appareil. Une modification ultérieure de clé sera signalée.':'Comparación guardada en este dispositivo. Se avisará si la clave cambia más adelante.',
 'Vérification impossible : ':'No se pudo verificar: ',
 'Les autres membres doivent ouvrir KLIK pour enregistrer leurs clés.':'Los demás miembros deben abrir KLIK para registrar sus claves.',
 'Empreintes des clés des membres :':'Huellas de las claves de los miembros:',
 'Comparez les codes avec chaque membre par un autre moyen.':'Compara los códigos con cada miembro por otro medio.',
 'Avez-vous comparé toutes les empreintes avec les membres concernés ?':'¿Has comparado todas las huellas con los miembros correspondientes?',
 'Comparaison enregistrée sur cet appareil.':'Comparación guardada en este dispositivo.',
 'Vérification du groupe impossible : ':'No se pudo verificar el grupo: ',
 'Désarchiver cette conversation ?':'¿Desarchivar esta conversación?',
 'Archiver cette conversation maintenant ?':'¿Archivar esta conversación ahora?',
 'Conversation archivée.':'Conversación archivada.','Conversation désarchivée.':'Conversación desarchivada.',
 'Durée éphémère enregistrée pour vos prochains messages.':'Duración de mensajes temporales guardada para tus próximos mensajes.',
 'Messages éphémères désactivés.':'Mensajes temporales desactivados.',
 'Arrêter le partage':'Detener el uso compartido','Partager':'Compartir',
 'À traiter':'Pendientes','Confirmée':'Confirmado','Terminée':'Completado','Annulée':'Cancelado',
 'Aucun produit.':'Ningún producto.','Aucune commande pour le moment.':'Todavía no hay pedidos.',
 'Mot de passe':'Contraseña','Téléphone':'Teléfono','Enregistrer':'Guardar','Annuler':'Cancelar',
 'Envoyer':'Enviar','Fermer':'Cerrar','Ouvrir':'Abrir','Retour':'Volver','Suivant':'Siguiente',
 'Précédent':'Anterior','Confirmer':'Confirmar','Continuer':'Continuar','Choisir':'Elegir',
 'Créer':'Crear','Partager':'Compartir','En attente':'Pendiente','Disponible':'Disponible',
 'Indisponible':'No disponible','Rechercher':'Buscar','Ajouter':'Añadir','Supprimer':'Eliminar',
 'Modifier':'Editar','Profil':'Perfil','Paramètres':'Configuración','Acheteur':'Comprador',
 'Vendeur':'Vendedor','Boutique':'Tienda','Produit':'Producto','Commande':'Pedido',
 'Messages':'Mensajes','Discussions':'Chats','Notifications':'Notificaciones',
 'Groupes':'Grupos','Contacts':'Contactos','Statuts':'Estados','Archives':'Archivos',
 'Canaux':'Canales','Communautés':'Comunidades','Enregistrés':'Guardados'
});
// Traductions complètes de la fiche de profil et de ses réglages.
Object.assign(COMMON_TRANSLATIONS.es,{
 'Votre profil et vos informations personnelles':'Tu perfil y tu información personal',
 'Numéro non renseigné':'Número no indicado',
 'Acheteur':'Comprador','Vendeur':'Vendedor',
 'Informations du profil':'Información del perfil',
 'Ajouter ma photo de profil':'Añadir foto de perfil',
 'Changer ma photo de profil':'Cambiar foto de perfil',
 'Vous pouvez ajouter ou changer votre photo à tout moment. Après sélection, appuyez sur « Enregistrer les modifications ».':'Puedes añadir o cambiar tu foto en cualquier momento. Después de seleccionarla, pulsa «Guardar cambios».',
 'Nom complet':'Nombre completo',
 'Adresse email':'Correo electrónico',
 'Pays et numéro de téléphone':'País y número de teléfono',
 'Numéro de téléphone':'Número de teléfono',
 'Ville / quartier (facultatif)':'Ciudad / barrio (opcional)',
 'Cette indication n’est visible dans l’annuaire que si vous activez volontairement cette option dans Confidentialité.':'Esta información solo aparece en el directorio si activas voluntariamente esta opción en Privacidad.',
 'Ex. Cotonou, Akpakpa':'Ej. Cotonú, Akpakpa',
 'Type de compte':'Tipo de cuenta',
 'Enregistrer les modifications':'Guardar cambios',
 '🔔 Notifications des messages':'🔔 Notificaciones de mensajes',
 'Notifications des messages':'Notificaciones de mensajes',
 'Activées par défaut pour recevoir les nouveaux messages, même lorsque KLIK est fermé (si Android autorise les notifications).':'Están activadas por defecto para recibir mensajes nuevos, incluso cuando KLIK está cerrado (si Android permite las notificaciones).',
 'Recevoir les notifications':'Recibir notificaciones',
 'Android ou Chrome peut demander votre autorisation lors de votre première utilisation.':'Android o Chrome pueden pedirte permiso la primera vez que utilices KLIK.',
 'Gérer mes contacts':'Gestionar mis contactos',
 'Choisir qui peut voir mon profil':'Elegir quién puede ver mi perfil',
 'Télécharger mes données':'Descargar mis datos',
 'Exporter':'Exportar',
 'Déconnexion':'Cerrar sesión',
 'Le numéro est enregistré mais n’est pas vérifié par SMS à ce stade.':'El número está guardado, pero todavía no se ha verificado por SMS.',
 'Profil mis à jour.':'Perfil actualizado.',
 'Choisissez une photo de 1,5 Mo maximum.':'Elige una foto de un máximo de 1,5 MB.',
 'Nom':'Nombre',
 'Pays':'País',
 'Ville':'Ciudad',
 'Quartier':'Barrio',
 'Confidentialité':'Privacidad',
 'Contacts':'Contactos',
 'Enregistrer':'Guardar',
 'Annuler':'Cancelar'
});
const originalText=new WeakMap(),translatedText=new WeakMap(),originalAttrs=new WeakMap(),translatedAttrs=new WeakMap();
const ENGLISH_TO_FRENCH=new Map();
[BUILTIN_TRANSLATIONS.en,COMMON_TRANSLATIONS.en].forEach(dict=>Object.entries(dict||{}).forEach(([fr,en])=>{if(typeof en==='string'&&en&&!ENGLISH_TO_FRENCH.has(en))ENGLISH_TO_FRENCH.set(en,fr)}));
const externalCache=new Map();let translating=false,translationRun=0;
const CACHE_KEY='klik-ui-translation-cache-v1';
try{const savedCache=JSON.parse(localStorage.getItem(CACHE_KEY)||'{}');Object.keys(savedCache).slice(-500).forEach(k=>externalCache.set(k,savedCache[k]))}catch{}
const PRIVATE_SELECTOR='input,textarea,select,[contenteditable="true"],[data-user-content="true"],[data-private="true"],.message,.chat-message,.bubble,.product-description,.user-content,.profile-name,.shop-name,.product-title,.customer-name,.buyer-name,.seller-name,.conversation,.chat-thread,.message-list,.messages-list,.product h3,.product p,.product-card h3,.product-card p,.shophero h1,.shophero p,.shopitem h3,.shopitem p,.order h3,.order p,.contact-info b,.contact-info small,.notification-copy b,.notification-copy small,.price,.chat-messages,.profile-page,.profile-details,.shop-card,.store-card,.listing-card,.profile-card,.user-card,.order-card,.notification-item,.notification-body,.status-card,.feed-item,.post-card,.review-card,.comment,.description,[data-message],[data-product-description],[data-profile-field],script,style,noscript,svg,#klikLanguageOverlay,#klikLanguageLauncher,#klikLanguageNotice';
function normalizeUiText(value){return String(value||'').replace(/\s+/g,' ').trim()}
function translatePhrase(value,dict){let out=value;const keys=Object.keys(dict).sort((a,b)=>b.length-a.length);for(const key of keys){if(key&&out.includes(key))out=out.split(key).join(dict[key])}return out}
function exactTranslation(value,dict){const normalized=normalizeUiText(value);if(Object.prototype.hasOwnProperty.call(dict,value))return dict[value];if(Object.prototype.hasOwnProperty.call(dict,normalized))return dict[normalized];return null}
function googleTarget(){return GOOGLE_CODE[activeCode]||null}
function persistTranslationCache(){try{const o={};for(const [k,v] of [...externalCache.entries()].slice(-500))o[k]=v;localStorage.setItem(CACHE_KEY,JSON.stringify(o))}catch{}}
let translationQueue=Promise.resolve();const blockedTranslationTargets=new Set();
function translateBatch(target,items,run){
 translationQueue=translationQueue.then(async()=>{
  if(target!==googleTarget()||blockedTranslationTargets.has(target))return;
  const unique=[...new Set(items.map(x=>x.value).filter(x=>x&&x.length<=450))];if(!unique.length)return;
  const missing=unique.filter(v=>!externalCache.has(target+'|'+v));
  for(let i=0;i<missing.length;i+=10){
   const batch=missing.slice(i,i+10);
   try{
    const sourceTexts=batch.map(v=>ENGLISH_TO_FRENCH.get(v)||v);
    const r=await fetch('/api/translate/ui',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({target,texts:sourceTexts})});
    if(!r.ok){const error=new Error('TRANSLATION_UNAVAILABLE');error.status=r.status;throw error}
    const data=await r.json();if(!Array.isArray(data.translations)||data.translations.length!==batch.length)throw Error('BAD_TRANSLATION_RESPONSE');
    batch.forEach((v,j)=>{if(typeof data.translations[j]==='string'&&data.translations[j].trim())externalCache.set(target+'|'+v,data.translations[j])});if(data.providerBlocked){blockedTranslationTargets.add(target);break;}persistTranslationCache();
   }catch(e){
    if(e.status===429)showTranslationQuotaNotice();
    else console.warn('KLIK UI translation unavailable',e.message);
    return;
   }
  }
  if(target!==googleTarget())return;
  items.forEach(item=>{const translated=externalCache.get(target+'|'+item.value);if(!translated)return;try{if(item.kind==='text'){if(item.node.isConnected&&item.node.nodeValue===item.expected){translating=true;item.node.nodeValue=translated;translatedText.set(item.node,translated);queueMicrotask(()=>{translating=false})}}else if(item.node.isConnected&&item.node.getAttribute(item.attr)===item.expected){translating=true;item.node.setAttribute(item.attr,translated);translatedAttrs.get(item.node)[item.attr]=translated;queueMicrotask(()=>{translating=false})}}catch{}});
 }).catch(error=>console.warn('KLIK translation queue:',error.message));
 return translationQueue;
}

let setupNoticeShown=false;
function showTranslationQuotaNotice(){let n=document.getElementById('klikLanguageNotice');if(!n){n=document.createElement('div');n.id='klikLanguageNotice';n.style.cssText='position:fixed;z-index:1202;left:12px;right:12px;bottom:18px;max-width:520px;margin:auto;background:#172b43;color:#fff;padding:12px 15px;border-radius:12px;font:13px system-ui;box-shadow:0 6px 24px #0003';document.body.appendChild(n)}n.textContent='Limite gratuite de traduction atteinte pour aujourd’hui. Les expressions déjà traduites restent enregistrées sur cet appareil.';setTimeout(()=>n.remove(),7000)}
function showTranslationSetupNotice(){if(setupNoticeShown)return;setupNoticeShown=true;let n=document.getElementById('klikLanguageNotice');if(!n){n=document.createElement('div');n.id='klikLanguageNotice';n.style.cssText='position:fixed;z-index:1202;left:12px;right:12px;bottom:18px;max-width:520px;margin:auto;background:#172b43;color:#fff;padding:12px 15px;border-radius:12px;font:13px system-ui;box-shadow:0 6px 24px #0003';document.body.appendChild(n)}n.textContent='La langue est sélectionnée, mais la traduction automatique doit encore être activée par KLIK. Les conversations privées restent exclues.'}
function applyTranslation(){
 const target=googleTarget();const run=++translationRun;
 const dictCode=DICT_CODE[activeCode]||activeCode,dictionaries=typeof KLIK_TRANSLATIONS!=='undefined'?KLIK_TRANSLATIONS:{},dict=Object.assign({},BUILTIN_TRANSLATIONS[dictCode]||{},COMMON_TRANSLATIONS[dictCode]||{},dictionaries[dictCode]||{});
 const pending=[],root=document.body,walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;
 while((node=walker.nextNode())){
  if(!node.nodeValue.trim()||node.parentElement?.closest(PRIVATE_SELECTOR))continue;
  const current=node.nodeValue,original=originalText.has(node)&&current===translatedText.get(node)?originalText.get(node):current;
  if(original.length>1000)continue;originalText.set(node,original);
  const exact=exactTranslation(original,dict),greeting=original.startsWith('Bonjour, ');
  if(exact!==null||greeting||!target||target==='fr'){
   const built=exact!==null?exact:translatePhrase(original,dict);translatedText.set(node,built);
   if(current!==built){translating=true;node.nodeValue=built;queueMicrotask(()=>{translating=false})}
  }else{
   const cached=externalCache.get(target+'|'+original);
   if(cached){translatedText.set(node,cached);if(current!==cached){translating=true;node.nodeValue=cached;queueMicrotask(()=>{translating=false})}}
   else pending.push({kind:'text',node,value:original,expected:current});
  }
 }
 root.querySelectorAll('[placeholder],[title],[aria-label]').forEach(el=>{
  if(el.closest('[contenteditable="true"],[data-user-content="true"],[data-private="true"],.message,.chat-message,.bubble,.product-description,.user-content,.profile-name,.shop-name,.product-title,.customer-name,.buyer-name,.seller-name,.conversation,.chat-thread,.message-list,.messages-list,.product h3,.product p,.product-card h3,.product-card p,.shophero h1,.shophero p,.shopitem h3,.shopitem p,.order h3,.order p,.contact-info b,.contact-info small,.notification-copy b,.notification-copy small,.buyer-shop-card h3,.buyer-shop-card p,.seller-buyer-card h3,.seller-buyer-card p,.price,.chat-messages,.profile-page,.profile-details,.shop-card,.store-card,.listing-card,.profile-card,.user-card,.order-card,.notification-item,.notification-body,.status-card,.feed-item,.post-card,.review-card,.comment,.description,[data-message],[data-product-description],[data-profile-field]'))return;
  ['placeholder','title','aria-label'].forEach(attr=>{
   if(!el.hasAttribute(attr))return;
   let map=originalAttrs.get(el);if(!map){map={};originalAttrs.set(el,map)}
   let tm=translatedAttrs.get(el);if(!tm){tm={};translatedAttrs.set(el,tm)}
   const current=el.getAttribute(attr),original=map[attr]!==undefined&&current===tm[attr]?map[attr]:current;
   map[attr]=original;if(original.length>1000)return;
   const exact=exactTranslation(original,dict);
   if(exact!==null||!target||target==='fr'){
    const built=exact!==null?exact:translatePhrase(original,dict);tm[attr]=built;if(current!==built)el.setAttribute(attr,built);
   }else{
    const cached=externalCache.get(target+'|'+original);
    if(cached){tm[attr]=cached;if(current!==cached)el.setAttribute(attr,cached)}
    else pending.push({kind:'attr',node:el,attr,value:original,expected:current});
   }
  });
 });
 // Les textes privés, descriptions et champs personnels ne sont jamais envoyés au fournisseur.
 if(target&&target!=='fr'&&pending.length)translateBatch(target,pending,run);
}

function saved(){try{return localStorage.getItem(KEY)||'fra'}catch{return 'fra'}}
const launcher=document.createElement('button');
launcher.id='klikLanguageLauncher';launcher.type='button';launcher.textContent='🌐 Langue';
launcher.setAttribute('aria-label','Choisir la langue de KLIK');
launcher.style.cssText='position:fixed!important;right:12px!important;top:auto!important;bottom:calc(env(safe-area-inset-bottom,0px) + 150px)!important;left:auto!important;z-index:1099!important;display:none!important;visibility:hidden!important;opacity:0!important;pointer-events:none!important;align-items:center!important;justify-content:center!important;border:0!important;border-radius:999px!important;background:#172b43!important;color:#fff!important;padding:11px 15px!important;width:36px!important;max-width:36px!important;height:36px!important;min-height:36px!important;font:600 13px system-ui!important;box-shadow:0 4px 16px #0003!important;cursor:pointer!important;touch-action:manipulation!important';
const overlay=document.createElement('div');
overlay.id='klikLanguageOverlay';overlay.hidden=true;
overlay.style.cssText='position:fixed;inset:0;z-index:100502;background:#101d35b8;display:none;align-items:center;justify-content:center;padding:16px;box-sizing:border-box';
overlay.innerHTML='<section role="dialog" aria-modal="true" aria-labelledby="klikLanguageTitle" style="width:min(100%,480px);max-height:85vh;background:#fff;border-radius:20px;box-shadow:0 18px 60px #0005;display:flex;flex-direction:column;overflow:hidden;color:#17253a;font-family:system-ui"><header style="display:flex;align-items:center;justify-content:space-between;padding:18px 18px 12px;border-bottom:1px solid #e6ebf2"><div><h2 id="klikLanguageTitle" style="font-size:19px;margin:0 0 4px">Langue de KLIK</h2><p style="margin:0;color:#718097;font-size:13px">Choisissez la langue de l’interface KLIK.</p></div><button id="klikLanguageClose" type="button" aria-label="Fermer" style="border:0;background:#eef2f8;border-radius:50%;width:38px;height:38px;font-size:22px;color:#17253a">×</button></header><div style="padding:14px 16px 8px"><input id="klikLanguageSearch" type="search" placeholder="Rechercher une langue…" autocomplete="off" style="width:100%;box-sizing:border-box;border:1px solid #d7dfeb;border-radius:12px;padding:13px 14px;font:15px system-ui;outline-color:#315cf5"><p id="klikLanguageStatus" style="font-size:12px;color:#718097;margin:9px 2px 4px">Chargement des langues…</p></div><div id="klikLanguageResults" style="overflow:auto;padding:4px 12px 14px;min-height:100px"></div></section>';
const search=overlay.querySelector('#klikLanguageSearch');
const results=overlay.querySelector('#klikLanguageResults');
const status=overlay.querySelector('#klikLanguageStatus');
const closeButton=overlay.querySelector('#klikLanguageClose');
results.style.cssText='overflow:auto;padding:4px 12px 14px;min-height:100px';
const resultStyle=document.createElement('style');
resultStyle.textContent='#klikLanguageResults button{display:flex;width:100%;align-items:center;justify-content:space-between;gap:12px;text-align:left;border:1px solid #e6ebf2;background:#fff;color:#17253a;border-radius:11px;padding:12px;margin:4px 0;font:14px system-ui;cursor:pointer;touch-action:manipulation}#klikLanguageResults button:active{background:#edf2ff;border-color:#315cf5}#klikLanguageResults button small{color:#315cf5;font-weight:800}#klikLanguageOverlay[hidden]{display:none!important}';
document.head.appendChild(resultStyle);document.body.appendChild(overlay);document.body.appendChild(launcher);
// Le sélecteur reste conservé mais masqué derrière le menu du bouton Chrome.
launcher.hidden=true;
launcher.style.display='none';
launcher.setAttribute('aria-hidden','true');
function open(){overlay.hidden=false;overlay.style.display='flex';draw(search.value);setTimeout(()=>search.focus(),50)}
function close(){overlay.hidden=true;overlay.style.display='none'}
launcher.addEventListener('click',open);window.addEventListener('klik:open-language-selector',open);closeButton.addEventListener('click',close);
overlay.addEventListener('click',e=>{if(e.target===overlay)close()});
search.addEventListener('input',()=>draw(search.value));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!overlay.hidden)close()});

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
 const provider=googleTarget();note.textContent=provider?'Langue choisie : '+item[1]+'. KLIK traduit les libellés de l’interface progressivement et mémorise les résultats. Le quota gratuit du fournisseur peut limiter les nouvelles traductions. Aucun message privé ni contenu personnel n’est envoyé.':'Langue choisie : '+item[1]+'. Cette langue figure au catalogue, mais aucun moteur automatique n’est actuellement disponible pour elle. L’interface peut rester partiellement en français.';
 setTimeout(()=>note.remove(),6500);document.dispatchEvent(new CustomEvent('klik:languagechange',{detail:{code:activeCode,name:item[1]}}));
}
launcher.addEventListener('click',open);overlay.querySelector('#klikLanguageClose').addEventListener('click',close);
overlay.addEventListener('click',e=>{if(e.target===overlay)close()});search.addEventListener('input',()=>draw(search.value));
document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
let translationQueued=false;
const observer=new MutationObserver(()=>{if(translating||activeCode==='fra'||translationQueued)return;translationQueued=true;queueMicrotask(()=>{translationQueued=false;applyTranslation()})});
observer.observe(document.body,{childList:true,subtree:true,characterData:true});
function deviceLanguageCode(){
 // Le navigateur peut exposer plusieurs préférences. Un paramètre régional explicite
 // fr-BJ doit primer sur une préférence secondaire ou héritée d'une ancienne session.
 const preferences=Array.isArray(navigator.languages)&&navigator.languages.length
  ?navigator.languages:[navigator.language||navigator.userLanguage||''];
 const parsed=preferences.map(locale=>{
  const parts=String(locale).replace('_','-').split('-');
  return {base:(parts[0]||'').toLowerCase(),region:(parts.find(p=>/^[A-Za-z]{2}$/.test(p))||'').toUpperCase()};
 });
 const hasLanguage=code=>catalogue.some(item=>item[0]===code);
 // Priorité aux variantes explicitement liées au Bénin, notamment fr-BJ.
 if(parsed.some(x=>x.region==='BJ')&&hasLanguage('fra'))return 'fra';
 // Sinon, respecter l'ordre des langues préféré par le téléphone/navigateur.
 for(const item of parsed){
  const google=item.base==='zh'?'zh':item.base;
  const iso=GOOGLE_TO_ISO[google]||null;
  if(iso&&hasLanguage(iso))return iso;
 }
 // Dernier recours : région déduite du fuseau horaire si aucune langue n'est reconnue.
 try{
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const country=ZONE_COUNTRY[zone],target=COUNTRY_TARGET[country];
  const iso=target?(GOOGLE_TO_ISO[target]||null):null;
  if(iso&&hasLanguage(iso))return iso;
 }catch{}
 return 'fra';
}
fetch('/languages.json',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('catalogue indisponible');return r.json()}).then(data=>{
 catalogue=Array.isArray(data.languages)?data.languages:[];
 // Un choix manuel explicite reste prioritaire lors des prochaines ouvertures.
 const manual=(()=>{try{return localStorage.getItem('klik-language-choice')==='manual'?saved():null}catch{return null}})();
 const iso=manual||deviceLanguageCode();
 const selected=catalogue.find(x=>x[0]===iso)||catalogue.find(x=>x[0]==='fra')||null;
 if(selected){
  activeCode=selected[0];
  launcher.hidden=true;launcher.style.display='none';
  launcher.textContent='🌐 '+selected[1];
  document.documentElement.lang=GOOGLE_CODE[selected[0]]||selected[0];
  document.documentElement.dir=RTL.has(selected[0])?'rtl':'ltr';
  applyTranslation();
 }
 status.textContent='Langue détectée automatiquement depuis les préférences linguistiques de votre téléphone.';
}).catch(()=>{status.textContent='Impossible de charger les langues. Vérifiez votre connexion.'});
})();