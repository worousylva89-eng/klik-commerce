'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getCinetPayConfig,
  hashNotifyToken,
  verifyNotifyTokenHash,
  isCinetPayPaymentUrl,
  makeMerchantTransactionId,
  splitBuyerName
} = require('../cinetpay');

function withEnv(values, fn) {
  const old = {};
  for (const key of Object.keys(values)) {
    old[key] = process.env[key];
    if (values[key] === undefined) delete process.env[key];
    else process.env[key] = values[key];
  }
  try { fn(); }
  finally {
    for (const key of Object.keys(values)) {
      if (old[key] === undefined) delete process.env[key];
      else process.env[key] = old[key];
    }
  }
}

test('CinetPay remains disabled when test credentials are absent', () => {
  withEnv({ CINETPAY_API_KEY: undefined, CINETPAY_API_PASSWORD: undefined, CINETPAY_ENV: undefined }, () => {
    assert.equal(getCinetPayConfig().enabled, false);
  });
});

test('legacy generic credentials can enable only the Benin sandbox account', () => {
  withEnv({ CINETPAY_API_KEY: 'sk_test_example', CINETPAY_API_PASSWORD: 'sandbox-password', CINETPAY_ENV: 'sandbox', CINETPAY_COUNTRY_CODE: 'BJ' }, () => {
    assert.deepEqual(getCinetPayConfig(), { enabled: true, environment: 'sandbox', countryCode: 'BJ', currency: 'XOF' });
  });
});

test('production keys and unsupported legacy non-Benin credentials are rejected', () => {
  withEnv({ CINETPAY_API_KEY: 'sk_live_example', CINETPAY_API_PASSWORD: 'secret', CINETPAY_ENV: 'production', CINETPAY_COUNTRY_CODE: 'BJ' }, () => {
    assert.equal(getCinetPayConfig().enabled, false);
  });
  withEnv({ CINETPAY_API_KEY: 'sk_test_example', CINETPAY_API_PASSWORD: 'secret', CINETPAY_ENV: 'sandbox', CINETPAY_COUNTRY_CODE: 'CI' }, () => {
    assert.equal(getCinetPayConfig().enabled, false);
  });
});

test('webhook notify tokens are hashed and compared safely', () => {
  const hash = hashNotifyToken('a-long-random-notify-token');
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.equal(verifyNotifyTokenHash(hash, 'a-long-random-notify-token'), true);
  assert.equal(verifyNotifyTokenHash(hash, 'wrong-token'), false);
  assert.equal(verifyNotifyTokenHash(null, 'anything'), false);
});

test('payment redirects must use an HTTPS CinetPay host', () => {
  assert.equal(isCinetPayPaymentUrl('https://checkout.cinetpay.com/pay/123'), true);
  assert.equal(isCinetPayPaymentUrl('http://checkout.cinetpay.com/pay/123'), false);
  assert.equal(isCinetPayPaymentUrl('https://evil.example/pay/123'), false);
});

test('merchant transaction references are unique-format and within provider limits', () => {
  const a = makeMerchantTransactionId();
  const b = makeMerchantTransactionId();
  assert.match(a, /^KLK[A-Z0-9]+$/);
  assert.ok(a.length <= 30);
  assert.notEqual(a, b);
});

test('buyer name must contain first and last names', () => {
  assert.deepEqual(splitBuyerName('Jean Dupont'), { firstName: 'Jean', lastName: 'Dupont' });
  assert.equal(splitBuyerName('Sylva'), null);
  assert.equal(splitBuyerName('A B'), null);
});

const { parseStockQuantity, isSafeTrackingUrl, isValidDateOnly } = require('../marketplace-validation');
test('Marketplace stock quantities are bounded positive integers', () => {
  assert.equal(parseStockQuantity(undefined), 1); assert.equal(parseStockQuantity('4'), 4);
  assert.equal(parseStockQuantity(0), null); assert.equal(parseStockQuantity(-1), null);
  assert.equal(parseStockQuantity(1.5), null); assert.equal(parseStockQuantity(10001), null);
});
test('Marketplace tracking links must be HTTPS and contain no embedded credentials', () => {
  assert.equal(isSafeTrackingUrl('https://carrier.example/track/123'), true); assert.equal(isSafeTrackingUrl(''), true);
  assert.equal(isSafeTrackingUrl('http://carrier.example/track/123'), false);
  assert.equal(isSafeTrackingUrl('javascript:alert(1)'), false);
  assert.equal(isSafeTrackingUrl('https://user:pass@carrier.example/track'), false);
});
test('Marketplace estimated delivery accepts real ISO calendar dates only', () => {
  assert.equal(isValidDateOnly('2027-01-05'), true); assert.equal(isValidDateOnly('2027-02-29'), false);
  assert.equal(isValidDateOnly('2027-13-01'), false); assert.equal(isValidDateOnly('05/01/2027'), false);
  assert.equal(isValidDateOnly(''), true);
});
