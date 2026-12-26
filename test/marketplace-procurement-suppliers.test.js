'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_DOCUMENT_BYTES,
  detectDocumentMime,
  safeFileName,
  encryptDocument,
  decryptDocument
} = require('../marketplace-procurement-suppliers');

test('supplier document encryption uses authenticated AES-256-GCM and rejects tampering', () => {
  const key = Buffer.alloc(32, 7);
  const original = Buffer.from('%PDF-1.7\nKLIK supplier proof');
  const encrypted = encryptDocument(original, key);
  assert.notDeepEqual(encrypted.ciphertext, original);
  assert.deepEqual(decryptDocument(encrypted.ciphertext, encrypted.nonce, encrypted.authTag, key), original);
  const damaged = Buffer.from(encrypted.ciphertext);
  damaged[0] ^= 1;
  assert.throws(() => decryptDocument(damaged, encrypted.nonce, encrypted.authTag, key));
});

test('supplier document MIME detection relies on file signatures, not filenames', () => {
  assert.equal(detectDocumentMime(Buffer.from('%PDF-1.7 test')), 'application/pdf');
  assert.equal(detectDocumentMime(Buffer.from([0xff,0xd8,0xff,0xdb,0x00])), 'image/jpeg');
  assert.equal(detectDocumentMime(Buffer.from([137,80,78,71,13,10,26,10,0])), 'image/png');
  assert.equal(detectDocumentMime(Buffer.from('not really a PDF')), null);
  assert.equal(MAX_DOCUMENT_BYTES, 5 * 1024 * 1024);
});

test('supplier file names are sanitized before storage and download', () => {
  assert.equal(safeFileName('../../proof.pdf'), '.._.._proof.pdf');
  assert.equal(safeFileName('C:\\private\\proof.pdf'), 'C__private_proof.pdf');
  assert.equal(safeFileName(''), 'document');
});

test('supplier dossier endpoints keep documents private and require admin review before public verification', () => {
  const source = require('node:fs').readFileSync(require.resolve('../marketplace-procurement-suppliers'), 'utf8');
  assert.match(source, /app\.post\('\/api\/marketplace\/procurement-suppliers\/mine\/documents', auth, uploadLimiter/);
  assert.match(source, /app\.get\('\/api\/marketplace\/admin\/procurement-supplier-documents\/:id', auth, admin/);
  assert.match(source, /app\.get\('\/api\/marketplace\/procurement-suppliers\/mine\/documents\/:id', auth/);
  assert.match(source, /FOR UPDATE/);
  assert.match(source, /app\.patch\('\/api\/marketplace\/admin\/procurement-suppliers\/:id\/review', auth, admin/);
  assert.match(source, /status='verified'/);
  assert.match(source, /status='accepted'/);
  assert.match(source, /KLIK_PROCUREMENT_DOCS_KEY/);
  assert.match(source, /Content-Disposition/);
  assert.match(source, /private, no-store/);
});

test('supplier dossier migrations are additive and encrypted document bytes stay in private database storage', () => {
  const source = require('node:fs').readFileSync(require.resolve('../marketplace-procurement-suppliers'), 'utf8');
  assert.match(source, /CREATE TABLE IF NOT EXISTS klik_procurement_supplier_profiles/);
  assert.match(source, /CREATE TABLE IF NOT EXISTS klik_procurement_supplier_documents/);
  assert.match(source, /encryption_nonce bytea/);
  assert.match(source, /encryption_tag bytea/);
  assert.match(source, /ciphertext bytea/);
  assert.doesNotMatch(source.slice(source.indexOf('async function migrateProcurementSupplierDossier'),source.indexOf('function registerProcurementSupplierDossier')), /DROP TABLE|TRUNCATE|DELETE FROM/);
});

test('editing supplier identity or business details invalidates any prior dossier review', () => {
  const source = require('node:fs').readFileSync(require.resolve('../marketplace-procurement-suppliers'), 'utf8');
  const saveRoute = source.slice(source.indexOf("app.put('/api/marketplace/procurement-suppliers/mine'"), source.indexOf("app.post('/api/marketplace/procurement-suppliers/mine/documents'"));
  assert.match(saveRoute, /status='draft',review_note=NULL,reviewed_by=NULL,reviewed_at=NULL/);
  assert.doesNotMatch(saveRoute, /ELSE klik_procurement_supplier_profiles\.status/);
});

test('supplier document uploads fail closed unless ClamAV confirms the file is clean', () => {
  const source = require('node:fs').readFileSync(require.resolve('../marketplace-procurement-suppliers'), 'utf8');
  const uploadRoute = source.slice(source.indexOf("app.post('/api/marketplace/procurement-suppliers/mine/documents'"), source.indexOf("app.post('/api/marketplace/procurement-suppliers/mine/submit'"));
  assert.match(uploadRoute, /await scanDocumentWithClamAV\(buffer\)/);
  assert.match(uploadRoute, /scan\.status !== 'clean'/);
  assert.ok(uploadRoute.indexOf('await scanDocumentWithClamAV(buffer)') < uploadRoute.indexOf('encryptDocument(buffer, key)'));
});
