'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
test('repair requests can be described and receive service quotes', () => {
 const html=fs.readFileSync(require.resolve('../public/marketplace.html'),'utf8');
 assert.match(html, /Je recherche un produit ou un service/);
 assert.match(html, /Réparation &amp; entretien/);
 assert.match(html, /Proposer un devis \/ service/);
 assert.match(html, /Montant du devis/);
 assert.match(html, /Diagnostic provisoire, intervention prévue, pièces incluses, délai, déplacement et garantie éventuelle/);
});
