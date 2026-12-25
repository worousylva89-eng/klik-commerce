'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('circular-economy category chips have matching filter options', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  const filter = html.match(/<select id="category">([\s\S]*?)<\/select>/);
  assert.ok(filter, 'Marketplace category filter exists');
  for (const category of ['Seconde vie &amp; réemploi', 'Dons gratuits', 'Réparation &amp; entretien']) {
    assert.ok(filter[1].includes(category), 'Filter must include ' + category);
    assert.ok(html.includes('data-market-category="' + category + '"'), 'Category chip must exist for ' + category);
  }
});
