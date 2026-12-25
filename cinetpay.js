'use strict';

const crypto = require('crypto');

const CINETPAY_COUNTRY_CURRENCIES = Object.freeze({
  BJ: 'XOF', CI: 'XOF', SN: 'XOF', ML: 'XOF', BF: 'XOF',
  TG: 'XOF', NE: 'XOF', CM: 'XAF', GN: 'GNF', CD: 'CDF'
});
const clients = new Map();

function getCinetPayCurrency(countryCode) {
  return CINETPAY_COUNTRY_CURRENCIES[String(countryCode || '').trim().toUpperCase()] || null;
}

function getCinetPayConfig(countryCode, env = process.env) {
  const requestedCountry = String(countryCode || env.CINETPAY_COUNTRY_CODE || 'BJ').trim().toUpperCase();
  const environment = String(env.CINETPAY_ENV || 'sandbox').trim().toLowerCase();
  const currency = getCinetPayCurrency(requestedCountry);
  const apiKey = String(env['CINETPAY_API_KEY_' + requestedCountry] || (requestedCountry === 'BJ' ? env.CINETPAY_API_KEY : '') || '').trim();
  const apiPassword = String(env['CINETPAY_API_PASSWORD_' + requestedCountry] || (requestedCountry === 'BJ' ? env.CINETPAY_API_PASSWORD : '') || '').trim();

  if (environment !== 'sandbox') {
    return { enabled: false, environment: 'sandbox', countryCode: requestedCountry, currency, reason: 'Seul le mode sandbox est autorisé pour cette version.' };
  }
  if (!currency) {
    return { enabled: false, environment: 'sandbox', countryCode: requestedCountry, currency: null, reason: 'Le pays ne fait pas partie des dix pays CinetPay intégrés dans ce pilote.' };
  }
  if (!apiKey || !apiPassword) {
    return { enabled: false, environment: 'sandbox', countryCode: requestedCountry, currency, reason: 'Les identifiants de test CinetPay de ce pays ne sont pas configurés.' };
  }
  if (!apiKey.startsWith('sk_test_')) {
    return { enabled: false, environment: 'sandbox', countryCode: requestedCountry, currency, reason: 'Une clé CinetPay de test sk_test_ est obligatoire.' };
  }
  return { enabled: true, environment: 'sandbox', countryCode: requestedCountry, currency };
}

const clientsByCountry = new Map();
function getCinetPayClient(countryCode) {
  const config = getCinetPayConfig(countryCode);
  if (!config.enabled) throw new Error(config.reason);
  if (!clientsByCountry.has(config.countryCode)) {
    const { CinetPayClient } = require('cinetpay-js');
    const apiKey = String(process.env['CINETPAY_API_KEY_' + config.countryCode] || (config.countryCode === 'BJ' ? process.env.CINETPAY_API_KEY : '') || '').trim();
    const apiPassword = String(process.env['CINETPAY_API_PASSWORD_' + config.countryCode] || (config.countryCode === 'BJ' ? process.env.CINETPAY_API_PASSWORD : '') || '').trim();
    clientsByCountry.set(config.countryCode, new CinetPayClient({
      credentials: { [config.countryCode]: { apiKey, apiPassword } },
      baseUrl: 'https://api.cinetpay.net',
      timeout: 12000
    }));
  }
  return clientsByCountry.get(config.countryCode);
}

function hashNotifyToken(token) {
  if (typeof token !== 'string' || !token) return null;
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function verifyNotifyTokenHash(expectedHash, receivedToken) {
  if (typeof expectedHash !== 'string' || !/^[a-f0-9]{64}$/i.test(expectedHash)) return false;
  const actualHash = hashNotifyToken(receivedToken);
  if (!actualHash) return false;
  const expected = Buffer.from(expectedHash, 'hex');
  const actual = Buffer.from(actualHash, 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function isCinetPayPaymentUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' &&
      (url.hostname === 'cinetpay.com' || url.hostname.endsWith('.cinetpay.com') ||
       url.hostname === 'cinetpay.net' || url.hostname.endsWith('.cinetpay.net'));
  } catch {
    return false;
  }
}

function makeMerchantTransactionId() {
  return ('KLK' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(5).toString('hex').toUpperCase()).slice(0, 30);
}

function splitBuyerName(value) {
  const parts = String(value || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return null;
  const firstName = parts.slice(0, -1).join(' ').slice(0, 255);
  const lastName = parts[parts.length - 1].slice(0, 255);
  if (firstName.length < 2 || lastName.length < 2) return null;
  return { firstName, lastName };
}

module.exports = {
  CINETPAY_COUNTRY_CURRENCIES,
  getCinetPayCurrency,
  getCinetPayConfig,
  getCinetPayClient,
  hashNotifyToken,
  verifyNotifyTokenHash,
  isCinetPayPaymentUrl,
  makeMerchantTransactionId,
  splitBuyerName
};
