'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('business spaces have a distinct professional dashboard identity', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  assert.match(html, /o\.activity_type==='business'\?'Espace business':'Espace entreprise'/);
  assert.match(html, /o\.activity_type==='business'\?'Gestion de votre business':'Gestion de votre entreprise'/);
  assert.match(html, /Un espace simple pour organiser votre activité, vos ventes, vos clients et vos dépenses\./);
});

test('launch result offers direct access to the business management workspace', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  assert.match(html, /id="businessBuilderOpenWorkspace">Accéder à mon espace de gestion/);
  assert.match(html, /businessBuilderOpenWorkspace.*?loadProcurementOrganizations\(\).*?showEnterpriseWorkspace\(org\.id\)/s);
  assert.match(html, /id="businessBuilderOpenPage"/);
  assert.match(html, /id="businessBuilderCopyLink"/);
  assert.match(html, /id="businessBuilderShareLink"/);
});

test('business management uses the same operational dashboard routes as enterprise', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  for (const kind of ['overview','members','finance','catalogue','orders','clients','documents','permissions','approvals','settings','public']) {
    assert.ok(html.includes('data-procurement-dashboard="' + kind + '"'), 'missing dashboard tile ' + kind);
    assert.ok(html.includes("kind==='" + kind + "'"), 'missing dashboard route ' + kind);
  }
});
