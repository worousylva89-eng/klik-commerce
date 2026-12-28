'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseStockQuantity, isSafeTrackingUrl, isValidDateOnly } = require('../marketplace-validation');

test('stock quantities accept only whole numbers from 1 to 10000', () => {
  assert.equal(parseStockQuantity(undefined), 1);
  assert.equal(parseStockQuantity('7'), 7);
  assert.equal(parseStockQuantity(10000), 10000);
  for (const value of [0, -1, 10001, 1.5, 'abc', NaN, Infinity]) {
    assert.equal(parseStockQuantity(value), null, String(value));
  }
});

test('tracking URLs must be HTTPS and contain no embedded credentials', () => {
  assert.equal(isSafeTrackingUrl(''), true);
  assert.equal(isSafeTrackingUrl('https://tracking.example/parcel/123'), true);
  for (const value of ['http://tracking.example/123', 'javascript:alert(1)', '//tracking.example/123', 'https://user:pass@tracking.example/123', 'not a URL']) {
    assert.equal(isSafeTrackingUrl(value), false, value);
  }
});

test('delivery dates must be real ISO calendar dates', () => {
  assert.equal(isValidDateOnly(''), true);
  assert.equal(isValidDateOnly('2028-02-29'), true);
  assert.equal(isValidDateOnly('2027-02-29'), false);
  assert.equal(isValidDateOnly('2026-13-01'), false);
  assert.equal(isValidDateOnly('2026-04-31'), false);
  assert.equal(isValidDateOnly('26-04-01'), false);
});


test('CinetPay order eligibility matches supported seller country and currency', () => {
  const { isCinetPayOrderEligible } = require('../marketplace-validation');
  assert.equal(isCinetPayOrderEligible('BJ', 'XOF', true), true);
  assert.equal(isCinetPayOrderEligible('ci', 'xof', true), true);
  assert.equal(isCinetPayOrderEligible('CM', 'XAF', true), true);
  assert.equal(isCinetPayOrderEligible('GN', 'GNF', true), true);
  assert.equal(isCinetPayOrderEligible('CD', 'CDF', true), true);
  assert.equal(isCinetPayOrderEligible('BJ', 'EUR', true), false);
  assert.equal(isCinetPayOrderEligible('CM', 'XOF', true), false);
  assert.equal(isCinetPayOrderEligible('FR', 'XOF', true), false);
  assert.equal(isCinetPayOrderEligible('BJ', 'XOF', false), false);
  assert.equal(isCinetPayOrderEligible('NG', 'NGN', true), false);
});

test('circular-economy listing attributes are accepted and sanitized', () => {
  const { validCategoryAttributes } = require('../marketplace-validation');
  assert.deepEqual(validCategoryAttributes({
    'Type de réemploi': 'Occasion',
    'État de fonctionnement': 'Fonctionne parfaitement',
    'Accessoires inclus': 'Chargeur',
    'Raison du don ou de la vente': 'Je ne l’utilise plus'
  }), {
    'Type de réemploi': 'Occasion',
    'État de fonctionnement': 'Fonctionne parfaitement',
    'Accessoires inclus': 'Chargeur',
    'Raison du don ou de la vente': 'Je ne l’utilise plus'
  });
  assert.deepEqual(validCategoryAttributes({
    'Type de réparation': 'Écran',
    'Appareil ou équipement concerné': 'Téléphone',
    'Zone desservie': 'Cotonou',
    'Garantie proposée': '30 jours'
  }), {
    'Type de réparation': 'Écran',
    'Appareil ou équipement concerné': 'Téléphone',
    'Zone desservie': 'Cotonou',
    'Garantie proposée': '30 jours'
  });
  assert.deepEqual(validCategoryAttributes({'Type de réemploi': '  Don  '}), {'Type de réemploi': 'Don'});
  assert.equal(validCategoryAttributes({'Champ inconnu': 'valeur'}), null);
  assert.equal(validCategoryAttributes({'Type de réemploi': 'x'.repeat(101)}), null);
  const allowedKeys = ['Marque','Modèle','Année','Kilométrage (km)','Carburant','Transmission','Type de bien','Nombre de pièces','Surface (m²)','Meublé','Marque / fabricant','Modèle / référence','Stockage'];
  const tooMany = Object.fromEntries(allowedKeys.map(key => [key, 'x']));
  assert.equal(validCategoryAttributes(tooMany), null);
});


test('Marketplace generic category fields and legacy labels are accepted', () => {
  const { validCategoryAttributes } = require('../marketplace-validation');
  assert.deepEqual(validCategoryAttributes({
    'Marque / référence': 'Référence A12',
    'Détails utiles': 'Convient à plusieurs usages'
  }), {
    'Marque / référence': 'Référence A12',
    'Détails utiles': 'Convient à plusieurs usages'
  });
  assert.deepEqual(validCategoryAttributes({
    'Type de produit': 'Accessoire',
    'Autre précision': 'Compatible avec plusieurs modèles'
  }), {
    'Type de produit': 'Accessoire',
    'Autre précision': 'Compatible avec plusieurs modèles'
  });
});
