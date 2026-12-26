'use strict';

const crypto = require('crypto');
const { scanDocumentWithClamAV } = require('./procurement-malware-scan');

const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
const MAX_DOCUMENTS_PER_SUPPLIER = 10;
const DOCUMENT_TYPES = new Set(['business_registration','tax_document','address_proof','other']);
const MIME_TYPES = new Set(['application/pdf','image/jpeg','image/png']);

function getDocumentEncryptionKey() {
  const raw = String(process.env.KLIK_PROCUREMENT_DOCS_KEY || '').trim();
  if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
  if (/^[A-Za-z0-9+/]{43}=$/.test(raw)) {
    const decoded = Buffer.from(raw, 'base64');
    if (decoded.length === 32 && decoded.toString('base64') === raw) return decoded;
  }
  return null;
}

function detectDocumentMime(buffer) {
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  return null;
}

function safeFileName(value) {
  return String(value || 'document').replace(/[\/\0-\x1f\x7f\\]/g, '_').replace(/[^a-zA-Z0-9._ -]/g, '_').trim().slice(0, 120) || 'document';
}

function encryptDocument(buffer, key) {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  const ciphertext = Buffer.concat([cipher.update(buffer), cipher.final()]);
  return { nonce, ciphertext, authTag: cipher.getAuthTag() };
}

function decryptDocument(ciphertext, nonce, authTag, key) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

