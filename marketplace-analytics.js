'use strict';

const crypto = require('node:crypto');

async function migrateKLIKAnalytics(pool) {
  await pool.query(`
    ALTER TABLE klik_users ADD COLUMN IF NOT EXISTS moderation_status text NOT NULL DEFAULT 'active';
    ALTER TABLE klik_users ADD COLUMN IF NOT EXISTS moderation_reason text;
    ALTER TABLE klik_users ADD COLUMN IF NOT EXISTS moderated_at timestamptz;
    ALTER TABLE klik_users ADD COLUMN IF NOT EXISTS moderated_by uuid REFERENCES klik_users(id) ON DELETE SET NULL;
    DO $ BEGIN
      ALTER TABLE klik_users ADD CONSTRAINT klik_users_moderation_status_check
      CHECK (moderation_status IN ('active','suspended'));
    EXCEPTION WHEN duplicate_object THEN NULL; END $;
    CREATE TABLE IF NOT EXISTS klik_admin_moderation_audit (
      id bigserial PRIMARY KEY,
      target_user_id uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      admin_user_id uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      action text NOT NULL CHECK(action IN ('suspended','reactivated')),
      reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 1000),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_admin_moderation_audit_target_idx
      ON klik_admin_moderation_audit(target_user_id,created_at DESC);

    ALTER TABLE klik_users ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;
    CREATE TABLE IF NOT EXISTS klik_analytics_page_views (
      id bigserial PRIMARY KEY,
      visitor_key uuid NOT NULL,
      user_id uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      path text NOT NULL CHECK(length(path)<=300),
      organization_id uuid REFERENCES klik_procurement_organizations(id) ON DELETE CASCADE,
      viewed_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_analytics_views_date_idx ON klik_analytics_page_views(viewed_at DESC);
    CREATE INDEX IF NOT EXISTS klik_analytics_views_visitor_idx ON klik_analytics_page_views(visitor_key,viewed_at DESC);
    CREATE INDEX IF NOT EXISTS klik_analytics_views_org_idx ON klik_analytics_page_views(organization_id,viewed_at DESC);
    CREATE TABLE IF NOT EXISTS klik_public_profile_likes (
      organization_id uuid NOT NULL REFERENCES klik_procurement_organizations(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(organization_id,user_id)
    );
    CREATE INDEX IF NOT EXISTS klik_public_profile_likes_user_idx ON klik_public_profile_likes(user_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS klik_public_profile_follows (
      organization_id uuid NOT NULL REFERENCES klik_procurement_organizations(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(organization_id,user_id)
    );
    CREATE INDEX IF NOT EXISTS klik_public_profile_follows_user_idx ON klik_public_profile_follows(user_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS klik_public_profile_contacts (
      organization_id uuid NOT NULL REFERENCES klik_procurement_organizations(id) ON DELETE CASCADE,
      user_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(organization_id,user_id)
    );
    CREATE INDEX IF NOT EXISTS klik_public_profile_contacts_user_idx ON klik_public_profile_contacts(user_id,created_at DESC);
  `);
}

async function recordKLIKPageView(pool, { visitorKey, userId, path }) {
  const safePath = String(path || '/').slice(0, 300);
  let organizationId = null;
  const match = safePath.match(/^\/(?:entreprise|business)\/([a-z0-9-]{1,80})\/?$/i);
  if (match) {
    const found = await pool.query(
      'SELECT id FROM klik_procurement_organizations WHERE public_slug=$1 AND public_profile_enabled=true AND deleted_at IS NULL',
      [match[1]]
    );
    organizationId = found.rows[0]?.id || null;
  }
  await pool.query(
    `INSERT INTO klik_analytics_page_views(visitor_key,user_id,path,organization_id)
     SELECT $1,$2,$3,$4
     WHERE NOT EXISTS (
       SELECT 1 FROM klik_analytics_page_views
       WHERE visitor_key=$1 AND path=$3 AND viewed_at>now()-interval '30 minutes'
     )`,
    [visitorKey, userId || null, safePath, organizationId]
  );
}

