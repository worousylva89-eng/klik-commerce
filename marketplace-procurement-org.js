'use strict';

const crypto = require('crypto');

const ROLES = new Set(['owner', 'requester', 'approver', 'viewer']);
const INVITE_TTL_DAYS = 7;

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase().slice(0, 254);
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function validOrganizationName(value) {
  return typeof value === 'string' && value.trim().length >= 2 && value.trim().length <= 120;
}

function validRole(value) {
  return ROLES.has(String(value || ''));
}

async function migrateProcurementOrganizations(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS klik_procurement_organizations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL CHECK(length(name) BETWEEN 2 AND 120),
      activity_type text NOT NULL DEFAULT 'enterprise' CHECK(activity_type IN ('enterprise','business')),
      description text NOT NULL DEFAULT '' CHECK(length(description)<=1000),
      legal_name text CHECK(legal_name IS NULL OR length(legal_name)<=160),
      sector text NOT NULL DEFAULT '' CHECK(length(sector)<=100),
      country_code char(2) NOT NULL CHECK(country_code ~ '^[A-Z]{2}$'),
      created_by uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS klik_procurement_organization_members (
      organization_id uuid NOT NULL REFERENCES klik_procurement_organizations(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      role text NOT NULL CHECK(role IN ('owner','requester','approver','viewer')),
      invited_by uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      joined_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(organization_id,user_id)
    );
    CREATE INDEX IF NOT EXISTS klik_procurement_org_members_user_idx
      ON klik_procurement_organization_members(user_id,organization_id);
    CREATE UNIQUE INDEX IF NOT EXISTS klik_procurement_org_single_owner_idx
      ON klik_procurement_organization_members(organization_id) WHERE role='owner';
    CREATE TABLE IF NOT EXISTS klik_procurement_organization_invites (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id uuid NOT NULL REFERENCES klik_procurement_organizations(id) ON DELETE CASCADE,
      email_normalized text NOT NULL CHECK(length(email_normalized) BETWEEN 3 AND 254),
      role text NOT NULL CHECK(role IN ('requester','approver','viewer')),
      token_hash text NOT NULL UNIQUE,
      invited_by uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      expires_at timestamptz NOT NULL,
      accepted_by uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      accepted_at timestamptz,
      revoked_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_procurement_org_invites_pending_idx
      ON klik_procurement_organization_invites(organization_id,created_at DESC)
      WHERE accepted_at IS NULL AND revoked_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_procurement_spend_policies (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id uuid NOT NULL REFERENCES klik_procurement_organizations(id) ON DELETE CASCADE,
      currency char(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      approval_threshold numeric(14,2) NOT NULL CHECK(approval_threshold>=0),
      required_approvals smallint NOT NULL DEFAULT 1 CHECK(required_approvals BETWEEN 1 AND 5),
      updated_by uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(organization_id,currency)
    );
    CREATE TABLE IF NOT EXISTS klik_procurement_organization_audit (
      id bigserial PRIMARY KEY,
      organization_id uuid NOT NULL REFERENCES klik_procurement_organizations(id) ON DELETE CASCADE,
      actor_id uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      action text NOT NULL CHECK(length(action) BETWEEN 2 AND 60),
      subject_user_id uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      details jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_procurement_org_audit_idx
      ON klik_procurement_organization_audit(organization_id,created_at DESC);
    ALTER TABLE klik_procurement_organizations ADD COLUMN IF NOT EXISTS activity_type text NOT NULL DEFAULT 'enterprise';
    ALTER TABLE klik_procurement_organizations ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
    ALTER TABLE klik_procurement_organizations ADD COLUMN IF NOT EXISTS public_slug text;
    ALTER TABLE klik_procurement_organizations ADD COLUMN IF NOT EXISTS public_profile_enabled boolean NOT NULL DEFAULT false;\n    ALTER TABLE klik_procurement_organizations ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
  `);
}

function registerProcurementOrganizations(app, { pool, auth, notifyUser }) {
  async function membership(req, res, organizationId, allowedRoles) {
    const result = await pool.query(
      'SELECT m.role FROM klik_procurement_organization_members m JOIN klik_procurement_organizations o ON o.id=m.organization_id WHERE m.organization_id=$1 AND m.user_id=$2 AND o.deleted_at IS NULL',
      [organizationId, req.session.userId]
    );
    if (!result.rowCount) {
      res.status(404).json({ error: 'Espace entreprise introuvable ou accès non autorisé.' });
      return null;
    }
    if (allowedRoles && !allowedRoles.includes(result.rows[0].role)) {
      res.status(403).json({ error: 'Votre rôle ne permet pas cette opération.' });
      return null;
    }
    return result.rows[0].role;
  }

  app.post('/api/marketplace/procurement-organizations', auth, async (req, res) => {
    const name = String(req.body?.name || '').trim();
    const activityType = String(req.body?.activity_type || 'enterprise');
    const legalName = String(req.body?.legal_name || '').trim();
    const sector = String(req.body?.sector || '').trim();
    const description = String(req.body?.description || '').trim();
    const country = String(req.body?.country_code || '').trim().toUpperCase();
    if (!validOrganizationName(name) || !['enterprise','business'].includes(activityType) || legalName.length > 160 || sector.length > 100 || description.length > 1000 || !/^[A-Z]{2}$/.test(country)) {
      return res.status(400).json({ error: 'Indiquez un nom (2 à 120 caractères), un secteur facultatif et un code pays valide.' });
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const org = await client.query(
        'INSERT INTO klik_procurement_organizations(name,legal_name,sector,country_code,created_by,activity_type,description) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,name,legal_name,sector,country_code,activity_type,description,created_at',
        [name, legalName || null, sector, country, req.session.userId, activityType, description]
      );
      await client.query(
        "INSERT INTO klik_procurement_organization_members(organization_id,user_id,role) VALUES($1,$2,'owner')",
        [org.rows[0].id, req.session.userId]
      );
      await client.query(
        "INSERT INTO klik_procurement_organization_audit(organization_id,actor_id,action,details) VALUES($1,$2,'organization_created',$3::jsonb)",
        [org.rows[0].id, req.session.userId, JSON.stringify({ name })]
      );
      await client.query('COMMIT');
      res.status(201).json({ organization: org.rows[0], role: 'owner' });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      console.error('KLIK procurement organization create:', error.message);
      res.status(500).json({ error: 'Création de l’espace entreprise impossible.' });
    } finally { client.release(); }
  });

  app.put('/api/marketplace/procurement-organizations/:id', auth, async (req, res) => {
    const name = String(req.body?.name || '').trim();
    const legalName = String(req.body?.legal_name || '').trim();
    const sector = String(req.body?.sector || '').trim();
    const description = String(req.body?.description || '').trim();
    if (!validOrganizationName(name) || legalName.length > 160 || sector.length > 100 || description.length > 1000) {
      return res.status(400).json({ error: 'Nom, raison sociale, secteur ou description invalide.' });
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const current = await client.query(
        'SELECT o.activity_type,m.role FROM klik_procurement_organizations o JOIN klik_procurement_organization_members m ON m.organization_id=o.id WHERE o.id=$1 AND m.user_id=$2 AND o.deleted_at IS NULL FOR UPDATE OF o,m',
        [req.params.id, req.session.userId]
      );
      if (!current.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Espace introuvable ou accès non autorisé.' });
      }
      if (current.rows[0].role !== 'owner') {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Seul le propriétaire peut modifier cet espace.' });
      }
      const updated = await client.query(
        'UPDATE klik_procurement_organizations SET name=$1,legal_name=$2,sector=$3,description=$4,updated_at=now() WHERE id=$5 RETURNING id,name,legal_name,sector,country_code,activity_type,description',
        [name, legalName || null, sector, description, req.params.id]
      );
      await client.query(
        "INSERT INTO klik_procurement_organization_audit(organization_id,actor_id,action,details) VALUES($1,$2,'organization_updated',$3::jsonb)",
        [req.params.id, req.session.userId, JSON.stringify({ name, activity_type: current.rows[0].activity_type })]
      );
      await client.query('COMMIT');
      res.json({ organization: updated.rows[0] });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      console.error('KLIK procurement organization update:', error.message);
      res.status(500).json({ error: 'Modification de l’espace impossible.' });
    } finally { client.release(); }
  });

  app.delete('/api/marketplace/procurement-organizations/:id', auth, async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const current = await client.query(
        'SELECT o.activity_type,o.name,m.role FROM klik_procurement_organizations o JOIN klik_procurement_organization_members m ON m.organization_id=o.id WHERE o.id=$1 AND m.user_id=$2 FOR UPDATE OF o,m',
        [req.params.id, req.session.userId]
      );
      if (!current.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Espace introuvable ou accès non autorisé.' });
      }
      if (current.rows[0].role !== 'owner') {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Seul le propriétaire peut supprimer cet espace.' });
      }
      await client.query('UPDATE klik_procurement_organizations SET deleted_at=now(),public_profile_enabled=false,updated_at=now() WHERE id=$1', [req.params.id]);
      await client.query('COMMIT');
      res.json({ deleted: true, activity_type: current.rows[0].activity_type });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      if (error.code === '23503') {
        return res.status(409).json({ error: 'Cet espace possède déjà des demandes ou des données professionnelles liées. Pour protéger cet historique, KLIK refuse sa suppression.' });
      }
      console.error('KLIK procurement organization delete:', error.message);
      res.status(500).json({ error: 'Suppression de l’espace impossible.' });
    } finally { client.release(); }
  });

  app.get('/api/marketplace/procurement-organizations/mine', auth, async (req, res) => {
    try {
      const result = await pool.query(
        'SELECT o.id,o.name,o.legal_name,o.sector,o.country_code,o.activity_type,o.description,m.role,m.joined_at FROM klik_procurement_organization_members m JOIN klik_procurement_organizations o ON o.id=m.organization_id WHERE m.user_id=$1 AND o.deleted_at IS NULL ORDER BY o.name',
        [req.session.userId]
      );
      res.set('Cache-Control', 'private, no-store');
      res.json({ organizations: result.rows });
    } catch (error) {
      console.error('KLIK procurement organizations list:', error.message);
      res.status(500).json({ error: 'Chargement des espaces entreprise impossible.' });
    }
  });

  app.get('/api/marketplace/procurement-organizations/:id/members', auth, async (req, res) => {
    try {
      if (!await membership(req, res, req.params.id, null)) return;
      const result = await pool.query(
        'SELECT m.user_id,u.display_name,u.email,m.role,m.joined_at FROM klik_procurement_organization_members m JOIN klik_users u ON u.id=m.user_id WHERE m.organization_id=$1 ORDER BY CASE m.role WHEN \'owner\' THEN 0 WHEN \'approver\' THEN 1 WHEN \'requester\' THEN 2 ELSE 3 END,u.display_name',
        [req.params.id]
      );
      res.set('Cache-Control', 'private, no-store');
      res.json({ members: result.rows });
    } catch (error) {
      console.error('KLIK procurement members:', error.message);
      res.status(500).json({ error: 'Chargement des collaborateurs impossible.' });
    }
  });

  app.get('/api/marketplace/procurement-organizations/:id/invitations', auth, async (req, res) => {
    try {
      const role = await membership(req, res, req.params.id, ['owner','approver']);
      if (!role) return;
      const result = await pool.query(
        'SELECT id,email_normalized AS email,role,expires_at,created_at FROM klik_procurement_organization_invites WHERE organization_id=$1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now() ORDER BY created_at DESC',
        [req.params.id]
      );
      res.set('Cache-Control', 'private, no-store');
      res.json({ invitations: result.rows });
    } catch (error) {
      console.error('KLIK procurement invitations list:', error.message);
      res.status(500).json({ error: 'Chargement des invitations impossible.' });
    }
  });

  app.post('/api/marketplace/procurement-organizations/:id/invitations', auth, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const role = String(req.body?.role || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !validRole(role) || role === 'owner') {
      return res.status(400).json({ error: 'Adresse e-mail ou rôle invalide.' });
    }
    const client = await pool.connect();
    let rawToken;
    try {
      await client.query('BEGIN');
      const current = await client.query(
        'SELECT role FROM klik_procurement_organization_members WHERE organization_id=$1 AND user_id=$2 FOR SHARE',
        [req.params.id, req.session.userId]
      );
      if (!current.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Espace entreprise introuvable.' });
      }
      if (!['owner','approver'].includes(current.rows[0].role)) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Seul le propriétaire ou un approbateur habilité peut inviter.' });
      }
      const existing = await client.query(
        'SELECT id FROM klik_users WHERE lower(email)=$1',
        [email]
      );
      if (existing.rowCount) {
        const member = await client.query(
          'SELECT 1 FROM klik_procurement_organization_members WHERE organization_id=$1 AND user_id=$2',
          [req.params.id, existing.rows[0].id]
        );
        if (member.rowCount) {
          await client.query('ROLLBACK');
          return res.status(409).json({ error: 'Cette personne appartient déjà à l’entreprise.' });
        }
      }
      rawToken = crypto.randomBytes(32).toString('hex');
      const invite = await client.query(
        "INSERT INTO klik_procurement_organization_invites(organization_id,email_normalized,role,token_hash,invited_by,expires_at) VALUES($1,$2,$3,$4,$5,now()+($6::int * interval '1 day')) RETURNING id,expires_at",
        [req.params.id, email, role, hashToken(rawToken), req.session.userId, INVITE_TTL_DAYS]
      );
      await client.query(
        "INSERT INTO klik_procurement_organization_audit(organization_id,actor_id,action,details) VALUES($1,$2,'member_invited',$3::jsonb)",
        [req.params.id, req.session.userId, JSON.stringify({ email, role, invitation_id: invite.rows[0].id })]
      );
      await client.query('COMMIT');
      res.status(201).json({
        invitation: { id: invite.rows[0].id, email, role, expires_at: invite.rows[0].expires_at },
        invitation_token: rawToken,
        message: 'Invitation créée. Transmettez ce lien/token uniquement à la personne invitée.'
      });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      console.error('KLIK procurement invite create:', error.message);
      res.status(500).json({ error: 'Création de l’invitation impossible.' });
    } finally { client.release(); }
  });

  app.post('/api/marketplace/procurement-invitations/accept', auth, async (req, res) => {
    const token = String(req.body?.token || '').trim();
    if (!/^[a-f0-9]{64}$/.test(token)) return res.status(400).json({ error: 'Invitation invalide.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const user = await client.query('SELECT id,lower(email) AS email FROM klik_users WHERE id=$1 FOR SHARE', [req.session.userId]);
      if (!user.rowCount) {
        await client.query('ROLLBACK');
        return res.status(401).json({ error: 'Session expirée.' });
      }
      const invite = await client.query(
        'SELECT id,organization_id,email_normalized,role FROM klik_procurement_organization_invites WHERE token_hash=$1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now() FOR UPDATE',
        [hashToken(token)]
      );
      if (!invite.rowCount || invite.rows[0].email_normalized !== user.rows[0].email) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Invitation expirée, invalide ou destinée à une autre adresse.' });
      }
      await client.query(
        'INSERT INTO klik_procurement_organization_members(organization_id,user_id,role,invited_by) SELECT organization_id,$2,role,invited_by FROM klik_procurement_organization_invites WHERE id=$1 ON CONFLICT(organization_id,user_id) DO NOTHING',
        [invite.rows[0].id, req.session.userId]
      );
      await client.query(
        'UPDATE klik_procurement_organization_invites SET accepted_by=$2,accepted_at=now() WHERE id=$1',
        [invite.rows[0].id, req.session.userId]
      );
      await client.query(
        "INSERT INTO klik_procurement_organization_audit(organization_id,actor_id,action,subject_user_id,details) VALUES($1,$2,'member_joined',$2,$3::jsonb)",
        [invite.rows[0].organization_id, req.session.userId, JSON.stringify({ role: invite.rows[0].role })]
      );
      await client.query('COMMIT');
      res.json({ joined: true, organization_id: invite.rows[0].organization_id, role: invite.rows[0].role });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      console.error('KLIK procurement invite accept:', error.message);
      res.status(500).json({ error: 'Acceptation de l’invitation impossible.' });
    } finally { client.release(); }
  });

  app.patch('/api/marketplace/procurement-organizations/:id/members/:userId', auth, async (req, res) => {
    const role = String(req.body?.role || '');
    if (!validRole(role) || role === 'owner') return res.status(400).json({ error: 'Rôle invalide.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const actor = await client.query(
        'SELECT role FROM klik_procurement_organization_members WHERE organization_id=$1 AND user_id=$2 FOR UPDATE',
        [req.params.id, req.session.userId]
      );
      if (!actor.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Espace entreprise introuvable.' });
      }
      if (actor.rows[0].role !== 'owner') {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Seul le propriétaire peut modifier les rôles.' });
      }
      const target = await client.query(
        'SELECT role FROM klik_procurement_organization_members WHERE organization_id=$1 AND user_id=$2 FOR UPDATE',
        [req.params.id, req.params.userId]
      );
      if (!target.rowCount || target.rows[0].role === 'owner') {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Collaborateur introuvable ou rôle non modifiable.' });
      }
      await client.query(
        'UPDATE klik_procurement_organization_members SET role=$1,updated_at=now() WHERE organization_id=$2 AND user_id=$3',
        [role, req.params.id, req.params.userId]
      );
      await client.query(
        "INSERT INTO klik_procurement_organization_audit(organization_id,actor_id,action,subject_user_id,details) VALUES($1,$2,'member_role_changed',$3,$4::jsonb)",
        [req.params.id, req.session.userId, req.params.userId, JSON.stringify({ role })]
      );
      await client.query('COMMIT');
      res.json({ updated: true, role });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      console.error('KLIK procurement member role:', error.message);
      res.status(500).json({ error: 'Modification du rôle impossible.' });
    } finally { client.release(); }
  });

  app.delete('/api/marketplace/procurement-organizations/:id/invitations/:inviteId', auth, async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const actor = await client.query(
        "SELECT role FROM klik_procurement_organization_members WHERE organization_id=$1 AND user_id=$2 FOR SHARE",
        [req.params.id, req.session.userId]
      );
      if (!actor.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Espace entreprise introuvable.' });
      }
      if (actor.rows[0].role !== 'owner') {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Seul le propriétaire peut révoquer une invitation.' });
      }
      const invite = await client.query(
        "UPDATE klik_procurement_organization_invites SET revoked_at=now() WHERE id=$1 AND organization_id=$2 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id,email_normalized",
        [req.params.inviteId, req.params.id]
      );
      if (!invite.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Invitation active introuvable.' });
      }
      await client.query(
        "INSERT INTO klik_procurement_organization_audit(organization_id,actor_id,action,details) VALUES($1,$2,'invitation_revoked',$3::jsonb)",
        [req.params.id, req.session.userId, JSON.stringify({ invitation_id: invite.rows[0].id, email: invite.rows[0].email_normalized })]
      );
      await client.query('COMMIT');
      res.json({ revoked: true });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      console.error('KLIK procurement invitation revoke:', error.message);
      res.status(500).json({ error: 'Révocation de l’invitation impossible.' });
    } finally { client.release(); }
  });

  app.delete('/api/marketplace/procurement-organizations/:id/members/:userId', auth, async (req, res) => {
    if (req.params.userId === req.session.userId) return res.status(400).json({ error: 'Le propriétaire ne peut pas se retirer lui-même de cet espace.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const actor = await client.query(
        "SELECT role FROM klik_procurement_organization_members WHERE organization_id=$1 AND user_id=$2 FOR SHARE",
        [req.params.id, req.session.userId]
      );
      if (!actor.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Espace entreprise introuvable.' });
      }
      if (actor.rows[0].role !== 'owner') {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Seul le propriétaire peut retirer un collaborateur.' });
      }
      const removed = await client.query(
        "DELETE FROM klik_procurement_organization_members WHERE organization_id=$1 AND user_id=$2 AND role<>'owner' RETURNING user_id,role",
        [req.params.id, req.params.userId]
      );
      if (!removed.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Collaborateur introuvable ou propriétaire protégé.' });
      }
      await client.query(
        "INSERT INTO klik_procurement_organization_audit(organization_id,actor_id,action,subject_user_id,details) VALUES($1,$2,'member_removed',$3,$4::jsonb)",
        [req.params.id, req.session.userId, req.params.userId, JSON.stringify({ previous_role: removed.rows[0].role })]
      );
      await client.query('COMMIT');
      res.json({ removed: true });
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      console.error('KLIK procurement member remove:', error.message);
      res.status(500).json({ error: 'Retrait du collaborateur impossible.' });
    } finally { client.release(); }
  });

  app.put('/api/marketplace/procurement-organizations/:id/spend-policies', auth, async (req, res) => {
    const currency = String(req.body?.currency || '').trim().toUpperCase();
    const threshold = Number(req.body?.approval_threshold);
    const approvals = Number(req.body?.required_approvals ?? 1);
    if (!/^[A-Z]{3}$/.test(currency) || !Number.isFinite(threshold) || threshold < 0 || threshold > 999999999999.99 || !Number.isInteger(approvals) || approvals < 1 || approvals > 5) {
      return res.status(400).json({ error: 'Devise, seuil ou nombre d’approbations invalide.' });
    }
    try {
      const role = await membership(req, res, req.params.id, ['owner']);
      if (!role) return;
      const result = await pool.query(
        'INSERT INTO klik_procurement_spend_policies(organization_id,currency,approval_threshold,required_approvals,updated_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(organization_id,currency) DO UPDATE SET approval_threshold=EXCLUDED.approval_threshold,required_approvals=EXCLUDED.required_approvals,updated_by=EXCLUDED.updated_by,updated_at=now() RETURNING currency,approval_threshold,required_approvals,updated_at',
        [req.params.id, currency, threshold, approvals, req.session.userId]
      );
      await pool.query(
        "INSERT INTO klik_procurement_organization_audit(organization_id,actor_id,action,details) VALUES($1,$2,'spend_policy_updated',$3::jsonb)",
        [req.params.id, req.session.userId, JSON.stringify({ currency, approval_threshold: threshold, required_approvals: approvals })]
      );
      res.json({ policy: result.rows[0] });
    } catch (error) {
      console.error('KLIK procurement spend policy:', error.message);
      res.status(500).json({ error: 'Enregistrement de la règle de dépense impossible.' });
    }
  });

  app.get('/api/marketplace/procurement-organizations/:id/spend-policies', auth, async (req, res) => {
    try {
      if (!await membership(req, res, req.params.id, null)) return;
      const result = await pool.query(
        'SELECT currency,approval_threshold,required_approvals,updated_at FROM klik_procurement_spend_policies WHERE organization_id=$1 ORDER BY currency',
        [req.params.id]
      );
      res.set('Cache-Control', 'private, no-store');
      res.json({ policies: result.rows });
    } catch (error) {
      console.error('KLIK procurement spend policies:', error.message);
      res.status(500).json({ error: 'Chargement des règles de dépense impossible.' });
    }
  });
}

module.exports = { registerProcurementOrganizations, migrateProcurementOrganizations, validOrganizationName, validRole, normalizeEmail };
