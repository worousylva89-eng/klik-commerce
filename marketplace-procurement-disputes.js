'use strict';

async function migrateProcurementDisputes(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS klik_marketplace_procurement_invoice_disputes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      invoice_id uuid NOT NULL REFERENCES klik_marketplace_procurement_invoices(id) ON DELETE RESTRICT,
      buyer_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      organization_id uuid REFERENCES klik_procurement_organizations(id) ON DELETE RESTRICT,
      opened_by uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      category text NOT NULL CHECK(category IN ('quantity','price','tax','quality','delivery','documents','other')),
      reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 2000),
      status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','supplier_responded','resolved','closed')),
      resolution_note text CHECK(resolution_note IS NULL OR length(resolution_note)<=2000),
      resolved_by uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      resolved_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS klik_marketplace_procurement_invoice_disputes_active_idx
      ON klik_marketplace_procurement_invoice_disputes(invoice_id)
      WHERE status IN ('open','supplier_responded');
    CREATE TABLE IF NOT EXISTS klik_marketplace_procurement_invoice_dispute_messages (
      id bigserial PRIMARY KEY,
      dispute_id uuid NOT NULL REFERENCES klik_marketplace_procurement_invoice_disputes(id) ON DELETE RESTRICT,
      author_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      message text NOT NULL CHECK(length(message) BETWEEN 5 AND 2000),
      kind text NOT NULL CHECK(kind IN ('opening','supplier_response','resolution')),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_procurement_dispute_messages_idx
      ON klik_marketplace_procurement_invoice_dispute_messages(dispute_id,created_at ASC);
  `);
}

function registerProcurementDisputes(app, { pool, auth, notifyUser }) {
  async function disputeAccess(client, dispute, userId, side) {
    if (side === 'supplier') return dispute.seller_id === userId;
    if (dispute.organization_id) {
      const member = await client.query(
        'SELECT role FROM klik_procurement_organization_members WHERE organization_id=$1 AND user_id=$2 FOR SHARE',
        [dispute.organization_id, userId]
      );
      return member.rowCount > 0 && ['owner','approver','requester'].includes(member.rows[0].role);
    }
    return dispute.buyer_id === userId;
  }

  app.post('/api/marketplace/procurement-invoices/:id/disputes', auth, async (req, res) => {
    const category = String(req.body?.category || 'other');
    const reason = String(req.body?.reason || '').trim();
    if (!['quantity','price','tax','quality','delivery','documents','other'].includes(category) || reason.length < 5 || reason.length > 2000) {
      return res.status(400).json({ error: 'Choisissez un motif et décrivez le désaccord (5 à 2 000 caractères).' });
    }
    const client = await pool.connect();
    let supplierId = null;
    try {
      await client.query('BEGIN');
      const found = await client.query(
        'SELECT i.id,i.buyer_id,i.seller_id,i.status,p.organization_id FROM klik_marketplace_procurement_invoices i JOIN klik_marketplace_procurement_orders p ON p.id=i.procurement_order_id WHERE i.id=$1 FOR UPDATE OF i',
        [req.params.id]
      );
      if (!found.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Facture introuvable.' }); }
      const invoice = found.rows[0];
      if (!['under_review','matched','disputed'].includes(invoice.status)) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Une facture approuvée ou annulée ne peut plus ouvrir un nouveau litige.' });
      }
      let allowed = invoice.buyer_id === req.session.userId;
      if (invoice.organization_id) {
        const member = await client.query(
          'SELECT role FROM klik_procurement_organization_members WHERE organization_id=$1 AND user_id=$2 FOR SHARE',
          [invoice.organization_id, req.session.userId]
        );
        allowed = member.rowCount > 0 && ['owner','approver','requester'].includes(member.rows[0].role);
      }
      if (!allowed) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Facture introuvable.' }); }
      const inserted = await client.query(
        'INSERT INTO klik_marketplace_procurement_invoice_disputes(invoice_id,buyer_id,seller_id,organization_id,opened_by,category,reason) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,status,category,reason,created_at',
        [invoice.id, invoice.buyer_id, invoice.seller_id, invoice.organization_id, req.session.userId, category, reason]
      );
      const dispute = inserted.rows[0];
      await client.query(
        "INSERT INTO klik_marketplace_procurement_invoice_dispute_messages(dispute_id,author_id,message,kind) VALUES($1,$2,$3,'opening')",
        [dispute.id, req.session.userId, reason]
      );
      await client.query(
        "UPDATE klik_marketplace_procurement_invoices SET status='disputed',reviewed_by=$2,reviewed_at=now(),updated_at=now() WHERE id=$1 AND status<>'approved'",
        [invoice.id, req.session.userId]
      );
      await client.query(
        "INSERT INTO klik_marketplace_procurement_invoice_events(invoice_id,actor_id,previous_status,new_status,note) VALUES($1,$2,$3,'disputed',$4)",
        [invoice.id, req.session.userId, invoice.status, 'Litige ouvert : '+category+'. '+reason.slice(0, 450)]
      );
      await client.query('COMMIT');
      supplierId = invoice.seller_id;
      if (notifyUser && supplierId) {
        try { await notifyUser(supplierId, 'KLIK · Litige sur une facture', 'Un acheteur a ouvert un litige sur votre facture. Consultez la commande dans KLIK.', '/marketplace', 'klik-procurement-dispute-'+dispute.id); }
        catch (notifyError) { console.warn('KLIK procurement dispute notification:', notifyError.message); }
      }
      res.status(201).json({ dispute, message: 'Litige ouvert. Le fournisseur peut maintenant répondre dans KLIK.' });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      if (error.code === '23505') return res.status(409).json({ error: 'Un litige actif existe déjà pour cette facture.' });
      console.error('KLIK procurement dispute create:', error.message);
      res.status(500).json({ error: 'Ouverture du litige impossible.' });
    } finally { client.release(); }
  });

  app.get('/api/marketplace/procurement-invoices/:id/disputes', auth, async (req, res) => {
    try {
      const invoice = await pool.query(
        'SELECT i.id,i.buyer_id,i.seller_id,p.organization_id FROM klik_marketplace_procurement_invoices i JOIN klik_marketplace_procurement_orders p ON p.id=i.procurement_order_id WHERE i.id=$1',
        [req.params.id]
      );
      if (!invoice.rowCount) return res.status(404).json({ error: 'Facture introuvable.' });
      const row = invoice.rows[0];
      let allowed = row.seller_id === req.session.userId;
      if (row.organization_id) {
        const member = await pool.query('SELECT 1 FROM klik_procurement_organization_members WHERE organization_id=$1 AND user_id=$2',[row.organization_id,req.session.userId]);
        allowed = allowed || member.rowCount > 0;
      } else {
        allowed = allowed || row.buyer_id === req.session.userId;
      }
      if (!allowed) return res.status(404).json({ error: 'Facture introuvable.' });
      const disputes = await pool.query(
        "SELECT d.id,d.category,d.reason,d.status,d.resolution_note,d.created_at,d.updated_at,COALESCE(jsonb_agg(jsonb_build_object('message',m.message,'kind',m.kind,'created_at',m.created_at,'author_name',u.display_name) ORDER BY m.created_at,m.id) FILTER(WHERE m.id IS NOT NULL),'[]'::jsonb) AS messages FROM klik_marketplace_procurement_invoice_disputes d LEFT JOIN klik_marketplace_procurement_invoice_dispute_messages m ON m.dispute_id=d.id LEFT JOIN klik_users u ON u.id=m.author_id WHERE d.invoice_id=$1 GROUP BY d.id ORDER BY d.created_at DESC",
        [req.params.id]
      );
      res.set('Cache-Control','private, no-store');
      res.json({ disputes: disputes.rows });
    } catch (error) {
      console.error('KLIK procurement dispute list:', error.message);
      res.status(500).json({ error: 'Historique des litiges indisponible.' });
    }
  });

  app.post('/api/marketplace/procurement-disputes/:id/responses', auth, async (req, res) => {
    const message = String(req.body?.message || '').trim();
    if (message.length < 5 || message.length > 2000) return res.status(400).json({ error: 'La réponse doit contenir entre 5 et 2 000 caractères.' });
    const client = await pool.connect();
    let buyerId = null;
    try {
      await client.query('BEGIN');
      const found = await client.query('SELECT * FROM klik_marketplace_procurement_invoice_disputes WHERE id=$1 FOR UPDATE',[req.params.id]);
      if (!found.rowCount || found.rows[0].seller_id !== req.session.userId || found.rows[0].status !== 'open') {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Litige introuvable ou réponse non autorisée.' });
      }
      const dispute = found.rows[0];
      buyerId = dispute.buyer_id;
      await client.query(
        "INSERT INTO klik_marketplace_procurement_invoice_dispute_messages(dispute_id,author_id,message,kind) VALUES($1,$2,$3,'supplier_response')",
        [dispute.id, req.session.userId, message]
      );
      await client.query(
        "UPDATE klik_marketplace_procurement_invoice_disputes SET status='supplier_responded',updated_at=now() WHERE id=$1",
        [dispute.id]
      );
      await client.query('COMMIT');
      if (notifyUser && buyerId) {
        try { await notifyUser(buyerId, 'KLIK · Réponse à votre litige', 'Le fournisseur a répondu à votre désaccord. Consultez le dossier dans KLIK.', '/marketplace', 'klik-procurement-dispute-'+dispute.id); }
        catch (notifyError) { console.warn('KLIK procurement dispute response notification:', notifyError.message); }
      }
      res.json({ status: 'supplier_responded', message: 'Votre réponse a été enregistrée.' });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      console.error('KLIK procurement dispute response:', error.message);
      res.status(500).json({ error: 'Enregistrement de la réponse impossible.' });
    } finally { client.release(); }
  });

  app.patch('/api/marketplace/procurement-disputes/:id/resolve', auth, async (req, res) => {
    const decision = String(req.body?.decision || '');
    const note = String(req.body?.note || '').trim();
    if (!['resolved','closed'].includes(decision) || note.length < 5 || note.length > 2000) {
      return res.status(400).json({ error: 'Choisissez une clôture valide et indiquez une résolution (5 à 2 000 caractères).' });
    }
    const client = await pool.connect();
    let supplierId = null;
    try {
      await client.query('BEGIN');
      const found = await client.query('SELECT * FROM klik_marketplace_procurement_invoice_disputes WHERE id=$1 FOR UPDATE',[req.params.id]);
      if (!found.rowCount || !['open','supplier_responded'].includes(found.rows[0].status)) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Litige actif introuvable.' });
      }
      const dispute = found.rows[0];
      if (!await disputeAccess(client, dispute, req.session.userId, 'buyer')) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Litige introuvable ou clôture non autorisée.' });
      }
      await client.query(
        'UPDATE klik_marketplace_procurement_invoice_disputes SET status=$1,resolution_note=$2,resolved_by=$3,resolved_at=now(),updated_at=now() WHERE id=$4',
        [decision, note, req.session.userId, dispute.id]
      );
      await client.query(
        "INSERT INTO klik_marketplace_procurement_invoice_dispute_messages(dispute_id,author_id,message,kind) VALUES($1,$2,$3,'resolution')",
        [dispute.id, req.session.userId, note]
      );
      await client.query('COMMIT');
      supplierId = dispute.seller_id;
      if (notifyUser && supplierId) {
        try { await notifyUser(supplierId, 'KLIK · Litige clôturé', 'Le litige relatif à votre facture a été clôturé. Consultez son historique dans KLIK.', '/marketplace', 'klik-procurement-dispute-'+dispute.id); }
        catch (notifyError) { console.warn('KLIK procurement dispute resolution notification:', notifyError.message); }
      }
      res.json({ status: decision, message: decision === 'resolved' ? 'Litige marqué comme résolu.' : 'Litige clôturé avec réserve.' });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      console.error('KLIK procurement dispute resolve:', error.message);
      res.status(500).json({ error: 'Clôture du litige impossible.' });
    } finally { client.release(); }
  });
}

module.exports = { migrateProcurementDisputes, registerProcurementDisputes };
