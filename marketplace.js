const express = require('express');

function registerMarketplace(app, { pool, auth, rate }) {
  const listingLimiter = rate({ windowMs: 60 * 60 * 1000, limit: 12, standardHeaders: true, legacyHeaders: false });
  const reportLimiter = rate({ windowMs: 60 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false });

  async function admin(req, res, next) {
    try {
      const configuredEmail = String(process.env.KLIK_ADMIN_EMAIL || '').trim().toLowerCase();
      const configuredUserId = String(process.env.KLIK_ADMIN_USER_ID || '').trim();
      if (!configuredEmail || !configuredUserId) return res.status(503).json({ error: "L'administration Marketplace n'est pas encore configurée." });
      const result = await pool.query('SELECT id,email FROM klik_users WHERE id=$1', [req.session.userId]);
      if (!result.rowCount) return res.status(401).json({ error: 'Session expirée.' });
      if (String(result.rows[0].id) !== configuredUserId || String(result.rows[0].email).toLowerCase() !== configuredEmail) return res.status(403).json({ error: 'Accès réservé à l’administration KLIK.' });
      next();
    } catch (error) {
      console.error('Marketplace admin check:', error.message);
      res.status(500).json({ error: 'Vérification administrative impossible.' });
    }
  }

  function cleanText(value, max) {
    return String(value ?? '').trim().slice(0, max);
  }

  function validImage(value) {
    if (!value) return null;
    const image = String(value);
    if (image.length > 490000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(image)) return undefined;
    return image;
  }

  function validImages(value) {
    if (value === undefined || value === null) return null;
    if (!Array.isArray(value) || value.length > 5) return undefined;
    const images = value.map(validImage);
    if (images.some(image => image === undefined)) return undefined;
    return images.filter(Boolean);
  }

  app.get('/api/marketplace/listings', async (req, res) => {
    try {
      const q = cleanText(req.query.q, 100);
      const category = cleanText(req.query.category, 60);
      const condition = cleanText(req.query.condition, 30);
      const location = cleanText(req.query.location, 100);
      const currency = cleanText(req.query.currency, 3).toUpperCase();
      const minPrice = req.query.min_price === undefined || req.query.min_price === '' ? null : Number(req.query.min_price);
      const maxPrice = req.query.max_price === undefined || req.query.max_price === '' ? null : Number(req.query.max_price);
      if ((minPrice !== null && (!Number.isFinite(minPrice) || minPrice < 0)) || (maxPrice !== null && (!Number.isFinite(maxPrice) || maxPrice < 0))) return res.status(400).json({ error: 'Fourchette de prix invalide.' });
      const values = [];
      let where = "l.status='approved' AND l.deleted_at IS NULL";
      if (q) { values.push('%' + q.replace(/[\\%_]/g, '\\      const q = cleanText(req.query.q, 100);
      const category = cleanText(req.query.category, 60);
      const values = [];
      let where = "l.status='approved' AND l.deleted_at IS NULL";
      if (q) { values.push('%' + q.replace(/[\\%_]/g, '\\$&') + '%'); where += " AND (l.title ILIKE $" + values.length + " OR l.description ILIKE $" + values.length + ")"; }
      if (category) { values.push(category); where += ' AND l.category=$' + values.length; }
      const result = await pool.query(
        "SELECT l.id,l.title,l.description,l.price,l.currency,l.category,l.item_condition,l.location_label,l.image_data,l.image_gallery,l.created_at,u.display_name AS seller_name FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id WHERE " + where + " ORDER BY l.approved_at DESC,l.created_at DESC LIMIT 100",
        values
      );') + '%'); where += " AND (l.title ILIKE $" + values.length + " OR l.description ILIKE $" + values.length + ")"; }
      if (category) { values.push(category); where += ' AND l.category=
      res.set('Cache-Control', 'public, max-age=60');
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace public listings:', error.message);
      res.status(500).json({ error: 'Annonces momentanément indisponibles.' });
    }
  });

  app.get('/api/marketplace/favorites', auth, async (req, res) => {
    try {
      const result = await pool.query("SELECT l.id,l.owner_id AS seller_id,l.title,l.price,l.currency,l.category,l.item_condition,l.availability,l.location_label,l.image_data,l.image_gallery,l.created_at,u.display_name AS seller_name FROM klik_marketplace_favorites f JOIN klik_marketplace_listings l ON l.id=f.listing_id JOIN klik_users u ON u.id=l.owner_id WHERE f.user_id=$1 AND l.status='approved' AND l.deleted_at IS NULL ORDER BY f.created_at DESC", [req.session.userId]);
      res.json({ listings: result.rows });
    } catch (error) { res.status(500).json({ error: 'Chargement des favoris impossible.' }); }
  });

  app.post('/api/marketplace/listings/:id/favorite', auth, async (req, res) => {
    try {
      const exists = await pool.query("SELECT id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL", [req.params.id]);
      if (!exists.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      await pool.query("INSERT INTO klik_marketplace_favorites(user_id,listing_id) VALUES($1,$2) ON CONFLICT(user_id,listing_id) DO NOTHING", [req.session.userId, req.params.id]);
      res.status(201).json({ saved: true });
    } catch (error) { res.status(500).json({ error: 'Enregistrement du favori impossible.' }); }
  });

  app.delete('/api/marketplace/listings/:id/favorite', auth, async (req, res) => {
    try {
      await pool.query("DELETE FROM klik_marketplace_favorites WHERE user_id=$1 AND listing_id=$2", [req.session.userId, req.params.id]);
      res.json({ saved: false });
    } catch (error) { res.status(500).json({ error: 'Suppression du favori impossible.' }); }
  });

  app.patch('/api/marketplace/listings/:id/availability', auth, async (req, res) => {
    const availability = String(req.body.availability || '');
    if (!['available','reserved','sold'].includes(availability)) return res.status(400).json({ error: 'Disponibilité invalide.' });
    try {
      const result = await pool.query("UPDATE klik_marketplace_listings SET availability=$1,updated_at=now() WHERE id=$2 AND owner_id=$3 AND status='approved' AND deleted_at IS NULL RETURNING id,availability", [availability, req.params.id, req.session.userId]);
      if (!result.rowCount) return res.status(404).json({ error: 'Annonce approuvée introuvable.' });
      res.json({ listing: result.rows[0] });
    } catch (error) { res.status(500).json({ error: 'Mise à jour de la disponibilité impossible.' }); }
  });

  app.post('/api/marketplace/listings/:id/contact', auth, async (req, res) => {
    try {
      const listing = await pool.query("SELECT owner_id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL", [req.params.id]);
      if (!listing.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      const sellerId = listing.rows[0].owner_id;
      if (sellerId === req.session.userId) return res.status(400).json({ error: 'Vous êtes le vendeur de cette annonce.' });
      const old = await pool.query("SELECT id,status,requester_id FROM klik_contacts WHERE least(requester_id,recipient_id)=least($1,$2) AND greatest(requester_id,recipient_id)=greatest($1,$2)", [req.session.userId, sellerId]);
      const relation = old.rows[0];
      if (relation?.status === 'accepted') return res.json({ ok: true, status: 'accepted', message: 'Ce vendeur est déjà dans vos contacts. Ouvrez vos discussions KLIK pour lui écrire.' });
      if (relation?.status === 'pending') return res.status(409).json({ error: relation.requester_id === req.session.userId ? 'Votre demande de contact est déjà envoyée.' : 'Ce vendeur vous a déjà envoyé une demande. Consultez vos demandes de contact.' });
      if (relation?.status === 'blocked') return res.status(403).json({ error: 'Cette relation ne peut pas être créée.' });
      if (relation) await pool.query("UPDATE klik_contacts SET requester_id=$1,recipient_id=$2,status='pending',updated_at=now() WHERE id=$3", [req.session.userId, sellerId, relation.id]);
      else await pool.query("INSERT INTO klik_contacts(requester_id,recipient_id) VALUES($1,$2)", [req.session.userId, sellerId]);
      res.status(201).json({ ok: true, status: 'pending', message: 'Demande de contact envoyée au vendeur. Vous pourrez discuter dans KLIK après son acceptation.' });
    } catch (error) {
      console.error('Marketplace seller contact:', error.message);
      res.status(500).json({ error: 'Demande de contact impossible.' });
    }
  });

  app.post('/api/marketplace/listings/:id/view', async (req, res) => {
    try {
      await pool.query("UPDATE klik_marketplace_listings SET view_count=view_count+1 WHERE id=$1 AND status='approved' AND deleted_at IS NULL", [req.params.id]);
      res.json({ ok: true });
    } catch (error) { res.status(500).json({ error: 'Comptage de la vue impossible.' }); }
  });

  app.get('/api/marketplace/sellers/:id', async (req, res) => {
    try {
      const seller = await pool.query("SELECT id,display_name FROM klik_users WHERE id=$1", [req.params.id]);
      if (!seller.rowCount) return res.status(404).json({ error: 'Vendeur introuvable.' });
      const listings = await pool.query("SELECT id,title,price,currency,category,item_condition,availability,location_label,image_data,image_gallery,created_at FROM klik_marketplace_listings WHERE owner_id=$1 AND status='approved' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 60", [req.params.id]);
      res.json({ seller: seller.rows[0], listings: listings.rows });
    } catch (error) { res.status(500).json({ error: 'Profil vendeur indisponible.' }); }
  });

  app.get('/api/marketplace/my-shop', auth, async (req, res) => {
    try {
      const result = await pool.query("SELECT id,name FROM klik_shops WHERE owner_id=$1", [req.session.userId]);
      res.json({ shop: result.rows[0] || null });
    } catch (error) {
      res.status(500).json({ error: 'Chargement de la boutique impossible.' });
    }
  });

  app.post('/api/marketplace/listings', auth, listingLimiter, async (req, res) => {
    const title = cleanText(req.body.title, 120);
    const description = cleanText(req.body.description, 2000);
    const category = cleanText(req.body.category, 60);
    const condition = cleanText(req.body.item_condition, 30);
    const location = cleanText(req.body.location_label, 120);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data);
    const images = validImages(req.body.images_data);
    if (!title || title.length < 3 || !description || !category || !location ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined || images === undefined) {
      return res.status(400).json({ error: 'Vérifiez le titre, la description, la catégorie, le prix, la devise, l’état, le lieu et la photo (facultative).' });
    }
    const shopId = req.body.shop_id ? String(req.body.shop_id) : null;
    try {
      if (shopId) {
        const shop = await pool.query("SELECT id FROM klik_shops WHERE id=$1 AND owner_id=$2", [shopId, req.session.userId]);
        if (!shop.rowCount) return res.status(403).json({ error: 'Cette boutique ne vous appartient pas.' });
      }
      const result = await pool.query(
        "INSERT INTO klik_marketplace_listings(owner_id,shop_id,title,description,price,currency,category,item_condition,location_label,image_data,image_gallery,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,'pending') RETURNING id,title,status,created_at",
        [req.session.userId, shopId, title, description, price, currency, category, condition, location, image || (images && images[0]) || null, JSON.stringify(images || (image ? [image] : []))]
      );
      res.status(201).json({ listing: result.rows[0], message: 'Annonce envoyée à l’administration. Elle sera visible après approbation.' });
    } catch (error) {
      console.error('Marketplace listing create:', error.message);
      res.status(500).json({ error: 'Impossible d’enregistrer cette annonce.' });
    }
  });

  app.get('/api/marketplace/mine', auth, async (req, res) => {
    try {
      const result = await pool.query(
        "SELECT id,title,description,price,currency,category,item_condition,location_label,image_data,image_gallery,shop_id,availability,status,moderation_note,created_at,updated_at FROM klik_marketplace_listings WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100",
        [req.session.userId]
      );
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace own listings:', error.message);
      res.status(500).json({ error: 'Chargement de vos annonces impossible.' });
    }
  });

  app.put('/api/marketplace/listings/:id', auth, listingLimiter, async (req, res) => {
    const title = cleanText(req.body.title, 120);
    const description = cleanText(req.body.description, 2000);
    const category = cleanText(req.body.category, 60);
    const condition = cleanText(req.body.item_condition, 30);
    const location = cleanText(req.body.location_label, 120);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data);
    const images = validImages(req.body.images_data);
    if (!title || title.length < 3 || !description || !category || !location ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined || images === undefined) return res.status(400).json({ error: 'Données de l’annonce invalides.' });
    try {
      const result = await pool.query(
        "UPDATE klik_marketplace_listings SET title=$1,description=$2,price=$3,currency=$4,category=$5,item_condition=$6,location_label=$7,image_data=COALESCE($8,image_data),image_gallery=CASE WHEN $9::jsonb IS NULL THEN image_gallery ELSE $9::jsonb END,status='pending',moderation_note=NULL,approved_at=NULL,updated_at=now() WHERE id=$10 AND owner_id=$11 AND deleted_at IS NULL RETURNING id,status",
        [title, description, price, currency, category, condition, location, image || (images && images[0]) || null, images === null ? null : JSON.stringify(images), req.params.id, req.session.userId]
      );
      if (!result.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      res.json({ listing: result.rows[0], message: 'Modification envoyée pour une nouvelle vérification.' });
    } catch (error) {
      console.error('Marketplace listing update:', error.message);
      res.status(500).json({ error: 'Modification impossible.' });
    }
  });

  app.delete('/api/marketplace/listings/:id', auth, async (req, res) => {
    try {
      const result = await pool.query("UPDATE klik_marketplace_listings SET deleted_at=now(),status='suspended',updated_at=now() WHERE id=$1 AND owner_id=$2 AND deleted_at IS NULL RETURNING id", [req.params.id, req.session.userId]);
      if (!result.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      res.json({ ok: true });
    } catch (error) {
      console.error('Marketplace listing delete:', error.message);
      res.status(500).json({ error: 'Suppression impossible.' });
    }
  });

  app.post('/api/marketplace/listings/:id/report', reportLimiter, async (req, res) => {
    const reason = cleanText(req.body.reason, 500);
    if (reason.length < 5) return res.status(400).json({ error: 'Expliquez brièvement le problème (5 caractères minimum).' });
    try {
      const listing = await pool.query("SELECT id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL", [req.params.id]);
      if (!listing.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      await pool.query("INSERT INTO klik_marketplace_reports(listing_id,reporter_id,reason) VALUES($1,$2,$3)", [req.params.id, req.session?.userId || null, reason]);
      res.status(201).json({ ok: true, message: 'Signalement transmis à l’administration.' });
    } catch (error) {
      console.error('Marketplace report:', error.message);
      res.status(500).json({ error: 'Signalement impossible.' });
    }
  });

  app.get('/api/admin/marketplace/listings', auth, admin, async (req, res) => {
    try {
      const status = cleanText(req.query.status, 20);
      const allowed = ['pending','approved','rejected','needs_changes','suspended'];
      const filter = allowed.includes(status) ? status : 'pending';
      const result = await pool.query(
        "SELECT l.*,u.display_name AS owner_name,u.email AS owner_email,s.name AS shop_name,(SELECT count(*)::int FROM klik_marketplace_reports r WHERE r.listing_id=l.id AND r.resolved_at IS NULL) AS open_reports,(SELECT COALESCE(json_agg(json_build_object('reason',r.reason,'created_at',r.created_at) ORDER BY r.created_at DESC),'[]'::json) FROM klik_marketplace_reports r WHERE r.listing_id=l.id AND r.resolved_at IS NULL) AS reports FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id LEFT JOIN klik_shops s ON s.id=l.shop_id WHERE l.status=$1 AND l.deleted_at IS NULL ORDER BY l.created_at ASC LIMIT 200",
        [filter]
      );
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace moderation queue:', error.message);
      res.status(500).json({ error: 'File de modération indisponible.' });
    }
  });

  app.patch('/api/admin/marketplace/listings/:id/moderate', auth, admin, async (req, res) => {
    const status = String(req.body.status || '');
    const note = cleanText(req.body.note, 1000);
    if (!['approved','rejected','needs_changes','suspended'].includes(status)) return res.status(400).json({ error: 'Décision de modération invalide.' });
    if (status !== 'approved' && note.length < 3) return res.status(400).json({ error: 'Ajoutez un motif pour cette décision.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        "UPDATE klik_marketplace_listings SET status=$1,moderation_note=$2,moderated_by=$3,moderated_at=now(),approved_at=CASE WHEN $1='approved' THEN now() ELSE NULL END,updated_at=now() WHERE id=$4 AND deleted_at IS NULL RETURNING id,status",
        [status, note || null, req.session.userId, req.params.id]
      );
      if (!updated.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Annonce introuvable.' }); }
      await client.query(
        "INSERT INTO klik_marketplace_moderation_log(listing_id,admin_id,action,note) VALUES($1,$2,$3,$4)",
        [req.params.id, req.session.userId, status, note || null]
      );
      if (status === 'approved') await client.query("UPDATE klik_marketplace_reports SET resolved_at=now() WHERE listing_id=$1 AND resolved_at IS NULL", [req.params.id]);
      await client.query('COMMIT');
      res.json({ listing: updated.rows[0] });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Marketplace moderation action:', error.message);
      res.status(500).json({ error: 'Décision non enregistrée.' });
    } finally { client.release(); }
  });

  app.get('/marketplace', (req, res) => res.sendFile(require('path').join(__dirname, 'public', 'marketplace.html')));
}

async function migrateMarketplace(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS klik_marketplace_listings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      shop_id uuid REFERENCES klik_shops(id) ON DELETE SET NULL,
      title text NOT NULL CHECK(length(title) BETWEEN 3 AND 120),
      description text NOT NULL CHECK(length(description) BETWEEN 1 AND 2000),
      price numeric(14,2) NOT NULL CHECK(price >= 0),
      currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      category text NOT NULL CHECK(length(category) BETWEEN 1 AND 60),
      item_condition text NOT NULL CHECK(item_condition IN ('new','like_new','good','fair','service')),
      location_label text NOT NULL CHECK(length(location_label) BETWEEN 1 AND 120),
      image_data text,
      status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','needs_changes','suspended')),
      moderation_note text,
      moderated_by uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      moderated_at timestamptz,
      approved_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      deleted_at timestamptz
    );
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS image_gallery jsonb NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS availability text NOT NULL DEFAULT 'available' CHECK(availability IN ('available','reserved','sold'));
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS view_count integer NOT NULL DEFAULT 0 CHECK(view_count >= 0);
    CREATE TABLE IF NOT EXISTS klik_marketplace_favorites (
      user_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(user_id,listing_id)
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_favorites_user_idx ON klik_marketplace_favorites(user_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS klik_marketplace_public_idx ON klik_marketplace_listings(status,approved_at DESC,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_owner_idx ON klik_marketplace_listings(owner_id,created_at DESC) WHERE deleted_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_reports (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      reporter_id uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
      created_at timestamptz NOT NULL DEFAULT now(),
      resolved_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_reports_open_idx ON klik_marketplace_reports(listing_id,created_at DESC) WHERE resolved_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_moderation_log (
      id bigserial PRIMARY KEY,
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      admin_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      action text NOT NULL CHECK(action IN ('approved','rejected','needs_changes','suspended')),
      note text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_log_listing_idx ON klik_marketplace_moderation_log(listing_id,created_at DESC);
  `);
}

module.exports = { registerMarketplace, migrateMarketplace };
 + values.length; }
      if (condition) { values.push(condition); where += ' AND l.item_condition=
      res.set('Cache-Control', 'public, max-age=60');
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace public listings:', error.message);
      res.status(500).json({ error: 'Annonces momentanément indisponibles.' });
    }
  });

  app.get('/api/marketplace/my-shop', auth, async (req, res) => {
    try {
      const result = await pool.query("SELECT id,name FROM klik_shops WHERE owner_id=$1", [req.session.userId]);
      res.json({ shop: result.rows[0] || null });
    } catch (error) {
      res.status(500).json({ error: 'Chargement de la boutique impossible.' });
    }
  });

  app.post('/api/marketplace/listings', auth, listingLimiter, async (req, res) => {
    const title = cleanText(req.body.title, 120);
    const description = cleanText(req.body.description, 2000);
    const category = cleanText(req.body.category, 60);
    const condition = cleanText(req.body.item_condition, 30);
    const location = cleanText(req.body.location_label, 120);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data);
    if (!title || title.length < 3 || !description || !category || !location ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined) {
      return res.status(400).json({ error: 'Vérifiez le titre, la description, la catégorie, le prix, la devise, l’état, le lieu et la photo (facultative).' });
    }
    const shopId = req.body.shop_id ? String(req.body.shop_id) : null;
    try {
      if (shopId) {
        const shop = await pool.query("SELECT id FROM klik_shops WHERE id=$1 AND owner_id=$2", [shopId, req.session.userId]);
        if (!shop.rowCount) return res.status(403).json({ error: 'Cette boutique ne vous appartient pas.' });
      }
      const result = await pool.query(
        "INSERT INTO klik_marketplace_listings(owner_id,shop_id,title,description,price,currency,category,item_condition,location_label,image_data,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending') RETURNING id,title,status,created_at",
        [req.session.userId, shopId, title, description, price, currency, category, condition, location, image]
      );
      res.status(201).json({ listing: result.rows[0], message: 'Annonce envoyée à l’administration. Elle sera visible après approbation.' });
    } catch (error) {
      console.error('Marketplace listing create:', error.message);
      res.status(500).json({ error: 'Impossible d’enregistrer cette annonce.' });
    }
  });

  app.get('/api/marketplace/mine', auth, async (req, res) => {
    try {
      const result = await pool.query(
        "SELECT id,title,price,currency,category,status,moderation_note,created_at,updated_at FROM klik_marketplace_listings WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100",
        [req.session.userId]
      );
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace own listings:', error.message);
      res.status(500).json({ error: 'Chargement de vos annonces impossible.' });
    }
  });

  app.put('/api/marketplace/listings/:id', auth, listingLimiter, async (req, res) => {
    const title = cleanText(req.body.title, 120);
    const description = cleanText(req.body.description, 2000);
    const category = cleanText(req.body.category, 60);
    const condition = cleanText(req.body.item_condition, 30);
    const location = cleanText(req.body.location_label, 120);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data);
    if (!title || title.length < 3 || !description || !category || !location ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined) return res.status(400).json({ error: 'Données de l’annonce invalides.' });
    try {
      const result = await pool.query(
        "UPDATE klik_marketplace_listings SET title=$1,description=$2,price=$3,currency=$4,category=$5,item_condition=$6,location_label=$7,image_data=COALESCE($8,image_data),status='pending',moderation_note=NULL,approved_at=NULL,updated_at=now() WHERE id=$9 AND owner_id=$10 AND deleted_at IS NULL RETURNING id,status",
        [title, description, price, currency, category, condition, location, image, req.params.id, req.session.userId]
      );
      if (!result.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      res.json({ listing: result.rows[0], message: 'Modification envoyée pour une nouvelle vérification.' });
    } catch (error) {
      console.error('Marketplace listing update:', error.message);
      res.status(500).json({ error: 'Modification impossible.' });
    }
  });

  app.delete('/api/marketplace/listings/:id', auth, async (req, res) => {
    try {
      const result = await pool.query("UPDATE klik_marketplace_listings SET deleted_at=now(),status='suspended',updated_at=now() WHERE id=$1 AND owner_id=$2 AND deleted_at IS NULL RETURNING id", [req.params.id, req.session.userId]);
      if (!result.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      res.json({ ok: true });
    } catch (error) {
      console.error('Marketplace listing delete:', error.message);
      res.status(500).json({ error: 'Suppression impossible.' });
    }
  });

  app.post('/api/marketplace/listings/:id/report', reportLimiter, async (req, res) => {
    const reason = cleanText(req.body.reason, 500);
    if (reason.length < 5) return res.status(400).json({ error: 'Expliquez brièvement le problème (5 caractères minimum).' });
    try {
      const listing = await pool.query("SELECT id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL", [req.params.id]);
      if (!listing.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      await pool.query("INSERT INTO klik_marketplace_reports(listing_id,reporter_id,reason) VALUES($1,$2,$3)", [req.params.id, req.session?.userId || null, reason]);
      res.status(201).json({ ok: true, message: 'Signalement transmis à l’administration.' });
    } catch (error) {
      console.error('Marketplace report:', error.message);
      res.status(500).json({ error: 'Signalement impossible.' });
    }
  });

  app.get('/api/admin/marketplace/listings', auth, admin, async (req, res) => {
    try {
      const status = cleanText(req.query.status, 20);
      const allowed = ['pending','approved','rejected','needs_changes','suspended'];
      const filter = allowed.includes(status) ? status : 'pending';
      const result = await pool.query(
        "SELECT l.*,u.display_name AS owner_name,u.email AS owner_email,s.name AS shop_name,(SELECT count(*)::int FROM klik_marketplace_reports r WHERE r.listing_id=l.id AND r.resolved_at IS NULL) AS open_reports,(SELECT COALESCE(json_agg(json_build_object('reason',r.reason,'created_at',r.created_at) ORDER BY r.created_at DESC),'[]'::json) FROM klik_marketplace_reports r WHERE r.listing_id=l.id AND r.resolved_at IS NULL) AS reports FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id LEFT JOIN klik_shops s ON s.id=l.shop_id WHERE l.status=$1 AND l.deleted_at IS NULL ORDER BY l.created_at ASC LIMIT 200",
        [filter]
      );
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace moderation queue:', error.message);
      res.status(500).json({ error: 'File de modération indisponible.' });
    }
  });

  app.patch('/api/admin/marketplace/listings/:id/moderate', auth, admin, async (req, res) => {
    const status = String(req.body.status || '');
    const note = cleanText(req.body.note, 1000);
    if (!['approved','rejected','needs_changes','suspended'].includes(status)) return res.status(400).json({ error: 'Décision de modération invalide.' });
    if (status !== 'approved' && note.length < 3) return res.status(400).json({ error: 'Ajoutez un motif pour cette décision.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        "UPDATE klik_marketplace_listings SET status=$1,moderation_note=$2,moderated_by=$3,moderated_at=now(),approved_at=CASE WHEN $1='approved' THEN now() ELSE NULL END,updated_at=now() WHERE id=$4 AND deleted_at IS NULL RETURNING id,status",
        [status, note || null, req.session.userId, req.params.id]
      );
      if (!updated.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Annonce introuvable.' }); }
      await client.query(
        "INSERT INTO klik_marketplace_moderation_log(listing_id,admin_id,action,note) VALUES($1,$2,$3,$4)",
        [req.params.id, req.session.userId, status, note || null]
      );
      if (status === 'approved') await client.query("UPDATE klik_marketplace_reports SET resolved_at=now() WHERE listing_id=$1 AND resolved_at IS NULL", [req.params.id]);
      await client.query('COMMIT');
      res.json({ listing: updated.rows[0] });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Marketplace moderation action:', error.message);
      res.status(500).json({ error: 'Décision non enregistrée.' });
    } finally { client.release(); }
  });

  app.get('/marketplace', (req, res) => res.sendFile(require('path').join(__dirname, 'public', 'marketplace.html')));
}

async function migrateMarketplace(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS klik_marketplace_listings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      shop_id uuid REFERENCES klik_shops(id) ON DELETE SET NULL,
      title text NOT NULL CHECK(length(title) BETWEEN 3 AND 120),
      description text NOT NULL CHECK(length(description) BETWEEN 1 AND 2000),
      price numeric(14,2) NOT NULL CHECK(price >= 0),
      currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      category text NOT NULL CHECK(length(category) BETWEEN 1 AND 60),
      item_condition text NOT NULL CHECK(item_condition IN ('new','like_new','good','fair','service')),
      location_label text NOT NULL CHECK(length(location_label) BETWEEN 1 AND 120),
      image_data text,
      status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','needs_changes','suspended')),
      moderation_note text,
      moderated_by uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      moderated_at timestamptz,
      approved_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      deleted_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_public_idx ON klik_marketplace_listings(status,approved_at DESC,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_owner_idx ON klik_marketplace_listings(owner_id,created_at DESC) WHERE deleted_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_reports (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      reporter_id uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
      created_at timestamptz NOT NULL DEFAULT now(),
      resolved_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_reports_open_idx ON klik_marketplace_reports(listing_id,created_at DESC) WHERE resolved_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_moderation_log (
      id bigserial PRIMARY KEY,
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      admin_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      action text NOT NULL CHECK(action IN ('approved','rejected','needs_changes','suspended')),
      note text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_log_listing_idx ON klik_marketplace_moderation_log(listing_id,created_at DESC);
  `);
}

module.exports = { registerMarketplace, migrateMarketplace };
 + values.length; }
      if (location) { values.push('%' + location.replace(/[\\%_]/g, '\\      const q = cleanText(req.query.q, 100);
      const category = cleanText(req.query.category, 60);
      const values = [];
      let where = "l.status='approved' AND l.deleted_at IS NULL";
      if (q) { values.push('%' + q.replace(/[\\%_]/g, '\\$&') + '%'); where += " AND (l.title ILIKE $" + values.length + " OR l.description ILIKE $" + values.length + ")"; }
      if (category) { values.push(category); where += ' AND l.category=$' + values.length; }
      const result = await pool.query(
        "SELECT l.id,l.title,l.description,l.price,l.currency,l.category,l.item_condition,l.location_label,l.image_data,l.created_at,u.display_name AS seller_name FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id WHERE " + where + " ORDER BY l.approved_at DESC,l.created_at DESC LIMIT 100",
        values
      );') + '%'); where += ' AND l.location_label ILIKE 
      res.set('Cache-Control', 'public, max-age=60');
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace public listings:', error.message);
      res.status(500).json({ error: 'Annonces momentanément indisponibles.' });
    }
  });

  app.get('/api/marketplace/my-shop', auth, async (req, res) => {
    try {
      const result = await pool.query("SELECT id,name FROM klik_shops WHERE owner_id=$1", [req.session.userId]);
      res.json({ shop: result.rows[0] || null });
    } catch (error) {
      res.status(500).json({ error: 'Chargement de la boutique impossible.' });
    }
  });

  app.post('/api/marketplace/listings', auth, listingLimiter, async (req, res) => {
    const title = cleanText(req.body.title, 120);
    const description = cleanText(req.body.description, 2000);
    const category = cleanText(req.body.category, 60);
    const condition = cleanText(req.body.item_condition, 30);
    const location = cleanText(req.body.location_label, 120);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data);
    if (!title || title.length < 3 || !description || !category || !location ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined) {
      return res.status(400).json({ error: 'Vérifiez le titre, la description, la catégorie, le prix, la devise, l’état, le lieu et la photo (facultative).' });
    }
    const shopId = req.body.shop_id ? String(req.body.shop_id) : null;
    try {
      if (shopId) {
        const shop = await pool.query("SELECT id FROM klik_shops WHERE id=$1 AND owner_id=$2", [shopId, req.session.userId]);
        if (!shop.rowCount) return res.status(403).json({ error: 'Cette boutique ne vous appartient pas.' });
      }
      const result = await pool.query(
        "INSERT INTO klik_marketplace_listings(owner_id,shop_id,title,description,price,currency,category,item_condition,location_label,image_data,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending') RETURNING id,title,status,created_at",
        [req.session.userId, shopId, title, description, price, currency, category, condition, location, image]
      );
      res.status(201).json({ listing: result.rows[0], message: 'Annonce envoyée à l’administration. Elle sera visible après approbation.' });
    } catch (error) {
      console.error('Marketplace listing create:', error.message);
      res.status(500).json({ error: 'Impossible d’enregistrer cette annonce.' });
    }
  });

  app.get('/api/marketplace/mine', auth, async (req, res) => {
    try {
      const result = await pool.query(
        "SELECT id,title,price,currency,category,status,moderation_note,created_at,updated_at FROM klik_marketplace_listings WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100",
        [req.session.userId]
      );
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace own listings:', error.message);
      res.status(500).json({ error: 'Chargement de vos annonces impossible.' });
    }
  });

  app.put('/api/marketplace/listings/:id', auth, listingLimiter, async (req, res) => {
    const title = cleanText(req.body.title, 120);
    const description = cleanText(req.body.description, 2000);
    const category = cleanText(req.body.category, 60);
    const condition = cleanText(req.body.item_condition, 30);
    const location = cleanText(req.body.location_label, 120);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data);
    if (!title || title.length < 3 || !description || !category || !location ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined) return res.status(400).json({ error: 'Données de l’annonce invalides.' });
    try {
      const result = await pool.query(
        "UPDATE klik_marketplace_listings SET title=$1,description=$2,price=$3,currency=$4,category=$5,item_condition=$6,location_label=$7,image_data=COALESCE($8,image_data),status='pending',moderation_note=NULL,approved_at=NULL,updated_at=now() WHERE id=$9 AND owner_id=$10 AND deleted_at IS NULL RETURNING id,status",
        [title, description, price, currency, category, condition, location, image, req.params.id, req.session.userId]
      );
      if (!result.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      res.json({ listing: result.rows[0], message: 'Modification envoyée pour une nouvelle vérification.' });
    } catch (error) {
      console.error('Marketplace listing update:', error.message);
      res.status(500).json({ error: 'Modification impossible.' });
    }
  });

  app.delete('/api/marketplace/listings/:id', auth, async (req, res) => {
    try {
      const result = await pool.query("UPDATE klik_marketplace_listings SET deleted_at=now(),status='suspended',updated_at=now() WHERE id=$1 AND owner_id=$2 AND deleted_at IS NULL RETURNING id", [req.params.id, req.session.userId]);
      if (!result.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      res.json({ ok: true });
    } catch (error) {
      console.error('Marketplace listing delete:', error.message);
      res.status(500).json({ error: 'Suppression impossible.' });
    }
  });

  app.post('/api/marketplace/listings/:id/report', reportLimiter, async (req, res) => {
    const reason = cleanText(req.body.reason, 500);
    if (reason.length < 5) return res.status(400).json({ error: 'Expliquez brièvement le problème (5 caractères minimum).' });
    try {
      const listing = await pool.query("SELECT id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL", [req.params.id]);
      if (!listing.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      await pool.query("INSERT INTO klik_marketplace_reports(listing_id,reporter_id,reason) VALUES($1,$2,$3)", [req.params.id, req.session?.userId || null, reason]);
      res.status(201).json({ ok: true, message: 'Signalement transmis à l’administration.' });
    } catch (error) {
      console.error('Marketplace report:', error.message);
      res.status(500).json({ error: 'Signalement impossible.' });
    }
  });

  app.get('/api/admin/marketplace/listings', auth, admin, async (req, res) => {
    try {
      const status = cleanText(req.query.status, 20);
      const allowed = ['pending','approved','rejected','needs_changes','suspended'];
      const filter = allowed.includes(status) ? status : 'pending';
      const result = await pool.query(
        "SELECT l.*,u.display_name AS owner_name,u.email AS owner_email,s.name AS shop_name,(SELECT count(*)::int FROM klik_marketplace_reports r WHERE r.listing_id=l.id AND r.resolved_at IS NULL) AS open_reports,(SELECT COALESCE(json_agg(json_build_object('reason',r.reason,'created_at',r.created_at) ORDER BY r.created_at DESC),'[]'::json) FROM klik_marketplace_reports r WHERE r.listing_id=l.id AND r.resolved_at IS NULL) AS reports FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id LEFT JOIN klik_shops s ON s.id=l.shop_id WHERE l.status=$1 AND l.deleted_at IS NULL ORDER BY l.created_at ASC LIMIT 200",
        [filter]
      );
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace moderation queue:', error.message);
      res.status(500).json({ error: 'File de modération indisponible.' });
    }
  });

  app.patch('/api/admin/marketplace/listings/:id/moderate', auth, admin, async (req, res) => {
    const status = String(req.body.status || '');
    const note = cleanText(req.body.note, 1000);
    if (!['approved','rejected','needs_changes','suspended'].includes(status)) return res.status(400).json({ error: 'Décision de modération invalide.' });
    if (status !== 'approved' && note.length < 3) return res.status(400).json({ error: 'Ajoutez un motif pour cette décision.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        "UPDATE klik_marketplace_listings SET status=$1,moderation_note=$2,moderated_by=$3,moderated_at=now(),approved_at=CASE WHEN $1='approved' THEN now() ELSE NULL END,updated_at=now() WHERE id=$4 AND deleted_at IS NULL RETURNING id,status",
        [status, note || null, req.session.userId, req.params.id]
      );
      if (!updated.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Annonce introuvable.' }); }
      await client.query(
        "INSERT INTO klik_marketplace_moderation_log(listing_id,admin_id,action,note) VALUES($1,$2,$3,$4)",
        [req.params.id, req.session.userId, status, note || null]
      );
      if (status === 'approved') await client.query("UPDATE klik_marketplace_reports SET resolved_at=now() WHERE listing_id=$1 AND resolved_at IS NULL", [req.params.id]);
      await client.query('COMMIT');
      res.json({ listing: updated.rows[0] });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Marketplace moderation action:', error.message);
      res.status(500).json({ error: 'Décision non enregistrée.' });
    } finally { client.release(); }
  });

  app.get('/marketplace', (req, res) => res.sendFile(require('path').join(__dirname, 'public', 'marketplace.html')));
}

async function migrateMarketplace(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS klik_marketplace_listings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      shop_id uuid REFERENCES klik_shops(id) ON DELETE SET NULL,
      title text NOT NULL CHECK(length(title) BETWEEN 3 AND 120),
      description text NOT NULL CHECK(length(description) BETWEEN 1 AND 2000),
      price numeric(14,2) NOT NULL CHECK(price >= 0),
      currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      category text NOT NULL CHECK(length(category) BETWEEN 1 AND 60),
      item_condition text NOT NULL CHECK(item_condition IN ('new','like_new','good','fair','service')),
      location_label text NOT NULL CHECK(length(location_label) BETWEEN 1 AND 120),
      image_data text,
      status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','needs_changes','suspended')),
      moderation_note text,
      moderated_by uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      moderated_at timestamptz,
      approved_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      deleted_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_public_idx ON klik_marketplace_listings(status,approved_at DESC,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_owner_idx ON klik_marketplace_listings(owner_id,created_at DESC) WHERE deleted_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_reports (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      reporter_id uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
      created_at timestamptz NOT NULL DEFAULT now(),
      resolved_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_reports_open_idx ON klik_marketplace_reports(listing_id,created_at DESC) WHERE resolved_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_moderation_log (
      id bigserial PRIMARY KEY,
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      admin_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      action text NOT NULL CHECK(action IN ('approved','rejected','needs_changes','suspended')),
      note text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_log_listing_idx ON klik_marketplace_moderation_log(listing_id,created_at DESC);
  `);
}

module.exports = { registerMarketplace, migrateMarketplace };
 + values.length; }
      if (currency) { values.push(currency); where += ' AND l.currency=
      res.set('Cache-Control', 'public, max-age=60');
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace public listings:', error.message);
      res.status(500).json({ error: 'Annonces momentanément indisponibles.' });
    }
  });

  app.get('/api/marketplace/my-shop', auth, async (req, res) => {
    try {
      const result = await pool.query("SELECT id,name FROM klik_shops WHERE owner_id=$1", [req.session.userId]);
      res.json({ shop: result.rows[0] || null });
    } catch (error) {
      res.status(500).json({ error: 'Chargement de la boutique impossible.' });
    }
  });

  app.post('/api/marketplace/listings', auth, listingLimiter, async (req, res) => {
    const title = cleanText(req.body.title, 120);
    const description = cleanText(req.body.description, 2000);
    const category = cleanText(req.body.category, 60);
    const condition = cleanText(req.body.item_condition, 30);
    const location = cleanText(req.body.location_label, 120);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data);
    if (!title || title.length < 3 || !description || !category || !location ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined) {
      return res.status(400).json({ error: 'Vérifiez le titre, la description, la catégorie, le prix, la devise, l’état, le lieu et la photo (facultative).' });
    }
    const shopId = req.body.shop_id ? String(req.body.shop_id) : null;
    try {
      if (shopId) {
        const shop = await pool.query("SELECT id FROM klik_shops WHERE id=$1 AND owner_id=$2", [shopId, req.session.userId]);
        if (!shop.rowCount) return res.status(403).json({ error: 'Cette boutique ne vous appartient pas.' });
      }
      const result = await pool.query(
        "INSERT INTO klik_marketplace_listings(owner_id,shop_id,title,description,price,currency,category,item_condition,location_label,image_data,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending') RETURNING id,title,status,created_at",
        [req.session.userId, shopId, title, description, price, currency, category, condition, location, image]
      );
      res.status(201).json({ listing: result.rows[0], message: 'Annonce envoyée à l’administration. Elle sera visible après approbation.' });
    } catch (error) {
      console.error('Marketplace listing create:', error.message);
      res.status(500).json({ error: 'Impossible d’enregistrer cette annonce.' });
    }
  });

  app.get('/api/marketplace/mine', auth, async (req, res) => {
    try {
      const result = await pool.query(
        "SELECT id,title,price,currency,category,status,moderation_note,created_at,updated_at FROM klik_marketplace_listings WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100",
        [req.session.userId]
      );
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace own listings:', error.message);
      res.status(500).json({ error: 'Chargement de vos annonces impossible.' });
    }
  });

  app.put('/api/marketplace/listings/:id', auth, listingLimiter, async (req, res) => {
    const title = cleanText(req.body.title, 120);
    const description = cleanText(req.body.description, 2000);
    const category = cleanText(req.body.category, 60);
    const condition = cleanText(req.body.item_condition, 30);
    const location = cleanText(req.body.location_label, 120);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data);
    if (!title || title.length < 3 || !description || !category || !location ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined) return res.status(400).json({ error: 'Données de l’annonce invalides.' });
    try {
      const result = await pool.query(
        "UPDATE klik_marketplace_listings SET title=$1,description=$2,price=$3,currency=$4,category=$5,item_condition=$6,location_label=$7,image_data=COALESCE($8,image_data),status='pending',moderation_note=NULL,approved_at=NULL,updated_at=now() WHERE id=$9 AND owner_id=$10 AND deleted_at IS NULL RETURNING id,status",
        [title, description, price, currency, category, condition, location, image, req.params.id, req.session.userId]
      );
      if (!result.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      res.json({ listing: result.rows[0], message: 'Modification envoyée pour une nouvelle vérification.' });
    } catch (error) {
      console.error('Marketplace listing update:', error.message);
      res.status(500).json({ error: 'Modification impossible.' });
    }
  });

  app.delete('/api/marketplace/listings/:id', auth, async (req, res) => {
    try {
      const result = await pool.query("UPDATE klik_marketplace_listings SET deleted_at=now(),status='suspended',updated_at=now() WHERE id=$1 AND owner_id=$2 AND deleted_at IS NULL RETURNING id", [req.params.id, req.session.userId]);
      if (!result.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      res.json({ ok: true });
    } catch (error) {
      console.error('Marketplace listing delete:', error.message);
      res.status(500).json({ error: 'Suppression impossible.' });
    }
  });

  app.post('/api/marketplace/listings/:id/report', reportLimiter, async (req, res) => {
    const reason = cleanText(req.body.reason, 500);
    if (reason.length < 5) return res.status(400).json({ error: 'Expliquez brièvement le problème (5 caractères minimum).' });
    try {
      const listing = await pool.query("SELECT id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL", [req.params.id]);
      if (!listing.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      await pool.query("INSERT INTO klik_marketplace_reports(listing_id,reporter_id,reason) VALUES($1,$2,$3)", [req.params.id, req.session?.userId || null, reason]);
      res.status(201).json({ ok: true, message: 'Signalement transmis à l’administration.' });
    } catch (error) {
      console.error('Marketplace report:', error.message);
      res.status(500).json({ error: 'Signalement impossible.' });
    }
  });

  app.get('/api/admin/marketplace/listings', auth, admin, async (req, res) => {
    try {
      const status = cleanText(req.query.status, 20);
      const allowed = ['pending','approved','rejected','needs_changes','suspended'];
      const filter = allowed.includes(status) ? status : 'pending';
      const result = await pool.query(
        "SELECT l.*,u.display_name AS owner_name,u.email AS owner_email,s.name AS shop_name,(SELECT count(*)::int FROM klik_marketplace_reports r WHERE r.listing_id=l.id AND r.resolved_at IS NULL) AS open_reports,(SELECT COALESCE(json_agg(json_build_object('reason',r.reason,'created_at',r.created_at) ORDER BY r.created_at DESC),'[]'::json) FROM klik_marketplace_reports r WHERE r.listing_id=l.id AND r.resolved_at IS NULL) AS reports FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id LEFT JOIN klik_shops s ON s.id=l.shop_id WHERE l.status=$1 AND l.deleted_at IS NULL ORDER BY l.created_at ASC LIMIT 200",
        [filter]
      );
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace moderation queue:', error.message);
      res.status(500).json({ error: 'File de modération indisponible.' });
    }
  });

  app.patch('/api/admin/marketplace/listings/:id/moderate', auth, admin, async (req, res) => {
    const status = String(req.body.status || '');
    const note = cleanText(req.body.note, 1000);
    if (!['approved','rejected','needs_changes','suspended'].includes(status)) return res.status(400).json({ error: 'Décision de modération invalide.' });
    if (status !== 'approved' && note.length < 3) return res.status(400).json({ error: 'Ajoutez un motif pour cette décision.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        "UPDATE klik_marketplace_listings SET status=$1,moderation_note=$2,moderated_by=$3,moderated_at=now(),approved_at=CASE WHEN $1='approved' THEN now() ELSE NULL END,updated_at=now() WHERE id=$4 AND deleted_at IS NULL RETURNING id,status",
        [status, note || null, req.session.userId, req.params.id]
      );
      if (!updated.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Annonce introuvable.' }); }
      await client.query(
        "INSERT INTO klik_marketplace_moderation_log(listing_id,admin_id,action,note) VALUES($1,$2,$3,$4)",
        [req.params.id, req.session.userId, status, note || null]
      );
      if (status === 'approved') await client.query("UPDATE klik_marketplace_reports SET resolved_at=now() WHERE listing_id=$1 AND resolved_at IS NULL", [req.params.id]);
      await client.query('COMMIT');
      res.json({ listing: updated.rows[0] });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Marketplace moderation action:', error.message);
      res.status(500).json({ error: 'Décision non enregistrée.' });
    } finally { client.release(); }
  });

  app.get('/marketplace', (req, res) => res.sendFile(require('path').join(__dirname, 'public', 'marketplace.html')));
}

async function migrateMarketplace(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS klik_marketplace_listings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      shop_id uuid REFERENCES klik_shops(id) ON DELETE SET NULL,
      title text NOT NULL CHECK(length(title) BETWEEN 3 AND 120),
      description text NOT NULL CHECK(length(description) BETWEEN 1 AND 2000),
      price numeric(14,2) NOT NULL CHECK(price >= 0),
      currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      category text NOT NULL CHECK(length(category) BETWEEN 1 AND 60),
      item_condition text NOT NULL CHECK(item_condition IN ('new','like_new','good','fair','service')),
      location_label text NOT NULL CHECK(length(location_label) BETWEEN 1 AND 120),
      image_data text,
      status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','needs_changes','suspended')),
      moderation_note text,
      moderated_by uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      moderated_at timestamptz,
      approved_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      deleted_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_public_idx ON klik_marketplace_listings(status,approved_at DESC,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_owner_idx ON klik_marketplace_listings(owner_id,created_at DESC) WHERE deleted_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_reports (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      reporter_id uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
      created_at timestamptz NOT NULL DEFAULT now(),
      resolved_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_reports_open_idx ON klik_marketplace_reports(listing_id,created_at DESC) WHERE resolved_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_moderation_log (
      id bigserial PRIMARY KEY,
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      admin_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      action text NOT NULL CHECK(action IN ('approved','rejected','needs_changes','suspended')),
      note text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_log_listing_idx ON klik_marketplace_moderation_log(listing_id,created_at DESC);
  `);
}

module.exports = { registerMarketplace, migrateMarketplace };
 + values.length; }
      if (minPrice !== null) { values.push(minPrice); where += ' AND l.price >= 
      res.set('Cache-Control', 'public, max-age=60');
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace public listings:', error.message);
      res.status(500).json({ error: 'Annonces momentanément indisponibles.' });
    }
  });

  app.get('/api/marketplace/my-shop', auth, async (req, res) => {
    try {
      const result = await pool.query("SELECT id,name FROM klik_shops WHERE owner_id=$1", [req.session.userId]);
      res.json({ shop: result.rows[0] || null });
    } catch (error) {
      res.status(500).json({ error: 'Chargement de la boutique impossible.' });
    }
  });

  app.post('/api/marketplace/listings', auth, listingLimiter, async (req, res) => {
    const title = cleanText(req.body.title, 120);
    const description = cleanText(req.body.description, 2000);
    const category = cleanText(req.body.category, 60);
    const condition = cleanText(req.body.item_condition, 30);
    const location = cleanText(req.body.location_label, 120);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data);
    if (!title || title.length < 3 || !description || !category || !location ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined) {
      return res.status(400).json({ error: 'Vérifiez le titre, la description, la catégorie, le prix, la devise, l’état, le lieu et la photo (facultative).' });
    }
    const shopId = req.body.shop_id ? String(req.body.shop_id) : null;
    try {
      if (shopId) {
        const shop = await pool.query("SELECT id FROM klik_shops WHERE id=$1 AND owner_id=$2", [shopId, req.session.userId]);
        if (!shop.rowCount) return res.status(403).json({ error: 'Cette boutique ne vous appartient pas.' });
      }
      const result = await pool.query(
        "INSERT INTO klik_marketplace_listings(owner_id,shop_id,title,description,price,currency,category,item_condition,location_label,image_data,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending') RETURNING id,title,status,created_at",
        [req.session.userId, shopId, title, description, price, currency, category, condition, location, image]
      );
      res.status(201).json({ listing: result.rows[0], message: 'Annonce envoyée à l’administration. Elle sera visible après approbation.' });
    } catch (error) {
      console.error('Marketplace listing create:', error.message);
      res.status(500).json({ error: 'Impossible d’enregistrer cette annonce.' });
    }
  });

  app.get('/api/marketplace/mine', auth, async (req, res) => {
    try {
      const result = await pool.query(
        "SELECT id,title,price,currency,category,status,moderation_note,created_at,updated_at FROM klik_marketplace_listings WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100",
        [req.session.userId]
      );
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace own listings:', error.message);
      res.status(500).json({ error: 'Chargement de vos annonces impossible.' });
    }
  });

  app.put('/api/marketplace/listings/:id', auth, listingLimiter, async (req, res) => {
    const title = cleanText(req.body.title, 120);
    const description = cleanText(req.body.description, 2000);
    const category = cleanText(req.body.category, 60);
    const condition = cleanText(req.body.item_condition, 30);
    const location = cleanText(req.body.location_label, 120);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data);
    if (!title || title.length < 3 || !description || !category || !location ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined) return res.status(400).json({ error: 'Données de l’annonce invalides.' });
    try {
      const result = await pool.query(
        "UPDATE klik_marketplace_listings SET title=$1,description=$2,price=$3,currency=$4,category=$5,item_condition=$6,location_label=$7,image_data=COALESCE($8,image_data),status='pending',moderation_note=NULL,approved_at=NULL,updated_at=now() WHERE id=$9 AND owner_id=$10 AND deleted_at IS NULL RETURNING id,status",
        [title, description, price, currency, category, condition, location, image, req.params.id, req.session.userId]
      );
      if (!result.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      res.json({ listing: result.rows[0], message: 'Modification envoyée pour une nouvelle vérification.' });
    } catch (error) {
      console.error('Marketplace listing update:', error.message);
      res.status(500).json({ error: 'Modification impossible.' });
    }
  });

  app.delete('/api/marketplace/listings/:id', auth, async (req, res) => {
    try {
      const result = await pool.query("UPDATE klik_marketplace_listings SET deleted_at=now(),status='suspended',updated_at=now() WHERE id=$1 AND owner_id=$2 AND deleted_at IS NULL RETURNING id", [req.params.id, req.session.userId]);
      if (!result.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      res.json({ ok: true });
    } catch (error) {
      console.error('Marketplace listing delete:', error.message);
      res.status(500).json({ error: 'Suppression impossible.' });
    }
  });

  app.post('/api/marketplace/listings/:id/report', reportLimiter, async (req, res) => {
    const reason = cleanText(req.body.reason, 500);
    if (reason.length < 5) return res.status(400).json({ error: 'Expliquez brièvement le problème (5 caractères minimum).' });
    try {
      const listing = await pool.query("SELECT id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL", [req.params.id]);
      if (!listing.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      await pool.query("INSERT INTO klik_marketplace_reports(listing_id,reporter_id,reason) VALUES($1,$2,$3)", [req.params.id, req.session?.userId || null, reason]);
      res.status(201).json({ ok: true, message: 'Signalement transmis à l’administration.' });
    } catch (error) {
      console.error('Marketplace report:', error.message);
      res.status(500).json({ error: 'Signalement impossible.' });
    }
  });

  app.get('/api/admin/marketplace/listings', auth, admin, async (req, res) => {
    try {
      const status = cleanText(req.query.status, 20);
      const allowed = ['pending','approved','rejected','needs_changes','suspended'];
      const filter = allowed.includes(status) ? status : 'pending';
      const result = await pool.query(
        "SELECT l.*,u.display_name AS owner_name,u.email AS owner_email,s.name AS shop_name,(SELECT count(*)::int FROM klik_marketplace_reports r WHERE r.listing_id=l.id AND r.resolved_at IS NULL) AS open_reports,(SELECT COALESCE(json_agg(json_build_object('reason',r.reason,'created_at',r.created_at) ORDER BY r.created_at DESC),'[]'::json) FROM klik_marketplace_reports r WHERE r.listing_id=l.id AND r.resolved_at IS NULL) AS reports FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id LEFT JOIN klik_shops s ON s.id=l.shop_id WHERE l.status=$1 AND l.deleted_at IS NULL ORDER BY l.created_at ASC LIMIT 200",
        [filter]
      );
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace moderation queue:', error.message);
      res.status(500).json({ error: 'File de modération indisponible.' });
    }
  });

  app.patch('/api/admin/marketplace/listings/:id/moderate', auth, admin, async (req, res) => {
    const status = String(req.body.status || '');
    const note = cleanText(req.body.note, 1000);
    if (!['approved','rejected','needs_changes','suspended'].includes(status)) return res.status(400).json({ error: 'Décision de modération invalide.' });
    if (status !== 'approved' && note.length < 3) return res.status(400).json({ error: 'Ajoutez un motif pour cette décision.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        "UPDATE klik_marketplace_listings SET status=$1,moderation_note=$2,moderated_by=$3,moderated_at=now(),approved_at=CASE WHEN $1='approved' THEN now() ELSE NULL END,updated_at=now() WHERE id=$4 AND deleted_at IS NULL RETURNING id,status",
        [status, note || null, req.session.userId, req.params.id]
      );
      if (!updated.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Annonce introuvable.' }); }
      await client.query(
        "INSERT INTO klik_marketplace_moderation_log(listing_id,admin_id,action,note) VALUES($1,$2,$3,$4)",
        [req.params.id, req.session.userId, status, note || null]
      );
      if (status === 'approved') await client.query("UPDATE klik_marketplace_reports SET resolved_at=now() WHERE listing_id=$1 AND resolved_at IS NULL", [req.params.id]);
      await client.query('COMMIT');
      res.json({ listing: updated.rows[0] });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Marketplace moderation action:', error.message);
      res.status(500).json({ error: 'Décision non enregistrée.' });
    } finally { client.release(); }
  });

  app.get('/marketplace', (req, res) => res.sendFile(require('path').join(__dirname, 'public', 'marketplace.html')));
}

async function migrateMarketplace(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS klik_marketplace_listings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      shop_id uuid REFERENCES klik_shops(id) ON DELETE SET NULL,
      title text NOT NULL CHECK(length(title) BETWEEN 3 AND 120),
      description text NOT NULL CHECK(length(description) BETWEEN 1 AND 2000),
      price numeric(14,2) NOT NULL CHECK(price >= 0),
      currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      category text NOT NULL CHECK(length(category) BETWEEN 1 AND 60),
      item_condition text NOT NULL CHECK(item_condition IN ('new','like_new','good','fair','service')),
      location_label text NOT NULL CHECK(length(location_label) BETWEEN 1 AND 120),
      image_data text,
      status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','needs_changes','suspended')),
      moderation_note text,
      moderated_by uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      moderated_at timestamptz,
      approved_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      deleted_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_public_idx ON klik_marketplace_listings(status,approved_at DESC,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_owner_idx ON klik_marketplace_listings(owner_id,created_at DESC) WHERE deleted_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_reports (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      reporter_id uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
      created_at timestamptz NOT NULL DEFAULT now(),
      resolved_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_reports_open_idx ON klik_marketplace_reports(listing_id,created_at DESC) WHERE resolved_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_moderation_log (
      id bigserial PRIMARY KEY,
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      admin_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      action text NOT NULL CHECK(action IN ('approved','rejected','needs_changes','suspended')),
      note text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_log_listing_idx ON klik_marketplace_moderation_log(listing_id,created_at DESC);
  `);
}

module.exports = { registerMarketplace, migrateMarketplace };
 + values.length; }
      if (maxPrice !== null) { values.push(maxPrice); where += ' AND l.price <= 
      res.set('Cache-Control', 'public, max-age=60');
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace public listings:', error.message);
      res.status(500).json({ error: 'Annonces momentanément indisponibles.' });
    }
  });

  app.get('/api/marketplace/my-shop', auth, async (req, res) => {
    try {
      const result = await pool.query("SELECT id,name FROM klik_shops WHERE owner_id=$1", [req.session.userId]);
      res.json({ shop: result.rows[0] || null });
    } catch (error) {
      res.status(500).json({ error: 'Chargement de la boutique impossible.' });
    }
  });

  app.post('/api/marketplace/listings', auth, listingLimiter, async (req, res) => {
    const title = cleanText(req.body.title, 120);
    const description = cleanText(req.body.description, 2000);
    const category = cleanText(req.body.category, 60);
    const condition = cleanText(req.body.item_condition, 30);
    const location = cleanText(req.body.location_label, 120);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data);
    if (!title || title.length < 3 || !description || !category || !location ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined) {
      return res.status(400).json({ error: 'Vérifiez le titre, la description, la catégorie, le prix, la devise, l’état, le lieu et la photo (facultative).' });
    }
    const shopId = req.body.shop_id ? String(req.body.shop_id) : null;
    try {
      if (shopId) {
        const shop = await pool.query("SELECT id FROM klik_shops WHERE id=$1 AND owner_id=$2", [shopId, req.session.userId]);
        if (!shop.rowCount) return res.status(403).json({ error: 'Cette boutique ne vous appartient pas.' });
      }
      const result = await pool.query(
        "INSERT INTO klik_marketplace_listings(owner_id,shop_id,title,description,price,currency,category,item_condition,location_label,image_data,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending') RETURNING id,title,status,created_at",
        [req.session.userId, shopId, title, description, price, currency, category, condition, location, image]
      );
      res.status(201).json({ listing: result.rows[0], message: 'Annonce envoyée à l’administration. Elle sera visible après approbation.' });
    } catch (error) {
      console.error('Marketplace listing create:', error.message);
      res.status(500).json({ error: 'Impossible d’enregistrer cette annonce.' });
    }
  });

  app.get('/api/marketplace/mine', auth, async (req, res) => {
    try {
      const result = await pool.query(
        "SELECT id,title,price,currency,category,status,moderation_note,created_at,updated_at FROM klik_marketplace_listings WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100",
        [req.session.userId]
      );
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace own listings:', error.message);
      res.status(500).json({ error: 'Chargement de vos annonces impossible.' });
    }
  });

  app.put('/api/marketplace/listings/:id', auth, listingLimiter, async (req, res) => {
    const title = cleanText(req.body.title, 120);
    const description = cleanText(req.body.description, 2000);
    const category = cleanText(req.body.category, 60);
    const condition = cleanText(req.body.item_condition, 30);
    const location = cleanText(req.body.location_label, 120);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data);
    if (!title || title.length < 3 || !description || !category || !location ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined) return res.status(400).json({ error: 'Données de l’annonce invalides.' });
    try {
      const result = await pool.query(
        "UPDATE klik_marketplace_listings SET title=$1,description=$2,price=$3,currency=$4,category=$5,item_condition=$6,location_label=$7,image_data=COALESCE($8,image_data),status='pending',moderation_note=NULL,approved_at=NULL,updated_at=now() WHERE id=$9 AND owner_id=$10 AND deleted_at IS NULL RETURNING id,status",
        [title, description, price, currency, category, condition, location, image, req.params.id, req.session.userId]
      );
      if (!result.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      res.json({ listing: result.rows[0], message: 'Modification envoyée pour une nouvelle vérification.' });
    } catch (error) {
      console.error('Marketplace listing update:', error.message);
      res.status(500).json({ error: 'Modification impossible.' });
    }
  });

  app.delete('/api/marketplace/listings/:id', auth, async (req, res) => {
    try {
      const result = await pool.query("UPDATE klik_marketplace_listings SET deleted_at=now(),status='suspended',updated_at=now() WHERE id=$1 AND owner_id=$2 AND deleted_at IS NULL RETURNING id", [req.params.id, req.session.userId]);
      if (!result.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      res.json({ ok: true });
    } catch (error) {
      console.error('Marketplace listing delete:', error.message);
      res.status(500).json({ error: 'Suppression impossible.' });
    }
  });

  app.post('/api/marketplace/listings/:id/report', reportLimiter, async (req, res) => {
    const reason = cleanText(req.body.reason, 500);
    if (reason.length < 5) return res.status(400).json({ error: 'Expliquez brièvement le problème (5 caractères minimum).' });
    try {
      const listing = await pool.query("SELECT id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL", [req.params.id]);
      if (!listing.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      await pool.query("INSERT INTO klik_marketplace_reports(listing_id,reporter_id,reason) VALUES($1,$2,$3)", [req.params.id, req.session?.userId || null, reason]);
      res.status(201).json({ ok: true, message: 'Signalement transmis à l’administration.' });
    } catch (error) {
      console.error('Marketplace report:', error.message);
      res.status(500).json({ error: 'Signalement impossible.' });
    }
  });

  app.get('/api/admin/marketplace/listings', auth, admin, async (req, res) => {
    try {
      const status = cleanText(req.query.status, 20);
      const allowed = ['pending','approved','rejected','needs_changes','suspended'];
      const filter = allowed.includes(status) ? status : 'pending';
      const result = await pool.query(
        "SELECT l.*,u.display_name AS owner_name,u.email AS owner_email,s.name AS shop_name,(SELECT count(*)::int FROM klik_marketplace_reports r WHERE r.listing_id=l.id AND r.resolved_at IS NULL) AS open_reports,(SELECT COALESCE(json_agg(json_build_object('reason',r.reason,'created_at',r.created_at) ORDER BY r.created_at DESC),'[]'::json) FROM klik_marketplace_reports r WHERE r.listing_id=l.id AND r.resolved_at IS NULL) AS reports FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id LEFT JOIN klik_shops s ON s.id=l.shop_id WHERE l.status=$1 AND l.deleted_at IS NULL ORDER BY l.created_at ASC LIMIT 200",
        [filter]
      );
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace moderation queue:', error.message);
      res.status(500).json({ error: 'File de modération indisponible.' });
    }
  });

  app.patch('/api/admin/marketplace/listings/:id/moderate', auth, admin, async (req, res) => {
    const status = String(req.body.status || '');
    const note = cleanText(req.body.note, 1000);
    if (!['approved','rejected','needs_changes','suspended'].includes(status)) return res.status(400).json({ error: 'Décision de modération invalide.' });
    if (status !== 'approved' && note.length < 3) return res.status(400).json({ error: 'Ajoutez un motif pour cette décision.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        "UPDATE klik_marketplace_listings SET status=$1,moderation_note=$2,moderated_by=$3,moderated_at=now(),approved_at=CASE WHEN $1='approved' THEN now() ELSE NULL END,updated_at=now() WHERE id=$4 AND deleted_at IS NULL RETURNING id,status",
        [status, note || null, req.session.userId, req.params.id]
      );
      if (!updated.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Annonce introuvable.' }); }
      await client.query(
        "INSERT INTO klik_marketplace_moderation_log(listing_id,admin_id,action,note) VALUES($1,$2,$3,$4)",
        [req.params.id, req.session.userId, status, note || null]
      );
      if (status === 'approved') await client.query("UPDATE klik_marketplace_reports SET resolved_at=now() WHERE listing_id=$1 AND resolved_at IS NULL", [req.params.id]);
      await client.query('COMMIT');
      res.json({ listing: updated.rows[0] });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Marketplace moderation action:', error.message);
      res.status(500).json({ error: 'Décision non enregistrée.' });
    } finally { client.release(); }
  });

  app.get('/marketplace', (req, res) => res.sendFile(require('path').join(__dirname, 'public', 'marketplace.html')));
}

async function migrateMarketplace(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS klik_marketplace_listings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      shop_id uuid REFERENCES klik_shops(id) ON DELETE SET NULL,
      title text NOT NULL CHECK(length(title) BETWEEN 3 AND 120),
      description text NOT NULL CHECK(length(description) BETWEEN 1 AND 2000),
      price numeric(14,2) NOT NULL CHECK(price >= 0),
      currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      category text NOT NULL CHECK(length(category) BETWEEN 1 AND 60),
      item_condition text NOT NULL CHECK(item_condition IN ('new','like_new','good','fair','service')),
      location_label text NOT NULL CHECK(length(location_label) BETWEEN 1 AND 120),
      image_data text,
      status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','needs_changes','suspended')),
      moderation_note text,
      moderated_by uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      moderated_at timestamptz,
      approved_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      deleted_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_public_idx ON klik_marketplace_listings(status,approved_at DESC,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_owner_idx ON klik_marketplace_listings(owner_id,created_at DESC) WHERE deleted_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_reports (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      reporter_id uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
      created_at timestamptz NOT NULL DEFAULT now(),
      resolved_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_reports_open_idx ON klik_marketplace_reports(listing_id,created_at DESC) WHERE resolved_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_moderation_log (
      id bigserial PRIMARY KEY,
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      admin_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      action text NOT NULL CHECK(action IN ('approved','rejected','needs_changes','suspended')),
      note text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_log_listing_idx ON klik_marketplace_moderation_log(listing_id,created_at DESC);
  `);
}

module.exports = { registerMarketplace, migrateMarketplace };
 + values.length; }
      const orderBy = ({ newest: 'l.created_at DESC', price_asc: 'l.price ASC,l.created_at DESC', price_desc: 'l.price DESC,l.created_at DESC' })[req.query.sort] || 'l.approved_at DESC,l.created_at DESC';
      const favoriteExpr = req.session?.userId ? 'EXISTS(SELECT 1 FROM klik_marketplace_favorites f WHERE f.listing_id=l.id AND f.user_id=
      res.set('Cache-Control', 'public, max-age=60');
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace public listings:', error.message);
      res.status(500).json({ error: 'Annonces momentanément indisponibles.' });
    }
  });

  app.get('/api/marketplace/my-shop', auth, async (req, res) => {
    try {
      const result = await pool.query("SELECT id,name FROM klik_shops WHERE owner_id=$1", [req.session.userId]);
      res.json({ shop: result.rows[0] || null });
    } catch (error) {
      res.status(500).json({ error: 'Chargement de la boutique impossible.' });
    }
  });

  app.post('/api/marketplace/listings', auth, listingLimiter, async (req, res) => {
    const title = cleanText(req.body.title, 120);
    const description = cleanText(req.body.description, 2000);
    const category = cleanText(req.body.category, 60);
    const condition = cleanText(req.body.item_condition, 30);
    const location = cleanText(req.body.location_label, 120);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data);
    if (!title || title.length < 3 || !description || !category || !location ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined) {
      return res.status(400).json({ error: 'Vérifiez le titre, la description, la catégorie, le prix, la devise, l’état, le lieu et la photo (facultative).' });
    }
    const shopId = req.body.shop_id ? String(req.body.shop_id) : null;
    try {
      if (shopId) {
        const shop = await pool.query("SELECT id FROM klik_shops WHERE id=$1 AND owner_id=$2", [shopId, req.session.userId]);
        if (!shop.rowCount) return res.status(403).json({ error: 'Cette boutique ne vous appartient pas.' });
      }
      const result = await pool.query(
        "INSERT INTO klik_marketplace_listings(owner_id,shop_id,title,description,price,currency,category,item_condition,location_label,image_data,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending') RETURNING id,title,status,created_at",
        [req.session.userId, shopId, title, description, price, currency, category, condition, location, image]
      );
      res.status(201).json({ listing: result.rows[0], message: 'Annonce envoyée à l’administration. Elle sera visible après approbation.' });
    } catch (error) {
      console.error('Marketplace listing create:', error.message);
      res.status(500).json({ error: 'Impossible d’enregistrer cette annonce.' });
    }
  });

  app.get('/api/marketplace/mine', auth, async (req, res) => {
    try {
      const result = await pool.query(
        "SELECT id,title,price,currency,category,status,moderation_note,created_at,updated_at FROM klik_marketplace_listings WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100",
        [req.session.userId]
      );
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace own listings:', error.message);
      res.status(500).json({ error: 'Chargement de vos annonces impossible.' });
    }
  });

  app.put('/api/marketplace/listings/:id', auth, listingLimiter, async (req, res) => {
    const title = cleanText(req.body.title, 120);
    const description = cleanText(req.body.description, 2000);
    const category = cleanText(req.body.category, 60);
    const condition = cleanText(req.body.item_condition, 30);
    const location = cleanText(req.body.location_label, 120);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data);
    if (!title || title.length < 3 || !description || !category || !location ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined) return res.status(400).json({ error: 'Données de l’annonce invalides.' });
    try {
      const result = await pool.query(
        "UPDATE klik_marketplace_listings SET title=$1,description=$2,price=$3,currency=$4,category=$5,item_condition=$6,location_label=$7,image_data=COALESCE($8,image_data),status='pending',moderation_note=NULL,approved_at=NULL,updated_at=now() WHERE id=$9 AND owner_id=$10 AND deleted_at IS NULL RETURNING id,status",
        [title, description, price, currency, category, condition, location, image, req.params.id, req.session.userId]
      );
      if (!result.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      res.json({ listing: result.rows[0], message: 'Modification envoyée pour une nouvelle vérification.' });
    } catch (error) {
      console.error('Marketplace listing update:', error.message);
      res.status(500).json({ error: 'Modification impossible.' });
    }
  });

  app.delete('/api/marketplace/listings/:id', auth, async (req, res) => {
    try {
      const result = await pool.query("UPDATE klik_marketplace_listings SET deleted_at=now(),status='suspended',updated_at=now() WHERE id=$1 AND owner_id=$2 AND deleted_at IS NULL RETURNING id", [req.params.id, req.session.userId]);
      if (!result.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      res.json({ ok: true });
    } catch (error) {
      console.error('Marketplace listing delete:', error.message);
      res.status(500).json({ error: 'Suppression impossible.' });
    }
  });

  app.post('/api/marketplace/listings/:id/report', reportLimiter, async (req, res) => {
    const reason = cleanText(req.body.reason, 500);
    if (reason.length < 5) return res.status(400).json({ error: 'Expliquez brièvement le problème (5 caractères minimum).' });
    try {
      const listing = await pool.query("SELECT id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL", [req.params.id]);
      if (!listing.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      await pool.query("INSERT INTO klik_marketplace_reports(listing_id,reporter_id,reason) VALUES($1,$2,$3)", [req.params.id, req.session?.userId || null, reason]);
      res.status(201).json({ ok: true, message: 'Signalement transmis à l’administration.' });
    } catch (error) {
      console.error('Marketplace report:', error.message);
      res.status(500).json({ error: 'Signalement impossible.' });
    }
  });

  app.get('/api/admin/marketplace/listings', auth, admin, async (req, res) => {
    try {
      const status = cleanText(req.query.status, 20);
      const allowed = ['pending','approved','rejected','needs_changes','suspended'];
      const filter = allowed.includes(status) ? status : 'pending';
      const result = await pool.query(
        "SELECT l.*,u.display_name AS owner_name,u.email AS owner_email,s.name AS shop_name,(SELECT count(*)::int FROM klik_marketplace_reports r WHERE r.listing_id=l.id AND r.resolved_at IS NULL) AS open_reports,(SELECT COALESCE(json_agg(json_build_object('reason',r.reason,'created_at',r.created_at) ORDER BY r.created_at DESC),'[]'::json) FROM klik_marketplace_reports r WHERE r.listing_id=l.id AND r.resolved_at IS NULL) AS reports FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id LEFT JOIN klik_shops s ON s.id=l.shop_id WHERE l.status=$1 AND l.deleted_at IS NULL ORDER BY l.created_at ASC LIMIT 200",
        [filter]
      );
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace moderation queue:', error.message);
      res.status(500).json({ error: 'File de modération indisponible.' });
    }
  });

  app.patch('/api/admin/marketplace/listings/:id/moderate', auth, admin, async (req, res) => {
    const status = String(req.body.status || '');
    const note = cleanText(req.body.note, 1000);
    if (!['approved','rejected','needs_changes','suspended'].includes(status)) return res.status(400).json({ error: 'Décision de modération invalide.' });
    if (status !== 'approved' && note.length < 3) return res.status(400).json({ error: 'Ajoutez un motif pour cette décision.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        "UPDATE klik_marketplace_listings SET status=$1,moderation_note=$2,moderated_by=$3,moderated_at=now(),approved_at=CASE WHEN $1='approved' THEN now() ELSE NULL END,updated_at=now() WHERE id=$4 AND deleted_at IS NULL RETURNING id,status",
        [status, note || null, req.session.userId, req.params.id]
      );
      if (!updated.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Annonce introuvable.' }); }
      await client.query(
        "INSERT INTO klik_marketplace_moderation_log(listing_id,admin_id,action,note) VALUES($1,$2,$3,$4)",
        [req.params.id, req.session.userId, status, note || null]
      );
      if (status === 'approved') await client.query("UPDATE klik_marketplace_reports SET resolved_at=now() WHERE listing_id=$1 AND resolved_at IS NULL", [req.params.id]);
      await client.query('COMMIT');
      res.json({ listing: updated.rows[0] });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Marketplace moderation action:', error.message);
      res.status(500).json({ error: 'Décision non enregistrée.' });
    } finally { client.release(); }
  });

  app.get('/marketplace', (req, res) => res.sendFile(require('path').join(__dirname, 'public', 'marketplace.html')));
}

async function migrateMarketplace(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS klik_marketplace_listings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      shop_id uuid REFERENCES klik_shops(id) ON DELETE SET NULL,
      title text NOT NULL CHECK(length(title) BETWEEN 3 AND 120),
      description text NOT NULL CHECK(length(description) BETWEEN 1 AND 2000),
      price numeric(14,2) NOT NULL CHECK(price >= 0),
      currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      category text NOT NULL CHECK(length(category) BETWEEN 1 AND 60),
      item_condition text NOT NULL CHECK(item_condition IN ('new','like_new','good','fair','service')),
      location_label text NOT NULL CHECK(length(location_label) BETWEEN 1 AND 120),
      image_data text,
      status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','needs_changes','suspended')),
      moderation_note text,
      moderated_by uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      moderated_at timestamptz,
      approved_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      deleted_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_public_idx ON klik_marketplace_listings(status,approved_at DESC,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_owner_idx ON klik_marketplace_listings(owner_id,created_at DESC) WHERE deleted_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_reports (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      reporter_id uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
      created_at timestamptz NOT NULL DEFAULT now(),
      resolved_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_reports_open_idx ON klik_marketplace_reports(listing_id,created_at DESC) WHERE resolved_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_moderation_log (
      id bigserial PRIMARY KEY,
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      admin_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      action text NOT NULL CHECK(action IN ('approved','rejected','needs_changes','suspended')),
      note text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_log_listing_idx ON klik_marketplace_moderation_log(listing_id,created_at DESC);
  `);
}

module.exports = { registerMarketplace, migrateMarketplace };
 + (values.length + 1) + ')' : 'false';
      if (req.session?.userId) values.push(req.session.userId);
      const result = await pool.query(
        "SELECT l.id,l.owner_id AS seller_id,l.shop_id,l.title,l.description,l.price,l.currency,l.category,l.item_condition,l.availability,l.location_label,l.image_data,l.image_gallery,l.view_count,l.created_at,u.display_name AS seller_name," + favoriteExpr + " AS is_favorite FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id WHERE " + where + " ORDER BY " + orderBy + " LIMIT 100",
        values
      );
      res.set('Cache-Control', 'public, max-age=60');
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace public listings:', error.message);
      res.status(500).json({ error: 'Annonces momentanément indisponibles.' });
    }
  });

  app.get('/api/marketplace/my-shop', auth, async (req, res) => {
    try {
      const result = await pool.query("SELECT id,name FROM klik_shops WHERE owner_id=$1", [req.session.userId]);
      res.json({ shop: result.rows[0] || null });
    } catch (error) {
      res.status(500).json({ error: 'Chargement de la boutique impossible.' });
    }
  });

  app.post('/api/marketplace/listings', auth, listingLimiter, async (req, res) => {
    const title = cleanText(req.body.title, 120);
    const description = cleanText(req.body.description, 2000);
    const category = cleanText(req.body.category, 60);
    const condition = cleanText(req.body.item_condition, 30);
    const location = cleanText(req.body.location_label, 120);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data);
    if (!title || title.length < 3 || !description || !category || !location ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined) {
      return res.status(400).json({ error: 'Vérifiez le titre, la description, la catégorie, le prix, la devise, l’état, le lieu et la photo (facultative).' });
    }
    const shopId = req.body.shop_id ? String(req.body.shop_id) : null;
    try {
      if (shopId) {
        const shop = await pool.query("SELECT id FROM klik_shops WHERE id=$1 AND owner_id=$2", [shopId, req.session.userId]);
        if (!shop.rowCount) return res.status(403).json({ error: 'Cette boutique ne vous appartient pas.' });
      }
      const result = await pool.query(
        "INSERT INTO klik_marketplace_listings(owner_id,shop_id,title,description,price,currency,category,item_condition,location_label,image_data,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending') RETURNING id,title,status,created_at",
        [req.session.userId, shopId, title, description, price, currency, category, condition, location, image]
      );
      res.status(201).json({ listing: result.rows[0], message: 'Annonce envoyée à l’administration. Elle sera visible après approbation.' });
    } catch (error) {
      console.error('Marketplace listing create:', error.message);
      res.status(500).json({ error: 'Impossible d’enregistrer cette annonce.' });
    }
  });

  app.get('/api/marketplace/mine', auth, async (req, res) => {
    try {
      const result = await pool.query(
        "SELECT id,title,price,currency,category,status,moderation_note,created_at,updated_at FROM klik_marketplace_listings WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100",
        [req.session.userId]
      );
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace own listings:', error.message);
      res.status(500).json({ error: 'Chargement de vos annonces impossible.' });
    }
  });

  app.put('/api/marketplace/listings/:id', auth, listingLimiter, async (req, res) => {
    const title = cleanText(req.body.title, 120);
    const description = cleanText(req.body.description, 2000);
    const category = cleanText(req.body.category, 60);
    const condition = cleanText(req.body.item_condition, 30);
    const location = cleanText(req.body.location_label, 120);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data);
    if (!title || title.length < 3 || !description || !category || !location ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined) return res.status(400).json({ error: 'Données de l’annonce invalides.' });
    try {
      const result = await pool.query(
        "UPDATE klik_marketplace_listings SET title=$1,description=$2,price=$3,currency=$4,category=$5,item_condition=$6,location_label=$7,image_data=COALESCE($8,image_data),status='pending',moderation_note=NULL,approved_at=NULL,updated_at=now() WHERE id=$9 AND owner_id=$10 AND deleted_at IS NULL RETURNING id,status",
        [title, description, price, currency, category, condition, location, image, req.params.id, req.session.userId]
      );
      if (!result.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      res.json({ listing: result.rows[0], message: 'Modification envoyée pour une nouvelle vérification.' });
    } catch (error) {
      console.error('Marketplace listing update:', error.message);
      res.status(500).json({ error: 'Modification impossible.' });
    }
  });

  app.delete('/api/marketplace/listings/:id', auth, async (req, res) => {
    try {
      const result = await pool.query("UPDATE klik_marketplace_listings SET deleted_at=now(),status='suspended',updated_at=now() WHERE id=$1 AND owner_id=$2 AND deleted_at IS NULL RETURNING id", [req.params.id, req.session.userId]);
      if (!result.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      res.json({ ok: true });
    } catch (error) {
      console.error('Marketplace listing delete:', error.message);
      res.status(500).json({ error: 'Suppression impossible.' });
    }
  });

  app.post('/api/marketplace/listings/:id/report', reportLimiter, async (req, res) => {
    const reason = cleanText(req.body.reason, 500);
    if (reason.length < 5) return res.status(400).json({ error: 'Expliquez brièvement le problème (5 caractères minimum).' });
    try {
      const listing = await pool.query("SELECT id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL", [req.params.id]);
      if (!listing.rowCount) return res.status(404).json({ error: 'Annonce introuvable.' });
      await pool.query("INSERT INTO klik_marketplace_reports(listing_id,reporter_id,reason) VALUES($1,$2,$3)", [req.params.id, req.session?.userId || null, reason]);
      res.status(201).json({ ok: true, message: 'Signalement transmis à l’administration.' });
    } catch (error) {
      console.error('Marketplace report:', error.message);
      res.status(500).json({ error: 'Signalement impossible.' });
    }
  });

  app.get('/api/admin/marketplace/listings', auth, admin, async (req, res) => {
    try {
      const status = cleanText(req.query.status, 20);
      const allowed = ['pending','approved','rejected','needs_changes','suspended'];
      const filter = allowed.includes(status) ? status : 'pending';
      const result = await pool.query(
        "SELECT l.*,u.display_name AS owner_name,u.email AS owner_email,s.name AS shop_name,(SELECT count(*)::int FROM klik_marketplace_reports r WHERE r.listing_id=l.id AND r.resolved_at IS NULL) AS open_reports,(SELECT COALESCE(json_agg(json_build_object('reason',r.reason,'created_at',r.created_at) ORDER BY r.created_at DESC),'[]'::json) FROM klik_marketplace_reports r WHERE r.listing_id=l.id AND r.resolved_at IS NULL) AS reports FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id LEFT JOIN klik_shops s ON s.id=l.shop_id WHERE l.status=$1 AND l.deleted_at IS NULL ORDER BY l.created_at ASC LIMIT 200",
        [filter]
      );
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace moderation queue:', error.message);
      res.status(500).json({ error: 'File de modération indisponible.' });
    }
  });

  app.patch('/api/admin/marketplace/listings/:id/moderate', auth, admin, async (req, res) => {
    const status = String(req.body.status || '');
    const note = cleanText(req.body.note, 1000);
    if (!['approved','rejected','needs_changes','suspended'].includes(status)) return res.status(400).json({ error: 'Décision de modération invalide.' });
    if (status !== 'approved' && note.length < 3) return res.status(400).json({ error: 'Ajoutez un motif pour cette décision.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        "UPDATE klik_marketplace_listings SET status=$1,moderation_note=$2,moderated_by=$3,moderated_at=now(),approved_at=CASE WHEN $1='approved' THEN now() ELSE NULL END,updated_at=now() WHERE id=$4 AND deleted_at IS NULL RETURNING id,status",
        [status, note || null, req.session.userId, req.params.id]
      );
      if (!updated.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Annonce introuvable.' }); }
      await client.query(
        "INSERT INTO klik_marketplace_moderation_log(listing_id,admin_id,action,note) VALUES($1,$2,$3,$4)",
        [req.params.id, req.session.userId, status, note || null]
      );
      if (status === 'approved') await client.query("UPDATE klik_marketplace_reports SET resolved_at=now() WHERE listing_id=$1 AND resolved_at IS NULL", [req.params.id]);
      await client.query('COMMIT');
      res.json({ listing: updated.rows[0] });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Marketplace moderation action:', error.message);
      res.status(500).json({ error: 'Décision non enregistrée.' });
    } finally { client.release(); }
  });

  app.get('/marketplace', (req, res) => res.sendFile(require('path').join(__dirname, 'public', 'marketplace.html')));
}

async function migrateMarketplace(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS klik_marketplace_listings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      shop_id uuid REFERENCES klik_shops(id) ON DELETE SET NULL,
      title text NOT NULL CHECK(length(title) BETWEEN 3 AND 120),
      description text NOT NULL CHECK(length(description) BETWEEN 1 AND 2000),
      price numeric(14,2) NOT NULL CHECK(price >= 0),
      currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      category text NOT NULL CHECK(length(category) BETWEEN 1 AND 60),
      item_condition text NOT NULL CHECK(item_condition IN ('new','like_new','good','fair','service')),
      location_label text NOT NULL CHECK(length(location_label) BETWEEN 1 AND 120),
      image_data text,
      status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','needs_changes','suspended')),
      moderation_note text,
      moderated_by uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      moderated_at timestamptz,
      approved_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      deleted_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_public_idx ON klik_marketplace_listings(status,approved_at DESC,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_owner_idx ON klik_marketplace_listings(owner_id,created_at DESC) WHERE deleted_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_reports (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      reporter_id uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
      created_at timestamptz NOT NULL DEFAULT now(),
      resolved_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_reports_open_idx ON klik_marketplace_reports(listing_id,created_at DESC) WHERE resolved_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_moderation_log (
      id bigserial PRIMARY KEY,
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      admin_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      action text NOT NULL CHECK(action IN ('approved','rejected','needs_changes','suspended')),
      note text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_log_listing_idx ON klik_marketplace_moderation_log(listing_id,created_at DESC);
  `);
}

module.exports = { registerMarketplace, migrateMarketplace };
