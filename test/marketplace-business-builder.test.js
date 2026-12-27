'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('public business builder is visible and guides visitors through three steps', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  assert.match(html, /id="openBusinessBuilder"/);
  assert.match(html, /id="businessBuilderPanel"/);
  assert.match(html, /data-business-step="1"/);
  assert.match(html, /data-business-step="2"/);
  assert.match(html, /data-business-step="3"/);
  assert.match(html, /businessBuilderNext/);
  assert.match(html, /businessBuilderBack/);
  assert.match(html, /businessBuilderWorkspaceMode/);
  assert.match(html, /businessBuilderExistingOrg/);
});

test('business builder creates a private workspace through the existing authenticated organization API', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  assert.match(html, /api\('\/marketplace\/procurement-organizations'/);
  assert.match(html, /country_code:\$\('businessBuilderCountry'\)\.value/);
  assert.match(html, /if\(!currentUser\)/);
  assert.match(html, /saveBusinessBuilderDraft\(\);\s*setBusinessBuilderStep\(1\);\s*\$\('businessBuilderAccountGate'\)\.classList\.remove\('hidden'\)/);
  assert.match(html, /businessBuilderAccountGate/);
  assert.match(html, /créez votre compte professionnel KLIK/);
  assert.match(html, /procurement-organizations\/mine/);
  assert.match(html, /WorkspaceMode.*existing/s);
  assert.match(html, /Vous en êtes le propriétaire/);
  assert.match(html, /Vos accès et votre rôle existants sont conservés/);
});


test('new entrepreneurs use the existing KLIK seller signup and return to the saved business draft', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  const app = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  assert.match(html, /register=business&amp;return=%2Fmarketplace/);
  assert.match(html, /klik_business_builder_draft/);
  assert.match(html, /resumeBusinessBuilder/);
  assert.ok(app.includes("get('register')==='business'"));
  assert.ok(app.includes('input[name="accountType"][value="seller"]'));
  assert.ok(app.includes("get('return')==='/marketplace'"));
  assert.ok(app.includes("shopName:accountType==='seller'?$('#shopname').value"));
});

test('business builder explains legal registration limits and does not activate payments', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  assert.match(html, /ne constitue pas une immatriculation légale/);
  assert.match(html, /aucun service externe ni paiement n’a été activé/);
  assert.match(html, /name="businessGoal"/);
  assert.match(html, /Votre première activité commence maintenant/);
  assert.match(html, /Préparer ma première annonce/);
  assert.match(html, /Créer ma première demande fournisseur/);
  assert.match(html, /filter\(el=>!el\.closest\('\.field'\)\?\.classList\.contains\('hidden'\)\)/);
});

test('each launched seller business receives a public storefront link with copy and share actions', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  assert.match(html, /procurement-organizations\/'.*public-link/s);
  assert.match(html, /ensureProcurementPublicProfile/);
  assert.match(html, /publicBusinessUrl=publicProfile/);
  assert.match(html, /businessBuilderCopyLink/);
  assert.match(html, /businessBuilderShareLink/);
  assert.match(html, /navigator\.clipboard\.writeText\(publicBusinessUrl\)/);
  assert.match(html, /navigator\.share\(\{title:publicBusinessName,text:publicActivityType==='business'\?'Découvrez mon business sur KLIK':'Découvrez mon entreprise sur KLIK',url:publicBusinessUrl\}\)/);
  assert.match(html, /Facebook, Instagram, TikTok, WhatsApp/);
  assert.match(html, /Chaque espace possède son propre lien/);
  assert.match(html, /data-procurement-org-action="public-copy"/);
  assert.match(html, /data-procurement-org-action="public-share"/);
  assert.match(html, /async function copyProcurementBusinessLink\(orgId\)/);
  assert.match(html, /async function shareProcurementBusiness\(orgId\)/);
  assert.match(html, /name="businessActivityType" value="enterprise"/);
  assert.match(html, /name="businessActivityType" value="business"/);
  assert.match(html, /activity_type:activityType/);
  assert.match(html, /businessBuilderDescription/);
  assert.match(html, /Une immatriculation n’est pas exigée pour lancer ce business sur KLIK/);
  assert.match(html, /getShareableProcurementBusiness\(orgId\)/);
});

