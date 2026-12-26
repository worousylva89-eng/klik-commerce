'use strict';

const MAX_APPROVALS = 5;

async function migrateProcurementApprovals(pool) {
  await pool.query(`
    ALTER TABLE klik_marketplace_procurement_orders
      ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES klik_procurement_organizations(id) ON DELETE RESTRICT;
    ALTER TABLE klik_marketplace_requests
      ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES klik_procurement_organizations(id) ON DELETE RESTRICT,
      ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'not_required',
      ADD COLUMN IF NOT EXISTS required_approvals smallint NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS approved_at timestamptz;
    UPDATE klik_marketplace_procurement_orders p SET organization_id=r.organization_id FROM klik_marketplace_requests r WHERE r.id=p.request_id AND p.organization_id IS NULL AND r.organization_id IS NOT NULL;
    ALTER TABLE klik_marketplace_requests
      DROP CONSTRAINT IF EXISTS klik_marketplace_requests_approval_status_check;
    ALTER TABLE klik_marketplace_requests
      ADD CONSTRAINT klik_marketplace_requests_approval_status_check
      CHECK (approval_status IN ('not_required','pending','approved','rejected'));
    ALTER TABLE klik_marketplace_requests
      DROP CONSTRAINT IF EXISTS klik_marketplace_requests_required_approvals_check;
    ALTER TABLE klik_marketplace_requests
      ADD CONSTRAINT klik_marketplace_requests_required_approvals_check
      CHECK (required_approvals BETWEEN 0 AND 5);
    CREATE INDEX IF NOT EXISTS klik_marketplace_requests_org_idx
      ON klik_marketplace_requests(organization_id,created_at DESC)
      WHERE organization_id IS NOT NULL;
    CREATE TABLE IF NOT EXISTS klik_procurement_request_approvals (
      id bigserial PRIMARY KEY,
      request_id uuid NOT NULL REFERENCES klik_marketplace_requests(id) ON DELETE RESTRICT,
      organization_id uuid NOT NULL REFERENCES klik_procurement_organizations(id) ON DELETE RESTRICT,
      approver_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      decision text NOT NULL CHECK(decision IN ('approved','rejected')),
      note text NOT NULL DEFAULT '' CHECK(length(note)<=500),
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(request_id,approver_id)
    );
    CREATE INDEX IF NOT EXISTS klik_procurement_request_approvals_org_idx
      ON klik_procurement_request_approvals(organization_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS klik_procurement_invoice_approvals (
      id bigserial PRIMARY KEY,
      invoice_id uuid NOT NULL REFERENCES klik_marketplace_procurement_invoices(id) ON DELETE RESTRICT,
      organization_id uuid NOT NULL REFERENCES klik_procurement_organizations(id) ON DELETE RESTRICT,
      approver_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(invoice_id,approver_id)
    );
    CREATE INDEX IF NOT EXISTS klik_procurement_invoice_approvals_org_idx
      ON klik_procurement_invoice_approvals(organization_id,created_at DESC);
  `);
}

