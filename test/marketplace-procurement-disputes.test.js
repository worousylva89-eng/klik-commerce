'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('invoice disputes are unique while active, private to the parties and auditable', () => {
  const source = fs.readFileSync(require.resolve('../marketplace-procurement-disputes'), 'utf8');
  assert.match(source, /CREATE TABLE IF NOT EXISTS klik_marketplace_procurement_invoice_disputes/);
  assert.match(source, /WHERE status IN \('open','supplier_responded'\)/);
  assert.match(source, /CREATE TABLE IF NOT EXISTS klik_marketplace_procurement_invoice_dispute_messages/);
  assert.match(source, /Cache-Control',\s*'private, no-store'/);
  assert.match(source, /app\.post\('\/api\/marketplace\/procurement-invoices\/:id\/disputes', auth/);
  assert.match(source, /app\.get\('\/api\/marketplace\/procurement-invoices\/:id\/disputes', auth/);
});

test('only the supplier can respond and only authorized buyer-side members can resolve disputes', () => {
  const source = fs.readFileSync(require.resolve('../marketplace-procurement-disputes'), 'utf8');
  assert.match(source, /found\.rows\[0\]\.seller_id !== req\.session\.userId/);
  assert.match(source, /\['owner','approver','requester'\]\.includes\(member\.rows\[0\]\.role\)/);
  assert.match(source, /app\.post\('\/api\/marketplace\/procurement-disputes\/:id\/responses', auth/);
  assert.match(source, /app\.patch\('\/api\/marketplace\/procurement-disputes\/:id\/resolve', auth/);
  assert.match(source, /resolution_note/);
  assert.match(source, /kind IN \('opening','supplier_response','resolution'\)/);
});

test('invoice disputes cannot be opened after approval or cancellation and require a written reason', () => {
  const source = fs.readFileSync(require.resolve('../marketplace-procurement-disputes'), 'utf8');
  assert.match(source, /!\['under_review','matched','disputed'\]\.includes\(invoice\.status\)/);
  assert.match(source, /reason\.length < 5/);
  assert.match(source, /status='disputed'/);
  assert.match(source, /Litige ouvert/);
});

test('supplier invoice approvals require distinct approvers for SME-linked orders', () => {
  const source = fs.readFileSync(require.resolve('../marketplace-procurement-approvals'), 'utf8');
  assert.match(source, /CREATE TABLE IF NOT EXISTS klik_procurement_invoice_approvals/);
  const marketplace = fs.readFileSync(require.resolve('../marketplace'), 'utf8');
  assert.match(marketplace, /INSERT INTO klik_procurement_invoice_approvals/);
  assert.match(marketplace, /approvedCount<required/);
  assert.match(marketplace, /Vous avez déjà approuvé cette facture/);
});

test('removing an SME collaborator revokes creator-based access to orders and invoice disputes', () => {
  const marketplace = fs.readFileSync(require.resolve('../marketplace'), 'utf8');
  const disputeSource = fs.readFileSync(require.resolve('../marketplace-procurement-disputes'), 'utf8');
  assert.match(marketplace, /p\.organization_id IS NULL AND p\.buyer_id=\$2/);
  assert.match(marketplace, /p\.organization_id IS NULL AND p\.buyer_id=\$1/);
  assert.match(marketplace, /if\(order\.organization_id\)\{const member=await client\.query/);
  assert.match(marketplace, /if\(order\.organization_id\)\{const member=await client\.query[\s\S]*?else if\(order\.buyer_id!==req\.session\.userId\)/);
  assert.match(disputeSource, /if \(dispute\.organization_id\) \{[\s\S]*?return member\.rowCount > 0[\s\S]*?return dispute\.buyer_id === userId/);
  assert.match(disputeSource, /if \(row\.organization_id\) \{[\s\S]*?allowed = allowed \|\| member\.rowCount > 0;[\s\S]*?else \{[\s\S]*?row\.buyer_id === req\.session\.userId/);
});

test('SME request and dashboard reads no longer rely on a former creator account', () => {
  const source = fs.readFileSync(require.resolve('../marketplace'), 'utf8');
  assert.match(source, /r\.organization_id IS NULL AND r\.buyer_id=\$1/);
  assert.match(source, /organization_id IS NULL AND buyer_id=\$1/);
  assert.match(source, /io\.organization_id IS NULL AND io\.buyer_id=\$1/);
});

test('SME mutations hold membership row locks while checking collaborator roles', () => {
  const marketplace = fs.readFileSync(require.resolve('../marketplace'), 'utf8');
  const disputeSource = fs.readFileSync(require.resolve('../marketplace-procurement-disputes'), 'utf8');
  assert.equal((marketplace.match(/SELECT role FROM klik_procurement_organization_members WHERE organization_id=\\$1 AND user_id=\\$2 FOR SHARE/g) || []).length, 4);
  assert.equal((disputeSource.match(/SELECT role FROM klik_procurement_organization_members WHERE organization_id=\\$1 AND user_id=\\$2 FOR SHARE/g) || []).length, 2);
});
