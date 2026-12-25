'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getCinetPayConfig } = require('../cinetpay');

test('CinetPay stays disabled when test credentials are absent', () => {
  const config = getCinetPayConfig({});
  assert.equal(config.enabled, false);
  assert.equal(config.environment, 'sandbox');
  assert.match(config.reason, /identifiants de test/i);
  assert.equal(Object.hasOwn(config, 'apiKey'), false);
  assert.equal(Object.hasOwn(config, 'apiPassword'), false);
});

test('CinetPay enables only with sandbox, Benin and a test API key', () => {
  const config = getCinetPayConfig({
    CINETPAY_ENV: 'sandbox',
    CINETPAY_COUNTRY_CODE: 'bj',
    CINETPAY_API_KEY: 'sk_test_example',
    CINETPAY_API_PASSWORD: 'test-password'
  });
  assert.deepEqual(config, { enabled: true, environment: 'sandbox', countryCode: 'BJ' });
});

test('CinetPay rejects production mode, non-Benin accounts and non-test keys', () => {
  const base = {
    CINETPAY_ENV: 'sandbox',
    CINETPAY_COUNTRY_CODE: 'BJ',
    CINETPAY_API_KEY: 'sk_test_example',
    CINETPAY_API_PASSWORD: 'test-password'
  };
  assert.equal(getCinetPayConfig({ ...base, CINETPAY_ENV: 'production' }).enabled, false);
  assert.equal(getCinetPayConfig({ ...base, CINETPAY_COUNTRY_CODE: 'FR' }).enabled, false);
  assert.equal(getCinetPayConfig({ ...base, CINETPAY_API_KEY: 'sk_live_example' }).enabled, false);
  assert.equal(getCinetPayConfig({ ...base, CINETPAY_API_PASSWORD: '' }).enabled, false);
});
