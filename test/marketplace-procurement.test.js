'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { canTransitionProcurementOrder, isValidSupplierQuantityConfirmation, isValidProcurementDecisionNote } = require('../marketplace-validation');

test('procurement order lifecycle enforces buyer and supplier roles', () => {
  assert.equal(canTransitionProcurementOrder('seller','awaiting_supplier_confirmation','confirmed'), true);
  assert.equal(canTransitionProcurementOrder('seller','awaiting_supplier_confirmation','rejected'), true);
  assert.equal(canTransitionProcurementOrder('buyer','awaiting_supplier_confirmation','cancelled'), true);
  assert.equal(canTransitionProcurementOrder('seller','confirmed','preparing'), true);
  assert.equal(canTransitionProcurementOrder('seller','preparing','ready'), true);
  assert.equal(canTransitionProcurementOrder('seller','ready','shipped','delivery'), true);
  assert.equal(canTransitionProcurementOrder('seller','ready','delivered','pickup'), true);
  assert.equal(canTransitionProcurementOrder('buyer','ready','completed','pickup'), false);
  assert.equal(canTransitionProcurementOrder('buyer','delivered','completed','delivery'), false);
  assert.equal(canTransitionProcurementOrder('buyer','ready','completed','delivery'), false);
  assert.equal(canTransitionProcurementOrder('seller','delivered','completed','delivery'), false);
  assert.equal(canTransitionProcurementOrder('visitor','awaiting_supplier_confirmation','confirmed'), false);
});


test('supplier must explicitly reconfirm enough stock before procurement confirmation', () => {
  assert.equal(isValidSupplierQuantityConfirmation(25,25), true);
  assert.equal(isValidSupplierQuantityConfirmation(25,40), true);
  assert.equal(isValidSupplierQuantityConfirmation(25,24), false);
  assert.equal(isValidSupplierQuantityConfirmation(25,0), false);
  assert.equal(isValidSupplierQuantityConfirmation(25,1.5), false);
  assert.equal(isValidSupplierQuantityConfirmation(1000001,1000001), false);
  assert.equal(isValidSupplierQuantityConfirmation(25,1000001), false);
});

