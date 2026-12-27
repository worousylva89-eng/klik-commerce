'use strict';

const crypto = require('node:crypto');

function slugBase(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'entreprise';
}

async function migrateProcurementPublicProfiles(pool) {
  await pool.query(`
    ALTER TABLE klik_procurement_organizations
      ADD COLUMN IF NOT EXISTS public_slug text,
      ADD COLUMN IF NOT EXISTS public_profile_enabled boolean NOT NULL DEFAULT false;\n    ALTER TABLE klik_procurement_organizations ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
    CREATE UNIQUE INDEX IF NOT EXISTS klik_procurement_organizations_public_slug_idx
      ON klik_procurement_organizations(public_slug)
      WHERE public_slug IS NOT NULL;
  `);
}

function registerProcurementPublicProfiles(app, { pool, auth }) {
  async function requireOwner(req, res) {
    const member = await pool.query(
      "SELECT m.role FROM klik_procurement_organization_members m JOIN klik_procurement_organizations o ON o.id=m.organization_id WHERE m.organization_id=$1 AND m.user_id=$2 AND o.deleted_at IS NULL",
      [req.params.id, req.session.userId]
    );
    if (!member.rowCount) {
      res.status(404).json({ error: "Espace entreprise introuvable ou accès non autorisé." });
      return false;
    }
    if (member.rows[0].role !== 'owner') {
      res.status(403).json({ error: "Seul le propriétaire peut gérer le lien public de cette entreprise." });
      return false;
    }
    return true;
  }

  app.get('/api/marketplace/procurement-organizations/:id/public-link', auth, async (req, res) => {
    try {
      if (!await requireOwner(req, res)) return;
      let result = await pool.query(
        'SELECT id,name,activity_type,public_slug,public_profile_enabled FROM klik_procurement_organizations WHERE id=$1 AND deleted_at IS NULL',
        [req.params.id]
      );
      if (!result.rowCount) return res.status(404).json({ error: "Espace entreprise introuvable." });
      if (!result.rows[0].public_slug) {
        const slug = slugBase(result.rows[0].name) + '-' + crypto.randomBytes(6).toString('hex');
        await pool.query(
          'UPDATE klik_procurement_organizations SET public_slug=$2 WHERE id=$1 AND public_slug IS NULL',
          [req.params.id, slug]
        );
        result = await pool.query(
          'SELECT id,name,activity_type,public_slug,public_profile_enabled FROM klik_procurement_organizations WHERE id=$1',
          [req.params.id]
        );
      }
      res.set('Cache-Control', 'private, no-store');
      const publicOrigin = process.env.KLIK_PUBLIC_ORIGIN || (process.env.RENDER_EXTERNAL_HOSTNAME ? 'https://' + process.env.RENDER_EXTERNAL_HOSTNAME : '');
      const publicPath = '/' + (result.rows[0].activity_type === 'business' ? 'business' : 'entreprise') + '/' + encodeURIComponent(result.rows[0].public_slug);
      res.json({
        slug: result.rows[0].public_slug,
        public_url: publicOrigin ? new URL(publicPath, publicOrigin).toString() : null,
        enabled: result.rows[0].public_profile_enabled,
        name: result.rows[0].name,
        activity_type: result.rows[0].activity_type
      });
    } catch (error) {
      console.error('KLIK procurement public link:', error.message);
      res.status(500).json({ error: "Création du lien public impossible." });
    }
  });

  app.patch('/api/marketplace/procurement-organizations/:id/public-link', auth, async (req, res) => {
    try {
      if (!await requireOwner(req, res)) return;
      if (typeof req.body?.enabled !== 'boolean') {
        return res.status(400).json({ error: "Indiquez si la page publique doit être activée." });
      }
      const result = await pool.query(
        'UPDATE klik_procurement_organizations SET public_profile_enabled=$2 WHERE id=$1 RETURNING public_slug,public_profile_enabled',
        [req.params.id, req.body.enabled]
      );
      if (!result.rowCount) return res.status(404).json({ error: "Espace entreprise introuvable." });
      res.set('Cache-Control', 'private, no-store');
      res.json({ slug: result.rows[0].public_slug, enabled: result.rows[0].public_profile_enabled });
    } catch (error) {
      console.error('KLIK procurement public visibility:', error.message);
      res.status(500).json({ error: "Modification de la visibilité impossible." });
    }
  });

  app.get('/api/marketplace/public-business/:slug', async (req, res) => {
    try {
      const slug = String(req.params.slug || '').slice(0, 80);
      const result = await pool.query(
        'SELECT name,sector,country_code,activity_type,description FROM klik_procurement_organizations WHERE public_slug=$1 AND public_profile_enabled=true AND deleted_at IS NULL',
        [slug]
      );
      if (!result.rowCount) return res.status(404).json({ error: "Cette page d’entreprise n’est pas disponible." });
      res.set('Cache-Control', 'no-store');
      res.json({ business: result.rows[0] });
    } catch (error) {
      console.error('KLIK public business profile:', error.message);
      res.status(500).json({ error: "Chargement de la page publique impossible." });
    }
  });
}

module.exports = {
  slugBase,
  migrateProcurementPublicProfiles,
  registerProcurementPublicProfiles
};
