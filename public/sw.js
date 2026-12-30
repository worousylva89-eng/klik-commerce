const CACHE='klik-shell-v149-product-save-performance';
const SHELL=['/','/index.html','/style.css','/app.js','/manifest.webmanifest','/icon.svg','/language.js','/languages.json','/install.js','/klik-theme.css'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>clients.claim()))});
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/'))return;
 // The language catalogue is a large, rarely changing static file. Serve the
 // installed copy first instead of downloading ~243 KB on every app opening.
 if(url.pathname==='/languages.json'){
  event.respondWith(caches.match('/languages.json').then(cached=>cached||fetch(request).then(response=>{
   if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put('/languages.json',copy))}
   return response;
  })));
  return;
 }
 if(request.mode==='navigate'){
  event.respondWith(fetch(request).then(response=>{if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put('/index.html',copy))}return response}).catch(()=>caches.match('/index.html')));
  return;
 }
 if(SHELL.includes(url.pathname)){
  event.respondWith(fetch(request).then(response=>{
   if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(request,copy))}
   return response;
  }).catch(()=>caches.match(request).then(cached=>cached||caches.match(url.pathname))));
 }
});
self.addEventListener('push',event=>{let d={title:'KLIK · Nouveau message',body:'Vous avez reçu un nouveau message.',url:'/'};try{if(event.data)d=Object.assign(d,event.data.json())}catch{}event.waitUntil(Promise.all([self.registration.showNotification(d.title||'KLIK',{body:d.body||'Nouveau message',data:{url:d.url||'/'},tag:d.tag||'klik-message',renotify:!!d.renotify,icon:'/icon.svg',badge:'/icon.svg'}),self.registration.getNotifications().then(items=>('setAppBadge'in self.navigator)?self.navigator.setAppBadge(items.length+1).catch(()=>{}):undefined)]))});
self.addEventListener('notificationclick',event=>{event.notification.close();self.registration.getNotifications().then(items=>{if('setAppBadge'in self.navigator){if(items.length)self.navigator.setAppBadge(items.length).catch(()=>{});else self.navigator.clearAppBadge?.().catch(()=>{})}});const url=new URL(event.notification.data?.url||'/',self.location.origin).href;event.waitUntil((async()=>{const wins=await clients.matchAll({type:'window',includeUncontrolled:true});for(const w of wins){if(w.url.startsWith(self.location.origin)){await w.focus();if('navigate'in w)await w.navigate(url);return}}await clients.openWindow(url)})())});
