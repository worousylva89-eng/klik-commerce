'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getCinetPayConfig, CINETPAY_COUNTRY_CURRENCIES } = require('../cinetpay');
const { CINETPAY_CURRENCIES_BY_COUNTRY } = require('../marketplace-validation');

test('CinetPay stays disabled when test credentials are absent', () => {
  const config = getCinetPayConfig('BJ', {});
  assert.equal(config.enabled, false);
  assert.equal(config.environment, 'sandbox');
  assert.match(config.reason, /identifiants de test/i);
  assert.equal(Object.hasOwn(config, 'apiKey'), false);
  assert.equal(Object.hasOwn(config, 'apiPassword'), false);
});

test('CinetPay enables a country only with sandbox credentials and its test key', () => {
  const config = getCinetPayConfig('bj', {
    CINETPAY_ENV: 'sandbox',
    CINETPAY_API_KEY_BJ: 'sk_test_example',
    CINETPAY_API_PASSWORD_BJ: 'test-password'
  });
  assert.deepEqual(config, { enabled: true, environment: 'sandbox', countryCode: 'BJ', currency: 'XOF' });
});

test('CinetPay rejects production mode, unsupported countries and non-test keys', () => {
  const base = {
    CINETPAY_ENV: 'sandbox',
    CINETPAY_COUNTRY_CODE: 'BJ',
    CINETPAY_API_KEY: 'sk_test_example',
    CINETPAY_API_PASSWORD: 'test-password'
  };
  assert.equal(getCinetPayConfig('BJ', { ...base, CINETPAY_ENV: 'production' }).enabled, false);
  assert.equal(getCinetPayConfig('FR', base).enabled, false);
  assert.equal(getCinetPayConfig('BJ', { ...base, CINETPAY_API_KEY: 'sk_live_example' }).enabled, false);
  assert.equal(getCinetPayConfig('BJ', { ...base, CINETPAY_API_PASSWORD: '' }).enabled, false);
});

test('CinetPay supports only the documented ten-country sandbox currency map', () => {
  assert.deepEqual(CINETPAY_COUNTRY_CURRENCIES, CINETPAY_CURRENCIES_BY_COUNTRY);
  assert.deepEqual(CINETPAY_COUNTRY_CURRENCIES, {
    BJ: 'XOF', CI: 'XOF', SN: 'XOF', ML: 'XOF', BF: 'XOF',
    TG: 'XOF', NE: 'XOF', CM: 'XAF', GN: 'GNF', CD: 'CDF'
  });
  for (const [country, currency] of Object.entries(CINETPAY_COUNTRY_CURRENCIES)) {
    const config = getCinetPayConfig(country, {
      CINETPAY_ENV: 'sandbox',
      ['CINETPAY_API_KEY_' + country]: 'sk_test_example',
      ['CINETPAY_API_PASSWORD_' + country]: 'sandbox-password'
    });
    assert.equal(config.enabled, true, country);
    assert.equal(config.currency, currency, country);
    assert.equal(Object.hasOwn(config, 'apiKey'), false);
    assert.equal(Object.hasOwn(config, 'apiPassword'), false);
  }
});