function registerProcurementApprovals(app, { pool, auth, notifyUser }) {
  app.get('/api/marketplace/procurement-organizations/:id/pending-approvals', auth, async (req, res) => {
    try {
      const member = await pool.query(
        'SELECT role FROM klik_procurement_organization_members WHERE organization_id=$1 AND user_id=$2',
        [req.params.id, req.session.userId]
      );
      if (!member.rowCount) return res.status(404).json({ error: 'Espace entreprise introuvable.' });
      if (!['owner','approver'].includes(member.rows[0].role)) return res.status(403).json({ error: 'Votre rôle ne permet pas de valider les achats.' });
      const pending = await pool.query(
        "SELECT r.id,r.title,r.quantity,r.unit_label,r.budget_max,r.currency,r.needed_by,r.created_at,r.buyer_id,u.display_name AS requester_name,r.required_approvals,(SELECT count(*)::int FROM klik_procurement_request_approvals a WHERE a.request_id=r.id AND a.decision='approved') AS approvals_count,EXISTS(SELECT 1 FROM klik_procurement_request_approvals a WHERE a.request_id=r.id AND a.approver_id=$2) AS already_voted FROM klik_marketplace_requests r JOIN klik_users u ON u.id=r.buyer_id WHERE r.organization_id=$1 AND r.approval_status='pending' AND r.buyer_id<>$2 ORDER BY r.created_at ASC LIMIT 100",
        [req.params.id, req.session.userId]
      );
      res.set('Cache-Control', 'private, no-store');
      res.json({ requests: pending.rows });
    } catch (error) {
      console.error('KLIK procurement pending approvals:', error.message);
      res.status(500).json({ error: 'Demandes à valider indisponibles.' });
    }
  });
  app.get('/api/marketplace/requests/:id/approvals', auth, async (req, res) => {
    try {
      const request = await pool.query(
        'SELECT id,buyer_id,organization_id,approval_status,required_approvals,approved_at FROM klik_marketplace_requests WHERE id=$1',
        [req.params.id]
      );
      if (!request.rowCount) return res.status(404).json({ error: 'Demande introuvable.' });
      const row = request.rows[0];
      if (row.organization_id) {
        const member = await pool.query(
          'SELECT role FROM klik_procurement_organization_members WHERE organization_id=$1 AND user_id=$2',
          [row.organization_id, req.session.userId]
        );
        if (!member.rowCount) return res.status(404).json({ error: 'Demande introuvable.' });
      } else if (row.buyer_id !== req.session.userId) {
        return res.status(404).json({ error: 'Demande introuvable.' });
      }
      const approvals = row.organization_id
        ? await pool.query(
            'SELECT a.decision,a.note,a.created_at,u.display_name AS approver_name FROM klik_procurement_request_approvals a JOIN klik_users u ON u.id=a.approver_id WHERE a.request_id=$1 ORDER BY a.created_at,a.id',
            [row.id]
          )
        : { rows: [] };
      res.set('Cache-Control', 'private, no-store');
      res.json({
        approval_status: row.approval_status,
        required_approvals: row.required_approvals,
        approvals_count: approvals.rows.filter(x => x.decision === 'approved').length,
        approvals: approvals.rows,
        approved_at: row.approved_at
      });
    } catch (error) {
      console.error('KLIK procurement approval status:', error.message);
      res.status(500).json({ error: 'État des validations indisponible.' });
    }
  });

  app.post('/api/marketplace/requests/:id/approval', auth, async (req, res) => {
    const decision = String(req.body?.decision || '');
    const note = String(req.body?.note || '').trim().slice(0, 500);
    if (!['approved','rejected'].includes(decision)) {
      return res.status(400).json({ error: 'Choisissez une décision valide.' });
    }
    if (decision === 'rejected' && note.length < 5) {
      return res.status(400).json({ error: 'Un motif de refus de 5 caractères minimum est obligatoire.' });
    }
    const client = await pool.connect();
    let requesterId = null;
    let orgId = null;
    let becameApproved = false;
    try {
      await client.query('BEGIN');
      const found = await client.query(
        'SELECT id,buyer_id,organization_id,approval_status,required_approvals,status FROM klik_marketplace_requests WHERE id=$1 FOR UPDATE',
        [req.params.id]
      );
      if (!found.rowCount || !found.rows[0].organization_id) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Demande professionnelle introuvable.' });
      }
      const request = found.rows[0];
      requesterId = request.buyer_id;
      orgId = request.organization_id;
      const member = await client.query(
        'SELECT role FROM klik_procurement_organization_members WHERE organization_id=$1 AND user_id=$2 FOR SHARE',
        [orgId, req.session.userId]
      );
      if (!member.rowCount || !['owner','approver'].includes(member.rows[0].role)) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Seul le propriétaire ou un approbateur peut valider cette demande.' });
      }
      if (request.buyer_id === req.session.userId) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'La personne qui a créé la demande ne peut pas approuver sa propre demande.' });
      }
      if (request.approval_status !== 'pending') {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Cette demande ne nécessite plus de validation.' });
      }
      await client.query(
        'INSERT INTO klik_procurement_request_approvals(request_id,organization_id,approver_id,decision,note) VALUES($1,$2,$3,$4,$5)',
        [request.id, orgId, req.session.userId, decision, note]
      );
      await client.query(
        "INSERT INTO klik_procurement_organization_audit(organization_id,actor_id,action,details) VALUES($1,$2,'procurement_request_decided',$3::jsonb)",
        [orgId, req.session.userId, JSON.stringify({ request_id: request.id, decision, note })]
      );
      if (decision === 'rejected') {
        await client.query(
          "UPDATE klik_marketplace_requests SET approval_status='rejected',status='closed',updated_at=now() WHERE id=$1",
          [request.id]
        );
      } else {
        const count = await client.query(
          "SELECT count(*)::int AS approved FROM klik_procurement_request_approvals WHERE request_id=$1 AND decision='approved'",
          [request.id]
        );
        if (Number(count.rows[0].approved) >= Number(request.required_approvals)) {
          await client.query(
            "UPDATE klik_marketplace_requests SET approval_status='approved',approved_at=now(),updated_at=now() WHERE id=$1",
            [request.id]
          );
          becameApproved = true;
        }
      }
      await client.query('COMMIT');
      if (notifyUser && requesterId) {
        const message = decision === 'rejected'
          ? 'Votre demande d’approvisionnement a été refusée par un approbateur.'
          : becameApproved
            ? 'Les validations requises sont obtenues. Votre demande d’approvisionnement est maintenant publiée.'
            : 'Une validation a été enregistrée. D’autres approbations sont encore nécessaires.';
        try { await notifyUser(requesterId, 'KLIK · Validation des achats', message, '/marketplace', 'klik-procurement-approval-' + request.id); }
        catch (notifyError) { console.warn('KLIK procurement approval notification:', notifyError.message); }
      }
      res.json({ decision, approval_status: decision === 'rejected' ? 'rejected' : becameApproved ? 'approved' : 'pending', published: becameApproved });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      if (error.code === '23505') return res.status(409).json({ error: 'Vous avez déjà voté sur cette demande.' });
      console.error('KLIK procurement approval decision:', error.message);
      res.status(500).json({ error: 'Enregistrement de la validation impossible.' });
    } finally {
      client.release();
    }
  });
}

module.exports = { migrateProcurementApprovals, registerProcurementApprovals };
