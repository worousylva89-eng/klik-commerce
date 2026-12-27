'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { slugBase } = require('../marketplace-procurement-public');

test('public business slug is readable, normalized and bounded', () => {
  assert.equal(slugBase('Épicerie du Marché'), 'epicerie-du-marche');
  assert.equal(slugBase('  Atelier / Central  '), 'atelier-central');
  assert.equal(slugBase('東京'), 'entreprise');
  assert.ok(slugBase('x'.repeat(100)).length <= 48);
});

test('organization public profile migration is additive and keeps each public slug unique', () => {
  const source = fs.readFileSync(require.resolve('../marketplace-procurement-public'), 'utf8');
  assert.match(source, /ADD COLUMN IF NOT EXISTS public_slug text/);
  assert.match(source, /ADD COLUMN IF NOT EXISTS public_profile_enabled boolean NOT NULL DEFAULT false/);
  assert.match(source, /CREATE UNIQUE INDEX IF NOT EXISTS klik_procurement_organizations_public_slug_idx/);
  assert.doesNotMatch(source.slice(source.indexOf('async function migrateProcurementPublicProfiles'), source.indexOf('function registerProcurementPublicProfiles')), /DROP TABLE|TRUNCATE|DELETE FROM/);
});

test('public link management is owner-only and private link metadata is not cached', () => {
  const source = fs.readFileSync(require.resolve('../marketplace-procurement-public'), 'utf8');
  assert.match(source, /function requireOwner/);
  assert.match(source, /member\.rows\[0\]\.role !== 'owner'/);
  assert.match(source, /res\.set\('Cache-Control', 'no-store'\)/);
  assert.match(source, /private, no-store/);
  assert.match(source, /SELECT name,sector,country_code,activity_type,description FROM klik_procurement_organizations WHERE public_slug=\$1 AND public_profile_enabled=true/);
  assert.match(source, /public_url: publicOrigin \? new URL\(publicPath, publicOrigin\)\.toString\(\) : null/);
  assert.doesNotMatch(source, /SELECT \* FROM klik_procurement_organizations/);
});

test('public business page renders safely and offers copy and native share actions', () => {
  const html = fs.readFileSync(require.resolve('../public/business.html'), 'utf8');
  assert.match(html, /api\/marketplace\/public-business/);
  assert.match(html, /title\.textContent=business\.name/);
  assert.match(html, /navigator\.clipboard\.writeText\(url\)/);
  assert.match(html, /navigator\.share\(\{title:business\.name/);
  assert.match(html, /espaces d’approvisionnement, les commandes et les informations des collaborateurs restent privés/);
});

test('Marketplace registers and runs the organization public profile migration', () => {
  const source = fs.readFileSync(require.resolve('../marketplace'), 'utf8');
  assert.match(source, /registerProcurementPublicProfiles\(app, \{ pool, auth \}\)/);
  assert.match(source, /await migrateProcurementPublicProfiles\(pool\)/);
  const server = fs.readFileSync(require.resolve('../server'), 'utf8');
  assert.match(server, /app\.get\('\/b\/:slug'/);
});

test('public business pages expose social preview metadata and use server-rendered business identity', () => {
  const html = fs.readFileSync(require.resolve('../public/business.html'), 'utf8');
  const server = fs.readFileSync(require.resolve('../server'), 'utf8');
  assert.match(html, /property="og:title" content="__BUSINESS_TITLE__"/);
  assert.match(html, /property="og:description" content="__BUSINESS_DESCRIPTION__"/);
  assert.match(html, /property="og:url" content="__BUSINESS_URL__"/);
  assert.match(server, /app\.get\('\/b\/:slug',async\(req,res\)=>/);
  assert.match(server, /app\.get\('\/:activityType\(entreprise\|business\)\/:slug'/);
  assert.match(server, /public_profile_enabled=true/);
  assert.match(server, /escapeMeta/);
  assert.match(server, /Cache-Control','no-store/);
});

test('Marketplace verifies public page activation and only exposes the canonical API URL', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  assert.match(html, /async function ensureProcurementPublicProfile/);
  assert.match(html, /profile=await api\(endpoint\)/);
  assert.match(html, /if\(!profile\.enabled\)throw Error/);
  assert.match(html, /publicBusinessUrl=publicProfile/);
  assert.match(html, /Activation du lien public KLIK/);
  assert.doesNotMatch(html, /publicProfile\.public_url\|\|location\.origin/);
});

test('archived enterprise and business pages cannot be opened or managed publicly', () => {
  const org = fs.readFileSync(require.resolve('../marketplace-procurement-org'), 'utf8');
  const pub = fs.readFileSync(require.resolve('../marketplace-procurement-public'), 'utf8');
  assert.match(org, /ADD COLUMN IF NOT EXISTS deleted_at timestamptz/);
  assert.match(org, /o\.deleted_at IS NULL/);
  assert.match(org, /SET deleted_at=now\(\),public_profile_enabled=false/);
  assert.match(pub, /o\.deleted_at IS NULL/);
  assert.match(pub, /deleted_at IS NULL/);
});
