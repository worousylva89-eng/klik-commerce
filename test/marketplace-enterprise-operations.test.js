'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('enterprise operations migration creates isolated finance, client and document registers', () => {
  const source = fs.readFileSync(require.resolve('../marketplace-enterprise-operations'), 'utf8');
  for (const table of ['klik_enterprise_finance_entries','klik_enterprise_clients','klik_enterprise_documents']) {
    assert.match(source, new RegExp('CREATE TABLE IF NOT EXISTS ' + table));
    assert.match(source, new RegExp('organization_id uuid NOT NULL REFERENCES klik_procurement_organizations\\(id\\)'));
  }
  const migration = source.slice(source.indexOf('async function migrateEnterpriseOperations'), source.indexOf('function registerEnterpriseOperations'));
  assert.doesNotMatch(migration, /DROP TABLE|TRUNCATE|DELETE FROM/);
});

test('enterprise operation routes are authenticated and membership scoped', () => {
  const source = fs.readFileSync(require.resolve('../marketplace-enterprise-operations'), 'utf8');
  for (const route of ['/workspace','/finance','/clients','/documents']) {
    assert.ok(source.includes("':id" + route) || source.includes("/:id" + route) || source.includes("organizations/:id" + route));
  }
  assert.match(source, /app\.get\('\/api\/marketplace\/procurement-organizations\/:id\/workspace', auth/);
  assert.match(source, /app\.post\('\/api\/marketplace\/procurement-organizations\/:id\/finance', auth/);
  assert.match(source, /app\.post\('\/api\/marketplace\/procurement-organizations\/:id\/clients', auth/);
  assert.match(source, /app\.post\('\/api\/marketplace\/procurement-organizations\/:id\/documents', auth/);
  assert.match(source, /Cache-Control', 'private, no-store/);
  assert.match(source, /role\(req, res, req\.params\.id, \['owner'\]\)/);
});

test('finance entries are positive and currency-separated; documents are metadata-only', () => {
  const source = fs.readFileSync(require.resolve('../marketplace-enterprise-operations'), 'utf8');
  assert.match(source, /amount\\s*>\\s*0/);
  assert.match(source, /CURRENCIES = \/\^\[A-Z\]\{3\}\$\//);
  assert.match(source, /uploads_enabled: false/);
  assert.match(source, /Les écritures financières sont saisies manuellement/);
});
