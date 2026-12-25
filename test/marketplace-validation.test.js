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