test('business builder launches the first procurement request with the selected organization prefilled and role-gated', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  assert.match(html, /const canCreateProcurementRequest=\['owner','requester'\]\.includes\(orgRole\)/);
  assert.match(html, /async function startBusinessProcurement\(org,canCreate\)/);
  assert.match(html, /\$\('requestBuyerKind'\)\.value='business'/);
  assert.match(html, /select\.value=org\.id/);
  assert.match(html, /\$\('requestOrganization'\)\.value=org\.name/);
  assert.match(html, /Votre demande sera rattachée à /);
  assert.match(html, /Votre rôle actuel ne permet pas de publier une demande pour cet espace/);
});

test('business builder directs the first listing to the seller form without claiming it is an organization-owned catalogue', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  assert.match(html, /function startBusinessListing\(org\)/);
  assert.match(html, /Préparez votre première annonce/);
  assert.match(html, /profil vendeur ou votre boutique KLIK après validation/);
});

test('business onboarding draft survives both new signup and existing-account login', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  assert.match(html, /function saveBusinessBuilderDraft\(\)/);
  assert.match(html, /saveBusinessBuilderDraft\(\);\s*setBusinessBuilderStep\(1\);\s*\$\('businessBuilderAccountGate'\)/);
  assert.match(html, /async function restoreBusinessBuilderDraft\(\)/);
  assert.match(html, /await refreshMe\(\);await restoreBusinessBuilderDraft\(\)/);
  assert.match(html, /resumeBusinessBuilder\)await restoreBusinessBuilderDraft\(\)/);
  assert.match(html, /sessionStorage\.removeItem\('klik_business_builder_draft'\)/);
  assert.match(html, /workspaceMode:\$\('businessBuilderWorkspaceMode'\)\?\.value\|\|'new'/);
  assert.match(html, /existingOrgId:\$\('businessBuilderExistingOrg'\)\?\.value\|\|''/);
  assert.match(html, /draft\.existingOrgId&&\$\('businessBuilderExistingOrg'\)/);
});

test('Entrepreneur and PME are directly reachable from the main KLIK navigation', () => {
  const app = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  assert.match(app, /\['entrepreneur','Entrepreneur \/ PME'\]/);
  assert.match(app, /\['entrepreneur','🏢','Entrepreneur \/ PME'\]/);
  assert.match(app, /location\.assign\('\/marketplace'\)/);
  assert.match(html, /data-market-tab="pme">🏢 Espace PME \/ Approvisionnement/);
  assert.match(html, /id="pmeJourneyPanel"/);
  assert.match(html, /id="startPmeJourney"/);
  assert.match(html, /id="backToPmeJourney"/);
  assert.match(html, /const isPmeLanding=name==='pme'/);
  assert.match(html, /const isPmeWorkspace=name==='pme-workspace'/);
  assert.match(html, /window\.klikMarketplaceTab\?\.\('pme-workspace'\)/);
  assert.match(html, /journeyActive=isPmeLanding\|\|isPmeWorkspace/);
  assert.match(html, /id="marketplaceIntro"/);
  assert.match(html, /id="marketplaceNav"/);
  assert.match(html, /if\(resumeBusinessBuilder\)await restoreBusinessBuilderDraft\(\);if\(resumeBusinessBuilder&&!hasDraft\)await openBusinessBuilder\(\)/);
});

test('Entrepreneur and PME journeys open only after an explicit Marketplace button click and provide return navigation', () => {
  const app = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  assert.ok(app.includes("if(b.dataset.tab==='entrepreneur'){location.assign('/marketplace');return}"));
  assert.ok(!app.includes("location.assign('/marketplace?resumeBusinessBuilder=1')"));
  assert.match(html, /id="openBusinessBuilder">🚀 Créer mon entreprise \/ Lancer mon business/);
  assert.match(html, /id="closeBusinessBuilder">← Retour à Marketplace/);
  assert.match(html, /id="backFromPmeJourney">← Retour à Marketplace/);
  assert.match(html, /id="backPmeWorkspaceToMarketplace">← Retour à Marketplace/);
  assert.match(html, /backPmeWorkspaceToMarketplace.*classList\.toggle\('hidden',!isPmeWorkspace\)/s);
  assert.match(html, /backPmeWorkspaceToMarketplace.*klikMarketplaceTab\?\.\('browse'\)/s);
});


