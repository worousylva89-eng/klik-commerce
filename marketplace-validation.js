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

const CATEGORY_ATTRIBUTE_KEYS = new Set([
  'Marque','Modèle','Année','Kilométrage (km)','Carburant','Transmission','Type de bien','Nombre de pièces','Surface (m²)','Meublé',
  'Marque / fabricant','Modèle / référence','Stockage','Capacité / stockage','Garantie','Taille','Taille / format','Couleur','Matière','Dimensions',
  'État détaillé','Type de produit','Type de service','Type de prestation','Durée / délai','Zone desservie','Disponibilité','Délai','Format / modèle',
  'Âge recommandé (si pertinent)','Autre précision',
  // Backward-compatible labels used by older Marketplace forms.
  'Marque / référence','Détails utiles',
  'Type de réemploi','État de fonctionnement','Accessoires inclus','Raison du don ou de la vente',
  'Type de réparation','Appareil ou équipement concerné','Garantie proposée'
]);

function isValidProcurementDecisionNote(value) {
  return typeof value === 'string' && value.trim().length >= 5 && value.trim().length <= 500;
}

function isValidSupplierQuantityConfirmation(orderedQuantity, confirmedQuantity) {
  return Number.isSafeInteger(orderedQuantity) && orderedQuantity >= 1 && orderedQuantity <= 1000000 && Number.isSafeInteger(confirmedQuantity) && confirmedQuantity >= orderedQuantity && confirmedQuantity <= 1000000;
}

function isValidProcurementReceipt(ordered, previouslyReceived, received, accepted, damaged, rejected, note) {
  const values=[ordered,previouslyReceived,received,accepted,damaged,rejected];
  if(!values.every(Number.isSafeInteger)||ordered<1||ordered>1000000||previouslyReceived<0||received<1||accepted<0||damaged<0||rejected<0)return false;
  if(accepted+damaged+rejected!==received||previouslyReceived+received>ordered)return false;
  if((previouslyReceived+received<ordered||damaged>0||rejected>0)&&(!isValidProcurementDecisionNote(note)))return false;
  return true;
}

function canTransitionProcurementOrder(role, currentStatus, nextStatus, deliveryMode = 'flexible') {
  const sellerTransitions = {
    awaiting_supplier_confirmation: ['confirmed', 'rejected'],
    confirmed: ['preparing', 'cancelled'],
    preparing: ['ready', 'cancelled'],
    ready: deliveryMode === 'delivery' ? ['shipped', 'delivered'] : ['delivered', 'cancelled'],
    shipped: ['delivered'],
    delivered: [], completed: [], cancelled: [], rejected: []
  };
  const buyerTransitions = {
    awaiting_supplier_confirmation: ['cancelled'],
    ready: [], delivered: [], confirmed: [], preparing: [], shipped: [],
    completed: [], cancelled: [], rejected: []
  };
  if (role !== 'buyer' && role !== 'seller') return false;
  const transitions = role === 'seller' ? sellerTransitions : buyerTransitions;
  return (transitions[currentStatus] || []).includes(nextStatus);
}

function validCategoryAttributes(value) {
  if (value === undefined || value === null) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > 12) return null;
  const clean = {};
  for (const [key, raw] of entries) {
    if (!CATEGORY_ATTRIBUTE_KEYS.has(key) || typeof raw !== 'string' || raw.trim().length > 100) return null;
    if (raw.trim()) clean[key] = raw.trim();
  }
  return clean;
}

const CINETPAY_CURRENCIES_BY_COUNTRY = Object.freeze({
  BJ: 'XOF', CI: 'XOF', SN: 'XOF', ML: 'XOF', BF: 'XOF',
  TG: 'XOF', NE: 'XOF', CM: 'XAF', GN: 'GNF', CD: 'CDF'
});
function isCinetPayOrderEligible(sellerCountryCode, currency, enabled = true) {
  const country = String(sellerCountryCode || '').trim().toUpperCase();
  const expectedCurrency = CINETPAY_CURRENCIES_BY_COUNTRY[country];
  return enabled === true && Boolean(expectedCurrency) && String(currency || '').trim().toUpperCase() === expectedCurrency;
}
module.exports = { parseStockQuantity, isSafeTrackingUrl, isValidDateOnly, isCinetPayOrderEligible, CINETPAY_CURRENCIES_BY_COUNTRY, validCategoryAttributes, canTransitionProcurementOrder, isValidSupplierQuantityConfirmation, isValidProcurementDecisionNote, isValidProcurementReceipt };