function registerKLIKAnalytics(app, { pool, auth, admin, rate }) {
  const range = req => {
    const from = String(req.query.from || '').slice(0, 10);
    const to = String(req.query.to || '').slice(0, 10);
    const valid = value => !value || (/^\\d{4}-\\d{2}-\\d{2}$/.test(value) && !Number.isNaN(Date.parse(value+'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value);
    if (!valid(from) || !valid(to) || (from && to && from > to)) return null;
    const start = from || (to ? new Date(Date.parse(to+'T00:00:00Z')-13*86400000).toISOString().slice(0,10) : new Date(Date.now()-13*86400000).toISOString().slice(0,10));
    const end = to || new Date().toISOString().slice(0,10);
    if ((Date.parse(end+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))/86400000 > 365) return null;
    return { from: from || null, to: to || null };
  };
  const whereDate = (field, r, startIndex = 1) => {
    const values = [];
    let sql = '';
    if (r.from) { values.push(r.from); sql += ` AND ${field} >= $${startIndex + values.length - 1}::date`; }
    if (r.to) { values.push(r.to); sql += ` AND ${field} < ($${startIndex + values.length - 1}::date + interval '1 day')`; }
    return { sql, values };
  };

  app.get('/api/marketplace/admin/analytics', auth, admin, async (req, res) => {
    try {
      const r = range(req);
      if (!r) return res.status(400).json({ error: 'Période invalide.' });
      const datesUsers = whereDate('created_at', r);
      const datesViews = whereDate('viewed_at', r);
      const datesLikes = whereDate('created_at', r);
      const [users, visits, likes, follows, contacts, spaces, favorites, reactions, daily] = await Promise.all([
        pool.query(`SELECT count(*)::int total, count(*) FILTER(WHERE last_seen_at >= now()-interval '30 days')::int active_30d FROM klik_users`),
        pool.query(`SELECT count(*)::int views,count(DISTINCT visitor_key)::int unique_visitors,count(DISTINCT user_id) FILTER(WHERE user_id IS NOT NULL)::int identified_visitors FROM klik_analytics_page_views WHERE true ${datesViews.sql}`, datesViews.values),
        pool.query(`SELECT count(*)::int FROM klik_public_profile_likes WHERE true ${datesLikes.sql}`, datesLikes.values),
        pool.query(`SELECT count(*)::int FROM klik_public_profile_follows WHERE true ${datesLikes.sql}`, datesLikes.values),
        pool.query(`SELECT count(*)::int FROM klik_public_profile_contacts WHERE true ${datesLikes.sql}`, datesLikes.values),
        pool.query(`SELECT count(*) FILTER(WHERE activity_type='enterprise')::int enterprises,count(*) FILTER(WHERE activity_type='business')::int businesses,count(*) FILTER(WHERE public_profile_enabled=true)::int public_pages FROM klik_procurement_organizations WHERE deleted_at IS NULL ${datesUsers.sql}`, datesUsers.values),
        pool.query(`SELECT count(*)::int FROM klik_marketplace_favorites f JOIN klik_marketplace_listings l ON l.id=f.listing_id WHERE true ${datesLikes.sql}`, datesLikes.values),
        pool.query(`SELECT count(*)::int FROM klik_chat_reactions WHERE reaction IN ('❤️','👍') ${datesLikes.sql}`, datesLikes.values),
        pool.query(`SELECT series.day_start::date AS activity_date,
          (SELECT count(*)::int FROM klik_users u WHERE u.created_at>=series.day_start AND u.created_at<series.day_start+interval '1 day') registrations,
          (SELECT count(*)::int FROM klik_analytics_page_views v WHERE v.viewed_at>=series.day_start AND v.viewed_at<series.day_start+interval '1 day') visits,
          (SELECT count(*)::int FROM klik_public_profile_likes l WHERE l.created_at>=series.day_start AND l.created_at<series.day_start+interval '1 day') likes,\n          (SELECT count(*)::int FROM klik_public_profile_follows f WHERE f.created_at>=series.day_start AND f.created_at<series.day_start+interval '1 day') followers,\n          (SELECT count(*)::int FROM klik_public_profile_contacts c WHERE c.created_at>=series.day_start AND c.created_at<series.day_start+interval '1 day') interested_contacts
          FROM generate_series(COALESCE($1::date,COALESCE($2::date,current_date)-13),COALESCE($2::date,current_date),interval '1 day') AS series(day_start) ORDER BY series.day_start`, [r.from,r.to])
      ]);
      const newUsers = await pool.query(`SELECT count(*)::int FROM klik_users WHERE true ${datesUsers.sql}`, datesUsers.values);
      res.set('Cache-Control','private, no-store');
      res.json({
        period:r,
        users:{total:users.rows[0].total,new_in_period:newUsers.rows[0].count,active_30d:users.rows[0].active_30d},
        visits:visits.rows[0],
        likes:Number(likes.rows[0].count||0),
        followers:Number(follows.rows[0].count||0),
        interested_contacts:Number(contacts.rows[0].count||0),
        spaces:spaces.rows[0],
        marketplace_favorites:Number(favorites.rows[0].count||0),
        message_reactions:Number(reactions.rows[0].count||0),
        daily:daily.rows
      });
    } catch (error) {
      console.error('KLIK admin analytics:', error.message);
      res.status(500).json({ error: 'Chargement des statistiques impossible.' });
    }
  });

  app.get('/api/marketplace/admin/users', auth, admin, async (req, res) => {
    try {
      const q = String(req.query.q || '').trim().slice(0, 80);
      const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
      const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
      const [result, total] = await Promise.all([
        pool.query(
          `SELECT id,display_name,email,account_type,created_at,last_seen_at
           FROM klik_users
           WHERE ($1='' OR display_name ILIKE '%'||$1||'%' OR email ILIKE '%'||$1||'%')
           ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
          [q, limit, offset]
        ),
        pool.query(`SELECT count(*)::int total FROM klik_users WHERE ($1='' OR display_name ILIKE '%'||$1||'%' OR email ILIKE '%'||$1||'%')`, [q])
      ]);
      res.set('Cache-Control','private, no-store');
      res.json({ users: result.rows, total: total.rows[0].total, limit, offset });
    } catch (error) {
      console.error('KLIK admin user directory:', error.message);
      res.status(500).json({ error: 'Liste des utilisateurs indisponible.' });
    }
  });

  app.get('/api/marketplace/admin/users/:id/activity', auth, admin, async (req, res) => {
    try {
      const account = await pool.query(
        `SELECT id,display_name,email,account_type,created_at,last_seen_at
         FROM klik_users WHERE id=$1`,
        [req.params.id]
      );
      if (!account.rowCount) return res.status(404).json({ error: 'Compte introuvable.' });
      const activity = await pool.query(
        `SELECT event_type,description,occurred_at FROM (
           SELECT 'Visite'::text event_type,path::text description,viewed_at occurred_at
           FROM klik_analytics_page_views WHERE user_id=$1
           UNION ALL
           SELECT 'J’aime',o.name,l.created_at
           FROM klik_public_profile_likes l JOIN klik_procurement_organizations o ON o.id=l.organization_id WHERE l.user_id=$1
           UNION ALL
           SELECT 'Abonnement',o.name,f.created_at
           FROM klik_public_profile_follows f JOIN klik_procurement_organizations o ON o.id=f.organization_id WHERE f.user_id=$1
           UNION ALL
           SELECT 'Contact intéressé',o.name,c.created_at
           FROM klik_public_profile_contacts c JOIN klik_procurement_organizations o ON o.id=c.organization_id WHERE c.user_id=$1
         ) events ORDER BY occurred_at DESC LIMIT 100`,
        [req.params.id]
      );
      res.set('Cache-Control','private, no-store');
      res.json({ account: account.rows[0], activity: activity.rows });
    } catch (error) {
      console.error('KLIK admin account activity:', error.message);
      res.status(500).json({ error: 'Activité du compte indisponible.' });
    }
  });


  // Private administrator dossier: business records, orders and reports.
  // Private message bodies are deliberately excluded; encrypted conversations remain private.
  app.get('/api/marketplace/admin/users/:id/dossier', auth, admin, async (req,res) => {
    try {
      const id=req.params.id;
      const account=await pool.query(
        `SELECT id,display_name,email,phone_number,location_label,account_type,created_at,last_seen_at,
                moderation_status,moderation_reason,moderated_at
         FROM klik_users WHERE id=$1`,[id]);
      if(!account.rowCount)return res.status(404).json({error:'Compte introuvable.'});
      const [shop,organizations,listings,orders,procurementOrders,reports,messageReports,disputes,chats,moderation]=await Promise.all([
        pool.query(`SELECT id,name,description,contact,location_label,currency,published,created_at,updated_at
          FROM klik_shops WHERE owner_id=$1 ORDER BY created_at DESC`,[id]),
        pool.query(`SELECT DISTINCT ON(o.id) o.id,o.name,o.activity_type,o.description,o.legal_name,o.sector,
          o.country_code,o.public_profile_enabled,o.public_slug,o.created_at,
          CASE WHEN o.created_by=$1 THEN 'owner' ELSE m.role END AS role
          FROM klik_procurement_organizations o
          LEFT JOIN klik_procurement_organization_members m ON m.organization_id=o.id AND m.user_id=$1
          WHERE o.created_by=$1 OR m.user_id=$1 ORDER BY o.id,o.created_at DESC`,[id]),
        pool.query(`SELECT id,title,category,price,currency,status,view_count,created_at,updated_at
          FROM klik_marketplace_listings WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 100`,[id]),
        pool.query(`SELECT o.id,o.title_snapshot,o.quantity,o.unit_price,o.total,o.currency,o.status,
          o.payment_method,o.payment_status,o.delivery_method,o.created_at,o.updated_at,
          CASE WHEN o.buyer_id=$1 THEN 'acheteur' ELSE 'vendeur' END AS role,
          b.display_name AS buyer_name,s.display_name AS seller_name
          FROM klik_marketplace_orders o
          JOIN klik_users b ON b.id=o.buyer_id JOIN klik_users s ON s.id=o.seller_id
          WHERE o.buyer_id=$1 OR o.seller_id=$1 ORDER BY o.created_at DESC LIMIT 100`,[id]),
        pool.query(`SELECT id,title_snapshot,quantity,total_amount,currency,status,created_at,
          CASE WHEN buyer_id=$1 THEN 'acheteur' ELSE 'fournisseur' END AS role
          FROM klik_marketplace_procurement_orders WHERE buyer_id=$1 OR seller_id=$1
          ORDER BY created_at DESC LIMIT 100`,[id]),
        pool.query(`SELECT r.id,r.reason,r.created_at,r.resolved_at,l.id AS listing_id,l.title,
          l.status AS listing_status,l.owner_id,u.display_name AS reporter_name
          FROM klik_marketplace_reports r JOIN klik_marketplace_listings l ON l.id=r.listing_id
          LEFT JOIN klik_users u ON u.id=r.reporter_id
          WHERE l.owner_id=$1 OR r.reporter_id=$1 ORDER BY r.created_at DESC LIMIT 100`,[id]),
        pool.query(`SELECT r.id,r.reason,r.created_at,c.id AS conversation_id,c.buyer_name,
          s.name AS shop_name,sh.owner_id AS seller_id,
          CASE WHEN c.buyer_user_id=$1 THEN 'acheteur' ELSE 'vendeur' END AS role
          FROM klik_message_reports r JOIN klik_conversations c ON c.id=r.conversation_id
          JOIN klik_shops sh ON sh.id=c.shop_id JOIN klik_shops s ON s.id=c.shop_id
          WHERE c.buyer_user_id=$1 OR sh.owner_id=$1 ORDER BY r.created_at DESC LIMIT 100`,[id]),
        pool.query(`SELECT d.id,d.category,d.reason,d.status,d.resolution_note,d.created_at,d.updated_at,
          i.invoice_number FROM klik_marketplace_procurement_invoice_disputes d
          LEFT JOIN klik_marketplace_procurement_invoices i ON i.id=d.invoice_id
          WHERE d.buyer_id=$1 OR d.seller_id=$1 ORDER BY d.created_at DESC LIMIT 100`,[id]),
        pool.query(`SELECT c.id,c.created_at,c.last_message_at,
          CASE WHEN c.user1_id=$1 THEN u2.display_name ELSE u1.display_name END AS other_user,
          (SELECT count(*)::int FROM klik_direct_messages m WHERE m.conversation_id=c.id) AS message_count
          FROM klik_direct_conversations c
          JOIN klik_users u1 ON u1.id=c.user1_id JOIN klik_users u2 ON u2.id=c.user2_id
          WHERE c.user1_id=$1 OR c.user2_id=$1 ORDER BY c.last_message_at DESC LIMIT 100`,[id]),
        pool.query(`SELECT action,reason,created_at FROM klik_admin_moderation_audit
          WHERE target_user_id=$1 ORDER BY created_at DESC LIMIT 50`,[id])
      ]);
      const orgIds=organizations.rows.map(x=>x.id);
      let professional={finance:[],clients:[],documents:[]};
      if(orgIds.length){
        const [finance,clients,documents]=await Promise.all([
          pool.query(`SELECT organization_id,entry_type,category,description,amount,currency,entry_date,created_at
            FROM klik_enterprise_finance_entries WHERE organization_id=ANY($1::uuid[])
            ORDER BY entry_date DESC,created_at DESC LIMIT 200`,[orgIds]),
          pool.query(`SELECT organization_id,name,company,email,phone,created_at,archived_at
            FROM klik_enterprise_clients WHERE organization_id=ANY($1::uuid[])
            ORDER BY created_at DESC LIMIT 200`,[orgIds]),
          pool.query(`SELECT organization_id,title,document_type,reference,document_date,created_at,archived_at
            FROM klik_enterprise_documents WHERE organization_id=ANY($1::uuid[])
            ORDER BY created_at DESC LIMIT 200`,[orgIds])
        ]);
        professional={finance:finance.rows,clients:clients.rows,documents:documents.rows};
      }
      res.set('Cache-Control','private, no-store');
      res.json({account:account.rows[0],shop:shop.rows,organizations:organizations.rows,
        listings:listings.rows,orders:orders.rows,procurement_orders:procurementOrders.rows,
        reports:reports.rows,message_reports:messageReports.rows,disputes:disputes.rows,
        chats:chats.rows,professional,moderation:moderation.rows});
    } catch(error) {
      console.error('KLIK admin account dossier:',error.message);
      res.status(500).json({error:'Dossier du compte indisponible.'});
    }
  });

  app.post('/api/marketplace/admin/users/:id/suspend', auth, admin, async(req,res) => {
    const reason=String(req.body?.reason||'').trim().slice(0,1000);
    if(reason.length<5)return res.status(400).json({error:'Un motif précis de 5 à 1 000 caractères est obligatoire.'});
    const id=req.params.id;
    const client=await pool.connect();
    try{
      const target=await client.query('SELECT id,email FROM klik_users WHERE id=$1',[id]);
      if(!target.rowCount){client.release();return res.status(404).json({error:'Compte introuvable.'});}
      if(id===req.session.userId || String(target.rows[0].email||'').trim().toLowerCase()===String(process.env.KLIK_ADMIN_EMAIL||'').trim().toLowerCase()){client.release();return res.status(403).json({error:'Le compte administrateur principal ne peut pas être suspendu depuis cette console.'});}
      await client.query('BEGIN');
      await client.query(`UPDATE klik_users SET moderation_status='suspended',moderation_reason=$2,moderated_at=now(),moderated_by=$3 WHERE id=$1`,[id,reason,req.session.userId]);
      await client.query(`INSERT INTO klik_admin_moderation_audit(target_user_id,admin_user_id,action,reason) VALUES($1,$2,'suspended',$3)`,[id,req.session.userId,reason]);
      await client.query('COMMIT');
      res.set('Cache-Control','no-store');res.json({ok:true,status:'suspended',message:'Compte suspendu. Les données et preuves sont conservées.'});
    }catch(error){try{await client.query('ROLLBACK')}catch{}console.error('KLIK admin suspend:',error.message);res.status(500).json({error:'Suspension impossible.'});}
    finally{client.release();}
  });

  app.post('/api/marketplace/admin/users/:id/reactivate', auth, admin, async(req,res) => {
    const reason=String(req.body?.reason||'').trim().slice(0,1000);
    if(reason.length<5)return res.status(400).json({error:'Un motif de réactivation de 5 à 1 000 caractères est obligatoire.'});
    const id=req.params.id;
    const client=await pool.connect();
    try{
      const target=await client.query('SELECT id,email FROM klik_users WHERE id=$1',[id]);
      if(!target.rowCount){client.release();return res.status(404).json({error:'Compte introuvable.'});}
      if(id===req.session.userId || String(target.rows[0].email||'').trim().toLowerCase()===String(process.env.KLIK_ADMIN_EMAIL||'').trim().toLowerCase()){client.release();return res.status(403).json({error:'Action non autorisée sur le compte administrateur principal.'});}
      await client.query('BEGIN');
      await client.query(`UPDATE klik_users SET moderation_status='active',moderation_reason=NULL,moderated_at=now(),moderated_by=$2 WHERE id=$1`,[id,req.session.userId]);
      await client.query(`INSERT INTO klik_admin_moderation_audit(target_user_id,admin_user_id,action,reason) VALUES($1,$2,'reactivated',$3)`,[id,req.session.userId,reason]);
      await client.query('COMMIT');
      res.set('Cache-Control','no-store');res.json({ok:true,status:'active',message:'Compte réactivé.'});
    }catch(error){try{await client.query('ROLLBACK')}catch{}console.error('KLIK admin reactivate:',error.message);res.status(500).json({error:'Réactivation impossible.'});}
    finally{client.release();}
  });

  app.get('/api/marketplace/admin/reports', auth, admin, async(req,res) => {
    try{
      const [listings,messages,disputes]=await Promise.all([
        pool.query(`SELECT r.id,r.reason,r.created_at,r.resolved_at,l.title,l.id AS listing_id,
          owner.id AS owner_id,owner.display_name AS owner_name,reporter.display_name AS reporter_name
          FROM klik_marketplace_reports r JOIN klik_marketplace_listings l ON l.id=r.listing_id
          JOIN klik_users owner ON owner.id=l.owner_id LEFT JOIN klik_users reporter ON reporter.id=r.reporter_id
          ORDER BY r.resolved_at NULLS FIRST,r.created_at DESC LIMIT 200`),
        pool.query(`SELECT r.id,r.reason,r.created_at,c.id AS conversation_id,c.buyer_name,s.name AS shop_name,
          u.id AS seller_id,u.display_name AS seller_name,c.buyer_user_id,b.display_name AS buyer_account
          FROM klik_message_reports r JOIN klik_conversations c ON c.id=r.conversation_id
          JOIN klik_shops s ON s.id=c.shop_id JOIN klik_users u ON u.id=s.owner_id
          LEFT JOIN klik_users b ON b.id=c.buyer_user_id ORDER BY r.created_at DESC LIMIT 200`),
        pool.query(`SELECT d.id,d.category,d.reason,d.status,d.created_at,d.buyer_id,b.display_name AS buyer_name,
          d.seller_id,s.display_name AS seller_name FROM klik_marketplace_procurement_invoice_disputes d
          JOIN klik_users b ON b.id=d.buyer_id JOIN klik_users s ON s.id=d.seller_id
          ORDER BY d.created_at DESC LIMIT 200`)
      ]);
      res.set('Cache-Control','private, no-store');res.json({listing_reports:listings.rows,message_reports:messages.rows,disputes:disputes.rows});
    }catch(error){console.error('KLIK admin reports:',error.message);res.status(500).json({error:'Signalements indisponibles.'});}
  });

  app.get('/api/marketplace/procurement-organizations/:id/analytics', auth, admin, async (req, res) => {
    try {
      const member = await pool.query(
        `SELECT m.role,o.public_profile_enabled FROM klik_procurement_organization_members m
         JOIN klik_procurement_organizations o ON o.id=m.organization_id
         WHERE m.organization_id=$1 AND o.deleted_at IS NULL`,
        [req.params.id]
      );
      if (!member.rowCount) return res.status(404).json({ error: 'Espace professionnel introuvable.' });
      const [views, likes, follows, contacts] = await Promise.all([
        pool.query(`SELECT count(*)::int views,count(DISTINCT visitor_key)::int unique_visitors,
          count(DISTINCT user_id) FILTER(WHERE user_id IS NOT NULL)::int identified_visitors
          FROM klik_analytics_page_views WHERE organization_id=$1`, [req.params.id]),
        pool.query('SELECT count(*)::int FROM klik_public_profile_likes WHERE organization_id=$1',[req.params.id]),
        pool.query('SELECT count(*)::int FROM klik_public_profile_follows WHERE organization_id=$1',[req.params.id]),
        pool.query('SELECT count(*)::int FROM klik_public_profile_contacts WHERE organization_id=$1',[req.params.id])
      ]);
      res.set('Cache-Control','private, no-store');
      res.json({ views:views.rows[0], likes:Number(likes.rows[0].count||0), followers:Number(follows.rows[0].count||0), interested_contacts:Number(contacts.rows[0].count||0) });
    } catch (error) {
      console.error('KLIK organization analytics:', error.message);
      res.status(500).json({ error: 'Statistiques de l’espace indisponibles.' });
    }
  });

  app.get('/api/marketplace/public-business/:slug/engagement', async (req,res) => {
    try {
      const org = await pool.query('SELECT id FROM klik_procurement_organizations WHERE public_slug=$1 AND public_profile_enabled=true AND deleted_at IS NULL',[String(req.params.slug||'').slice(0,80)]);
      if (!org.rowCount) return res.status(404).json({error:'Cette page publique est indisponible.'});
      const id = org.rows[0].id;
      const [likes,follows,contacts] = await Promise.all([
        pool.query('SELECT count(*)::int FROM klik_public_profile_likes WHERE organization_id=$1',[id]),
        pool.query('SELECT count(*)::int FROM klik_public_profile_follows WHERE organization_id=$1',[id]),
        pool.query('SELECT count(*)::int FROM klik_public_profile_contacts WHERE organization_id=$1',[id])
      ]);
      let liked=false,following=false,interested=false;
      if(req.session?.userId){
        const [l,f,c]=await Promise.all([
          pool.query('SELECT 1 FROM klik_public_profile_likes WHERE organization_id=$1 AND user_id=$2',[id,req.session.userId]),
          pool.query('SELECT 1 FROM klik_public_profile_follows WHERE organization_id=$1 AND user_id=$2',[id,req.session.userId]),
          pool.query('SELECT 1 FROM klik_public_profile_contacts WHERE organization_id=$1 AND user_id=$2',[id,req.session.userId])
        ]);
        liked=!!l.rowCount;following=!!f.rowCount;interested=!!c.rowCount;
      }
      res.set('Cache-Control','private, no-store');
      res.json({likes:Number(likes.rows[0].count||0),followers:Number(follows.rows[0].count||0),interested_contacts:Number(contacts.rows[0].count||0),liked,following,interested});
    } catch(error){res.status(500).json({error:'Interactions indisponibles.'})}
  });

  const engagementLimiter = rate({ windowMs: 60 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });
  app.post('/api/marketplace/public-business/:slug/contact', auth, engagementLimiter, async(req,res)=>{
    try{
      const org=await pool.query('SELECT id FROM klik_procurement_organizations WHERE public_slug=$1 AND public_profile_enabled=true AND deleted_at IS NULL',[String(req.params.slug||'').slice(0,80)]);
      if(!org.rowCount)return res.status(404).json({error:'Cette page publique est indisponible.'});
      const id=org.rows[0].id;
      await pool.query('INSERT INTO klik_public_profile_contacts(organization_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[id,req.session.userId]);
      const count=await pool.query('SELECT count(*)::int FROM klik_public_profile_contacts WHERE organization_id=$1',[id]);
      res.set('Cache-Control','private, no-store');
      res.json({active:true,count:Number(count.rows[0].count||0)});
    }catch(error){res.status(500).json({error:'Enregistrement de votre intérêt impossible.'})}
  });
  for (const kind of ['like','follow']) {
    const table = kind === 'like' ? 'klik_public_profile_likes' : 'klik_public_profile_follows';
    app.post('/api/marketplace/public-business/:slug/'+kind, auth, engagementLimiter, async(req,res)=>{
      try{
        const org=await pool.query('SELECT id FROM klik_procurement_organizations WHERE public_slug=$1 AND public_profile_enabled=true AND deleted_at IS NULL',[String(req.params.slug||'').slice(0,80)]);
        if(!org.rowCount)return res.status(404).json({error:'Cette page publique est indisponible.'});
        const id=org.rows[0].id;
        const existing=await pool.query('SELECT 1 FROM '+table+' WHERE organization_id=$1 AND user_id=$2',[id,req.session.userId]);
        if(existing.rowCount)await pool.query('DELETE FROM '+table+' WHERE organization_id=$1 AND user_id=$2',[id,req.session.userId]);
        else await pool.query('INSERT INTO '+table+'(organization_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[id,req.session.userId]);
        const count=await pool.query('SELECT count(*)::int FROM '+table+' WHERE organization_id=$1',[id]);
        res.set('Cache-Control','private, no-store');
        res.json({active:!existing.rowCount,count:Number(count.rows[0].count||0)});
      }catch(error){res.status(500).json({error:'Enregistrement de l’interaction impossible.'})}
    });
  }
}

module.exports = { migrateKLIKAnalytics, registerKLIKAnalytics, recordKLIKPageView };