test('accepting a supplier offer creates a separate procurement order with quote snapshots', () => {
  const source = fs.readFileSync(require.resolve('../marketplace'),'utf8');
  assert.match(source,/CREATE TABLE IF NOT EXISTS klik_marketplace_procurement_orders/);
  assert.match(source,/INSERT INTO klik_marketplace_procurement_orders\(request_id,offer_id,listing_id,buyer_id,seller_id,title_snapshot,quantity,unit_label,total_amount,delivery_fee,currency,lead_time_days,delivery_mode,recurrence,delivery_location,region_label,destination_country_code,destination_country_name,needed_by,status,organization_id\)/);
  assert.match(source,/FOR UPDATE OF o,r,l/);
  assert.match(source,/awaiting_supplier_confirmation/);
  assert.match(source,/CREATE TABLE IF NOT EXISTS klik_marketplace_procurement_order_events/);
  assert.match(source,/INSERT INTO klik_marketplace_procurement_order_events/);
  assert.match(source,/ADD COLUMN IF NOT EXISTS delivery_location/);
  assert.match(source,/ADD COLUMN IF NOT EXISTS available_quantity/);
  assert.match(source,/availableQuantity<Number\(request\.rows\[0\]\.quantity\)/);
  assert.match(source,/ADD COLUMN IF NOT EXISTS recurrence/);
  assert.match(source,/destination_country_name/);
  assert.match(source,/Aucun paiement n’a été effectué/);
  assert.match(source,/const isService=x\.listing_condition==='service'/);
  assert.match(source,/request_expires_at/);
  assert.match(source,/new Date\(x\.request_expires_at\)<=new Date\(\)/);
  assert.match(source,/isValidSupplierQuantityConfirmation/);
  assert.match(source,/supplier_confirmed_quantity/);
  assert.match(source,/FOR UPDATE OF o,l/);
  assert.match(source,/current\.listing_status!=='approved'/);
  assert.match(source,/available_quantity/);
  assert.match(source,/recurrence/);
  assert.match(source,/app\.get\('\/api\/marketplace\/procurement-orders\/mine'/);
  assert.match(source,/app\.patch\('\/api\/marketplace\/procurement-orders\/:id'/);
});

test('Marketplace UI exposes professional procurement order actions and currency transparency', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'),'utf8');
  assert.match(html,/myProcurementOrdersWrap/);
  assert.match(html,/\/marketplace\/procurement-orders\/mine/);
  assert.match(html,/data-procurement-action/);
  assert.match(html,/available_quantity_confirmed/);
  assert.match(html,/Confirmez la quantité réellement disponible/);
  assert.match(html,/Disponibilité confirmée par le fournisseur/);
  assert.match(html,/offerAvailableQuantity/);
  assert.match(html,/available_quantity:Number/);
  assert.match(html,/Total estimé/);
  assert.match(html,/overBudget/);
  assert.match(html,/supplier_shop_name/);
  assert.match(html,/Fournisseur :/);
  assert.match(html,/dépasse le budget maximum/);
  assert.match(html,/procurement-timeline/);
  assert.match(html,/Historique/);
  assert.match(html,/ne convertit pas automatiquement les devises/i);
  assert.match(html,/Montant du devis/);
});


test('procurement cancellation and rejection require an auditable reason', () => {
  assert.equal(isValidProcurementDecisionNote('Stock indisponible'), true);
  assert.equal(isValidProcurementDecisionNote('   motif valable   '), true);
  assert.equal(isValidProcurementDecisionNote('non'), false);
  assert.equal(isValidProcurementDecisionNote(''), false);
  assert.equal(isValidProcurementDecisionNote('x'.repeat(501)), false);
  const source = fs.readFileSync(require.resolve('../marketplace'),'utf8');
  assert.match(source,/isValidProcurementDecisionNote\(note\)/);
  assert.ok(source.includes("Motif : '+note.trim()"));
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'),'utf8');
  assert.match(html,/Motif de la décision/);
  assert.match(html,/payload\.supplier_note=reason\.trim\(\)/);
});

test('professional purchase order receives a unique reference and is private to its parties', () => {
  const source = fs.readFileSync(require.resolve('../marketplace'),'utf8');
  assert.match(source,/CREATE SEQUENCE IF NOT EXISTS klik_marketplace_procurement_po_seq/);
  assert.match(source,/purchase_order_number SET DEFAULT/);
  assert.match(source,/klik_marketplace_procurement_po_number_idx/);
  assert.match(source,/\/api\/marketplace\/procurement-orders\/:id\/document/);
  assert.match(source,/p\.organization_id IS NULL AND p\.buyer_id=\$2[\s\S]*?p\.seller_id=\$2/);
  assert.match(source,/Cache-Control','private, no-store/);
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'),'utf8');
  assert.match(html,/data-procurement-document/);
  assert.match(html,/Imprimer le bon de commande/);
  assert.match(html,/Enregistrer en PDF/);
});

test('partial procurement receipts validate quantities and require an auditable note for gaps', () => {
  const { isValidProcurementReceipt } = require('../marketplace-validation');
  assert.equal(isValidProcurementReceipt(20,0,8,8,0,0,'Motif livraison partielle'),true);
  assert.equal(isValidProcurementReceipt(20,8,12,10,2,0,'Deux unités endommagées'),true);
  assert.equal(isValidProcurementReceipt(20,0,8,8,0,0,''),false);
  assert.equal(isValidProcurementReceipt(20,0,8,7,0,0,'Partiel'),false);
  assert.equal(isValidProcurementReceipt(20,0,8,7,1,0,'Dommage constaté'),true);
  assert.equal(isValidProcurementReceipt(20,15,6,6,0,0,'Complément'),false);
  assert.equal(isValidProcurementReceipt(20,0,1.5,1.5,0,0,'Motif'),false);
  const source=fs.readFileSync(require.resolve('../marketplace'),'utf8');
  assert.match(source,/CREATE TABLE IF NOT EXISTS klik_marketplace_procurement_receipts/);
  assert.match(source,/app\.post\('\/api\/marketplace\/procurement-orders\/:id\/receipts'/);
  assert.match(source,/order\.buyer_id!==req\.session\.userId/);
  assert.match(source,/SELECT COALESCE\(sum\(received_quantity\),0\)::int AS received FROM klik_marketplace_procurement_receipts WHERE procurement_order_id=\$1/);
  const html=fs.readFileSync(require.resolve('../public/marketplace.html'),'utf8');
  assert.match(html,/data-procurement-receipt/);
  assert.match(html,/Réceptions enregistrées/);
});


test('supplier invoices are unique, private, auditable and reconciled against accepted receipts', () => {
  const source=fs.readFileSync(require.resolve('../marketplace'),'utf8');
  assert.match(source,/CREATE TABLE IF NOT EXISTS klik_marketplace_procurement_invoices/);
  assert.match(source,/klik_marketplace_procurement_invoice_number_idx/);
  assert.match(source,/invoice_number_normalized/);
  assert.match(source,/CREATE TABLE IF NOT EXISTS klik_marketplace_procurement_invoice_events/);
  assert.match(source,/app\.post\('\/api\/marketplace\/procurement-orders\/:id\/invoices'/);
  assert.match(source,/app\.get\('\/api\/marketplace\/procurement-invoices\/mine'/);
  assert.match(source,/app\.patch\('\/api\/marketplace\/procurement-invoices\/:id\/review'/);
  assert.match(source,/order\.seller_id!==req\.session\.userId/);
  assert.match(source,/invoice\.buyer_id!==req\.session\.userId/);
  assert.match(source,/sum\(accepted_quantity\)/);
  assert.match(source,/expectedSubtotal/);
  assert.match(source,/currency_matches/);
  assert.match(source,/amount_matches/);
  assert.match(source,/quantity_received/);
  assert.match(source,/decision==='approved'&&invoice\.status!=='matched'/);
  assert.match(source,/Aucun paiement n’a été effectué/);
  assert.match(source,/Cache-Control','private, no-store/);
  const html=fs.readFileSync(require.resolve('../public/marketplace.html'),'utf8');
  assert.match(html,/myProcurementInvoicesWrap/);
  assert.match(html,/data-procurement-invoice/);
  assert.match(html,/data-invoice-review/);
  assert.match(html,/procurement-invoices\/mine/);
});


test('procurement dashboard is private, currency-aware and exposes quality discrepancies', () => {
  const source=fs.readFileSync(require.resolve('../marketplace'),'utf8');
  assert.match(source,/receipt_quality_status text NOT NULL DEFAULT 'not_received'/);
  assert.match(source,/quality_discrepancy/);
  assert.match(source,/app\.get\('\/api\/marketplace\/procurement-dashboard'/);
  assert.match(source,/commitments_by_currency/);
  assert.match(source,/orders_with_quality_issues/);
  assert.match(source,/Cache-Control','private, no-store/);
  const html=fs.readFileSync(require.resolve('../public/marketplace.html'),'utf8');
  assert.match(html,/myProcurementDashboardWrap/);
  assert.match(html,/Commandes en retard/);
  assert.match(html,/État du contrôle de réception/);
  assert.doesNotMatch(html,/data-procurement-action="completed"/);
});


test('supplier invoice reconciliation uses cumulative invoiced quantity, not each invoice in isolation', () => {
  const source=fs.readFileSync(require.resolve('../marketplace'),'utf8');
  assert.match(source,/alreadyInvoiced\+invoiceQuantity<=acceptedQuantity/);
  assert.match(source,/SUM\(invoice_quantity\) OVER \(PARTITION BY procurement_order_id ORDER BY created_at,id\)/);
  assert.match(source,/r\.cumulative_quantity<=\$2/);
  assert.match(source,/UPDATE klik_marketplace_procurement_orders p SET receipt_quality_status=CASE/);
});


test('procurement partner indicators are based on completed orders, quality issues and approved invoices', () => {
  const source=fs.readFileSync(require.resolve('../marketplace'),'utf8');
  assert.match(source,/completed_orders/);
  assert.match(source,/quality_issue_orders/);
  assert.match(source,/approved_invoices/);
  const html=fs.readFileSync(require.resolve('../public/marketplace.html'),'utf8');
  assert.match(html,/terminée\(s\)/);
  assert.match(html,/écart qualité/);
});


test('supplier cannot submit a procurement invoice before confirming the order', () => {
  const source=fs.readFileSync(require.resolve('../marketplace'),'utf8');
  assert.match(source,/awaiting_supplier_confirmation','cancelled','rejected/);
  assert.match(source,/Une facture ne peut être déposée qu’après confirmation du fournisseur/);
});


test('buyer invoice cancellation requires a reason and remains audited', () => {
  const source=fs.readFileSync(require.resolve('../marketplace'),'utf8');
  assert.match(source,/\['disputed','void'\]\.includes\(decision\)/);
  assert.match(source,/previous_status,new_status,note/);
  const html=fs.readFileSync(require.resolve('../public/marketplace.html'),'utf8');
  assert.match(html,/data-invoice-review="void"/);
  assert.match(html,/Motif obligatoire pour annuler cette facture/);
});

test('receipt quality backfill runs only after the receipt table exists on first migration', () => {
  const source = fs.readFileSync(require.resolve('../marketplace'), 'utf8');
  const tablePosition = source.indexOf('CREATE TABLE IF NOT EXISTS klik_marketplace_procurement_receipts');
  const backfillPosition = source.indexOf('UPDATE klik_marketplace_procurement_orders p SET receipt_quality_status=');
  assert.ok(tablePosition >= 0, 'receipt table migration must exist');
  assert.ok(backfillPosition > tablePosition, 'receipt quality backfill must follow receipt table creation');
});
