/* KLIK PWA installation helper — shared by every public entry point. */
(function(){
  'use strict';
  let deferredPrompt=null, panel=null;
  const installed=()=>window.matchMedia('(display-mode: standalone)').matches||
    window.navigator.standalone===true;
  const isIOS=()=>/iphone|ipad|ipod/i.test(navigator.userAgent)&&!window.MSStream;
  const isAndroid=()=>/android/i.test(navigator.userAgent);
  function remove(){if(panel){panel.remove();panel=null}}
  function instructions(){
    const overlay=document.createElement('div');
    overlay.id='klikInstallInstructions';
    overlay.style.cssText='position:fixed;inset:0;z-index:10002;background:#111827aa;display:grid;place-items:center;padding:18px;font:15px system-ui';
    const card=document.createElement('section');
    card.style.cssText='width:min(100%,430px);background:#fff;color:#20243a;border-radius:20px;padding:22px;box-shadow:0 18px 60px #0005;line-height:1.5';
    const title=document.createElement('h2');title.textContent='Installer KLIK sur votre appareil';title.style.cssText='margin:0 0 10px;font-size:21px';
    const intro=document.createElement('p');intro.textContent='KLIK est une application web installable. Suivez les étapes correspondant à votre appareil.';
    const steps=document.createElement('ol');steps.style.cssText='padding-left:22px;margin:12px 0';
    const items=isIOS()
      ?['Ouvrez ce lien dans Safari.','Appuyez sur le bouton Partager.','Choisissez « Sur l’écran d’accueil », puis « Ajouter ».']
      :isAndroid()
      ?['Ouvrez directement le lien KLIK dans Google Chrome (pas en navigation privée).','Appuyez sur le menu ⋮ en haut à droite.','Choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil ».','Confirmez avec « Installer » ou « Ajouter ».']
      :['Ouvrez KLIK dans Google Chrome ou Microsoft Edge.','Ouvrez le menu du navigateur.','Choisissez « Installer KLIK » ou « Installer cette application ».'];
    items.forEach(t=>{const li=document.createElement('li');li.textContent=t;li.style.margin='8px 0';steps.append(li)});
    const note=document.createElement('p');note.textContent=isAndroid()?'Si l’option n’apparaît pas, actualisez la page, vérifiez que Chrome est à jour et réessayez depuis le menu ⋮.':'Si l’option n’apparaît pas, vérifiez que votre navigateur prend en charge l’installation des applications web.';
    note.style.cssText='font-size:13px;color:#68738a;margin:12px 0';
    const close=document.createElement('button');close.type='button';close.textContent='Compris';close.style.cssText='width:100%;border:0;border-radius:12px;padding:12px;background:#5533c7;color:#fff;font-weight:800';
    close.addEventListener('click',()=>overlay.remove());
    card.append(title,intro,steps,note,close);overlay.append(card);
    overlay.addEventListener('click',e=>{if(e.target===overlay)overlay.remove()});
    document.body.append(overlay);
  }
  function show(){
    if(installed()||panel||!document.body)return;
    panel=document.createElement('aside');panel.id='klikInstallHelp';
    panel.style.cssText='position:fixed;z-index:10001;left:12px;right:12px;bottom:calc(14px + env(safe-area-inset-bottom));max-width:540px;margin:auto;background:linear-gradient(110deg,#352078,#5533c7,#078f83);color:#fff;padding:12px 14px;border-radius:17px;box-shadow:0 10px 32px #17122c44;display:flex;align-items:center;gap:11px;font:14px system-ui';
    const mark=document.createElement('span');mark.textContent='K';mark.style.cssText='flex:0 0 38px;height:38px;display:grid;place-items:center;border-radius:11px;background:#fff;color:#5533c7;font-size:22px;font-weight:900';
    const copy=document.createElement('span');copy.style.cssText='flex:1;min-width:0';const strong=document.createElement('strong');strong.textContent='Emportez KLIK partout';strong.style.display='block';const small=document.createElement('small');small.textContent='Ajoutez KLIK à l’écran d’accueil pour y accéder rapidement.';small.style.cssText='display:block;opacity:.9;margin-top:2px';copy.append(strong,small);
    const action=document.createElement('button');action.type='button';action.textContent=deferredPrompt?'Installer':'Comment faire ?';action.style.cssText='border:0;border-radius:11px;background:#fff;color:#352078;padding:11px 12px;font-weight:850;white-space:nowrap';
    action.addEventListener('click',async()=>{
      if(deferredPrompt){
        const event=deferredPrompt;deferredPrompt=null;action.disabled=true;action.textContent='Ouverture…';
        try{await event.prompt();const choice=await event.userChoice;if(choice&&choice.outcome==='accepted')remove();else{action.disabled=false;action.textContent='Comment faire ?'}}
        catch(error){console.warn('KLIK install prompt:',error);action.disabled=false;action.textContent='Comment faire ?'}
      }else instructions();
    });
    const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Fermer');close.style.cssText='border:0;background:transparent;color:#fff;font-size:23px;padding:2px 4px';
    close.addEventListener('click',remove);panel.append(mark,copy,action,close);document.body.append(panel);
  }
  window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();deferredPrompt=event;document.getElementById('klikInstallPrompt')?.remove();if(panel){const b=panel.querySelector('button');if(b)b.textContent='Installer'}else show()});
  window.addEventListener('appinstalled',remove);
  if('serviceWorker'in navigator&&location.protocol==='https:'){
    window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(e=>console.warn('KLIK service worker:',e)));
  }
  const start=()=>window.setTimeout(show,1400);
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();