async function migrateProcurementSupplierDossier(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS klik_procurement_supplier_profiles (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      seller_id uuid NOT NULL UNIQUE REFERENCES klik_users(id) ON DELETE RESTRICT,
      business_name text NOT NULL CHECK(length(business_name) BETWEEN 2 AND 140),
      legal_name text CHECK(legal_name IS NULL OR length(legal_name)<=180),
      sector text NOT NULL CHECK(length(sector) BETWEEN 2 AND 100),
      country_code char(2) NOT NULL CHECK(country_code ~ '^[A-Z]{2}$'),
      registration_number text CHECK(registration_number IS NULL OR length(registration_number)<=160),
      website_url text CHECK(website_url IS NULL OR length(website_url)<=300),
      status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','verified','rejected')),
      review_note text CHECK(review_note IS NULL OR length(review_note)<=500),
      reviewed_by uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      reviewed_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS klik_procurement_supplier_documents (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      profile_id uuid NOT NULL REFERENCES klik_procurement_supplier_profiles(id) ON DELETE RESTRICT,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      document_type text NOT NULL CHECK(document_type IN ('business_registration','tax_document','address_proof','other')),
      file_name text NOT NULL CHECK(length(file_name) BETWEEN 1 AND 120),
      mime_type text NOT NULL CHECK(mime_type IN ('application/pdf','image/jpeg','image/png')),
      file_size integer NOT NULL CHECK(file_size BETWEEN 1 AND 5242880),
      sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
      encryption_nonce bytea NOT NULL,
      encryption_tag bytea NOT NULL,
      ciphertext bytea NOT NULL,
      status text NOT NULL DEFAULT 'uploaded' CHECK(status IN ('uploaded','accepted','rejected')),
      review_note text CHECK(review_note IS NULL OR length(review_note)<=500),
      reviewed_by uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      reviewed_at timestamptz,
      uploaded_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_procurement_supplier_documents_profile_idx
      ON klik_procurement_supplier_documents(profile_id,uploaded_at DESC);
    CREATE INDEX IF NOT EXISTS klik_procurement_supplier_profiles_status_idx
      ON klik_procurement_supplier_profiles(status,updated_at DESC);
    CREATE TABLE IF NOT EXISTS klik_procurement_supplier_audit (
      id bigserial PRIMARY KEY,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      actor_id uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      action text NOT NULL CHECK(length(action) BETWEEN 2 AND 60),
      details jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_procurement_supplier_audit_idx
      ON klik_procurement_supplier_audit(seller_id,created_at DESC);
  `);
}

function registerProcurementSupplierDossier(app, { pool, auth, admin, rate }) {
  const uploadLimiter = rate({ windowMs: 60 * 60 * 1000, limit: 12, standardHeaders: true, legacyHeaders: false });

  app.get('/api/marketplace/procurement-suppliers/mine', auth, async (req, res) => {
    try {
      const profile = await pool.query(
        'SELECT id,business_name,legal_name,sector,country_code,registration_number,website_url,status,review_note,created_at,updated_at FROM klik_procurement_supplier_profiles WHERE seller_id=$1',
        [req.session.userId]
      );
      const docs = profile.rowCount ? await pool.query(
        'SELECT id,document_type,file_name,mime_type,file_size,status,review_note,uploaded_at,reviewed_at FROM klik_procurement_supplier_documents WHERE profile_id=$1 AND seller_id=$2 ORDER BY uploaded_at DESC',
        [profile.rows[0].id, req.session.userId]
      ) : { rows: [] };
      res.set('Cache-Control', 'private, no-store');
      res.json({ profile: profile.rows[0] || null, documents: docs.rows });
    } catch (error) {
      console.error('KLIK supplier dossier:', error.message);
      res.status(500).json({ error: 'Chargement du dossier fournisseur impossible.' });
    }
  });

  app.put('/api/marketplace/procurement-suppliers/mine', auth, async (req, res) => {
    const businessName = String(req.body?.business_name || '').trim();
    const legalName = String(req.body?.legal_name || '').trim();
    const sector = String(req.body?.sector || '').trim();
    const countryCode = String(req.body?.country_code || '').trim().toUpperCase();
    const registrationNumber = String(req.body?.registration_number || '').trim();
    const website = String(req.body?.website_url || '').trim();
    let websiteUrl = null;
    if (website) {
      try {
        const parsed = new URL(website);
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('invalid');
        websiteUrl = parsed.toString().slice(0, 300);
      } catch { return res.status(400).json({ error: 'Le site web doit être une adresse HTTPS valide.' }); }
    }
    if (businessName.length < 2 || businessName.length > 140 || legalName.length > 180 || sector.length < 2 || sector.length > 100 || !/^[A-Z]{2}$/.test(countryCode) || registrationNumber.length > 160) {
      return res.status(400).json({ error: 'Vérifiez le nom professionnel, le secteur, le pays et les informations de l’entreprise.' });
    }
    try {
      const result = await pool.query(
        "INSERT INTO klik_procurement_supplier_profiles(seller_id,business_name,legal_name,sector,country_code,registration_number,website_url,status,review_note,reviewed_by,reviewed_at) VALUES($1,$2,$3,$4,$5,$6,$7,'draft',NULL,NULL,NULL) ON CONFLICT(seller_id) DO UPDATE SET business_name=EXCLUDED.business_name,legal_name=EXCLUDED.legal_name,sector=EXCLUDED.sector,country_code=EXCLUDED.country_code,registration_number=EXCLUDED.registration_number,website_url=EXCLUDED.website_url,status='draft',review_note=NULL,reviewed_by=NULL,reviewed_at=NULL,updated_at=now() RETURNING id,business_name,legal_name,sector,country_code,website_url,status,updated_at",
        [req.session.userId, businessName, legalName || null, sector, countryCode, registrationNumber || null, websiteUrl]
      );
      await pool.query(
        "INSERT INTO klik_procurement_supplier_audit(seller_id,actor_id,action,details) VALUES($1,$1,'profile_saved',$2::jsonb)",
        [req.session.userId, JSON.stringify({ profile_id: result.rows[0].id })]
      );
      res.json({ profile: result.rows[0] });
    } catch (error) {
      console.error('KLIK supplier profile save:', error.message);
      res.status(500).json({ error: 'Enregistrement du dossier fournisseur impossible.' });
    }
  });

  app.post('/api/marketplace/procurement-suppliers/mine/documents', auth, uploadLimiter, async (req, res) => {
    const key = getDocumentEncryptionKey();
    if (!key) return res.status(503).json({ error: 'Le stockage chiffré des justificatifs n’est pas encore configuré.' });
    const profile = await pool.query('SELECT id,status FROM klik_procurement_supplier_profiles WHERE seller_id=$1', [req.session.userId]);
    if (!profile.rowCount) return res.status(409).json({ error: 'Enregistrez d’abord votre dossier fournisseur.' });
    if (profile.rows[0].status === 'verified') return res.status(409).json({ error: 'Votre dossier est vérifié. Contactez le support pour toute modification.' });
    const documentType = String(req.body?.document_type || '');
    const fileName = safeFileName(req.body?.file_name);
    const contentBase64 = String(req.body?.content_base64 || '');
    if (!DOCUMENT_TYPES.has(documentType) || !MIME_TYPES.has(String(req.body?.mime_type || '')) || !contentBase64 || contentBase64.length > Math.ceil(MAX_DOCUMENT_BYTES * 4 / 3) + 8 || !/^[A-Za-z0-9+/]+={0,2}$/.test(contentBase64)) {
      return res.status(400).json({ error: 'Type de justificatif ou fichier invalide. PDF, JPEG et PNG sont acceptés.' });
    }
    const buffer = Buffer.from(contentBase64, 'base64');
    const detectedMime = detectDocumentMime(buffer);
    if (!buffer.length || buffer.length > MAX_DOCUMENT_BYTES || detectedMime !== req.body.mime_type) {
      return res.status(400).json({ error: 'Le contenu du fichier ne correspond pas à son type ou dépasse 5 Mo.' });
    }
    const scan = await scanDocumentWithClamAV(buffer);
    if (scan.status !== 'clean') {
      return res.status(scan.status === 'infected' ? 422 : 503).json({
        error: scan.status === 'infected'
          ? 'Le fichier a été détecté comme potentiellement malveillant et a été bloqué.'
          : 'Le contrôle antivirus est indisponible. Le justificatif n’a pas été enregistré.'
      });
    }
    const encrypted = encryptDocument(buffer, key);
    const checksum = crypto.createHash('sha256').update(buffer).digest('hex');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const lockedProfile = await client.query('SELECT id,status FROM klik_procurement_supplier_profiles WHERE seller_id=$1 FOR UPDATE', [req.session.userId]);
      if (!lockedProfile.rowCount || lockedProfile.rows[0].status === 'verified') { await client.query('ROLLBACK'); return res.status(409).json({ error: 'Le dossier fournisseur est introuvable ou déjà vérifié.' }); }
      const count = await client.query('SELECT count(*)::int AS total FROM klik_procurement_supplier_documents WHERE profile_id=$1', [lockedProfile.rows[0].id]);
      if (Number(count.rows[0].total) >= MAX_DOCUMENTS_PER_SUPPLIER) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Limite de 10 justificatifs atteinte.' });
      }
      const inserted = await client.query(
        "INSERT INTO klik_procurement_supplier_documents(profile_id,seller_id,document_type,file_name,mime_type,file_size,sha256,encryption_nonce,encryption_tag,ciphertext) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,document_type,file_name,mime_type,file_size,status,uploaded_at",
        [lockedProfile.rows[0].id, req.session.userId, documentType, fileName, detectedMime, buffer.length, checksum, encrypted.nonce, encrypted.authTag, encrypted.ciphertext]
      );
      await client.query("UPDATE klik_procurement_supplier_profiles SET status='draft',review_note=NULL,updated_at=now() WHERE id=$1", [lockedProfile.rows[0].id]);
      await client.query("INSERT INTO klik_procurement_supplier_audit(seller_id,actor_id,action,details) VALUES($1,$1,'document_uploaded',$2::jsonb)", [req.session.userId, JSON.stringify({ document_id: inserted.rows[0].id, document_type: documentType, sha256: checksum })]);
      await client.query('COMMIT');
      res.status(201).json({ document: inserted.rows[0], message: 'Justificatif reçu et chiffré. Il reste privé et doit être examiné.' });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      console.error('KLIK supplier document upload:', error.message);
      res.status(500).json({ error: 'Téléversement du justificatif impossible.' });
    } finally { client.release(); }
  });

  app.post('/api/marketplace/procurement-suppliers/mine/submit', auth, async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const profile = await client.query('SELECT id,status FROM klik_procurement_supplier_profiles WHERE seller_id=$1 FOR UPDATE', [req.session.userId]);
      if (!profile.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Dossier fournisseur introuvable.' }); }
      if (profile.rows[0].status === 'verified') { await client.query('ROLLBACK'); return res.status(409).json({ error: 'Ce dossier est déjà vérifié.' }); }
      const docs = await client.query("SELECT count(*)::int AS total FROM klik_procurement_supplier_documents WHERE profile_id=$1 AND status<>'rejected'", [profile.rows[0].id]);
      if (Number(docs.rows[0].total) < 1) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'Ajoutez au moins un justificatif avant de soumettre le dossier.' }); }
      await client.query("UPDATE klik_procurement_supplier_profiles SET status='submitted',review_note=NULL,updated_at=now() WHERE id=$1", [profile.rows[0].id]);
      await client.query("INSERT INTO klik_procurement_supplier_audit(seller_id,actor_id,action,details) VALUES($1,$1,'profile_submitted',$2::jsonb)", [req.session.userId, JSON.stringify({ profile_id: profile.rows[0].id })]);
      await client.query('COMMIT');
      res.json({ submitted: true, message: 'Dossier envoyé pour vérification. Aucune certification n’est affichée avant examen.' });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      console.error('KLIK supplier profile submit:', error.message);
      res.status(500).json({ error: 'Soumission du dossier impossible.' });
    } finally { client.release(); }
  });

  app.get('/api/marketplace/procurement-suppliers/:sellerId', async (req, res) => {
    try {
      const result = await pool.query(
        "SELECT business_name,legal_name,sector,country_code,website_url,status,reviewed_at FROM klik_procurement_supplier_profiles WHERE seller_id=$1 AND status='verified'",
        [req.params.sellerId]
      );
      if (!result.rowCount) return res.status(404).json({ error: 'Profil fournisseur vérifié introuvable.' });
      res.set('Cache-Control', 'public, max-age=60');
      res.json({ supplier: result.rows[0] });
    } catch (error) {
      console.error('KLIK public supplier profile:', error.message);
      res.status(500).json({ error: 'Profil fournisseur indisponible.' });
    }
  });

  app.get('/api/marketplace/admin/procurement-suppliers', auth, admin, async (req, res) => {
    try {
      const result = await pool.query(
        "SELECT p.id,p.seller_id,p.business_name,p.legal_name,p.sector,p.country_code,p.registration_number,p.website_url,p.status,p.review_note,p.created_at,p.updated_at,u.display_name AS seller_name,(SELECT count(*)::int FROM klik_procurement_supplier_documents d WHERE d.profile_id=p.id) AS document_count,(SELECT count(*)::int FROM klik_procurement_supplier_documents d WHERE d.profile_id=p.id AND d.status='accepted') AS accepted_document_count FROM klik_procurement_supplier_profiles p JOIN klik_users u ON u.id=p.seller_id ORDER BY CASE p.status WHEN 'submitted' THEN 0 ELSE 1 END,p.updated_at ASC LIMIT 100"
      );
      res.set('Cache-Control', 'private, no-store');
      res.json({ profiles: result.rows });
    } catch (error) {
      console.error('KLIK admin supplier queue:', error.message);
      res.status(500).json({ error: 'File de vérification fournisseur indisponible.' });
    }
  });

  app.get('/api/marketplace/procurement-suppliers/mine/documents/:id', auth, async (req, res) => {
    const key = getDocumentEncryptionKey();
    if (!key) return res.status(503).json({ error: 'La clé de déchiffrement des justificatifs n’est pas configurée.' });
    try {
      const result = await pool.query(
        'SELECT file_name,mime_type,encryption_nonce,encryption_tag,ciphertext FROM klik_procurement_supplier_documents WHERE id=$1 AND seller_id=$2',
        [req.params.id, req.session.userId]
      );
      if (!result.rowCount) return res.status(404).json({ error: 'Justificatif introuvable.' });
      const row = result.rows[0];
      const buffer = decryptDocument(row.ciphertext, row.encryption_nonce, row.encryption_tag, key);
      res.set('Cache-Control', 'private, no-store');
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Content-Type', 'application/octet-stream');
      res.set('Content-Disposition', 'attachment; filename="' + safeFileName(row.file_name) + '"');
      res.set('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (error) {
      console.error('KLIK supplier own document download:', error.message);
      res.status(500).json({ error: 'Téléchargement du justificatif impossible.' });
    }
  });

  app.get('/api/marketplace/admin/procurement-suppliers/:id/documents', auth, admin, async (req, res) => {
    try {
      const result = await pool.query(
        'SELECT id,document_type,file_name,mime_type,file_size,sha256,status,review_note,uploaded_at,reviewed_at FROM klik_procurement_supplier_documents WHERE profile_id=$1 ORDER BY uploaded_at DESC',
        [req.params.id]
      );
      res.set('Cache-Control', 'private, no-store');
      res.json({ documents: result.rows });
    } catch (error) {
      console.error('KLIK admin supplier documents list:', error.message);
      res.status(500).json({ error: 'Liste des justificatifs indisponible.' });
    }
  });

  app.get('/api/marketplace/admin/procurement-supplier-documents/:id', auth, admin, async (req, res) => {
    const key = getDocumentEncryptionKey();
    if (!key) return res.status(503).json({ error: 'La clé de déchiffrement des justificatifs n’est pas configurée.' });
    try {
      const result = await pool.query('SELECT file_name,mime_type,file_size,encryption_nonce,encryption_tag,ciphertext FROM klik_procurement_supplier_documents WHERE id=$1', [req.params.id]);
      if (!result.rowCount) return res.status(404).json({ error: 'Justificatif introuvable.' });
      const row = result.rows[0];
      const buffer = decryptDocument(row.ciphertext, row.encryption_nonce, row.encryption_tag, key);
      res.set('Cache-Control', 'private, no-store');
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Content-Type', 'application/octet-stream');
      res.set('Content-Disposition', 'attachment; filename="' + safeFileName(row.file_name) + '"');
      res.set('Content-Length', String(buffer.length));
      res.send(buffer);
    } catch (error) {
      console.error('KLIK admin supplier document download:', error.message);
      res.status(500).json({ error: 'Téléchargement du justificatif impossible.' });
    }
  });

  app.patch('/api/marketplace/admin/procurement-supplier-documents/:id/review', auth, admin, async (req, res) => {
    const decision = String(req.body?.status || '');
    const note = String(req.body?.note || '').trim().slice(0, 500);
    if (!['accepted','rejected'].includes(decision) || (decision === 'rejected' && note.length < 5)) {
      return res.status(400).json({ error: 'Décision invalide ou motif de refus trop court.' });
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        'UPDATE klik_procurement_supplier_documents SET status=$1,review_note=$2,reviewed_by=$3,reviewed_at=now() WHERE id=$4 RETURNING seller_id,profile_id',
        [decision, note || null, req.session.userId, req.params.id]
      );
      if (!result.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Justificatif introuvable.' });
      }
      if (decision === 'rejected') {
        await client.query(
          "UPDATE klik_procurement_supplier_profiles SET status='draft',review_note=$2,reviewed_by=NULL,reviewed_at=NULL,updated_at=now() WHERE id=$1 AND status='verified'",
          [result.rows[0].profile_id, note]
        );
      }
      await client.query(
        "INSERT INTO klik_procurement_supplier_audit(seller_id,actor_id,action,details) VALUES($1,$2,'document_reviewed',$3::jsonb)",
        [result.rows[0].seller_id, req.session.userId, JSON.stringify({ document_id: req.params.id, status: decision, note })]
      );
      await client.query('COMMIT');
      res.json({ reviewed: true, status: decision, verification_revoked: decision === 'rejected' });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      console.error('KLIK admin supplier document review:', error.message);
      res.status(500).json({ error: 'Vérification du justificatif impossible.' });
    } finally { client.release(); }
  });

  app.patch('/api/marketplace/admin/procurement-suppliers/:id/review', auth, admin, async (req, res) => {
    const decision = String(req.body?.status || '');
    const note = String(req.body?.note || '').trim().slice(0, 500);
    if (!['verified','rejected'].includes(decision) || (decision === 'rejected' && note.length < 5)) {
      return res.status(400).json({ error: 'Décision invalide ou motif de refus trop court.' });
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const profile = await client.query('SELECT id,seller_id,status FROM klik_procurement_supplier_profiles WHERE id=$1 FOR UPDATE', [req.params.id]);
      if (!profile.rowCount || profile.rows[0].status !== 'submitted') {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Seul un dossier soumis peut être examiné.' });
      }
      if (decision === 'verified') {
        const docs = await client.query("SELECT count(*)::int AS total FROM klik_procurement_supplier_documents WHERE profile_id=$1 AND status='accepted'", [profile.rows[0].id]);
        if (Number(docs.rows[0].total) < 1) {
          await client.query('ROLLBACK');
          return res.status(409).json({ error: 'Vérifiez au moins un justificatif avant de valider le dossier.' });
        }
      }
      await client.query(
        'UPDATE klik_procurement_supplier_profiles SET status=$1,review_note=$2,reviewed_by=$3,reviewed_at=now(),updated_at=now() WHERE id=$4',
        [decision, note || null, req.session.userId, req.params.id]
      );
      await client.query(
        "INSERT INTO klik_procurement_supplier_audit(seller_id,actor_id,action,details) VALUES($1,$2,'profile_reviewed',$3::jsonb)",
        [profile.rows[0].seller_id, req.session.userId, JSON.stringify({ profile_id: req.params.id, status: decision, note })]
      );
      await client.query('COMMIT');
      res.json({ reviewed: true, status: decision });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      console.error('KLIK admin supplier profile review:', error.message);
      res.status(500).json({ error: 'Vérification du dossier fournisseur impossible.' });
    } finally { client.release(); }
  });
}

module.exports = {
  MAX_DOCUMENT_BYTES,
  getDocumentEncryptionKey,
  detectDocumentMime,
  safeFileName,
  encryptDocument,
  decryptDocument,
  migrateProcurementSupplierDossier,
  registerProcurementSupplierDossier
};
