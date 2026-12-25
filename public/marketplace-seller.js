/* KLIK Marketplace — seller cockpit
 * Adds a seller-first overview using existing authenticated Marketplace APIs.
 * No new permissions, schema, payment flow, or stock mutation is introduced.
 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = (value, currency) => {
    try { return new Intl.NumberFormat(navigator.language || 'fr-FR', {style:'currency',currency,maximumFractionDigits:2}).format(Number(value)||0); }
    catch { return (Number(value)||0).toLocaleString()+' '+currency; }
  };
  const style = document.createElement('style');
  style.textContent = `
    #sellerCockpit{margin:14px 0 18px;padding:16px;border:1px solid #ded5f6;border-radius:19px;background:linear-gradient(135deg,#f6f1ff,#fff 55%,#eafaf7)}
    #sellerCockpit .sc-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}\n    #sellerCockpit .sc-head-actions{display:flex;gap:8px;flex-wrap:wrap}\n    #sellerCockpit .sc-head-actions button{font-size:12px}
    #sellerCockpit h3{margin:0 0 4px;color:#34236e;font-size:19px}
    #sellerCockpit p{margin:4px 0;color:#68738a;font-size:13px}
    #sellerCockpit .sc-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;margin:14px 0}
    #sellerCockpit .sc-stat{padding:12px;border:1px solid #e8e2f5;border-radius:14px;background:#fff;min-width:0}
    #sellerCockpit .sc-stat b{display:block;font-size:23px;color:#443080;overflow-wrap:anywhere}
    #sellerCockpit .sc-stat span{display:block;font-size:12px;color:#68738a;margin-top:3px}
    #sellerCockpit .sc-bottom{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-top:10px;border-top:1px solid #e8e2f5}
    #sellerCockpit .sc-checks{display:flex;gap:8px;flex-wrap:wrap}
    #sellerCockpit .sc-check{font-size:12px;padding:7px 9px;border-radius:999px;background:#fff;border:1px solid #e8e2f5;color:#51466e}
    #sellerCockpit .sc-check.done{background:#e8f8f1;border-color:#bce8d2;color:#176b49}
    #sellerCockpit .sc-revenue{font-size:12px;color:#51466e}
    #sellerCockpit .sc-empty{padding:11px;border-radius:12px;background:#fff;color:#68738a;font-size:13px}
    #sellerCockpit .sc-stock-alert{margin-top:12px;padding:12px;border:1px solid #f0dfb7;border-radius:13px;background:#fffaf0}
    #sellerCockpit .sc-stock-alert>strong{display:block;color:#77531b;margin-bottom:7px;font-size:13px}
    #sellerCockpit .sc-stock-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 0;border-top:1px solid #f1e8d4;font-size:12px}
    #sellerCockpit .sc-stock-row span{flex:1;min-width:100px;overflow-wrap:anywhere}
    #sellerCockpit .sc-stock-row b{color:#77531b;white-space:nowrap}
    #sellerCockpit .sc-stock-row button{padding:6px 9px;font-size:11px}
    @media(max-width:650px){#sellerCockpit{padding:12px}#sellerCockpit .sc-grid{grid-template-columns:repeat(2,minmax(0,1fr))}#sellerCockpit .sc-stat b{font-size:21px}}
  `;
  document.head.append(style);

  async function api(path) {
    const response = await fetch('/api'+path, {credentials:'same-origin',headers:{Accept:'application/json'}});
    let data={}; try { data=await response.json(); } catch {}
    if (!response.ok) throw new Error(data.error || 'Chargement impossible');
    return data;
  }

  function ensurePanel() {
    const panel=$('sellerPanel');
    if (!panel) return null;
    let root=$('sellerCockpit');
    if (!root) {
      root=document.createElement('section');
      root.id='sellerCockpit';
      root.setAttribute('aria-live','polite');
      const form=$('listingForm');
      panel.insertBefore(root, form || $('loginBox') || panel.firstChild);
    }
    return root;
  }

  function render(listings, orders) {
    const root=ensurePanel(); if(!root) return;
    const mine=(listings||[]);
    const sales=(orders||[]).filter(o=>o.my_role==='seller');
    const published=mine.filter(x=>x.status==='approved' && x.availability!=='sold').length;
    const waiting=mine.filter(x=>['pending','needs_changes'].includes(x.status)).length;
    const pending=sales.filter(x=>x.status==='pending').length;
    const lowStock=mine.filter(x=>x.status==='approved' && x.availability==='available' && Number(x.stock_quantity)>0 && Number(x.stock_quantity)<=3);
    const outOfStock=mine.filter(x=>x.status==='approved' && (Number(x.stock_quantity)<=0 || x.availability==='sold'));
    const processing=sales.filter(x=>['accepted','preparing','ready','shipped','delivered'].includes(x.status)).length;
    const completed=sales.filter(x=>x.status==='completed');
    const totals=new Map();
    completed.forEach(o=>totals.set(o.currency,(totals.get(o.currency)||0)+Number(o.total||0)));
    const revenue=[...totals].map(([currency,total])=>money(total,currency)).join(' · ') || 'Aucune vente terminée';
    const hasListings=mine.length>0;
    const hasApproved=mine.some(x=>x.status==='approved');
    const hasSales=sales.length>0;
    root.innerHTML=`
      <div class="sc-head">
        <div><h3>Votre tableau de bord vendeur</h3><p>Suivez vos annonces, traitez les commandes et développez vos ventes depuis KLIK.</p></div>
        <div class="sc-head-actions"><button type="button" id="scAddProduct">＋ Ajouter un produit</button><button type="button" id="scOpenOrders" class="secondary">Gérer mes commandes →</button></div>
      </div>
      <div class="sc-grid">
        <div class="sc-stat"><b>${published}</b><span>Annonces publiées</span></div>
        <div class="sc-stat"><b>${waiting}</b><span>Annonces à suivre</span></div>
        <div class="sc-stat"><b>${pending}</b><span>Commandes à traiter</span></div>
        <div class="sc-stat"><b>${processing}</b><span>Ventes en cours</span></div>
        <div class="sc-stat"><b>${lowStock.length}</b><span>Stocks faibles</span></div>
        <div class="sc-stat"><b>${outOfStock.length}</b><span>Produits épuisés</span></div>
      </div>
      <div class="sc-bottom">
        <div><strong>Ventes confirmées</strong><p class="sc-revenue">${esc(revenue)}</p></div>
        <div class="sc-checks">
          <span class="sc-check ${hasListings?'done':''}">${hasListings?'✓':'1.'} Première annonce</span>
          <span class="sc-check ${hasApproved?'done':''}">${hasApproved?'✓':'2.'} Publication validée</span>
          <span class="sc-check ${hasSales?'done':''}">${hasSales?'✓':'3.'} Première commande</span>
        </div>
      </div>
      ${pending?'<p class="sc-empty">Vous avez '+pending+' commande(s) en attente. Ouvrez « Gérer mes commandes » pour les accepter ou les refuser rapidement.</p>':''}
      ${lowStock.length?'<div class="sc-stock-alert"><strong>À réapprovisionner</strong><div>'+lowStock.slice(0,5).map(x=>'<div class="sc-stock-row"><span>'+esc(x.title)+'</span><b>'+Number(x.stock_quantity)+' restant(s)</b><button type="button" data-sc-edit="'+esc(x.id)+'">Mettre à jour</button></div>').join('')+'</div></div>':''}
      ${outOfStock.length?'<p class="sc-empty">'+outOfStock.length+' produit(s) épuisé(s) ou marqué(s) comme vendu(s). Modifiez leur stock pour reprendre les ventes si nécessaire.</p>':''}
    `;
    const add=$('scAddProduct');
    if(add) add.addEventListener('click',()=>{const form=$('listingForm');if(form)form.scrollIntoView({behavior:'smooth',block:'start'});setTimeout(()=>{const title=$('title');if(title)title.focus({preventScroll:true})},350)});
    const button=$('scOpenOrders');
    if(button) button.addEventListener('click',()=>{
      const tab=document.querySelector('[data-market-tab="account"]');
      if(tab) tab.click();
      const target=$('marketOrders');
      if(target) target.scrollIntoView({behavior:'smooth',block:'start'});
    });
  }

  let refreshInFlight=false;
  async function refresh() {
    if(refreshInFlight) return;
    if(typeof currentUser!=='undefined' && !currentUser) { const root=ensurePanel(); if(root) root.innerHTML='<div class="sc-empty">Connectez-vous pour accéder à votre espace vendeur et suivre vos ventes.</div>'; return; }
    refreshInFlight=true;
    try {
      const [mine,orders]=await Promise.all([api('/marketplace/mine'),api('/marketplace/orders')]);
      render(mine.listings||[],orders.orders||[]);
    } catch(error) {
      const root=ensurePanel();
      if(root) root.innerHTML='<div class="sc-empty">Votre tableau de bord vendeur sera disponible après connexion à KLIK.</div>';
    } finally { refreshInFlight=false; }
  }

  // Wrap existing refresh points so the cockpit stays synchronized with the app.
  if (typeof window.loadMine==='function') {
    const original=window.loadMine;
    window.loadMine=async function(...args){const result=await original.apply(this,args);await refresh();return result;};
  }
  if (typeof window.loadMarketplaceOrders==='function') {
    const original=window.loadMarketplaceOrders;
    window.loadMarketplaceOrders=async function(...args){const result=await original.apply(this,args);await refresh();return result;};
  }
  document.addEventListener('click',event=>{
    const edit=event.target.closest('[data-sc-edit]');
    if(edit){if(typeof window.beginEdit==='function')window.beginEdit(edit.dataset.scEdit);else if(typeof beginEdit==='function')beginEdit(edit.dataset.scEdit);return;}
    if(event.target.closest('[data-market-tab="sell"]')) refresh();
    if(event.target.closest('[data-market-tab="account"]')) refresh();
  });
  // The original page starts its first account refresh before this enhancement loads.
  if (typeof window.refreshMe==='function') {
    const original=window.refreshMe;
    window.refreshMe=async function(...args){const result=await original.apply(this,args);await refresh();return result;};
  }
  refresh();
})();