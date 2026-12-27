'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('every professional dashboard tile has a real navigation handler', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  for (const kind of ['overview','members','finance','catalogue','orders','clients','documents','permissions','approvals','settings','public']) {
    assert.ok(html.includes('data-procurement-dashboard="' + kind + '"'), 'missing tile ' + kind);
    assert.ok(html.includes("kind==='" + kind + "'"), 'missing click route ' + kind);
  }
  for (const placeholder of ['Catalogue KLIK à relier','Suivi commercial à relier','Répertoire professionnel à venir','Gestion documentaire à venir']) {
    assert.ok(!html.includes(placeholder), 'placeholder remains: ' + placeholder);
  }
});

test('professional workspace sections provide return navigation and working actions', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  for (const action of ['data-enterprise-back','data-enterprise-finance-add','data-enterprise-client-add','data-enterprise-document-add','data-enterprise-spend-policy','data-enterprise-edit','data-enterprise-public-settings']) {
    assert.ok(html.includes(action), 'missing action ' + action);
  }
  assert.match(html, /window\.klikMarketplaceTab\?\.\('sell'\)/);
  assert.match(html, /window\.klikMarketplaceTab\?\.\('account'\)/);
  assert.match(html, /showProcurementApprovals\(id\)/);
  assert.match(html, /showProcurementOrganizationSettings\(id\)/);
});
