'use strict';

const crypto = require('node:crypto');

async function migrateKLIKAnalytics(pool) {
  await pool.query(`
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
