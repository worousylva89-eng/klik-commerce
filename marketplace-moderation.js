'use strict';

function registerMarketplaceModeration(app,{pool,admin}){
  app.get('/api/marketplace/admin/moderation/queue',admin,async(req,res)=>{
    try{
      const [listings,requests]=await Promise.all([
        pool.query("SELECT l.id,l.title,l.description,l.price,l.currency,l.category,l.item_condition,l.location_label,l.country_name,l.region_label,l.image_data,l.image_gallery,l.category_attributes,l.created_at,u.id AS owner_id,u.display_name AS owner_name,u.email AS owner_email,u.phone_number AS owner_phone FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id WHERE l.status='pending' AND l.deleted_at IS NULL ORDER BY l.created_at ASC LIMIT 100"),
        pool.query("SELECT r.id,r.title,r.description,r.category,r.quantity,r.budget_max,r.currency,r.location_label,r.country_name,r.region_label,r.organization_name,r.image_data,r.image_gallery,r.created_at,u.id AS owner_id,u.display_name AS owner_name,u.email AS owner_email,u.phone_number AS owner_phone FROM klik_marketplace_requests r JOIN klik_users u ON u.id=r.buyer_id WHERE r.status='open' AND r.moderation_status='pending' AND r.expires_at>now() ORDER BY r.created_at ASC LIMIT 100")
      ]);
      res.set('Cache-Control','private, no-store');
      res.json({listings:listings.rows,requests:requests.rows,counts:{listings:listings.rowCount,requests:requests.rowCount,total:listings.rowCount+requests.rowCount}});
    }catch(e){console.error('KLIK moderation queue:',e.message);res.status(500).json({error:'Chargement de la file de modération impossible.'})}
  });

  app.post('/api/marketplace/admin/moderation/:kind/:id/:decision',admin,async(req,res)=>{
    const {kind,id,decision}=req.params;
    const note=String(req.body?.note||'').trim().slice(0,500);
    if(!['listing','request'].includes(kind)||!['approve','reject','delete'].includes(decision))return res.status(400).json({error:'Action de modération invalide.'});
    if(decision==='reject'&&note.length<5)return res.status(400).json({error:'Un motif précis de refus (5 caractères minimum) est obligatoire.'});
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      let result,entityTitle='';
      if(kind==='listing'){
        const current=await client.query("SELECT id,title,status FROM klik_marketplace_listings WHERE id=$1 AND deleted_at IS NULL FOR UPDATE",[id]);
        if(!current.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Annonce introuvable.'})}
        entityTitle=current.rows[0].title;
        if(decision==='delete')result=await client.query("UPDATE klik_marketplace_listings SET deleted_at=now(),status='suspended',moderation_note=$2,moderated_by=$3,moderated_at=now(),updated_at=now() WHERE id=$1 RETURNING id",[id,note||'Supprimée par la modération KLIK.',req.session.userId]);
        else if(decision==='approve')result=await client.query("UPDATE klik_marketplace_listings SET status='approved',moderation_note=NULL,moderated_by=$2,moderated_at=now(),approved_at=now(),updated_at=now() WHERE id=$1 RETURNING id",[id,req.session.userId]);
        else result=await client.query("UPDATE klik_marketplace_listings SET status='rejected',moderation_note=$2,moderated_by=$3,moderated_at=now(),approved_at=NULL,updated_at=now() WHERE id=$1 RETURNING id",[id,note,req.session.userId]);
      }else{
        const current=await client.query("SELECT id,title FROM klik_marketplace_requests WHERE id=$1 AND organization_id IS NULL FOR UPDATE",[id]);
        if(!current.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Publication introuvable.'})}
        entityTitle=current.rows[0].title;
        if(decision==='delete')result=await client.query("UPDATE klik_marketplace_requests SET status='closed',moderation_status='rejected',moderation_note=$2,moderated_by=$3,moderated_at=now(),updated_at=now() WHERE id=$1 RETURNING id",[id,note||'Supprimée par la modération KLIK.',req.session.userId]);
        else if(decision==='approve')result=await client.query("UPDATE klik_marketplace_requests SET moderation_status='approved',moderation_note=NULL,moderated_by=$2,moderated_at=now(),updated_at=now() WHERE id=$1 RETURNING id",[id,req.session.userId]);
        else result=await client.query("UPDATE klik_marketplace_requests SET moderation_status='rejected',moderation_note=$2,moderated_by=$3,moderated_at=now(),updated_at=now() WHERE id=$1 RETURNING id",[id,note,req.session.userId]);
      }
      await client.query("INSERT INTO klik_marketplace_moderation_events(kind,entity_id,entity_title,decision,note,moderator_id) VALUES($1,$2,$3,$4,$5,$6)",[kind,id,entityTitle,decision,note,req.session.userId]);
      await client.query('COMMIT');
      res.set('Cache-Control','no-store');
      res.json({ok:true,message:decision==='approve'?'Publication approuvée et rendue publique.':decision==='reject'?'Publication refusée.':'Publication supprimée de Marketplace.'});
    }catch(e){try{await client.query('ROLLBACK')}catch{}console.error('KLIK moderation action:',e.message);res.status(500).json({error:'Cette action de modération a échoué.'})}
    finally{client.release()}
  });
}

async function migrateMarketplaceModeration(pool){
  await pool.query(`
    ALTER TABLE klik_marketplace_requests ADD COLUMN IF NOT EXISTS moderation_status text NOT NULL DEFAULT 'approved';
    ALTER TABLE klik_marketplace_requests DROP CONSTRAINT IF EXISTS klik_marketplace_requests_moderation_status_check;
    ALTER TABLE klik_marketplace_requests ADD CONSTRAINT klik_marketplace_requests_moderation_status_check CHECK(moderation_status IN ('pending','approved','rejected'));
    CREATE INDEX IF NOT EXISTS klik_marketplace_requests_moderation_idx ON klik_marketplace_requests(moderation_status,created_at DESC) WHERE status='open';
    ALTER TABLE klik_marketplace_requests ADD COLUMN IF NOT EXISTS moderation_note text;
    ALTER TABLE klik_marketplace_requests ADD COLUMN IF NOT EXISTS moderated_by uuid REFERENCES klik_users(id) ON DELETE SET NULL;
    ALTER TABLE klik_marketplace_requests ADD COLUMN IF NOT EXISTS moderated_at timestamptz;
    CREATE TABLE IF NOT EXISTS klik_marketplace_moderation_events(
      id bigserial PRIMARY KEY,
      kind text NOT NULL CHECK(kind IN ('listing','request')),
      entity_id uuid NOT NULL,
      entity_title text NOT NULL,
      decision text NOT NULL CHECK(decision IN ('approve','reject','delete')),
      note text NOT NULL DEFAULT '',
      moderator_id uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_moderation_events_created_idx ON klik_marketplace_moderation_events(created_at DESC);
  `);
}
module.exports={registerMarketplaceModeration,migrateMarketplaceModeration};
