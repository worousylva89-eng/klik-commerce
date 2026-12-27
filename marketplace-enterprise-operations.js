'use strict';

const CURRENCIES = /^[A-Z]{3}$/;
const ENTRY_TYPES = new Set(['income', 'expense']);
const CLIENT_ROLES = ['owner', 'requester', 'approver', 'viewer'];

async function migrateEnterpriseOperations(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS klik_enterprise_finance_entries (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id uuid NOT NULL REFERENCES klik_procurement_organizations(id) ON DELETE RESTRICT,
      entry_type text NOT NULL CHECK(entry_type IN ('income','expense')),
      category text NOT NULL CHECK(length(category) BETWEEN 2 AND 80),
      description text NOT NULL DEFAULT '' CHECK(length(description)<=500),
      amount numeric(14,2) NOT NULL CHECK(amount>0),
      currency char(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      entry_date date NOT NULL DEFAULT CURRENT_DATE,
      created_by uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_enterprise_finance_org_date_idx
      ON klik_enterprise_finance_entries(organization_id,entry_date DESC,created_at DESC);
    CREATE TABLE IF NOT EXISTS klik_enterprise_clients (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id uuid NOT NULL REFERENCES klik_procurement_organizations(id) ON DELETE RESTRICT,
      name text NOT NULL CHECK(length(name) BETWEEN 2 AND 120),
      company text NOT NULL DEFAULT '' CHECK(length(company)<=120),
      email text NOT NULL DEFAULT '' CHECK(length(email)<=254),
      phone text NOT NULL DEFAULT '' CHECK(length(phone)<=40),
      notes text NOT NULL DEFAULT '' CHECK(length(notes)<=1000),
      created_by uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      archived_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS klik_enterprise_clients_org_idx
      ON klik_enterprise_clients(organization_id,created_at DESC) WHERE archived_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_enterprise_documents (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id uuid NOT NULL REFERENCES klik_procurement_organizations(id) ON DELETE RESTRICT,
      title text NOT NULL CHECK(length(title) BETWEEN 2 AND 160),
      document_type text NOT NULL CHECK(length(document_type) BETWEEN 2 AND 60),
      reference text NOT NULL DEFAULT '' CHECK(length(reference)<=100),
      document_date date,
      notes text NOT NULL DEFAULT '' CHECK(length(notes)<=1000),
      created_by uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      created_at timestamptz NOT NULL DEFAULT now(),
      archived_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS klik_enterprise_documents_org_idx
      ON klik_enterprise_documents(organization_id,created_at DESC) WHERE archived_at IS NULL;
  `);
}

function registerEnterpriseOperations(app, { pool, auth }) {
  async function role(req, res, organizationId, allowed) {
    const result = await pool.query(
      'SELECT m.role FROM klik_procurement_organization_members m JOIN klik_procurement_organizations o ON o.id=m.organization_id WHERE m.organization_id=$1 AND m.user_id=$2 AND o.deleted_at IS NULL',
      [organizationId, req.session.userId]
    );
    if (!result.rowCount) {
      res.status(404).json({ error: 'Espace professionnel introuvable.' });
      return null;
    }
    const value = result.rows[0].role;
    if (allowed && !allowed.includes(value)) {
      res.status(403).json({ error: 'Votre rôle ne permet pas cette opération.' });
      return null;
    }
    return value;
  }

  app.get('/api/marketplace/procurement-organizations/:id/workspace', auth, async (req, res) => {
    try {
      const memberRole = await role(req, res, req.params.id);
      if (!memberRole) return;
      const [org, finance, clients, documents, commerce, procurement] = await Promise.all([
        pool.query('SELECT id,name,activity_type,sector,country_code,created_by FROM klik_procurement_organizations WHERE id=$1 AND deleted_at IS NULL', [req.params.id]),
        pool.query("SELECT currency,COALESCE(sum(amount) FILTER(WHERE entry_type='income'),0)::numeric(14,2) AS income,COALESCE(sum(amount) FILTER(WHERE entry_type='expense'),0)::numeric(14,2) AS expense,count(*)::int AS entries FROM klik_enterprise_finance_entries WHERE organization_id=$1 GROUP BY currency ORDER BY currency", [req.params.id]),
        pool.query('SELECT count(*)::int AS count FROM klik_enterprise_clients WHERE organization_id=$1 AND archived_at IS NULL', [req.params.id]),
        pool.query('SELECT count(*)::int AS count FROM klik_enterprise_documents WHERE organization_id=$1 AND archived_at IS NULL', [req.params.id]),
        pool.query("SELECT (SELECT count(*)::int FROM klik_marketplace_listings l WHERE l.owner_id=$2 AND l.deleted_at IS NULL) AS listings,(SELECT count(*)::int FROM klik_marketplace_orders o WHERE o.seller_id=$2) AS orders,(SELECT count(*)::int FROM klik_marketplace_orders o WHERE o.seller_id=$2 AND o.status='completed') AS completed_orders", [req.params.id, null]).catch(() => ({ rows: [{ listings: 0, orders: 0, completed_orders: 0 }] })),
        pool.query("SELECT count(*)::int AS count FROM klik_marketplace_procurement_orders WHERE buyer_id=$2", [req.params.id, null]).catch(() => ({ rows: [{ count: 0 }] }))
      ]);
      // Commerce is linked to the account that owns the enterprise; never aggregate another member's private account.
      const owner = await pool.query("SELECT created_by FROM klik_procurement_organizations WHERE id=$1", [req.params.id]);
      const ownerId = owner.rows[0]?.created_by;
      let commerceStats = { listings: 0, orders: 0, completed_orders: 0 };
      let procurementCount = 0;
      if (ownerId) {
        const [c, p] = await Promise.all([
          pool.query("SELECT (SELECT count(*)::int FROM klik_marketplace_listings WHERE owner_id=$1 AND deleted_at IS NULL) AS listings,(SELECT count(*)::int FROM klik_marketplace_orders WHERE seller_id=$1) AS orders,(SELECT count(*)::int FROM klik_marketplace_orders WHERE seller_id=$1 AND status='completed') AS completed_orders", [ownerId]),
          pool.query('SELECT count(*)::int AS count FROM klik_marketplace_procurement_orders WHERE buyer_id=$1', [ownerId])
        ]);
        commerceStats = c.rows[0];
        procurementCount = p.rows[0].count;
      }
      res.set('Cache-Control', 'private, no-store');
      res.json({
        organization: org.rows[0], role: memberRole,
        finance: finance.rows,
        clients_count: clients.rows[0].count,
        documents_count: documents.rows[0].count,
        commerce: commerceStats,
        procurement_orders_count: procurementCount,
        finance_note: 'Les écritures financières sont saisies manuellement et ne constituent pas un relevé bancaire certifié.'
      });
    } catch (error) {
      console.error('KLIK enterprise workspace:', error.message);
      res.status(500).json({ error: 'Tableau de bord professionnel indisponible.' });
    }
  });

  app.get('/api/marketplace/procurement-organizations/:id/finance', auth, async (req, res) => {
    try {
      if (!await role(req, res, req.params.id, ['owner','approver','viewer'])) return;
      const result = await pool.query('SELECT id,entry_type,category,description,amount,currency,entry_date,created_at FROM klik_enterprise_finance_entries WHERE organization_id=$1 ORDER BY entry_date DESC,created_at DESC LIMIT 200', [req.params.id]);
      res.set('Cache-Control', 'private, no-store');
      res.json({ entries: result.rows });
    } catch (error) {
      console.error('KLIK enterprise finance list:', error.message);
      res.status(500).json({ error: 'Journal financier indisponible.' });
    }
  });

  app.post('/api/marketplace/procurement-organizations/:id/finance', auth, async (req, res) => {
    const type = String(req.body?.entry_type || '');
    const category = String(req.body?.category || '').trim();
    const description = String(req.body?.description || '').trim();
    const amount = Number(req.body?.amount);
    const currency = String(req.body?.currency || '').trim().toUpperCase();
    const date = String(req.body?.entry_date || '').trim();
    if (!ENTRY_TYPES.has(type) || category.length < 2 || category.length > 80 || description.length > 500 || !Number.isFinite(amount) || amount <= 0 || amount > 999999999999.99 || !CURRENCIES.test(currency) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
      return res.status(400).json({ error: 'Vérifiez le type, la catégorie, le montant, la devise et la date.' });
    }
    try {
      if (!await role(req, res, req.params.id, ['owner'])) return;
      const result = await pool.query('INSERT INTO klik_enterprise_finance_entries(organization_id,entry_type,category,description,amount,currency,entry_date,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,entry_type,category,description,amount,currency,entry_date,created_at', [req.params.id,type,category,description,amount,currency,date,req.session.userId]);
      await pool.query("INSERT INTO klik_procurement_organization_audit(organization_id,actor_id,action,details) VALUES($1,$2,'finance_entry_created',$3::jsonb)", [req.params.id,req.session.userId,JSON.stringify({ entry_id: result.rows[0].id, entry_type: type, amount, currency })]);
      res.status(201).json({ entry: result.rows[0] });
    } catch (error) {
      console.error('KLIK enterprise finance create:', error.message);
      res.status(500).json({ error: 'Enregistrement financier impossible.' });
    }
  });

  app.get('/api/marketplace/procurement-organizations/:id/clients', auth, async (req, res) => {
    try {
      if (!await role(req, res, req.params.id)) return;
      const result = await pool.query('SELECT id,name,company,email,phone,notes,created_at FROM klik_enterprise_clients WHERE organization_id=$1 AND archived_at IS NULL ORDER BY name LIMIT 500', [req.params.id]);
      res.set('Cache-Control', 'private, no-store');
      res.json({ clients: result.rows });
    } catch (error) {
      console.error('KLIK enterprise clients list:', error.message);
      res.status(500).json({ error: 'Répertoire clients indisponible.' });
    }
  });

  app.post('/api/marketplace/procurement-organizations/:id/clients', auth, async (req, res) => {
    const name = String(req.body?.name || '').trim(), company = String(req.body?.company || '').trim();
    const email = String(req.body?.email || '').trim(), phone = String(req.body?.phone || '').trim(), notes = String(req.body?.notes || '').trim();
    if (name.length < 2 || name.length > 120 || company.length > 120 || email.length > 254 || phone.length > 40 || notes.length > 1000 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return res.status(400).json({ error: 'Vérifiez les informations du client.' });
    try {
      if (!await role(req, res, req.params.id, ['owner','requester'])) return;
      const result = await pool.query('INSERT INTO klik_enterprise_clients(organization_id,name,company,email,phone,notes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,name,company,email,phone,notes,created_at', [req.params.id,name,company,email,phone,notes,req.session.userId]);
      await pool.query("INSERT INTO klik_procurement_organization_audit(organization_id,actor_id,action,details) VALUES($1,$2,'client_created',$3::jsonb)", [req.params.id,req.session.userId,JSON.stringify({ client_id: result.rows[0].id })]);
      res.status(201).json({ client: result.rows[0] });
    } catch (error) {
      console.error('KLIK enterprise client create:', error.message);
      res.status(500).json({ error: 'Enregistrement du client impossible.' });
    }
  });

  app.delete('/api/marketplace/procurement-organizations/:id/clients/:clientId', auth, async (req, res) => {
    try {
      if (!await role(req, res, req.params.id, ['owner'])) return;
      const result = await pool.query('UPDATE klik_enterprise_clients SET archived_at=now(),updated_at=now() WHERE id=$1 AND organization_id=$2 AND archived_at IS NULL RETURNING id', [req.params.clientId,req.params.id]);
      if (!result.rowCount) return res.status(404).json({ error: 'Client introuvable.' });
      await pool.query("INSERT INTO klik_procurement_organization_audit(organization_id,actor_id,action,details) VALUES($1,$2,'client_archived',$3::jsonb)", [req.params.id,req.session.userId,JSON.stringify({ client_id: req.params.clientId })]);
      res.json({ archived: true });
    } catch (error) {
      console.error('KLIK enterprise client archive:', error.message);
      res.status(500).json({ error: 'Archivage du client impossible.' });
    }
  });

  app.get('/api/marketplace/procurement-organizations/:id/documents', auth, async (req, res) => {
    try {
      if (!await role(req, res, req.params.id)) return;
      const result = await pool.query('SELECT id,title,document_type,reference,document_date,notes,created_at FROM klik_enterprise_documents WHERE organization_id=$1 AND archived_at IS NULL ORDER BY created_at DESC LIMIT 300', [req.params.id]);
      res.set('Cache-Control', 'private, no-store');
      res.json({ documents: result.rows, uploads_enabled: false, notice: 'Le registre documentaire est disponible. Le dépôt de fichiers sera activé après configuration et test du stockage privé et de l’antivirus.' });
    } catch (error) {
      console.error('KLIK enterprise documents list:', error.message);
      res.status(500).json({ error: 'Registre documentaire indisponible.' });
    }
  });

  app.post('/api/marketplace/procurement-organizations/:id/documents', auth, async (req, res) => {
    const title = String(req.body?.title || '').trim(), type = String(req.body?.document_type || '').trim();
    const reference = String(req.body?.reference || '').trim(), date = String(req.body?.document_date || '').trim(), notes = String(req.body?.notes || '').trim();
    if (title.length < 2 || title.length > 160 || type.length < 2 || type.length > 60 || reference.length > 100 || notes.length > 1000 || (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))))) return res.status(400).json({ error: 'Vérifiez le titre, le type, la référence et la date.' });
    try {
      if (!await role(req, res, req.params.id, ['owner'])) return;
      const result = await pool.query('INSERT INTO klik_enterprise_documents(organization_id,title,document_type,reference,document_date,notes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,title,document_type,reference,document_date,notes,created_at', [req.params.id,title,type,reference,date||null,notes,req.session.userId]);
      await pool.query("INSERT INTO klik_procurement_organization_audit(organization_id,actor_id,action,details) VALUES($1,$2,'document_registered',$3::jsonb)", [req.params.id,req.session.userId,JSON.stringify({ document_id: result.rows[0].id, document_type: type })]);
      res.status(201).json({ document: result.rows[0] });
    } catch (error) {
      console.error('KLIK enterprise document register:', error.message);
      res.status(500).json({ error: 'Enregistrement du document impossible.' });
    }
  });

  app.delete('/api/marketplace/procurement-organizations/:id/documents/:documentId', auth, async (req, res) => {
    try {
      if (!await role(req, res, req.params.id, ['owner'])) return;
      const result = await pool.query('UPDATE klik_enterprise_documents SET archived_at=now() WHERE id=$1 AND organization_id=$2 AND archived_at IS NULL RETURNING id', [req.params.documentId,req.params.id]);
      if (!result.rowCount) return res.status(404).json({ error: 'Document introuvable.' });
      await pool.query("INSERT INTO klik_procurement_organization_audit(organization_id,actor_id,action,details) VALUES($1,$2,'document_archived',$3::jsonb)", [req.params.id,req.session.userId,JSON.stringify({ document_id: req.params.documentId })]);
      res.json({ archived: true });
    } catch (error) {
      console.error('KLIK enterprise document archive:', error.message);
      res.status(500).json({ error: 'Archivage du document impossible.' });
    }
  });
}

module.exports = { registerEnterpriseOperations, migrateEnterpriseOperations };
