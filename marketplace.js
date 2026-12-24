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

  function validImages(v){if(v===undefined||v===null)return null;if(!Array.isArray(v)||v.length>5)return undefined;const a=v.map(validImage);if(a.some(x=>x===undefined))return undefined;return a.filter(Boolean)}

  app.get('/api/marketplace/listings', async (req, res) => {
    try {
      const q=cleanText(req.query.q,100),category=cleanText(req.query.category,60),condition=cleanText(req.query.condition,30),location=cleanText(req.query.location,100),country=cleanText(req.query.country,2).toUpperCase(),currency=cleanText(req.query.currency,3).toUpperCase();
      const minPrice=req.query.min_price===''||req.query.min_price===undefined?null:Number(req.query.min_price),maxPrice=req.query.max_price===''||req.query.max_price===undefined?null:Number(req.query.max_price);
      if((minPrice!==null&&(!Number.isFinite(minPrice)||minPrice<0))||(maxPrice!==null&&(!Number.isFinite(maxPrice)||maxPrice<0)))return res.status(400).json({error:'Fourchette de prix invalide.'});
      const values=[];let where="l.status='approved' AND l.deleted_at IS NULL";
      if(q){values.push('%'+q.replace(/[\\%_]/g,'\\$&')+'%');where+=" AND (l.title ILIKE $"+values.length+" OR l.description ILIKE $"+values.length+")"}
      if(category){values.push(category);where+=' AND l.category=$'+values.length}
      if(condition){values.push(condition);where+=' AND l.item_condition=$'+values.length}
      if(location){values.push('%'+location.replace(/[\\%_]/g,'\\$&')+'%');where+=' AND l.location_label ILIKE $'+values.length}
      if(country){if(!/^[A-Z]{2}$/.test(country))return res.status(400).json({error:'Code pays invalide.'});values.push(country);where+=' AND l.country_code=
      const favoriteExpr=req.session?.userId?'EXISTS(SELECT 1 FROM klik_marketplace_favorites f WHERE f.listing_id=l.id AND f.user_id=$'+(values.length+1)+')':'false';
      if(req.session?.userId)values.push(req.session.userId);
      const result=await pool.query("SELECT l.id,l.owner_id AS seller_id,l.shop_id,l.title,l.description,l.price,l.currency,l.category,l.item_condition,l.availability,l.location_label,l.country_code,l.country_name,l.region_label,l.image_data,l.image_gallery,l.view_count,l.is_featured,l.featured_until,l.created_at,u.display_name AS seller_name,"+favoriteExpr+" AS is_favorite FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id WHERE "+where+" ORDER BY "+orderBy+",(l.is_featured AND l.featured_until>now()) DESC LIMIT 100",values);
      // This response may include the signed-in user's favorite state; never share it through a public cache.
      res.set('Cache-Control', 'private, no-store');
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace public listings:', error.message);
      res.status(500).json({ error: 'Annonces momentanément indisponibles.' });
    }
  });

  app.get('/api/marketplace/favorites',auth,async(req,res)=>{res.set('Cache-Control','private, no-store');try{const r=await pool.query("SELECT l.id,l.owner_id AS seller_id,l.title,l.description,l.price,l.currency,l.category,l.item_condition,l.availability,l.location_label,l.country_code,l.country_name,l.region_label,l.image_data,l.image_gallery,l.view_count,l.is_featured,l.featured_until,l.created_at,u.display_name AS seller_name FROM klik_marketplace_favorites f JOIN klik_marketplace_listings l ON l.id=f.listing_id JOIN klik_users u ON u.id=l.owner_id WHERE f.user_id=$1 AND l.status='approved' AND l.deleted_at IS NULL ORDER BY f.created_at DESC",[req.session.userId]);res.json({listings:r.rows})}catch(e){res.status(500).json({error:'Chargement des favoris impossible.'})}});
  app.post('/api/marketplace/listings/:id/favorite',auth,async(req,res)=>{try{const r=await pool.query("SELECT id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);if(!r.rowCount)return res.status(404).json({error:'Annonce introuvable.'});await pool.query("INSERT INTO klik_marketplace_favorites(user_id,listing_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[req.session.userId,req.params.id]);res.status(201).json({saved:true})}catch(e){res.status(500).json({error:'Enregistrement du favori impossible.'})}});
  app.delete('/api/marketplace/listings/:id/favorite',auth,async(req,res)=>{try{await pool.query("DELETE FROM klik_marketplace_favorites WHERE user_id=$1 AND listing_id=$2",[req.session.userId,req.params.id]);res.json({saved:false})}catch(e){res.status(500).json({error:'Suppression du favori impossible.'})}});
  app.patch('/api/marketplace/listings/:id/availability',auth,async(req,res)=>{const a=String(req.body.availability||'');if(!['available','reserved','sold'].includes(a))return res.status(400).json({error:'Disponibilité invalide.'});try{const r=await pool.query("UPDATE klik_marketplace_listings SET availability=$1,updated_at=now() WHERE id=$2 AND owner_id=$3 AND status='approved' AND deleted_at IS NULL RETURNING id,availability",[a,req.params.id,req.session.userId]);if(!r.rowCount)return res.status(404).json({error:'Annonce approuvée introuvable.'});res.json({listing:r.rows[0]})}catch(e){res.status(500).json({error:'Mise à jour impossible.'})}});
  app.post('/api/marketplace/listings/:id/contact',auth,async(req,res)=>{try{const l=await pool.query("SELECT owner_id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);if(!l.rowCount)return res.status(404).json({error:'Annonce introuvable.'});const seller=l.rows[0].owner_id;if(seller===req.session.userId)return res.status(400).json({error:'Vous êtes le vendeur de cette annonce.'});const old=await pool.query("SELECT id,status,requester_id FROM klik_contacts WHERE least(requester_id,recipient_id)=least($1,$2) AND greatest(requester_id,recipient_id)=greatest($1,$2)",[req.session.userId,seller]),rel=old.rows[0];if(rel?.status==='accepted')return res.json({ok:true,message:'Ce vendeur est déjà dans vos contacts. Ouvrez vos discussions KLIK pour lui écrire.'});if(rel?.status==='pending')return res.status(409).json({error:'Une demande de contact existe déjà entre vous.'});if(rel?.status==='blocked')return res.status(403).json({error:'Cette relation ne peut pas être créée.'});if(rel)await pool.query("UPDATE klik_contacts SET requester_id=$1,recipient_id=$2,status='pending',updated_at=now() WHERE id=$3",[req.session.userId,seller,rel.id]);else await pool.query("INSERT INTO klik_contacts(requester_id,recipient_id) VALUES($1,$2)",[req.session.userId,seller]);res.status(201).json({ok:true,message:'Demande de contact envoyée. Vous pourrez discuter dans KLIK après acceptation.'})}catch(e){res.status(500).json({error:'Demande de contact impossible.'})}});
  app.post('/api/marketplace/listings/:id/view',async(req,res)=>{try{await pool.query("UPDATE klik_marketplace_listings SET view_count=view_count+1 WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);res.json({ok:true})}catch(e){res.status(500).json({error:'Comptage de la vue impossible.'})}});
  app.get('/api/marketplace/sellers/:id',async(req,res)=>{try{const s=await pool.query("SELECT id,display_name FROM klik_users WHERE id=$1",[req.params.id]);if(!s.rowCount)return res.status(404).json({error:'Vendeur introuvable.'});const l=await pool.query("SELECT id,title,price,currency,category,item_condition,availability,location_label,country_code,country_name,region_label,image_data,image_gallery,created_at FROM klik_marketplace_listings WHERE owner_id=$1 AND status='approved' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 60",[req.params.id]);res.json({seller:s.rows[0],listings:l.rows})}catch(e){res.status(500).json({error:'Profil vendeur indisponible.'})}});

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
    const countryCode=cleanText(req.body.country_code,2).toUpperCase(),countryName=cleanText(req.body.country_name,100),region=cleanText(req.body.region_label,100);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data),images=validImages(req.body.images_data);
    if (!title || title.length < 3 || !description || !category || !location || !/^[A-Z]{2}$/.test(countryCode) || !countryName ||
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
        "INSERT INTO klik_marketplace_listings(owner_id,shop_id,title,description,price,currency,category,item_condition,location_label,country_code,country_name,region_label,image_data,image_gallery,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,'pending') RETURNING id,title,status,created_at",
        [req.session.userId, shopId, title, description, price, currency, category, condition, location, countryCode, countryName, region||null, image || (images&&images[0]) || null, JSON.stringify(images || (image?[image]:[]))]
      );
      res.status(201).json({ listing: result.rows[0], message: 'Annonce envoyée à l’administration. Elle sera visible après approbation.' });
    } catch (error) {
      console.error('Marketplace listing create:', error.message);
      res.status(500).json({ error: 'Impossible d’enregistrer cette annonce.' });
    }
  });

  app.get('/api/marketplace/mine', auth, async (req, res) => {
    res.set('Cache-Control','private, no-store');
    try {
      const result = await pool.query(
        "SELECT id,title,description,price,currency,category,item_condition,location_label,country_code,country_name,region_label,image_data,image_gallery,shop_id,availability,status,moderation_note,created_at,updated_at FROM klik_marketplace_listings WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100",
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
    const countryCode=cleanText(req.body.country_code,2).toUpperCase(),countryName=cleanText(req.body.country_name,100),region=cleanText(req.body.region_label,100);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data),images=validImages(req.body.images_data);
    if (!title || title.length < 3 || !description || !category || !location || !/^[A-Z]{2}$/.test(countryCode) || !countryName ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined || images === undefined) return res.status(400).json({ error: 'Données de l’annonce invalides.' });
    try {
      const result = await pool.query(
        "UPDATE klik_marketplace_listings SET title=$1,description=$2,price=$3,currency=$4,category=$5,item_condition=$6,location_label=$7,country_code=$8,country_name=$9,region_label=$10,image_data=COALESCE($11,image_data),image_gallery=CASE WHEN $12::jsonb IS NULL THEN image_gallery ELSE $12::jsonb END,status='pending',moderation_note=NULL,approved_at=NULL,updated_at=now() WHERE id=$13 AND owner_id=$14 AND deleted_at IS NULL RETURNING id,status",
        [title, description, price, currency, category, condition, location, countryCode, countryName, region||null, image || (images&&images[0]) || null, images===null?null:JSON.stringify(images), req.params.id, req.session.userId]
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


  // Transactions Marketplace: réservation et suivi sans encaissement en ligne.
  app.post('/api/marketplace/listings/:id/orders', auth, listingLimiter, async (req,res)=>{
    const delivery=String(req.body.delivery_method||'pickup'),payment=String(req.body.payment_method||'cash_pickup');
    const area=cleanText(req.body.delivery_area,160),destinationCountry=cleanText(req.body.destination_country_code,2).toUpperCase(),destinationName=cleanText(req.body.destination_country_name,100),note=cleanText(req.body.note,500),quantity=Number(req.body.quantity||1);
    if(!['pickup','delivery'].includes(delivery)||!['cash_pickup','cash_delivery','mobile_money_agreed','bank_transfer_agreed'].includes(payment)||!Number.isInteger(quantity)||quantity<1||quantity>20||(delivery==='delivery'&&(!area||!/^[A-Z]{2}$/.test(destinationCountry)||!destinationName)))return res.status(400).json({error:'Vérifiez la quantité, le mode de remise, le lieu et le mode de paiement.'});
    try{
      const l=await pool.query("SELECT id,owner_id,title,price,currency,availability,country_code,country_name FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);
      if(!l.rowCount)return res.status(404).json({error:'Annonce introuvable.'});
      const item=l.rows[0];if(item.owner_id===req.session.userId)return res.status(400).json({error:'Vous ne pouvez pas commander votre propre annonce.'});
      if(item.availability!=='available')return res.status(409).json({error:'Cette annonce n’est plus disponible.'});
      const r=await pool.query("INSERT INTO klik_marketplace_orders(listing_id,buyer_id,seller_id,title_snapshot,unit_price,quantity,currency,delivery_method,delivery_area,destination_country_code,destination_country_name,payment_method,buyer_note) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id,status,created_at,total,currency",[item.id,req.session.userId,item.owner_id,item.title,item.price,quantity,item.currency,delivery,area||null,delivery==='delivery'?destinationCountry:item.country_code,delivery==='delivery'?destinationName:item.country_name,payment,note||null]);
      res.status(201).json({order:r.rows[0],message:'Demande envoyée au vendeur. Aucun paiement n’a été prélevé.'});
    }catch(e){console.error('Marketplace order create:',e.message);res.status(500).json({error:'Création de la demande impossible.'})}
  });
  app.get('/api/marketplace/orders',auth,async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    try{const r=await pool.query("SELECT o.*,CASE WHEN o.buyer_id=$1 THEN 'buyer' ELSE 'seller' END AS my_role,u.display_name AS other_name FROM klik_marketplace_orders o JOIN klik_users u ON u.id=CASE WHEN o.buyer_id=$1 THEN o.seller_id ELSE o.buyer_id END WHERE o.buyer_id=$1 OR o.seller_id=$1 ORDER BY o.created_at DESC LIMIT 100",[req.session.userId]);res.json({orders:r.rows})}
    catch(e){res.status(500).json({error:'Chargement des demandes impossible.'})}
  });
  app.patch('/api/marketplace/orders/:id',auth,async(req,res)=>{
    const status=String(req.body.status||''),note=cleanText(req.body.tracking_note,300);
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const r=await client.query('SELECT * FROM klik_marketplace_orders WHERE id=$1 FOR UPDATE',[req.params.id]);
      if(!r.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Demande introuvable.'})}
      const o=r.rows[0],buyer=o.buyer_id===req.session.userId,seller=o.seller_id===req.session.userId;
      if(!buyer&&!seller){await client.query('ROLLBACK');return res.status(403).json({error:'Accès refusé.'})}
      const sellerStates=['accepted','preparing','ready','shipped','delivered','cancelled'];
      if(seller&&!sellerStates.includes(status)){await client.query('ROLLBACK');return res.status(400).json({error:'Statut vendeur invalide.'})}
      if(buyer&&!((status==='completed'&&o.status==='delivered')||(status==='cancelled'&&o.status==='pending'))){await client.query('ROLLBACK');return res.status(400).json({error:'Cette action acheteur n’est pas autorisée à ce stade.'})}
      const allowed={pending:['accepted','cancelled'],accepted:['preparing','ready','cancelled'],preparing:['ready','cancelled'],ready:['shipped','delivered','cancelled'],shipped:['delivered'],delivered:['completed'],completed:[],cancelled:[]};
      if(!(allowed[o.status]||[]).includes(status)){await client.query('ROLLBACK');return res.status(409).json({error:'Transition de suivi non autorisée.'})}
      const u=await client.query('UPDATE klik_marketplace_orders SET status=$1,tracking_note=COALESCE($2,tracking_note),updated_at=now(),completed_at=CASE WHEN $1=\'completed\' THEN now() ELSE completed_at END WHERE id=$3 RETURNING *',[status,note||null,o.id]);
      await client.query('COMMIT');res.json({order:u.rows[0]});
    }catch(e){await client.query('ROLLBACK');console.error('Marketplace order update:',e.message);res.status(500).json({error:'Mise à jour de la demande impossible.'})}
    finally{client.release()}
  });
  app.post('/api/marketplace/orders/:id/review',auth,async(req,res)=>{
    const rating=Number(req.body.rating),comment=cleanText(req.body.comment,800);
    if(!Number.isInteger(rating)||rating<1||rating>5)return res.status(400).json({error:'La note doit être comprise entre 1 et 5.'});
    try{
      const o=await pool.query("SELECT id,buyer_id,seller_id,status FROM klik_marketplace_orders WHERE id=$1",[req.params.id]);
      if(!o.rowCount||o.rows[0].buyer_id!==req.session.userId)return res.status(404).json({error:'Transaction achevée introuvable.'});
      if(o.rows[0].status!=='completed')return res.status(409).json({error:'Un avis est possible uniquement après confirmation de réception.'});
      const r=await pool.query("INSERT INTO klik_marketplace_reviews(order_id,buyer_id,seller_id,rating,comment) VALUES($1,$2,$3,$4,$5) ON CONFLICT(order_id) DO NOTHING RETURNING id",[req.params.id,req.session.userId,o.rows[0].seller_id,rating,comment||null]);
      if(!r.rowCount)return res.status(409).json({error:'Un avis a déjà été publié pour cette transaction.'});
      res.status(201).json({ok:true,message:'Merci. Votre avis vérifié a été publié.'});
    }catch(e){console.error('Marketplace review:',e.message);res.status(500).json({error:'Publication de l’avis impossible.'})}
  });
  app.get('/api/marketplace/sellers/:id/reviews',async(req,res)=>{
    try{const r=await pool.query("SELECT r.rating,r.comment,r.created_at,u.display_name AS buyer_name FROM klik_marketplace_reviews r JOIN klik_users u ON u.id=r.buyer_id WHERE r.seller_id=$1 ORDER BY r.created_at DESC LIMIT 50",[req.params.id]);const avg=await pool.query("SELECT round(avg(rating)::numeric,1) AS average,count(*)::int AS count FROM klik_marketplace_reviews WHERE seller_id=$1",[req.params.id]);res.json({reviews:r.rows,summary:avg.rows[0]})}
    catch(e){res.status(500).json({error:'Avis indisponibles.'})}
  });
  app.patch('/api/admin/marketplace/listings/:id/feature',auth,admin,async(req,res)=>{
    const enabled=req.body.enabled===true,days=Math.max(1,Math.min(30,Number(req.body.days)||7));
    try{const r=await pool.query("UPDATE klik_marketplace_listings SET is_featured=$1,featured_until=CASE WHEN $1 THEN now()+($2::text||' days')::interval ELSE NULL END,updated_at=now() WHERE id=$3 AND status='approved' AND deleted_at IS NULL RETURNING id,is_featured,featured_until",[enabled,days,req.params.id]);if(!r.rowCount)return res.status(404).json({error:'Seules les annonces approuvées peuvent être mises en avant.'});res.json({listing:r.rows[0]})}
    catch(e){res.status(500).json({error:'Mise en avant impossible.'})}
  });

  app.get('/api/admin/marketplace/listings', auth, admin, async (req, res) => {
    res.set('Cache-Control','private, no-store');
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
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS country_code char(2);
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS country_name text;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS region_label text;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS image_gallery jsonb NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS availability text NOT NULL DEFAULT 'available' CHECK(availability IN ('available','reserved','sold'));
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS view_count integer NOT NULL DEFAULT 0 CHECK(view_count >= 0);
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS featured_until timestamptz;
    CREATE TABLE IF NOT EXISTS klik_marketplace_favorites (
      user_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(user_id,listing_id)
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_favorites_user_idx ON klik_marketplace_favorites(user_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS klik_marketplace_public_idx ON klik_marketplace_listings(status,approved_at DESC,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_country_idx ON klik_marketplace_listings(country_code,status,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_owner_idx ON klik_marketplace_listings(owner_id,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_featured_idx ON klik_marketplace_listings(featured_until DESC) WHERE is_featured=true AND deleted_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE RESTRICT,
      buyer_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      title_snapshot text NOT NULL,
      unit_price numeric(14,2) NOT NULL CHECK(unit_price>=0),
      quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 20),
      total numeric(14,2) GENERATED ALWAYS AS (unit_price*quantity) STORED,
      currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      delivery_method text NOT NULL CHECK(delivery_method IN ('pickup','delivery')),
      delivery_area text,
      destination_country_code char(2),
      destination_country_name text,
      payment_method text NOT NULL CHECK(payment_method IN ('cash_pickup','cash_delivery','mobile_money_agreed','bank_transfer_agreed')),
      buyer_note text,
      tracking_note text,
      status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','preparing','ready','shipped','delivered','completed','cancelled')),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      completed_at timestamptz,
      CHECK(buyer_id<>seller_id),
      CHECK(delivery_method<>'delivery' OR length(trim(coalesce(delivery_area,'')))>0)
    );
    ALTER TABLE klik_marketplace_orders ADD COLUMN IF NOT EXISTS destination_country_code char(2);
    ALTER TABLE klik_marketplace_orders ADD COLUMN IF NOT EXISTS destination_country_name text;
    CREATE INDEX IF NOT EXISTS klik_marketplace_orders_buyer_idx ON klik_marketplace_orders(buyer_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS klik_marketplace_orders_seller_idx ON klik_marketplace_orders(seller_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS klik_marketplace_reviews (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id uuid NOT NULL UNIQUE REFERENCES klik_marketplace_orders(id) ON DELETE CASCADE,
      buyer_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      rating integer NOT NULL CHECK(rating BETWEEN 1 AND 5),
      comment text CHECK(comment IS NULL OR length(comment)<=800),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_reviews_seller_idx ON klik_marketplace_reviews(seller_id,created_at DESC);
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
+values.length}
      if(currency&&!/^[A-Z]{3}$/.test(currency))return res.status(400).json({error:'Code devise invalide. Utilisez un code de trois lettres, par exemple XOF, EUR ou USD.'});
      if((minPrice!==null||maxPrice!==null)&&!currency)return res.status(400).json({error:'Choisissez une devise avant de filtrer par prix : les montants de devises différentes ne sont pas directement comparables.'});
      if(currency){values.push(currency);where+=' AND l.currency=
      const favoriteExpr=req.session?.userId?'EXISTS(SELECT 1 FROM klik_marketplace_favorites f WHERE f.listing_id=l.id AND f.user_id=$'+(values.length+1)+')':'false';
      if(req.session?.userId)values.push(req.session.userId);
      const result=await pool.query("SELECT l.id,l.owner_id AS seller_id,l.shop_id,l.title,l.description,l.price,l.currency,l.category,l.item_condition,l.availability,l.location_label,l.country_code,l.country_name,l.region_label,l.image_data,l.image_gallery,l.view_count,l.is_featured,l.featured_until,l.created_at,u.display_name AS seller_name,"+favoriteExpr+" AS is_favorite FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id WHERE "+where+" ORDER BY (l.is_featured AND l.featured_until>now()) DESC,"+orderBy+" LIMIT 100",values);
      // This response may include the signed-in user's favorite state; never share it through a public cache.
      res.set('Cache-Control', 'private, no-store');
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace public listings:', error.message);
      res.status(500).json({ error: 'Annonces momentanément indisponibles.' });
    }
  });

  app.get('/api/marketplace/favorites',auth,async(req,res)=>{res.set('Cache-Control','private, no-store');try{const r=await pool.query("SELECT l.id,l.owner_id AS seller_id,l.title,l.description,l.price,l.currency,l.category,l.item_condition,l.availability,l.location_label,l.country_code,l.country_name,l.region_label,l.image_data,l.image_gallery,l.view_count,l.is_featured,l.featured_until,l.created_at,u.display_name AS seller_name FROM klik_marketplace_favorites f JOIN klik_marketplace_listings l ON l.id=f.listing_id JOIN klik_users u ON u.id=l.owner_id WHERE f.user_id=$1 AND l.status='approved' AND l.deleted_at IS NULL ORDER BY f.created_at DESC",[req.session.userId]);res.json({listings:r.rows})}catch(e){res.status(500).json({error:'Chargement des favoris impossible.'})}});
  app.post('/api/marketplace/listings/:id/favorite',auth,async(req,res)=>{try{const r=await pool.query("SELECT id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);if(!r.rowCount)return res.status(404).json({error:'Annonce introuvable.'});await pool.query("INSERT INTO klik_marketplace_favorites(user_id,listing_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[req.session.userId,req.params.id]);res.status(201).json({saved:true})}catch(e){res.status(500).json({error:'Enregistrement du favori impossible.'})}});
  app.delete('/api/marketplace/listings/:id/favorite',auth,async(req,res)=>{try{await pool.query("DELETE FROM klik_marketplace_favorites WHERE user_id=$1 AND listing_id=$2",[req.session.userId,req.params.id]);res.json({saved:false})}catch(e){res.status(500).json({error:'Suppression du favori impossible.'})}});
  app.patch('/api/marketplace/listings/:id/availability',auth,async(req,res)=>{const a=String(req.body.availability||'');if(!['available','reserved','sold'].includes(a))return res.status(400).json({error:'Disponibilité invalide.'});try{const r=await pool.query("UPDATE klik_marketplace_listings SET availability=$1,updated_at=now() WHERE id=$2 AND owner_id=$3 AND status='approved' AND deleted_at IS NULL RETURNING id,availability",[a,req.params.id,req.session.userId]);if(!r.rowCount)return res.status(404).json({error:'Annonce approuvée introuvable.'});res.json({listing:r.rows[0]})}catch(e){res.status(500).json({error:'Mise à jour impossible.'})}});
  app.post('/api/marketplace/listings/:id/contact',auth,async(req,res)=>{try{const l=await pool.query("SELECT owner_id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);if(!l.rowCount)return res.status(404).json({error:'Annonce introuvable.'});const seller=l.rows[0].owner_id;if(seller===req.session.userId)return res.status(400).json({error:'Vous êtes le vendeur de cette annonce.'});const old=await pool.query("SELECT id,status,requester_id FROM klik_contacts WHERE least(requester_id,recipient_id)=least($1,$2) AND greatest(requester_id,recipient_id)=greatest($1,$2)",[req.session.userId,seller]),rel=old.rows[0];if(rel?.status==='accepted')return res.json({ok:true,message:'Ce vendeur est déjà dans vos contacts. Ouvrez vos discussions KLIK pour lui écrire.'});if(rel?.status==='pending')return res.status(409).json({error:'Une demande de contact existe déjà entre vous.'});if(rel?.status==='blocked')return res.status(403).json({error:'Cette relation ne peut pas être créée.'});if(rel)await pool.query("UPDATE klik_contacts SET requester_id=$1,recipient_id=$2,status='pending',updated_at=now() WHERE id=$3",[req.session.userId,seller,rel.id]);else await pool.query("INSERT INTO klik_contacts(requester_id,recipient_id) VALUES($1,$2)",[req.session.userId,seller]);res.status(201).json({ok:true,message:'Demande de contact envoyée. Vous pourrez discuter dans KLIK après acceptation.'})}catch(e){res.status(500).json({error:'Demande de contact impossible.'})}});
  app.post('/api/marketplace/listings/:id/view',async(req,res)=>{try{await pool.query("UPDATE klik_marketplace_listings SET view_count=view_count+1 WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);res.json({ok:true})}catch(e){res.status(500).json({error:'Comptage de la vue impossible.'})}});
  app.get('/api/marketplace/sellers/:id',async(req,res)=>{try{const s=await pool.query("SELECT id,display_name FROM klik_users WHERE id=$1",[req.params.id]);if(!s.rowCount)return res.status(404).json({error:'Vendeur introuvable.'});const l=await pool.query("SELECT id,title,price,currency,category,item_condition,availability,location_label,country_code,country_name,region_label,image_data,image_gallery,created_at FROM klik_marketplace_listings WHERE owner_id=$1 AND status='approved' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 60",[req.params.id]);res.json({seller:s.rows[0],listings:l.rows})}catch(e){res.status(500).json({error:'Profil vendeur indisponible.'})}});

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
    const countryCode=cleanText(req.body.country_code,2).toUpperCase(),countryName=cleanText(req.body.country_name,100),region=cleanText(req.body.region_label,100);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data),images=validImages(req.body.images_data);
    if (!title || title.length < 3 || !description || !category || !location || !/^[A-Z]{2}$/.test(countryCode) || !countryName ||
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
        "INSERT INTO klik_marketplace_listings(owner_id,shop_id,title,description,price,currency,category,item_condition,location_label,country_code,country_name,region_label,image_data,image_gallery,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,'pending') RETURNING id,title,status,created_at",
        [req.session.userId, shopId, title, description, price, currency, category, condition, location, countryCode, countryName, region||null, image || (images&&images[0]) || null, JSON.stringify(images || (image?[image]:[]))]
      );
      res.status(201).json({ listing: result.rows[0], message: 'Annonce envoyée à l’administration. Elle sera visible après approbation.' });
    } catch (error) {
      console.error('Marketplace listing create:', error.message);
      res.status(500).json({ error: 'Impossible d’enregistrer cette annonce.' });
    }
  });

  app.get('/api/marketplace/mine', auth, async (req, res) => {
    res.set('Cache-Control','private, no-store');
    try {
      const result = await pool.query(
        "SELECT id,title,description,price,currency,category,item_condition,location_label,country_code,country_name,region_label,image_data,image_gallery,shop_id,availability,status,moderation_note,created_at,updated_at FROM klik_marketplace_listings WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100",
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
    const countryCode=cleanText(req.body.country_code,2).toUpperCase(),countryName=cleanText(req.body.country_name,100),region=cleanText(req.body.region_label,100);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data),images=validImages(req.body.images_data);
    if (!title || title.length < 3 || !description || !category || !location || !/^[A-Z]{2}$/.test(countryCode) || !countryName ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined || images === undefined) return res.status(400).json({ error: 'Données de l’annonce invalides.' });
    try {
      const result = await pool.query(
        "UPDATE klik_marketplace_listings SET title=$1,description=$2,price=$3,currency=$4,category=$5,item_condition=$6,location_label=$7,country_code=$8,country_name=$9,region_label=$10,image_data=COALESCE($11,image_data),image_gallery=CASE WHEN $12::jsonb IS NULL THEN image_gallery ELSE $12::jsonb END,status='pending',moderation_note=NULL,approved_at=NULL,updated_at=now() WHERE id=$13 AND owner_id=$14 AND deleted_at IS NULL RETURNING id,status",
        [title, description, price, currency, category, condition, location, countryCode, countryName, region||null, image || (images&&images[0]) || null, images===null?null:JSON.stringify(images), req.params.id, req.session.userId]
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


  // Transactions Marketplace: réservation et suivi sans encaissement en ligne.
  app.post('/api/marketplace/listings/:id/orders', auth, listingLimiter, async (req,res)=>{
    const delivery=String(req.body.delivery_method||'pickup'),payment=String(req.body.payment_method||'cash_pickup');
    const area=cleanText(req.body.delivery_area,160),destinationCountry=cleanText(req.body.destination_country_code,2).toUpperCase(),destinationName=cleanText(req.body.destination_country_name,100),note=cleanText(req.body.note,500),quantity=Number(req.body.quantity||1);
    if(!['pickup','delivery'].includes(delivery)||!['cash_pickup','cash_delivery','mobile_money_agreed','bank_transfer_agreed'].includes(payment)||!Number.isInteger(quantity)||quantity<1||quantity>20||(delivery==='delivery'&&(!area||!/^[A-Z]{2}$/.test(destinationCountry)||!destinationName)))return res.status(400).json({error:'Vérifiez la quantité, le mode de remise, le lieu et le mode de paiement.'});
    try{
      const l=await pool.query("SELECT id,owner_id,title,price,currency,availability,country_code,country_name FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);
      if(!l.rowCount)return res.status(404).json({error:'Annonce introuvable.'});
      const item=l.rows[0];if(item.owner_id===req.session.userId)return res.status(400).json({error:'Vous ne pouvez pas commander votre propre annonce.'});
      if(item.availability!=='available')return res.status(409).json({error:'Cette annonce n’est plus disponible.'});
      const r=await pool.query("INSERT INTO klik_marketplace_orders(listing_id,buyer_id,seller_id,title_snapshot,unit_price,quantity,currency,delivery_method,delivery_area,destination_country_code,destination_country_name,payment_method,buyer_note) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id,status,created_at,total,currency",[item.id,req.session.userId,item.owner_id,item.title,item.price,quantity,item.currency,delivery,area||null,delivery==='delivery'?destinationCountry:item.country_code,delivery==='delivery'?destinationName:item.country_name,payment,note||null]);
      res.status(201).json({order:r.rows[0],message:'Demande envoyée au vendeur. Aucun paiement n’a été prélevé.'});
    }catch(e){console.error('Marketplace order create:',e.message);res.status(500).json({error:'Création de la demande impossible.'})}
  });
  app.get('/api/marketplace/orders',auth,async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    try{const r=await pool.query("SELECT o.*,CASE WHEN o.buyer_id=$1 THEN 'buyer' ELSE 'seller' END AS my_role,u.display_name AS other_name FROM klik_marketplace_orders o JOIN klik_users u ON u.id=CASE WHEN o.buyer_id=$1 THEN o.seller_id ELSE o.buyer_id END WHERE o.buyer_id=$1 OR o.seller_id=$1 ORDER BY o.created_at DESC LIMIT 100",[req.session.userId]);res.json({orders:r.rows})}
    catch(e){res.status(500).json({error:'Chargement des demandes impossible.'})}
  });
  app.patch('/api/marketplace/orders/:id',auth,async(req,res)=>{
    const status=String(req.body.status||''),note=cleanText(req.body.tracking_note,300);
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const r=await client.query('SELECT * FROM klik_marketplace_orders WHERE id=$1 FOR UPDATE',[req.params.id]);
      if(!r.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Demande introuvable.'})}
      const o=r.rows[0],buyer=o.buyer_id===req.session.userId,seller=o.seller_id===req.session.userId;
      if(!buyer&&!seller){await client.query('ROLLBACK');return res.status(403).json({error:'Accès refusé.'})}
      const sellerStates=['accepted','preparing','ready','shipped','delivered','cancelled'];
      if(seller&&!sellerStates.includes(status)){await client.query('ROLLBACK');return res.status(400).json({error:'Statut vendeur invalide.'})}
      if(buyer&&!((status==='completed'&&o.status==='delivered')||(status==='cancelled'&&o.status==='pending'))){await client.query('ROLLBACK');return res.status(400).json({error:'Cette action acheteur n’est pas autorisée à ce stade.'})}
      const allowed={pending:['accepted','cancelled'],accepted:['preparing','ready','cancelled'],preparing:['ready','cancelled'],ready:['shipped','delivered','cancelled'],shipped:['delivered'],delivered:['completed'],completed:[],cancelled:[]};
      if(!(allowed[o.status]||[]).includes(status)){await client.query('ROLLBACK');return res.status(409).json({error:'Transition de suivi non autorisée.'})}
      const u=await client.query('UPDATE klik_marketplace_orders SET status=$1,tracking_note=COALESCE($2,tracking_note),updated_at=now(),completed_at=CASE WHEN $1=\'completed\' THEN now() ELSE completed_at END WHERE id=$3 RETURNING *',[status,note||null,o.id]);
      await client.query('COMMIT');res.json({order:u.rows[0]});
    }catch(e){await client.query('ROLLBACK');console.error('Marketplace order update:',e.message);res.status(500).json({error:'Mise à jour de la demande impossible.'})}
    finally{client.release()}
  });
  app.post('/api/marketplace/orders/:id/review',auth,async(req,res)=>{
    const rating=Number(req.body.rating),comment=cleanText(req.body.comment,800);
    if(!Number.isInteger(rating)||rating<1||rating>5)return res.status(400).json({error:'La note doit être comprise entre 1 et 5.'});
    try{
      const o=await pool.query("SELECT id,buyer_id,seller_id,status FROM klik_marketplace_orders WHERE id=$1",[req.params.id]);
      if(!o.rowCount||o.rows[0].buyer_id!==req.session.userId)return res.status(404).json({error:'Transaction achevée introuvable.'});
      if(o.rows[0].status!=='completed')return res.status(409).json({error:'Un avis est possible uniquement après confirmation de réception.'});
      const r=await pool.query("INSERT INTO klik_marketplace_reviews(order_id,buyer_id,seller_id,rating,comment) VALUES($1,$2,$3,$4,$5) ON CONFLICT(order_id) DO NOTHING RETURNING id",[req.params.id,req.session.userId,o.rows[0].seller_id,rating,comment||null]);
      if(!r.rowCount)return res.status(409).json({error:'Un avis a déjà été publié pour cette transaction.'});
      res.status(201).json({ok:true,message:'Merci. Votre avis vérifié a été publié.'});
    }catch(e){console.error('Marketplace review:',e.message);res.status(500).json({error:'Publication de l’avis impossible.'})}
  });
  app.get('/api/marketplace/sellers/:id/reviews',async(req,res)=>{
    try{const r=await pool.query("SELECT r.rating,r.comment,r.created_at,u.display_name AS buyer_name FROM klik_marketplace_reviews r JOIN klik_users u ON u.id=r.buyer_id WHERE r.seller_id=$1 ORDER BY r.created_at DESC LIMIT 50",[req.params.id]);const avg=await pool.query("SELECT round(avg(rating)::numeric,1) AS average,count(*)::int AS count FROM klik_marketplace_reviews WHERE seller_id=$1",[req.params.id]);res.json({reviews:r.rows,summary:avg.rows[0]})}
    catch(e){res.status(500).json({error:'Avis indisponibles.'})}
  });
  app.patch('/api/admin/marketplace/listings/:id/feature',auth,admin,async(req,res)=>{
    const enabled=req.body.enabled===true,days=Math.max(1,Math.min(30,Number(req.body.days)||7));
    try{const r=await pool.query("UPDATE klik_marketplace_listings SET is_featured=$1,featured_until=CASE WHEN $1 THEN now()+($2::text||' days')::interval ELSE NULL END,updated_at=now() WHERE id=$3 AND status='approved' AND deleted_at IS NULL RETURNING id,is_featured,featured_until",[enabled,days,req.params.id]);if(!r.rowCount)return res.status(404).json({error:'Seules les annonces approuvées peuvent être mises en avant.'});res.json({listing:r.rows[0]})}
    catch(e){res.status(500).json({error:'Mise en avant impossible.'})}
  });

  app.get('/api/admin/marketplace/listings', auth, admin, async (req, res) => {
    res.set('Cache-Control','private, no-store');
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
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS country_code char(2);
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS country_name text;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS region_label text;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS image_gallery jsonb NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS availability text NOT NULL DEFAULT 'available' CHECK(availability IN ('available','reserved','sold'));
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS view_count integer NOT NULL DEFAULT 0 CHECK(view_count >= 0);
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS featured_until timestamptz;
    CREATE TABLE IF NOT EXISTS klik_marketplace_favorites (
      user_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(user_id,listing_id)
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_favorites_user_idx ON klik_marketplace_favorites(user_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS klik_marketplace_public_idx ON klik_marketplace_listings(status,approved_at DESC,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_country_idx ON klik_marketplace_listings(country_code,status,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_owner_idx ON klik_marketplace_listings(owner_id,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_featured_idx ON klik_marketplace_listings(featured_until DESC) WHERE is_featured=true AND deleted_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE RESTRICT,
      buyer_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      title_snapshot text NOT NULL,
      unit_price numeric(14,2) NOT NULL CHECK(unit_price>=0),
      quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 20),
      total numeric(14,2) GENERATED ALWAYS AS (unit_price*quantity) STORED,
      currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      delivery_method text NOT NULL CHECK(delivery_method IN ('pickup','delivery')),
      delivery_area text,
      destination_country_code char(2),
      destination_country_name text,
      payment_method text NOT NULL CHECK(payment_method IN ('cash_pickup','cash_delivery','mobile_money_agreed','bank_transfer_agreed')),
      buyer_note text,
      tracking_note text,
      status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','preparing','ready','shipped','delivered','completed','cancelled')),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      completed_at timestamptz,
      CHECK(buyer_id<>seller_id),
      CHECK(delivery_method<>'delivery' OR length(trim(coalesce(delivery_area,'')))>0)
    );
    ALTER TABLE klik_marketplace_orders ADD COLUMN IF NOT EXISTS destination_country_code char(2);
    ALTER TABLE klik_marketplace_orders ADD COLUMN IF NOT EXISTS destination_country_name text;
    CREATE INDEX IF NOT EXISTS klik_marketplace_orders_buyer_idx ON klik_marketplace_orders(buyer_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS klik_marketplace_orders_seller_idx ON klik_marketplace_orders(seller_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS klik_marketplace_reviews (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id uuid NOT NULL UNIQUE REFERENCES klik_marketplace_orders(id) ON DELETE CASCADE,
      buyer_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      rating integer NOT NULL CHECK(rating BETWEEN 1 AND 5),
      comment text CHECK(comment IS NULL OR length(comment)<=800),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_reviews_seller_idx ON klik_marketplace_reviews(seller_id,created_at DESC);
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
+values.length}
      if(minPrice!==null){values.push(minPrice);where+=' AND l.price >= 
      const favoriteExpr=req.session?.userId?'EXISTS(SELECT 1 FROM klik_marketplace_favorites f WHERE f.listing_id=l.id AND f.user_id=$'+(values.length+1)+')':'false';
      if(req.session?.userId)values.push(req.session.userId);
      const result=await pool.query("SELECT l.id,l.owner_id AS seller_id,l.shop_id,l.title,l.description,l.price,l.currency,l.category,l.item_condition,l.availability,l.location_label,l.country_code,l.country_name,l.region_label,l.image_data,l.image_gallery,l.view_count,l.is_featured,l.featured_until,l.created_at,u.display_name AS seller_name,"+favoriteExpr+" AS is_favorite FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id WHERE "+where+" ORDER BY (l.is_featured AND l.featured_until>now()) DESC,"+orderBy+" LIMIT 100",values);
      // This response may include the signed-in user's favorite state; never share it through a public cache.
      res.set('Cache-Control', 'private, no-store');
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace public listings:', error.message);
      res.status(500).json({ error: 'Annonces momentanément indisponibles.' });
    }
  });

  app.get('/api/marketplace/favorites',auth,async(req,res)=>{res.set('Cache-Control','private, no-store');try{const r=await pool.query("SELECT l.id,l.owner_id AS seller_id,l.title,l.description,l.price,l.currency,l.category,l.item_condition,l.availability,l.location_label,l.country_code,l.country_name,l.region_label,l.image_data,l.image_gallery,l.view_count,l.is_featured,l.featured_until,l.created_at,u.display_name AS seller_name FROM klik_marketplace_favorites f JOIN klik_marketplace_listings l ON l.id=f.listing_id JOIN klik_users u ON u.id=l.owner_id WHERE f.user_id=$1 AND l.status='approved' AND l.deleted_at IS NULL ORDER BY f.created_at DESC",[req.session.userId]);res.json({listings:r.rows})}catch(e){res.status(500).json({error:'Chargement des favoris impossible.'})}});
  app.post('/api/marketplace/listings/:id/favorite',auth,async(req,res)=>{try{const r=await pool.query("SELECT id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);if(!r.rowCount)return res.status(404).json({error:'Annonce introuvable.'});await pool.query("INSERT INTO klik_marketplace_favorites(user_id,listing_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[req.session.userId,req.params.id]);res.status(201).json({saved:true})}catch(e){res.status(500).json({error:'Enregistrement du favori impossible.'})}});
  app.delete('/api/marketplace/listings/:id/favorite',auth,async(req,res)=>{try{await pool.query("DELETE FROM klik_marketplace_favorites WHERE user_id=$1 AND listing_id=$2",[req.session.userId,req.params.id]);res.json({saved:false})}catch(e){res.status(500).json({error:'Suppression du favori impossible.'})}});
  app.patch('/api/marketplace/listings/:id/availability',auth,async(req,res)=>{const a=String(req.body.availability||'');if(!['available','reserved','sold'].includes(a))return res.status(400).json({error:'Disponibilité invalide.'});try{const r=await pool.query("UPDATE klik_marketplace_listings SET availability=$1,updated_at=now() WHERE id=$2 AND owner_id=$3 AND status='approved' AND deleted_at IS NULL RETURNING id,availability",[a,req.params.id,req.session.userId]);if(!r.rowCount)return res.status(404).json({error:'Annonce approuvée introuvable.'});res.json({listing:r.rows[0]})}catch(e){res.status(500).json({error:'Mise à jour impossible.'})}});
  app.post('/api/marketplace/listings/:id/contact',auth,async(req,res)=>{try{const l=await pool.query("SELECT owner_id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);if(!l.rowCount)return res.status(404).json({error:'Annonce introuvable.'});const seller=l.rows[0].owner_id;if(seller===req.session.userId)return res.status(400).json({error:'Vous êtes le vendeur de cette annonce.'});const old=await pool.query("SELECT id,status,requester_id FROM klik_contacts WHERE least(requester_id,recipient_id)=least($1,$2) AND greatest(requester_id,recipient_id)=greatest($1,$2)",[req.session.userId,seller]),rel=old.rows[0];if(rel?.status==='accepted')return res.json({ok:true,message:'Ce vendeur est déjà dans vos contacts. Ouvrez vos discussions KLIK pour lui écrire.'});if(rel?.status==='pending')return res.status(409).json({error:'Une demande de contact existe déjà entre vous.'});if(rel?.status==='blocked')return res.status(403).json({error:'Cette relation ne peut pas être créée.'});if(rel)await pool.query("UPDATE klik_contacts SET requester_id=$1,recipient_id=$2,status='pending',updated_at=now() WHERE id=$3",[req.session.userId,seller,rel.id]);else await pool.query("INSERT INTO klik_contacts(requester_id,recipient_id) VALUES($1,$2)",[req.session.userId,seller]);res.status(201).json({ok:true,message:'Demande de contact envoyée. Vous pourrez discuter dans KLIK après acceptation.'})}catch(e){res.status(500).json({error:'Demande de contact impossible.'})}});
  app.post('/api/marketplace/listings/:id/view',async(req,res)=>{try{await pool.query("UPDATE klik_marketplace_listings SET view_count=view_count+1 WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);res.json({ok:true})}catch(e){res.status(500).json({error:'Comptage de la vue impossible.'})}});
  app.get('/api/marketplace/sellers/:id',async(req,res)=>{try{const s=await pool.query("SELECT id,display_name FROM klik_users WHERE id=$1",[req.params.id]);if(!s.rowCount)return res.status(404).json({error:'Vendeur introuvable.'});const l=await pool.query("SELECT id,title,price,currency,category,item_condition,availability,location_label,country_code,country_name,region_label,image_data,image_gallery,created_at FROM klik_marketplace_listings WHERE owner_id=$1 AND status='approved' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 60",[req.params.id]);res.json({seller:s.rows[0],listings:l.rows})}catch(e){res.status(500).json({error:'Profil vendeur indisponible.'})}});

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
    const countryCode=cleanText(req.body.country_code,2).toUpperCase(),countryName=cleanText(req.body.country_name,100),region=cleanText(req.body.region_label,100);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data),images=validImages(req.body.images_data);
    if (!title || title.length < 3 || !description || !category || !location || !/^[A-Z]{2}$/.test(countryCode) || !countryName ||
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
        "INSERT INTO klik_marketplace_listings(owner_id,shop_id,title,description,price,currency,category,item_condition,location_label,country_code,country_name,region_label,image_data,image_gallery,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,'pending') RETURNING id,title,status,created_at",
        [req.session.userId, shopId, title, description, price, currency, category, condition, location, countryCode, countryName, region||null, image || (images&&images[0]) || null, JSON.stringify(images || (image?[image]:[]))]
      );
      res.status(201).json({ listing: result.rows[0], message: 'Annonce envoyée à l’administration. Elle sera visible après approbation.' });
    } catch (error) {
      console.error('Marketplace listing create:', error.message);
      res.status(500).json({ error: 'Impossible d’enregistrer cette annonce.' });
    }
  });

  app.get('/api/marketplace/mine', auth, async (req, res) => {
    res.set('Cache-Control','private, no-store');
    try {
      const result = await pool.query(
        "SELECT id,title,description,price,currency,category,item_condition,location_label,country_code,country_name,region_label,image_data,image_gallery,shop_id,availability,status,moderation_note,created_at,updated_at FROM klik_marketplace_listings WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100",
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
    const countryCode=cleanText(req.body.country_code,2).toUpperCase(),countryName=cleanText(req.body.country_name,100),region=cleanText(req.body.region_label,100);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data),images=validImages(req.body.images_data);
    if (!title || title.length < 3 || !description || !category || !location || !/^[A-Z]{2}$/.test(countryCode) || !countryName ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined || images === undefined) return res.status(400).json({ error: 'Données de l’annonce invalides.' });
    try {
      const result = await pool.query(
        "UPDATE klik_marketplace_listings SET title=$1,description=$2,price=$3,currency=$4,category=$5,item_condition=$6,location_label=$7,country_code=$8,country_name=$9,region_label=$10,image_data=COALESCE($11,image_data),image_gallery=CASE WHEN $12::jsonb IS NULL THEN image_gallery ELSE $12::jsonb END,status='pending',moderation_note=NULL,approved_at=NULL,updated_at=now() WHERE id=$13 AND owner_id=$14 AND deleted_at IS NULL RETURNING id,status",
        [title, description, price, currency, category, condition, location, countryCode, countryName, region||null, image || (images&&images[0]) || null, images===null?null:JSON.stringify(images), req.params.id, req.session.userId]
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


  // Transactions Marketplace: réservation et suivi sans encaissement en ligne.
  app.post('/api/marketplace/listings/:id/orders', auth, listingLimiter, async (req,res)=>{
    const delivery=String(req.body.delivery_method||'pickup'),payment=String(req.body.payment_method||'cash_pickup');
    const area=cleanText(req.body.delivery_area,160),destinationCountry=cleanText(req.body.destination_country_code,2).toUpperCase(),destinationName=cleanText(req.body.destination_country_name,100),note=cleanText(req.body.note,500),quantity=Number(req.body.quantity||1);
    if(!['pickup','delivery'].includes(delivery)||!['cash_pickup','cash_delivery','mobile_money_agreed','bank_transfer_agreed'].includes(payment)||!Number.isInteger(quantity)||quantity<1||quantity>20||(delivery==='delivery'&&(!area||!/^[A-Z]{2}$/.test(destinationCountry)||!destinationName)))return res.status(400).json({error:'Vérifiez la quantité, le mode de remise, le lieu et le mode de paiement.'});
    try{
      const l=await pool.query("SELECT id,owner_id,title,price,currency,availability,country_code,country_name FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);
      if(!l.rowCount)return res.status(404).json({error:'Annonce introuvable.'});
      const item=l.rows[0];if(item.owner_id===req.session.userId)return res.status(400).json({error:'Vous ne pouvez pas commander votre propre annonce.'});
      if(item.availability!=='available')return res.status(409).json({error:'Cette annonce n’est plus disponible.'});
      const r=await pool.query("INSERT INTO klik_marketplace_orders(listing_id,buyer_id,seller_id,title_snapshot,unit_price,quantity,currency,delivery_method,delivery_area,destination_country_code,destination_country_name,payment_method,buyer_note) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id,status,created_at,total,currency",[item.id,req.session.userId,item.owner_id,item.title,item.price,quantity,item.currency,delivery,area||null,delivery==='delivery'?destinationCountry:item.country_code,delivery==='delivery'?destinationName:item.country_name,payment,note||null]);
      res.status(201).json({order:r.rows[0],message:'Demande envoyée au vendeur. Aucun paiement n’a été prélevé.'});
    }catch(e){console.error('Marketplace order create:',e.message);res.status(500).json({error:'Création de la demande impossible.'})}
  });
  app.get('/api/marketplace/orders',auth,async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    try{const r=await pool.query("SELECT o.*,CASE WHEN o.buyer_id=$1 THEN 'buyer' ELSE 'seller' END AS my_role,u.display_name AS other_name FROM klik_marketplace_orders o JOIN klik_users u ON u.id=CASE WHEN o.buyer_id=$1 THEN o.seller_id ELSE o.buyer_id END WHERE o.buyer_id=$1 OR o.seller_id=$1 ORDER BY o.created_at DESC LIMIT 100",[req.session.userId]);res.json({orders:r.rows})}
    catch(e){res.status(500).json({error:'Chargement des demandes impossible.'})}
  });
  app.patch('/api/marketplace/orders/:id',auth,async(req,res)=>{
    const status=String(req.body.status||''),note=cleanText(req.body.tracking_note,300);
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const r=await client.query('SELECT * FROM klik_marketplace_orders WHERE id=$1 FOR UPDATE',[req.params.id]);
      if(!r.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Demande introuvable.'})}
      const o=r.rows[0],buyer=o.buyer_id===req.session.userId,seller=o.seller_id===req.session.userId;
      if(!buyer&&!seller){await client.query('ROLLBACK');return res.status(403).json({error:'Accès refusé.'})}
      const sellerStates=['accepted','preparing','ready','shipped','delivered','cancelled'];
      if(seller&&!sellerStates.includes(status)){await client.query('ROLLBACK');return res.status(400).json({error:'Statut vendeur invalide.'})}
      if(buyer&&!((status==='completed'&&o.status==='delivered')||(status==='cancelled'&&o.status==='pending'))){await client.query('ROLLBACK');return res.status(400).json({error:'Cette action acheteur n’est pas autorisée à ce stade.'})}
      const allowed={pending:['accepted','cancelled'],accepted:['preparing','ready','cancelled'],preparing:['ready','cancelled'],ready:['shipped','delivered','cancelled'],shipped:['delivered'],delivered:['completed'],completed:[],cancelled:[]};
      if(!(allowed[o.status]||[]).includes(status)){await client.query('ROLLBACK');return res.status(409).json({error:'Transition de suivi non autorisée.'})}
      const u=await client.query('UPDATE klik_marketplace_orders SET status=$1,tracking_note=COALESCE($2,tracking_note),updated_at=now(),completed_at=CASE WHEN $1=\'completed\' THEN now() ELSE completed_at END WHERE id=$3 RETURNING *',[status,note||null,o.id]);
      await client.query('COMMIT');res.json({order:u.rows[0]});
    }catch(e){await client.query('ROLLBACK');console.error('Marketplace order update:',e.message);res.status(500).json({error:'Mise à jour de la demande impossible.'})}
    finally{client.release()}
  });
  app.post('/api/marketplace/orders/:id/review',auth,async(req,res)=>{
    const rating=Number(req.body.rating),comment=cleanText(req.body.comment,800);
    if(!Number.isInteger(rating)||rating<1||rating>5)return res.status(400).json({error:'La note doit être comprise entre 1 et 5.'});
    try{
      const o=await pool.query("SELECT id,buyer_id,seller_id,status FROM klik_marketplace_orders WHERE id=$1",[req.params.id]);
      if(!o.rowCount||o.rows[0].buyer_id!==req.session.userId)return res.status(404).json({error:'Transaction achevée introuvable.'});
      if(o.rows[0].status!=='completed')return res.status(409).json({error:'Un avis est possible uniquement après confirmation de réception.'});
      const r=await pool.query("INSERT INTO klik_marketplace_reviews(order_id,buyer_id,seller_id,rating,comment) VALUES($1,$2,$3,$4,$5) ON CONFLICT(order_id) DO NOTHING RETURNING id",[req.params.id,req.session.userId,o.rows[0].seller_id,rating,comment||null]);
      if(!r.rowCount)return res.status(409).json({error:'Un avis a déjà été publié pour cette transaction.'});
      res.status(201).json({ok:true,message:'Merci. Votre avis vérifié a été publié.'});
    }catch(e){console.error('Marketplace review:',e.message);res.status(500).json({error:'Publication de l’avis impossible.'})}
  });
  app.get('/api/marketplace/sellers/:id/reviews',async(req,res)=>{
    try{const r=await pool.query("SELECT r.rating,r.comment,r.created_at,u.display_name AS buyer_name FROM klik_marketplace_reviews r JOIN klik_users u ON u.id=r.buyer_id WHERE r.seller_id=$1 ORDER BY r.created_at DESC LIMIT 50",[req.params.id]);const avg=await pool.query("SELECT round(avg(rating)::numeric,1) AS average,count(*)::int AS count FROM klik_marketplace_reviews WHERE seller_id=$1",[req.params.id]);res.json({reviews:r.rows,summary:avg.rows[0]})}
    catch(e){res.status(500).json({error:'Avis indisponibles.'})}
  });
  app.patch('/api/admin/marketplace/listings/:id/feature',auth,admin,async(req,res)=>{
    const enabled=req.body.enabled===true,days=Math.max(1,Math.min(30,Number(req.body.days)||7));
    try{const r=await pool.query("UPDATE klik_marketplace_listings SET is_featured=$1,featured_until=CASE WHEN $1 THEN now()+($2::text||' days')::interval ELSE NULL END,updated_at=now() WHERE id=$3 AND status='approved' AND deleted_at IS NULL RETURNING id,is_featured,featured_until",[enabled,days,req.params.id]);if(!r.rowCount)return res.status(404).json({error:'Seules les annonces approuvées peuvent être mises en avant.'});res.json({listing:r.rows[0]})}
    catch(e){res.status(500).json({error:'Mise en avant impossible.'})}
  });

  app.get('/api/admin/marketplace/listings', auth, admin, async (req, res) => {
    res.set('Cache-Control','private, no-store');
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
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS country_code char(2);
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS country_name text;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS region_label text;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS image_gallery jsonb NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS availability text NOT NULL DEFAULT 'available' CHECK(availability IN ('available','reserved','sold'));
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS view_count integer NOT NULL DEFAULT 0 CHECK(view_count >= 0);
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS featured_until timestamptz;
    CREATE TABLE IF NOT EXISTS klik_marketplace_favorites (
      user_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(user_id,listing_id)
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_favorites_user_idx ON klik_marketplace_favorites(user_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS klik_marketplace_public_idx ON klik_marketplace_listings(status,approved_at DESC,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_country_idx ON klik_marketplace_listings(country_code,status,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_owner_idx ON klik_marketplace_listings(owner_id,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_featured_idx ON klik_marketplace_listings(featured_until DESC) WHERE is_featured=true AND deleted_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE RESTRICT,
      buyer_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      title_snapshot text NOT NULL,
      unit_price numeric(14,2) NOT NULL CHECK(unit_price>=0),
      quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 20),
      total numeric(14,2) GENERATED ALWAYS AS (unit_price*quantity) STORED,
      currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      delivery_method text NOT NULL CHECK(delivery_method IN ('pickup','delivery')),
      delivery_area text,
      destination_country_code char(2),
      destination_country_name text,
      payment_method text NOT NULL CHECK(payment_method IN ('cash_pickup','cash_delivery','mobile_money_agreed','bank_transfer_agreed')),
      buyer_note text,
      tracking_note text,
      status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','preparing','ready','shipped','delivered','completed','cancelled')),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      completed_at timestamptz,
      CHECK(buyer_id<>seller_id),
      CHECK(delivery_method<>'delivery' OR length(trim(coalesce(delivery_area,'')))>0)
    );
    ALTER TABLE klik_marketplace_orders ADD COLUMN IF NOT EXISTS destination_country_code char(2);
    ALTER TABLE klik_marketplace_orders ADD COLUMN IF NOT EXISTS destination_country_name text;
    CREATE INDEX IF NOT EXISTS klik_marketplace_orders_buyer_idx ON klik_marketplace_orders(buyer_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS klik_marketplace_orders_seller_idx ON klik_marketplace_orders(seller_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS klik_marketplace_reviews (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id uuid NOT NULL UNIQUE REFERENCES klik_marketplace_orders(id) ON DELETE CASCADE,
      buyer_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      rating integer NOT NULL CHECK(rating BETWEEN 1 AND 5),
      comment text CHECK(comment IS NULL OR length(comment)<=800),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_reviews_seller_idx ON klik_marketplace_reviews(seller_id,created_at DESC);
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
+values.length}
      if(maxPrice!==null){values.push(maxPrice);where+=' AND l.price <= 
      const favoriteExpr=req.session?.userId?'EXISTS(SELECT 1 FROM klik_marketplace_favorites f WHERE f.listing_id=l.id AND f.user_id=$'+(values.length+1)+')':'false';
      if(req.session?.userId)values.push(req.session.userId);
      const result=await pool.query("SELECT l.id,l.owner_id AS seller_id,l.shop_id,l.title,l.description,l.price,l.currency,l.category,l.item_condition,l.availability,l.location_label,l.country_code,l.country_name,l.region_label,l.image_data,l.image_gallery,l.view_count,l.is_featured,l.featured_until,l.created_at,u.display_name AS seller_name,"+favoriteExpr+" AS is_favorite FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id WHERE "+where+" ORDER BY (l.is_featured AND l.featured_until>now()) DESC,"+orderBy+" LIMIT 100",values);
      // This response may include the signed-in user's favorite state; never share it through a public cache.
      res.set('Cache-Control', 'private, no-store');
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace public listings:', error.message);
      res.status(500).json({ error: 'Annonces momentanément indisponibles.' });
    }
  });

  app.get('/api/marketplace/favorites',auth,async(req,res)=>{res.set('Cache-Control','private, no-store');try{const r=await pool.query("SELECT l.id,l.owner_id AS seller_id,l.title,l.description,l.price,l.currency,l.category,l.item_condition,l.availability,l.location_label,l.country_code,l.country_name,l.region_label,l.image_data,l.image_gallery,l.view_count,l.is_featured,l.featured_until,l.created_at,u.display_name AS seller_name FROM klik_marketplace_favorites f JOIN klik_marketplace_listings l ON l.id=f.listing_id JOIN klik_users u ON u.id=l.owner_id WHERE f.user_id=$1 AND l.status='approved' AND l.deleted_at IS NULL ORDER BY f.created_at DESC",[req.session.userId]);res.json({listings:r.rows})}catch(e){res.status(500).json({error:'Chargement des favoris impossible.'})}});
  app.post('/api/marketplace/listings/:id/favorite',auth,async(req,res)=>{try{const r=await pool.query("SELECT id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);if(!r.rowCount)return res.status(404).json({error:'Annonce introuvable.'});await pool.query("INSERT INTO klik_marketplace_favorites(user_id,listing_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[req.session.userId,req.params.id]);res.status(201).json({saved:true})}catch(e){res.status(500).json({error:'Enregistrement du favori impossible.'})}});
  app.delete('/api/marketplace/listings/:id/favorite',auth,async(req,res)=>{try{await pool.query("DELETE FROM klik_marketplace_favorites WHERE user_id=$1 AND listing_id=$2",[req.session.userId,req.params.id]);res.json({saved:false})}catch(e){res.status(500).json({error:'Suppression du favori impossible.'})}});
  app.patch('/api/marketplace/listings/:id/availability',auth,async(req,res)=>{const a=String(req.body.availability||'');if(!['available','reserved','sold'].includes(a))return res.status(400).json({error:'Disponibilité invalide.'});try{const r=await pool.query("UPDATE klik_marketplace_listings SET availability=$1,updated_at=now() WHERE id=$2 AND owner_id=$3 AND status='approved' AND deleted_at IS NULL RETURNING id,availability",[a,req.params.id,req.session.userId]);if(!r.rowCount)return res.status(404).json({error:'Annonce approuvée introuvable.'});res.json({listing:r.rows[0]})}catch(e){res.status(500).json({error:'Mise à jour impossible.'})}});
  app.post('/api/marketplace/listings/:id/contact',auth,async(req,res)=>{try{const l=await pool.query("SELECT owner_id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);if(!l.rowCount)return res.status(404).json({error:'Annonce introuvable.'});const seller=l.rows[0].owner_id;if(seller===req.session.userId)return res.status(400).json({error:'Vous êtes le vendeur de cette annonce.'});const old=await pool.query("SELECT id,status,requester_id FROM klik_contacts WHERE least(requester_id,recipient_id)=least($1,$2) AND greatest(requester_id,recipient_id)=greatest($1,$2)",[req.session.userId,seller]),rel=old.rows[0];if(rel?.status==='accepted')return res.json({ok:true,message:'Ce vendeur est déjà dans vos contacts. Ouvrez vos discussions KLIK pour lui écrire.'});if(rel?.status==='pending')return res.status(409).json({error:'Une demande de contact existe déjà entre vous.'});if(rel?.status==='blocked')return res.status(403).json({error:'Cette relation ne peut pas être créée.'});if(rel)await pool.query("UPDATE klik_contacts SET requester_id=$1,recipient_id=$2,status='pending',updated_at=now() WHERE id=$3",[req.session.userId,seller,rel.id]);else await pool.query("INSERT INTO klik_contacts(requester_id,recipient_id) VALUES($1,$2)",[req.session.userId,seller]);res.status(201).json({ok:true,message:'Demande de contact envoyée. Vous pourrez discuter dans KLIK après acceptation.'})}catch(e){res.status(500).json({error:'Demande de contact impossible.'})}});
  app.post('/api/marketplace/listings/:id/view',async(req,res)=>{try{await pool.query("UPDATE klik_marketplace_listings SET view_count=view_count+1 WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);res.json({ok:true})}catch(e){res.status(500).json({error:'Comptage de la vue impossible.'})}});
  app.get('/api/marketplace/sellers/:id',async(req,res)=>{try{const s=await pool.query("SELECT id,display_name FROM klik_users WHERE id=$1",[req.params.id]);if(!s.rowCount)return res.status(404).json({error:'Vendeur introuvable.'});const l=await pool.query("SELECT id,title,price,currency,category,item_condition,availability,location_label,country_code,country_name,region_label,image_data,image_gallery,created_at FROM klik_marketplace_listings WHERE owner_id=$1 AND status='approved' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 60",[req.params.id]);res.json({seller:s.rows[0],listings:l.rows})}catch(e){res.status(500).json({error:'Profil vendeur indisponible.'})}});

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
    const countryCode=cleanText(req.body.country_code,2).toUpperCase(),countryName=cleanText(req.body.country_name,100),region=cleanText(req.body.region_label,100);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data),images=validImages(req.body.images_data);
    if (!title || title.length < 3 || !description || !category || !location || !/^[A-Z]{2}$/.test(countryCode) || !countryName ||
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
        "INSERT INTO klik_marketplace_listings(owner_id,shop_id,title,description,price,currency,category,item_condition,location_label,country_code,country_name,region_label,image_data,image_gallery,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,'pending') RETURNING id,title,status,created_at",
        [req.session.userId, shopId, title, description, price, currency, category, condition, location, countryCode, countryName, region||null, image || (images&&images[0]) || null, JSON.stringify(images || (image?[image]:[]))]
      );
      res.status(201).json({ listing: result.rows[0], message: 'Annonce envoyée à l’administration. Elle sera visible après approbation.' });
    } catch (error) {
      console.error('Marketplace listing create:', error.message);
      res.status(500).json({ error: 'Impossible d’enregistrer cette annonce.' });
    }
  });

  app.get('/api/marketplace/mine', auth, async (req, res) => {
    res.set('Cache-Control','private, no-store');
    try {
      const result = await pool.query(
        "SELECT id,title,description,price,currency,category,item_condition,location_label,country_code,country_name,region_label,image_data,image_gallery,shop_id,availability,status,moderation_note,created_at,updated_at FROM klik_marketplace_listings WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100",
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
    const countryCode=cleanText(req.body.country_code,2).toUpperCase(),countryName=cleanText(req.body.country_name,100),region=cleanText(req.body.region_label,100);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data),images=validImages(req.body.images_data);
    if (!title || title.length < 3 || !description || !category || !location || !/^[A-Z]{2}$/.test(countryCode) || !countryName ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined || images === undefined) return res.status(400).json({ error: 'Données de l’annonce invalides.' });
    try {
      const result = await pool.query(
        "UPDATE klik_marketplace_listings SET title=$1,description=$2,price=$3,currency=$4,category=$5,item_condition=$6,location_label=$7,country_code=$8,country_name=$9,region_label=$10,image_data=COALESCE($11,image_data),image_gallery=CASE WHEN $12::jsonb IS NULL THEN image_gallery ELSE $12::jsonb END,status='pending',moderation_note=NULL,approved_at=NULL,updated_at=now() WHERE id=$13 AND owner_id=$14 AND deleted_at IS NULL RETURNING id,status",
        [title, description, price, currency, category, condition, location, countryCode, countryName, region||null, image || (images&&images[0]) || null, images===null?null:JSON.stringify(images), req.params.id, req.session.userId]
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


  // Transactions Marketplace: réservation et suivi sans encaissement en ligne.
  app.post('/api/marketplace/listings/:id/orders', auth, listingLimiter, async (req,res)=>{
    const delivery=String(req.body.delivery_method||'pickup'),payment=String(req.body.payment_method||'cash_pickup');
    const area=cleanText(req.body.delivery_area,160),destinationCountry=cleanText(req.body.destination_country_code,2).toUpperCase(),destinationName=cleanText(req.body.destination_country_name,100),note=cleanText(req.body.note,500),quantity=Number(req.body.quantity||1);
    if(!['pickup','delivery'].includes(delivery)||!['cash_pickup','cash_delivery','mobile_money_agreed','bank_transfer_agreed'].includes(payment)||!Number.isInteger(quantity)||quantity<1||quantity>20||(delivery==='delivery'&&(!area||!/^[A-Z]{2}$/.test(destinationCountry)||!destinationName)))return res.status(400).json({error:'Vérifiez la quantité, le mode de remise, le lieu et le mode de paiement.'});
    try{
      const l=await pool.query("SELECT id,owner_id,title,price,currency,availability,country_code,country_name FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);
      if(!l.rowCount)return res.status(404).json({error:'Annonce introuvable.'});
      const item=l.rows[0];if(item.owner_id===req.session.userId)return res.status(400).json({error:'Vous ne pouvez pas commander votre propre annonce.'});
      if(item.availability!=='available')return res.status(409).json({error:'Cette annonce n’est plus disponible.'});
      const r=await pool.query("INSERT INTO klik_marketplace_orders(listing_id,buyer_id,seller_id,title_snapshot,unit_price,quantity,currency,delivery_method,delivery_area,destination_country_code,destination_country_name,payment_method,buyer_note) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id,status,created_at,total,currency",[item.id,req.session.userId,item.owner_id,item.title,item.price,quantity,item.currency,delivery,area||null,delivery==='delivery'?destinationCountry:item.country_code,delivery==='delivery'?destinationName:item.country_name,payment,note||null]);
      res.status(201).json({order:r.rows[0],message:'Demande envoyée au vendeur. Aucun paiement n’a été prélevé.'});
    }catch(e){console.error('Marketplace order create:',e.message);res.status(500).json({error:'Création de la demande impossible.'})}
  });
  app.get('/api/marketplace/orders',auth,async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    try{const r=await pool.query("SELECT o.*,CASE WHEN o.buyer_id=$1 THEN 'buyer' ELSE 'seller' END AS my_role,u.display_name AS other_name FROM klik_marketplace_orders o JOIN klik_users u ON u.id=CASE WHEN o.buyer_id=$1 THEN o.seller_id ELSE o.buyer_id END WHERE o.buyer_id=$1 OR o.seller_id=$1 ORDER BY o.created_at DESC LIMIT 100",[req.session.userId]);res.json({orders:r.rows})}
    catch(e){res.status(500).json({error:'Chargement des demandes impossible.'})}
  });
  app.patch('/api/marketplace/orders/:id',auth,async(req,res)=>{
    const status=String(req.body.status||''),note=cleanText(req.body.tracking_note,300);
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const r=await client.query('SELECT * FROM klik_marketplace_orders WHERE id=$1 FOR UPDATE',[req.params.id]);
      if(!r.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Demande introuvable.'})}
      const o=r.rows[0],buyer=o.buyer_id===req.session.userId,seller=o.seller_id===req.session.userId;
      if(!buyer&&!seller){await client.query('ROLLBACK');return res.status(403).json({error:'Accès refusé.'})}
      const sellerStates=['accepted','preparing','ready','shipped','delivered','cancelled'];
      if(seller&&!sellerStates.includes(status)){await client.query('ROLLBACK');return res.status(400).json({error:'Statut vendeur invalide.'})}
      if(buyer&&!((status==='completed'&&o.status==='delivered')||(status==='cancelled'&&o.status==='pending'))){await client.query('ROLLBACK');return res.status(400).json({error:'Cette action acheteur n’est pas autorisée à ce stade.'})}
      const allowed={pending:['accepted','cancelled'],accepted:['preparing','ready','cancelled'],preparing:['ready','cancelled'],ready:['shipped','delivered','cancelled'],shipped:['delivered'],delivered:['completed'],completed:[],cancelled:[]};
      if(!(allowed[o.status]||[]).includes(status)){await client.query('ROLLBACK');return res.status(409).json({error:'Transition de suivi non autorisée.'})}
      const u=await client.query('UPDATE klik_marketplace_orders SET status=$1,tracking_note=COALESCE($2,tracking_note),updated_at=now(),completed_at=CASE WHEN $1=\'completed\' THEN now() ELSE completed_at END WHERE id=$3 RETURNING *',[status,note||null,o.id]);
      await client.query('COMMIT');res.json({order:u.rows[0]});
    }catch(e){await client.query('ROLLBACK');console.error('Marketplace order update:',e.message);res.status(500).json({error:'Mise à jour de la demande impossible.'})}
    finally{client.release()}
  });
  app.post('/api/marketplace/orders/:id/review',auth,async(req,res)=>{
    const rating=Number(req.body.rating),comment=cleanText(req.body.comment,800);
    if(!Number.isInteger(rating)||rating<1||rating>5)return res.status(400).json({error:'La note doit être comprise entre 1 et 5.'});
    try{
      const o=await pool.query("SELECT id,buyer_id,seller_id,status FROM klik_marketplace_orders WHERE id=$1",[req.params.id]);
      if(!o.rowCount||o.rows[0].buyer_id!==req.session.userId)return res.status(404).json({error:'Transaction achevée introuvable.'});
      if(o.rows[0].status!=='completed')return res.status(409).json({error:'Un avis est possible uniquement après confirmation de réception.'});
      const r=await pool.query("INSERT INTO klik_marketplace_reviews(order_id,buyer_id,seller_id,rating,comment) VALUES($1,$2,$3,$4,$5) ON CONFLICT(order_id) DO NOTHING RETURNING id",[req.params.id,req.session.userId,o.rows[0].seller_id,rating,comment||null]);
      if(!r.rowCount)return res.status(409).json({error:'Un avis a déjà été publié pour cette transaction.'});
      res.status(201).json({ok:true,message:'Merci. Votre avis vérifié a été publié.'});
    }catch(e){console.error('Marketplace review:',e.message);res.status(500).json({error:'Publication de l’avis impossible.'})}
  });
  app.get('/api/marketplace/sellers/:id/reviews',async(req,res)=>{
    try{const r=await pool.query("SELECT r.rating,r.comment,r.created_at,u.display_name AS buyer_name FROM klik_marketplace_reviews r JOIN klik_users u ON u.id=r.buyer_id WHERE r.seller_id=$1 ORDER BY r.created_at DESC LIMIT 50",[req.params.id]);const avg=await pool.query("SELECT round(avg(rating)::numeric,1) AS average,count(*)::int AS count FROM klik_marketplace_reviews WHERE seller_id=$1",[req.params.id]);res.json({reviews:r.rows,summary:avg.rows[0]})}
    catch(e){res.status(500).json({error:'Avis indisponibles.'})}
  });
  app.patch('/api/admin/marketplace/listings/:id/feature',auth,admin,async(req,res)=>{
    const enabled=req.body.enabled===true,days=Math.max(1,Math.min(30,Number(req.body.days)||7));
    try{const r=await pool.query("UPDATE klik_marketplace_listings SET is_featured=$1,featured_until=CASE WHEN $1 THEN now()+($2::text||' days')::interval ELSE NULL END,updated_at=now() WHERE id=$3 AND status='approved' AND deleted_at IS NULL RETURNING id,is_featured,featured_until",[enabled,days,req.params.id]);if(!r.rowCount)return res.status(404).json({error:'Seules les annonces approuvées peuvent être mises en avant.'});res.json({listing:r.rows[0]})}
    catch(e){res.status(500).json({error:'Mise en avant impossible.'})}
  });

  app.get('/api/admin/marketplace/listings', auth, admin, async (req, res) => {
    res.set('Cache-Control','private, no-store');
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
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS country_code char(2);
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS country_name text;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS region_label text;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS image_gallery jsonb NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS availability text NOT NULL DEFAULT 'available' CHECK(availability IN ('available','reserved','sold'));
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS view_count integer NOT NULL DEFAULT 0 CHECK(view_count >= 0);
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS featured_until timestamptz;
    CREATE TABLE IF NOT EXISTS klik_marketplace_favorites (
      user_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(user_id,listing_id)
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_favorites_user_idx ON klik_marketplace_favorites(user_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS klik_marketplace_public_idx ON klik_marketplace_listings(status,approved_at DESC,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_country_idx ON klik_marketplace_listings(country_code,status,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_owner_idx ON klik_marketplace_listings(owner_id,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_featured_idx ON klik_marketplace_listings(featured_until DESC) WHERE is_featured=true AND deleted_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE RESTRICT,
      buyer_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      title_snapshot text NOT NULL,
      unit_price numeric(14,2) NOT NULL CHECK(unit_price>=0),
      quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 20),
      total numeric(14,2) GENERATED ALWAYS AS (unit_price*quantity) STORED,
      currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      delivery_method text NOT NULL CHECK(delivery_method IN ('pickup','delivery')),
      delivery_area text,
      destination_country_code char(2),
      destination_country_name text,
      payment_method text NOT NULL CHECK(payment_method IN ('cash_pickup','cash_delivery','mobile_money_agreed','bank_transfer_agreed')),
      buyer_note text,
      tracking_note text,
      status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','preparing','ready','shipped','delivered','completed','cancelled')),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      completed_at timestamptz,
      CHECK(buyer_id<>seller_id),
      CHECK(delivery_method<>'delivery' OR length(trim(coalesce(delivery_area,'')))>0)
    );
    ALTER TABLE klik_marketplace_orders ADD COLUMN IF NOT EXISTS destination_country_code char(2);
    ALTER TABLE klik_marketplace_orders ADD COLUMN IF NOT EXISTS destination_country_name text;
    CREATE INDEX IF NOT EXISTS klik_marketplace_orders_buyer_idx ON klik_marketplace_orders(buyer_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS klik_marketplace_orders_seller_idx ON klik_marketplace_orders(seller_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS klik_marketplace_reviews (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id uuid NOT NULL UNIQUE REFERENCES klik_marketplace_orders(id) ON DELETE CASCADE,
      buyer_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      rating integer NOT NULL CHECK(rating BETWEEN 1 AND 5),
      comment text CHECK(comment IS NULL OR length(comment)<=800),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_reviews_seller_idx ON klik_marketplace_reviews(seller_id,created_at DESC);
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
+values.length}
      const orderBy=({newest:'l.created_at DESC',price_asc:currency?'l.price ASC,l.created_at DESC':'l.currency ASC,l.price ASC,l.created_at DESC',price_desc:currency?'l.price DESC,l.created_at DESC':'l.currency ASC,l.price DESC,l.created_at DESC'})[req.query.sort]||'l.approved_at DESC,l.created_at DESC';
      const favoriteExpr=req.session?.userId?'EXISTS(SELECT 1 FROM klik_marketplace_favorites f WHERE f.listing_id=l.id AND f.user_id=$'+(values.length+1)+')':'false';
      if(req.session?.userId)values.push(req.session.userId);
      const result=await pool.query("SELECT l.id,l.owner_id AS seller_id,l.shop_id,l.title,l.description,l.price,l.currency,l.category,l.item_condition,l.availability,l.location_label,l.country_code,l.country_name,l.region_label,l.image_data,l.image_gallery,l.view_count,l.is_featured,l.featured_until,l.created_at,u.display_name AS seller_name,"+favoriteExpr+" AS is_favorite FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id WHERE "+where+" ORDER BY (l.is_featured AND l.featured_until>now()) DESC,"+orderBy+" LIMIT 100",values);
      // This response may include the signed-in user's favorite state; never share it through a public cache.
      res.set('Cache-Control', 'private, no-store');
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace public listings:', error.message);
      res.status(500).json({ error: 'Annonces momentanément indisponibles.' });
    }
  });

  app.get('/api/marketplace/favorites',auth,async(req,res)=>{res.set('Cache-Control','private, no-store');try{const r=await pool.query("SELECT l.id,l.owner_id AS seller_id,l.title,l.description,l.price,l.currency,l.category,l.item_condition,l.availability,l.location_label,l.country_code,l.country_name,l.region_label,l.image_data,l.image_gallery,l.view_count,l.is_featured,l.featured_until,l.created_at,u.display_name AS seller_name FROM klik_marketplace_favorites f JOIN klik_marketplace_listings l ON l.id=f.listing_id JOIN klik_users u ON u.id=l.owner_id WHERE f.user_id=$1 AND l.status='approved' AND l.deleted_at IS NULL ORDER BY f.created_at DESC",[req.session.userId]);res.json({listings:r.rows})}catch(e){res.status(500).json({error:'Chargement des favoris impossible.'})}});
  app.post('/api/marketplace/listings/:id/favorite',auth,async(req,res)=>{try{const r=await pool.query("SELECT id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);if(!r.rowCount)return res.status(404).json({error:'Annonce introuvable.'});await pool.query("INSERT INTO klik_marketplace_favorites(user_id,listing_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[req.session.userId,req.params.id]);res.status(201).json({saved:true})}catch(e){res.status(500).json({error:'Enregistrement du favori impossible.'})}});
  app.delete('/api/marketplace/listings/:id/favorite',auth,async(req,res)=>{try{await pool.query("DELETE FROM klik_marketplace_favorites WHERE user_id=$1 AND listing_id=$2",[req.session.userId,req.params.id]);res.json({saved:false})}catch(e){res.status(500).json({error:'Suppression du favori impossible.'})}});
  app.patch('/api/marketplace/listings/:id/availability',auth,async(req,res)=>{const a=String(req.body.availability||'');if(!['available','reserved','sold'].includes(a))return res.status(400).json({error:'Disponibilité invalide.'});try{const r=await pool.query("UPDATE klik_marketplace_listings SET availability=$1,updated_at=now() WHERE id=$2 AND owner_id=$3 AND status='approved' AND deleted_at IS NULL RETURNING id,availability",[a,req.params.id,req.session.userId]);if(!r.rowCount)return res.status(404).json({error:'Annonce approuvée introuvable.'});res.json({listing:r.rows[0]})}catch(e){res.status(500).json({error:'Mise à jour impossible.'})}});
  app.post('/api/marketplace/listings/:id/contact',auth,async(req,res)=>{try{const l=await pool.query("SELECT owner_id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);if(!l.rowCount)return res.status(404).json({error:'Annonce introuvable.'});const seller=l.rows[0].owner_id;if(seller===req.session.userId)return res.status(400).json({error:'Vous êtes le vendeur de cette annonce.'});const old=await pool.query("SELECT id,status,requester_id FROM klik_contacts WHERE least(requester_id,recipient_id)=least($1,$2) AND greatest(requester_id,recipient_id)=greatest($1,$2)",[req.session.userId,seller]),rel=old.rows[0];if(rel?.status==='accepted')return res.json({ok:true,message:'Ce vendeur est déjà dans vos contacts. Ouvrez vos discussions KLIK pour lui écrire.'});if(rel?.status==='pending')return res.status(409).json({error:'Une demande de contact existe déjà entre vous.'});if(rel?.status==='blocked')return res.status(403).json({error:'Cette relation ne peut pas être créée.'});if(rel)await pool.query("UPDATE klik_contacts SET requester_id=$1,recipient_id=$2,status='pending',updated_at=now() WHERE id=$3",[req.session.userId,seller,rel.id]);else await pool.query("INSERT INTO klik_contacts(requester_id,recipient_id) VALUES($1,$2)",[req.session.userId,seller]);res.status(201).json({ok:true,message:'Demande de contact envoyée. Vous pourrez discuter dans KLIK après acceptation.'})}catch(e){res.status(500).json({error:'Demande de contact impossible.'})}});
  app.post('/api/marketplace/listings/:id/view',async(req,res)=>{try{await pool.query("UPDATE klik_marketplace_listings SET view_count=view_count+1 WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);res.json({ok:true})}catch(e){res.status(500).json({error:'Comptage de la vue impossible.'})}});
  app.get('/api/marketplace/sellers/:id',async(req,res)=>{try{const s=await pool.query("SELECT id,display_name FROM klik_users WHERE id=$1",[req.params.id]);if(!s.rowCount)return res.status(404).json({error:'Vendeur introuvable.'});const l=await pool.query("SELECT id,title,price,currency,category,item_condition,availability,location_label,country_code,country_name,region_label,image_data,image_gallery,created_at FROM klik_marketplace_listings WHERE owner_id=$1 AND status='approved' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 60",[req.params.id]);res.json({seller:s.rows[0],listings:l.rows})}catch(e){res.status(500).json({error:'Profil vendeur indisponible.'})}});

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
    const countryCode=cleanText(req.body.country_code,2).toUpperCase(),countryName=cleanText(req.body.country_name,100),region=cleanText(req.body.region_label,100);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data),images=validImages(req.body.images_data);
    if (!title || title.length < 3 || !description || !category || !location || !/^[A-Z]{2}$/.test(countryCode) || !countryName ||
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
        "INSERT INTO klik_marketplace_listings(owner_id,shop_id,title,description,price,currency,category,item_condition,location_label,country_code,country_name,region_label,image_data,image_gallery,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,'pending') RETURNING id,title,status,created_at",
        [req.session.userId, shopId, title, description, price, currency, category, condition, location, countryCode, countryName, region||null, image || (images&&images[0]) || null, JSON.stringify(images || (image?[image]:[]))]
      );
      res.status(201).json({ listing: result.rows[0], message: 'Annonce envoyée à l’administration. Elle sera visible après approbation.' });
    } catch (error) {
      console.error('Marketplace listing create:', error.message);
      res.status(500).json({ error: 'Impossible d’enregistrer cette annonce.' });
    }
  });

  app.get('/api/marketplace/mine', auth, async (req, res) => {
    res.set('Cache-Control','private, no-store');
    try {
      const result = await pool.query(
        "SELECT id,title,description,price,currency,category,item_condition,location_label,country_code,country_name,region_label,image_data,image_gallery,shop_id,availability,status,moderation_note,created_at,updated_at FROM klik_marketplace_listings WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100",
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
    const countryCode=cleanText(req.body.country_code,2).toUpperCase(),countryName=cleanText(req.body.country_name,100),region=cleanText(req.body.region_label,100);
    const price = Number(req.body.price);
    const currency = String(req.body.currency || '').toUpperCase();
    const image = validImage(req.body.image_data),images=validImages(req.body.images_data);
    if (!title || title.length < 3 || !description || !category || !location || !/^[A-Z]{2}$/.test(countryCode) || !countryName ||
        !Number.isFinite(price) || price < 0 || price > 1e12 ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined || images === undefined) return res.status(400).json({ error: 'Données de l’annonce invalides.' });
    try {
      const result = await pool.query(
        "UPDATE klik_marketplace_listings SET title=$1,description=$2,price=$3,currency=$4,category=$5,item_condition=$6,location_label=$7,country_code=$8,country_name=$9,region_label=$10,image_data=COALESCE($11,image_data),image_gallery=CASE WHEN $12::jsonb IS NULL THEN image_gallery ELSE $12::jsonb END,status='pending',moderation_note=NULL,approved_at=NULL,updated_at=now() WHERE id=$13 AND owner_id=$14 AND deleted_at IS NULL RETURNING id,status",
        [title, description, price, currency, category, condition, location, countryCode, countryName, region||null, image || (images&&images[0]) || null, images===null?null:JSON.stringify(images), req.params.id, req.session.userId]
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


  // Transactions Marketplace: réservation et suivi sans encaissement en ligne.
  app.post('/api/marketplace/listings/:id/orders', auth, listingLimiter, async (req,res)=>{
    const delivery=String(req.body.delivery_method||'pickup'),payment=String(req.body.payment_method||'cash_pickup');
    const area=cleanText(req.body.delivery_area,160),destinationCountry=cleanText(req.body.destination_country_code,2).toUpperCase(),destinationName=cleanText(req.body.destination_country_name,100),note=cleanText(req.body.note,500),quantity=Number(req.body.quantity||1);
    if(!['pickup','delivery'].includes(delivery)||!['cash_pickup','cash_delivery','mobile_money_agreed','bank_transfer_agreed'].includes(payment)||!Number.isInteger(quantity)||quantity<1||quantity>20||(delivery==='delivery'&&(!area||!/^[A-Z]{2}$/.test(destinationCountry)||!destinationName)))return res.status(400).json({error:'Vérifiez la quantité, le mode de remise, le lieu et le mode de paiement.'});
    try{
      const l=await pool.query("SELECT id,owner_id,title,price,currency,availability,country_code,country_name FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);
      if(!l.rowCount)return res.status(404).json({error:'Annonce introuvable.'});
      const item=l.rows[0];if(item.owner_id===req.session.userId)return res.status(400).json({error:'Vous ne pouvez pas commander votre propre annonce.'});
      if(item.availability!=='available')return res.status(409).json({error:'Cette annonce n’est plus disponible.'});
      const r=await pool.query("INSERT INTO klik_marketplace_orders(listing_id,buyer_id,seller_id,title_snapshot,unit_price,quantity,currency,delivery_method,delivery_area,destination_country_code,destination_country_name,payment_method,buyer_note) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id,status,created_at,total,currency",[item.id,req.session.userId,item.owner_id,item.title,item.price,quantity,item.currency,delivery,area||null,delivery==='delivery'?destinationCountry:item.country_code,delivery==='delivery'?destinationName:item.country_name,payment,note||null]);
      res.status(201).json({order:r.rows[0],message:'Demande envoyée au vendeur. Aucun paiement n’a été prélevé.'});
    }catch(e){console.error('Marketplace order create:',e.message);res.status(500).json({error:'Création de la demande impossible.'})}
  });
  app.get('/api/marketplace/orders',auth,async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    try{const r=await pool.query("SELECT o.*,CASE WHEN o.buyer_id=$1 THEN 'buyer' ELSE 'seller' END AS my_role,u.display_name AS other_name FROM klik_marketplace_orders o JOIN klik_users u ON u.id=CASE WHEN o.buyer_id=$1 THEN o.seller_id ELSE o.buyer_id END WHERE o.buyer_id=$1 OR o.seller_id=$1 ORDER BY o.created_at DESC LIMIT 100",[req.session.userId]);res.json({orders:r.rows})}
    catch(e){res.status(500).json({error:'Chargement des demandes impossible.'})}
  });
  app.patch('/api/marketplace/orders/:id',auth,async(req,res)=>{
    const status=String(req.body.status||''),note=cleanText(req.body.tracking_note,300);
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const r=await client.query('SELECT * FROM klik_marketplace_orders WHERE id=$1 FOR UPDATE',[req.params.id]);
      if(!r.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Demande introuvable.'})}
      const o=r.rows[0],buyer=o.buyer_id===req.session.userId,seller=o.seller_id===req.session.userId;
      if(!buyer&&!seller){await client.query('ROLLBACK');return res.status(403).json({error:'Accès refusé.'})}
      const sellerStates=['accepted','preparing','ready','shipped','delivered','cancelled'];
      if(seller&&!sellerStates.includes(status)){await client.query('ROLLBACK');return res.status(400).json({error:'Statut vendeur invalide.'})}
      if(buyer&&!((status==='completed'&&o.status==='delivered')||(status==='cancelled'&&o.status==='pending'))){await client.query('ROLLBACK');return res.status(400).json({error:'Cette action acheteur n’est pas autorisée à ce stade.'})}
      const allowed={pending:['accepted','cancelled'],accepted:['preparing','ready','cancelled'],preparing:['ready','cancelled'],ready:['shipped','delivered','cancelled'],shipped:['delivered'],delivered:['completed'],completed:[],cancelled:[]};
      if(!(allowed[o.status]||[]).includes(status)){await client.query('ROLLBACK');return res.status(409).json({error:'Transition de suivi non autorisée.'})}
      const u=await client.query('UPDATE klik_marketplace_orders SET status=$1,tracking_note=COALESCE($2,tracking_note),updated_at=now(),completed_at=CASE WHEN $1=\'completed\' THEN now() ELSE completed_at END WHERE id=$3 RETURNING *',[status,note||null,o.id]);
      await client.query('COMMIT');res.json({order:u.rows[0]});
    }catch(e){await client.query('ROLLBACK');console.error('Marketplace order update:',e.message);res.status(500).json({error:'Mise à jour de la demande impossible.'})}
    finally{client.release()}
  });
  app.post('/api/marketplace/orders/:id/review',auth,async(req,res)=>{
    const rating=Number(req.body.rating),comment=cleanText(req.body.comment,800);
    if(!Number.isInteger(rating)||rating<1||rating>5)return res.status(400).json({error:'La note doit être comprise entre 1 et 5.'});
    try{
      const o=await pool.query("SELECT id,buyer_id,seller_id,status FROM klik_marketplace_orders WHERE id=$1",[req.params.id]);
      if(!o.rowCount||o.rows[0].buyer_id!==req.session.userId)return res.status(404).json({error:'Transaction achevée introuvable.'});
      if(o.rows[0].status!=='completed')return res.status(409).json({error:'Un avis est possible uniquement après confirmation de réception.'});
      const r=await pool.query("INSERT INTO klik_marketplace_reviews(order_id,buyer_id,seller_id,rating,comment) VALUES($1,$2,$3,$4,$5) ON CONFLICT(order_id) DO NOTHING RETURNING id",[req.params.id,req.session.userId,o.rows[0].seller_id,rating,comment||null]);
      if(!r.rowCount)return res.status(409).json({error:'Un avis a déjà été publié pour cette transaction.'});
      res.status(201).json({ok:true,message:'Merci. Votre avis vérifié a été publié.'});
    }catch(e){console.error('Marketplace review:',e.message);res.status(500).json({error:'Publication de l’avis impossible.'})}
  });
  app.get('/api/marketplace/sellers/:id/reviews',async(req,res)=>{
    try{const r=await pool.query("SELECT r.rating,r.comment,r.created_at,u.display_name AS buyer_name FROM klik_marketplace_reviews r JOIN klik_users u ON u.id=r.buyer_id WHERE r.seller_id=$1 ORDER BY r.created_at DESC LIMIT 50",[req.params.id]);const avg=await pool.query("SELECT round(avg(rating)::numeric,1) AS average,count(*)::int AS count FROM klik_marketplace_reviews WHERE seller_id=$1",[req.params.id]);res.json({reviews:r.rows,summary:avg.rows[0]})}
    catch(e){res.status(500).json({error:'Avis indisponibles.'})}
  });
  app.patch('/api/admin/marketplace/listings/:id/feature',auth,admin,async(req,res)=>{
    const enabled=req.body.enabled===true,days=Math.max(1,Math.min(30,Number(req.body.days)||7));
    try{const r=await pool.query("UPDATE klik_marketplace_listings SET is_featured=$1,featured_until=CASE WHEN $1 THEN now()+($2::text||' days')::interval ELSE NULL END,updated_at=now() WHERE id=$3 AND status='approved' AND deleted_at IS NULL RETURNING id,is_featured,featured_until",[enabled,days,req.params.id]);if(!r.rowCount)return res.status(404).json({error:'Seules les annonces approuvées peuvent être mises en avant.'});res.json({listing:r.rows[0]})}
    catch(e){res.status(500).json({error:'Mise en avant impossible.'})}
  });

  app.get('/api/admin/marketplace/listings', auth, admin, async (req, res) => {
    res.set('Cache-Control','private, no-store');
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
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS country_code char(2);
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS country_name text;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS region_label text;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS image_gallery jsonb NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS availability text NOT NULL DEFAULT 'available' CHECK(availability IN ('available','reserved','sold'));
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS view_count integer NOT NULL DEFAULT 0 CHECK(view_count >= 0);
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS featured_until timestamptz;
    CREATE TABLE IF NOT EXISTS klik_marketplace_favorites (
      user_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(user_id,listing_id)
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_favorites_user_idx ON klik_marketplace_favorites(user_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS klik_marketplace_public_idx ON klik_marketplace_listings(status,approved_at DESC,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_country_idx ON klik_marketplace_listings(country_code,status,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_owner_idx ON klik_marketplace_listings(owner_id,created_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS klik_marketplace_featured_idx ON klik_marketplace_listings(featured_until DESC) WHERE is_featured=true AND deleted_at IS NULL;
    CREATE TABLE IF NOT EXISTS klik_marketplace_orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE RESTRICT,
      buyer_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      title_snapshot text NOT NULL,
      unit_price numeric(14,2) NOT NULL CHECK(unit_price>=0),
      quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 20),
      total numeric(14,2) GENERATED ALWAYS AS (unit_price*quantity) STORED,
      currency text NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      delivery_method text NOT NULL CHECK(delivery_method IN ('pickup','delivery')),
      delivery_area text,
      destination_country_code char(2),
      destination_country_name text,
      payment_method text NOT NULL CHECK(payment_method IN ('cash_pickup','cash_delivery','mobile_money_agreed','bank_transfer_agreed')),
      buyer_note text,
      tracking_note text,
      status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','preparing','ready','shipped','delivered','completed','cancelled')),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      completed_at timestamptz,
      CHECK(buyer_id<>seller_id),
      CHECK(delivery_method<>'delivery' OR length(trim(coalesce(delivery_area,'')))>0)
    );
    ALTER TABLE klik_marketplace_orders ADD COLUMN IF NOT EXISTS destination_country_code char(2);
    ALTER TABLE klik_marketplace_orders ADD COLUMN IF NOT EXISTS destination_country_name text;
    CREATE INDEX IF NOT EXISTS klik_marketplace_orders_buyer_idx ON klik_marketplace_orders(buyer_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS klik_marketplace_orders_seller_idx ON klik_marketplace_orders(seller_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS klik_marketplace_reviews (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id uuid NOT NULL UNIQUE REFERENCES klik_marketplace_orders(id) ON DELETE CASCADE,
      buyer_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      rating integer NOT NULL CHECK(rating BETWEEN 1 AND 5),
      comment text CHECK(comment IS NULL OR length(comment)<=800),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_reviews_seller_idx ON klik_marketplace_reviews(seller_id,created_at DESC);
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
