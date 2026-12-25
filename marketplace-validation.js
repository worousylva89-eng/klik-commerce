'use strict';
function parseStockQuantity(value, fallback = 1) {
  const parsed = value === undefined || value === null || value === '' ? fallback : Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 10000 ? parsed : null;
}
function isSafeTrackingUrl(value) {
  if (!value) return true;
  try { const url = new URL(String(value)); return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password; }
  catch { return false; }
}
function isValidDateOnly(value) {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return false;
  const date = new Date(String(value) + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function isCinetPayOrderEligible(sellerCountryCode, currency, enabled = true) {
  return enabled === true && String(sellerCountryCode || '').trim().toUpperCase() === 'BJ' && String(currency || '').trim().toUpperCase() === 'XOF';
}
module.exports = { parseStockQuantity, isSafeTrackingUrl, isValidDateOnly, isCinetPayOrderEligible };
