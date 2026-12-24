'use strict';

const crypto = require('crypto');

function getCinetPayConfig() {
  const environment = String(process.env.CINETPAY_ENV || 'sandbox').trim().toLowerCase();
  const countryCode = String(process.env.CINETPAY_COUNTRY_CODE || 'BJ').trim().toUpperCase();
  const apiKey = String(process.env.CINETPAY_API_KEY || '').trim();
  const apiPassword = String(process.env.CINETPAY_API_PASSWORD || '').trim();

  if (environment !== 'sandbox') {
    return { enabled: false, environment: 'sandbox', countryCode, reason: 'Seul le mode sandbox est autorisé pour cette version.' };
  }
  if (countryCode !== 'BJ') {
    return { enabled: false, environment: 'sandbox', countryCode, reason: 'Le pilote CinetPay actuel est limité au compte marchand du Bénin (BJ).' };
  }
  if (!apiKey || !apiPassword) {
    return { enabled: false, environment: 'sandbox', countryCode, reason: 'Les identifiants de test CinetPay ne sont pas configurés.' };
  }
  if (!apiKey.startsWith('sk_test_')) {
    return { enabled: false, environment: 'sandbox', countryCode, reason: 'Une clé CinetPay de test sk_test_ est obligatoire.' };
  }
  return { enabled: true, environment: 'sandbox', countryCode };
}

let clientInstance = null;
function getCinetPayClient() {
  const config = getCinetPayConfig();
  if (!config.enabled) throw new Error(config.reason);
  if (!clientInstance) {
    const { CinetPayClient } = require('cinetpay-js');
    clientInstance = new CinetPayClient({
      credentials: {
        [config.countryCode]: {
          apiKey: process.env.CINETPAY_API_KEY.trim(),
          apiPassword: process.env.CINETPAY_API_PASSWORD.trim()
        }
      },
      baseUrl: 'https://api.cinetpay.net',
      timeout: 12000
    });
  }
  return clientInstance;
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
  getCinetPayConfig,
  getCinetPayClient,
  hashNotifyToken,
  verifyNotifyTokenHash,
  isCinetPayPaymentUrl,
  makeMerchantTransactionId,
  splitBuyerName
};