test('Marketplace initial load defers seller, order, PME and admin data until the relevant section is opened', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  const refresh = html.match(/async function refreshMe\(\)\{[^}]*\}/)?.[0] || '';
  assert.match(refresh, /api\('\/me'\)/);
  assert.doesNotMatch(refresh, /loadMine\(|loadMarketplaceOrders\(|loadMyRequests\(|loadAdmin\(/);
  assert.match(html, /if\(name==='sell'&&currentUser\)loadMine\(\)/);
  assert.match(html, /if\(name==='account'&&currentUser\)\{loadMine\(\);loadMarketplaceOrders\(\);loadAdmin\(\)/);
});

test('seller cockpit does not fetch private seller data automatically on every Marketplace visit', () => {
  const seller = fs.readFileSync(require.resolve('../public/marketplace-seller.js'), 'utf8');
  assert.match(seller, /currentUser\.accountType!=='seller'/);
  assert.doesNotMatch(seller, /window\.refreshMe=async function/);
  assert.doesNotMatch(seller, /\n  refresh\(\);\n\}\)\(\);/);
});

test('language catalogue uses its service-worker cache before network', () => {
  const sw = fs.readFileSync(require.resolve('../public/sw.js'), 'utf8');
  assert.match(sw, /url\.pathname==='\/languages\.json'/);
  assert.match(sw, /caches\.match\('\/languages\.json'\)\.then\(cached=>cached\|\|fetch\(request\)/);
});


test('enterprise and business public routes are distinct and visitors can create a buyer account', () => {
  const server = fs.readFileSync(require.resolve('../server.js'), 'utf8');
  const page = fs.readFileSync(require.resolve('../public/business.html'), 'utf8');
  const org = fs.readFileSync(require.resolve('../marketplace-procurement-org.js'), 'utf8');
  assert.match(server, /app\.get\('\/:activityType\(entreprise\|business\)\/:slug'/);
  assert.match(server, /activity_type=\$2/);
  assert.match(org, /activity_type text NOT NULL DEFAULT 'enterprise'/);
  assert.match(org, /description text NOT NULL DEFAULT ''/);
  assert.match(page, /\/?register=buyer&return=%2Fmarketplace/);
  assert.match(page, /Créer mon compte acheteur/);
  assert.match(page, /business\.activity_type==='business'/);
});

test('public buyer signup returns to Marketplace without reopening the entrepreneur builder', () => {
  const app = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  assert.match(app, /signupMode==='business',buyerSignup=signupMode==='buyer'/);
  assert.match(app, /const resume=new URLSearchParams\(location\.search\)\.get\('register'\)==='business';location\.replace\(resume\?'\/marketplace\?resumeBusinessBuilder=1':'\/marketplace'\)/);
});

test('enterprise and business spaces expose owner-only edit and guarded delete controls', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  const org = fs.readFileSync(require.resolve('../marketplace-procurement-org'), 'utf8');
  assert.match(html, /data-procurement-org-action="edit"/);
  assert.match(html, /data-procurement-org-action="delete"/);
  assert.match(html, /async function editProcurementOrganization/);
  assert.match(html, /async function deleteProcurementOrganization/);
  assert.match(html, /saisissez exactement/);
  assert.match(html, /o\.activity_type==='business'/);
  assert.match(org, /app\.put\('\/api\/marketplace\/procurement-organizations\/:id'/);
  assert.match(org, /app\.delete\('\/api\/marketplace\/procurement-organizations\/:id'/);
  assert.match(org, /Seul le propriétaire peut modifier cet espace/);
  assert.match(org, /Seul le propriétaire peut supprimer cet espace/);
  assert.match(org, /SET deleted_at=now\(\),public_profile_enabled=false/);
  assert.match(org, /o\.deleted_at IS NULL/);
  assert.match(org, /ADD COLUMN IF NOT EXISTS deleted_at timestamptz/);
});
