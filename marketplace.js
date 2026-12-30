const express = require('express');
const { parseStockQuantity, isSafeTrackingUrl, isValidDateOnly, isCinetPayOrderEligible, validCategoryAttributes, canTransitionProcurementOrder, isValidSupplierQuantityConfirmation, isValidProcurementDecisionNote, isValidProcurementReceipt } = require('./marketplace-validation');
const { getCinetPayConfig, getCinetPayClient, CINETPAY_COUNTRY_CURRENCIES, hashNotifyToken, verifyNotifyTokenHash, isCinetPayPaymentUrl, makeMerchantTransactionId, splitBuyerName } = require('./cinetpay');
const { registerProcurementOrganizations, migrateProcurementOrganizations } = require('./marketplace-procurement-org');
const { registerProcurementApprovals, migrateProcurementApprovals } = require('./marketplace-procurement-approvals');
const { registerProcurementSupplierDossier, migrateProcurementSupplierDossier } = require('./marketplace-procurement-suppliers');
const { registerProcurementDisputes, migrateProcurementDisputes } = require('./marketplace-procurement-disputes');
const { registerProcurementPublicProfiles, migrateProcurementPublicProfiles } = require('./marketplace-procurement-public');
const { registerEnterpriseOperations, migrateEnterpriseOperations } = require('./marketplace-enterprise-operations');
const { registerKLIKAnalytics, migrateKLIKAnalytics } = require('./marketplace-analytics');
const { registerMarketplaceModeration, migrateMarketplaceModeration } = require('./marketplace-moderation');

function registerMarketplace(app, { pool, auth, rate, notifyUser }) {
  // Approval and dispute modules previously sent push-only alerts. Persist those
  // events in the in-app notification center as well, without exposing details.
  const notifyMarketplaceEvent = async (userId, title, body, url = '/marketplace', tag = 'klik-marketplace-event') => {
    const safeTitle = String(title || '').replace(/^KLIK · /, '').slice(0, 100);
    const safeBody = String(body || '').slice(0, 240);
    if (userId && safeTitle) {
      const existing = await pool.query(
        "SELECT id FROM klik_user_notifications WHERE user_id=$1 AND title=$2 AND created_at>now()-interval '10 seconds' LIMIT 1",
        [userId, safeTitle]
      );
      if (!existing.rowCount) {
        await pool.query(
          "INSERT INTO klik_user_notifications(user_id,kind,title,body,target_url) VALUES($1,'marketplace_event',$2,$3,$4)",
          [userId, safeTitle, safeBody, url]
        );
      }
    }
    if (notifyUser) await notifyUser(userId, title, body, url, tag);
  };
  const listingLimiter = rate({ windowMs: 60 * 60 * 1000, limit: 12, standardHeaders: true, legacyHeaders: false });
  const reportLimiter = rate({ windowMs: 60 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false });
  const requestLimiter = rate({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });
  const offerLimiter = rate({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });
  registerProcurementOrganizations(app, { pool, auth, notifyUser });
  registerProcurementPublicProfiles(app, { pool, auth });
  registerProcurementApprovals(app, { pool, auth, notifyUser: notifyMarketplaceEvent });

  async function admin(req, res, next) {
    try {
      const configuredEmail = String(process.env.KLIK_ADMIN_EMAIL || '').trim().toLowerCase();
      const configuredUserId = String(process.env.KLIK_ADMIN_USER_ID || '').trim();
      if (!configuredEmail || !configuredUserId) return res.status(503).json({ error: "L'administration Marketplace n'est pas encore configurée." });
      const result = await pool.query('SELECT id,email FROM klik_users WHERE id=$1', [req.session.userId]);
      if (!result.rowCount) return res.status(401).json({ error: 'Session expirée.' });
      if (String(result.rows[0].id) !== configuredUserId || String(result.rows[0].email).toLowerCase() !== configuredEmail) return res.status(403).json({ error: 'Accès réservé à l’administration KLIK.' });
      const twoFactor = await pool.query('SELECT enabled FROM klik_admin_totp WHERE user_id=$1', [configuredUserId]);
      if (twoFactor.rows[0]?.enabled && req.session.adminMfaVerified !== true) return res.status(401).json({ error: 'Validation à deux facteurs requise. Reconnecte-toi avec ton code administrateur.' });
      next();
    } catch (error) {
      console.error('Marketplace admin check:', error.message);
      res.status(500).json({ error: 'Vérification administrative impossible.' });
    }
  }

  registerKLIKAnalytics(app, { pool, auth, admin, rate });
  registerMarketplaceModeration(app, { pool, admin });
  app.get('/admin-analytics', (req, res) => res.sendFile(require('path').join(__dirname, 'public', 'admin-analytics.html')));
  registerProcurementSupplierDossier(app, { pool, auth, admin, rate });
  registerProcurementDisputes(app, { pool, auth, notifyUser: notifyMarketplaceEvent });
  registerEnterpriseOperations(app, { pool, auth });

  function cleanText(value, max) {
    return String(value ?? '').trim().slice(0, max);
  }

  function validImage(value) {
    if (!value) return null;
    const image = String(value);
    if (image.length > 490000 || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(image)) return undefined;
    return image;
  }

  function validImages(v){if(v===undefined||v===null)return null;if(!Array.isArray(v))return undefined;const a=v.map(validImage);if(a.some(x=>x===undefined))return undefined;return a.filter(Boolean)}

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
      if(country){if(!/^[A-Z]{2}$/.test(country))return res.status(400).json({error:'Code pays invalide.'});values.push(country);where+=' AND l.country_code=$'+values.length}
      if(currency&&!/^[A-Z]{3}$/.test(currency))return res.status(400).json({error:'Code devise invalide. Utilisez un code de trois lettres, par exemple XOF, EUR ou USD.'});
      if((minPrice!==null||maxPrice!==null)&&!currency)return res.status(400).json({error:'Choisissez une devise avant de filtrer par prix : les montants de devises différentes ne sont pas directement comparables.'});
      if(currency){values.push(currency);where+=' AND l.currency=$'+values.length}
      if(minPrice!==null){values.push(minPrice);where+=' AND l.price >= $'+values.length}
      if(maxPrice!==null){values.push(maxPrice);where+=' AND l.price <= $'+values.length}
      const orderBy=({newest:'l.created_at DESC',price_asc:currency?'l.price ASC,l.created_at DESC':'l.currency ASC,l.price ASC,l.created_at DESC',price_desc:currency?'l.price DESC,l.created_at DESC':'l.currency ASC,l.price DESC,l.created_at DESC'})[req.query.sort]||'l.approved_at DESC,l.created_at DESC';
      const favoriteExpr=req.session?.userId?'EXISTS(SELECT 1 FROM klik_marketplace_favorites f WHERE f.listing_id=l.id AND f.user_id=$'+(values.length+1)+')':'false';
      if(req.session?.userId)values.push(req.session.userId);
      const result=await pool.query("SELECT l.id,l.owner_id AS seller_id,l.shop_id,l.title,l.description,l.price,l.currency,l.category,l.item_condition,l.availability,l.stock_quantity,l.location_label,l.country_code,l.country_name,l.region_label,l.category_attributes,l.image_data,l.image_gallery,l.view_count,l.is_featured,l.featured_until,l.created_at,u.display_name AS seller_name,"+favoriteExpr+" AS is_favorite FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id WHERE "+where+" ORDER BY "+orderBy+",(l.is_featured AND l.featured_until>now()) DESC LIMIT 100",values);
      // This response may include the signed-in user's favorite state; never share it through a public cache.
      res.set('Cache-Control', 'private, no-store');
      res.json({ listings: result.rows });
    } catch (error) {
      console.error('Marketplace public listings:', error.message);
      res.status(500).json({ error: 'Annonces momentanément indisponibles.' });
    }
  });


  // Buyer demand board: buyers publish what they need; sellers reply with a real, available listing.
  app.get('/api/marketplace/requests', async (req,res)=>{
    try{
      const r=await pool.query("SELECT r.id,r.title,r.description,r.image_data,r.image_gallery,r.category,r.condition_preference,r.quantity,r.budget_max,r.currency,r.country_code,r.country_name,r.region_label,r.location_label,r.buyer_kind,r.organization_name,r.business_sector,r.unit_label,r.needed_by,r.recurrence,r.delivery_mode,r.created_at,r.expires_at,u.display_name AS buyer_name FROM klik_marketplace_requests r JOIN klik_users u ON u.id=r.buyer_id WHERE r.status='open' AND r.expires_at>now() AND r.moderation_status='approved' AND r.approval_status IN ('not_required','approved') AND ($1::uuid IS NULL OR r.buyer_id<>$1) ORDER BY r.created_at DESC LIMIT 100",[req.session?.userId||null]);
      res.set('Cache-Control','private, no-store');res.json({requests:r.rows});
    }catch(e){console.error('Marketplace requests:',e.message);res.status(500).json({error:'Demandes d’achat indisponibles.'})}
  });
  app.post('/api/marketplace/requests',auth,requestLimiter,async(req,res)=>{
    const title=cleanText(req.body.title,120),description=cleanText(req.body.description,1200),image=validImage(req.body.image_data),images=validImages(req.body.images_data),category=cleanText(req.body.category,60),condition=cleanText(req.body.condition_preference,20),quantity=Number(req.body.quantity===undefined?1:req.body.quantity),budget=req.body.budget_max===''||req.body.budget_max===null||req.body.budget_max===undefined?null:Number(req.body.budget_max),currency=cleanText(req.body.currency||'XOF',3).toUpperCase(),countryCode=cleanText(req.body.country_code,2).toUpperCase(),countryName=cleanText(req.body.country_name,100),region=cleanText(req.body.region_label,100),location=cleanText(req.body.location_label,120),buyerKind=cleanText(req.body.buyer_kind||'individual',20),organization=cleanText(req.body.organization_name,120),sector=cleanText(req.body.business_sector,80),unit=cleanText(req.body.unit_label||'unité',24),neededBy=cleanText(req.body.needed_by,10),recurrence=cleanText(req.body.recurrence||'one_time',20),deliveryMode=cleanText(req.body.delivery_mode||'flexible',20);
    if(image===undefined||images===undefined||title.length<3||description.length<5||!category||!Number.isInteger(quantity)||quantity<1||quantity>1000000||(budget!==null&&(!Number.isFinite(budget)||budget<0||budget>999999999999.99))||! /^[A-Z]{3}$/.test(currency)||!/^[A-Z]{2}$/.test(countryCode)||!countryName||location.length<2||!['','new','like_new','good','fair'].includes(condition)||!['individual','business'].includes(buyerKind)||(buyerKind==='business'&&organization.length<2)||unit.length<1||!['one_time','weekly','monthly','quarterly'].includes(recurrence)||!['pickup','delivery','flexible'].includes(deliveryMode)||!isValidDateOnly(neededBy)||(neededBy&&neededBy<new Date().toISOString().slice(0,10)))return res.status(400).json({error:'Vérifiez le produit recherché, la catégorie, la quantité, le pays et la localisation.'});
    const organizationId=String(req.body.organization_id||'').trim();
    if(organizationId&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(organizationId))return res.status(400).json({error:'Espace entreprise invalide.'});
    if(organizationId&&buyerKind!=='business')return res.status(400).json({error:'Une demande liée à une entreprise doit être de type professionnel.'});
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      let organizationName=organization,organizationSector=sector,approvalStatus='not_required',requiredApprovals=0;
      if(organizationId){
        const member=await client.query("SELECT m.role,o.name,o.sector FROM klik_procurement_organization_members m JOIN klik_procurement_organizations o ON o.id=m.organization_id WHERE m.organization_id=$1 AND m.user_id=$2 FOR SHARE OF m",[organizationId,req.session.userId]);
        if(!member.rowCount||!['owner','requester'].includes(member.rows[0].role)){await client.query('ROLLBACK');return res.status(403).json({error:'Seul le propriétaire ou un demandeur habilité peut publier une demande pour cette entreprise.'})}
        organizationName=member.rows[0].name;
        organizationSector=member.rows[0].sector||organizationSector;
        const policy=await client.query('SELECT approval_threshold,required_approvals FROM klik_procurement_spend_policies WHERE organization_id=$1 AND currency=$2',[organizationId,currency]);
        const threshold=policy.rowCount?Number(policy.rows[0].approval_threshold):-1;
        const belowThreshold=budget!==null&&policy.rowCount&&budget<=threshold;
        requiredApprovals=belowThreshold?0:(policy.rowCount?Number(policy.rows[0].required_approvals):1);
        if(requiredApprovals<0||requiredApprovals>5)throw new Error('Invalid organization approval policy');
        approvalStatus=requiredApprovals>0?'pending':'not_required';
      }
      const r=await client.query("INSERT INTO klik_marketplace_requests(buyer_id,title,description,image_data,image_gallery,category,condition_preference,quantity,budget_max,currency,country_code,country_name,region_label,location_label,buyer_kind,organization_name,business_sector,unit_label,needed_by,recurrence,delivery_mode,expires_at,organization_id,approval_status,required_approvals,moderation_status) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,now()+interval '30 days',$22,$23,$24,'pending') RETURNING id,title,status,approval_status,required_approvals,moderation_status,created_at,expires_at",[req.session.userId,title,description,image||(images&&images[0])||null,JSON.stringify(images||(image?[image]:[])),category,condition||null,quantity,budget,currency,countryCode,countryName,region||null,location,buyerKind,organizationName||null,organizationSector||null,unit,neededBy||null,recurrence,deliveryMode,organizationId||null,approvalStatus,requiredApprovals]);
      if(organizationId)await client.query("INSERT INTO klik_procurement_organization_audit(organization_id,actor_id,action,details) VALUES($1,$2,'procurement_request_created',$3::jsonb)",[organizationId,req.session.userId,JSON.stringify({request_id:r.rows[0].id,approval_status:approvalStatus,required_approvals:requiredApprovals,currency,budget_max:budget})]);
      await client.query('COMMIT');
      res.status(201).json({request:r.rows[0],message:'Votre publication est enregistrée et attend la vérification de l’administration KLIK avant d’être visible sur Marketplace.'});
    }catch(e){try{await client.query('ROLLBACK')}catch{}console.error('Marketplace request create:',e.message);res.status(500).json({error:'Publication de votre demande impossible.'})}finally{client.release()}
  });
  app.get('/api/marketplace/requests/mine',auth,async(req,res)=>{
    try{
      const [mine,offers]=await Promise.all([
        pool.query("SELECT r.id,r.title,r.description,r.image_data,r.category,r.condition_preference,r.quantity,r.budget_max,r.currency,r.country_code,r.country_name,r.region_label,r.location_label,r.buyer_kind,r.organization_name,r.business_sector,r.unit_label,r.needed_by,r.recurrence,r.delivery_mode,r.status,r.approval_status,r.moderation_status,r.moderation_note,r.required_approvals,(SELECT m.role FROM klik_procurement_organization_members m WHERE m.organization_id=r.organization_id AND m.user_id=$1) AS organization_role,r.created_at,r.expires_at,COALESCE(jsonb_agg(jsonb_build_object('id',o.id,'seller_id',o.seller_id,'seller_name',su.display_name,'listing_id',o.listing_id,'listing_title',l.title,'supplier_shop_name',s.name,'supplier_location',l.location_label,'supplier_region',l.region_label,'supplier_country',l.country_name,'price',o.price,'currency',o.currency,'delivery_fee',o.delivery_fee,'lead_time_days',o.lead_time_days,'minimum_quantity',o.minimum_quantity,'available_quantity',o.available_quantity,'valid_until',o.valid_until,'message',o.message,'status',o.status,'created_at',o.created_at)) FILTER(WHERE o.id IS NOT NULL),'[]'::jsonb) AS offers FROM klik_marketplace_requests r LEFT JOIN klik_marketplace_request_offers o ON o.request_id=r.id LEFT JOIN klik_users su ON su.id=o.seller_id LEFT JOIN klik_marketplace_listings l ON l.id=o.listing_id LEFT JOIN klik_shops s ON s.id=l.shop_id WHERE (r.organization_id IS NULL AND r.buyer_id=$1) OR EXISTS(SELECT 1 FROM klik_procurement_organization_members m WHERE m.organization_id=r.organization_id AND m.user_id=$1) GROUP BY r.id ORDER BY r.created_at DESC LIMIT 50",[req.session.userId]),
        pool.query("SELECT o.id,o.request_id,o.listing_id,o.price,o.currency,o.delivery_fee,o.lead_time_days,o.minimum_quantity,o.available_quantity,o.valid_until,o.message,o.status,o.created_at,r.title AS request_title,r.category AS request_category,r.location_label,r.country_name,l.title AS listing_title,s.name AS supplier_shop_name,l.location_label AS supplier_location,l.region_label AS supplier_region,l.country_name AS supplier_country FROM klik_marketplace_request_offers o JOIN klik_marketplace_requests r ON r.id=o.request_id JOIN klik_marketplace_listings l ON l.id=o.listing_id LEFT JOIN klik_shops s ON s.id=l.shop_id WHERE o.seller_id=$1 ORDER BY o.created_at DESC LIMIT 50",[req.session.userId])
      ]);
      res.set('Cache-Control','private, no-store');res.json({requests:mine.rows,offers:offers.rows});
    }catch(e){console.error('Marketplace own requests:',e.message);res.status(500).json({error:'Chargement de vos demandes impossible.'})}
  });
  app.post('/api/marketplace/requests/:id/offers',auth,offerLimiter,async(req,res)=>{
    const listingId=String(req.body.listing_id||''),price=Number(req.body.price),deliveryFee=req.body.delivery_fee===''||req.body.delivery_fee===undefined?0:Number(req.body.delivery_fee),leadTime=req.body.lead_time_days===''||req.body.lead_time_days===undefined?null:Number(req.body.lead_time_days),minimumQuantity=Number(req.body.minimum_quantity===undefined?1:req.body.minimum_quantity),availableQuantity=Number(req.body.available_quantity),validUntil=cleanText(req.body.valid_until,10),message=cleanText(req.body.message,700);
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(listingId)||!Number.isFinite(price)||price<0||price>999999999999.99||!Number.isFinite(deliveryFee)||deliveryFee<0||deliveryFee>999999999999.99||!(leadTime===null||(Number.isInteger(leadTime)&&leadTime>=0&&leadTime<=365))||!Number.isInteger(minimumQuantity)||minimumQuantity<1||minimumQuantity>1000000||!Number.isInteger(availableQuantity)||availableQuantity<1||availableQuantity>1000000||!isValidDateOnly(validUntil)||message.length<5)return res.status(400).json({error:'Choisissez un produit publié et disponible, indiquez un prix et ajoutez un message.'});
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const request=await client.query("SELECT id,buyer_id,status,approval_status,expires_at,quantity FROM klik_marketplace_requests WHERE id=$1 FOR UPDATE",[req.params.id]);
      if(!request.rowCount||request.rows[0].status!=='open'||!['not_required','approved'].includes(request.rows[0].approval_status)||new Date(request.rows[0].expires_at)<=new Date()){await client.query('ROLLBACK');return res.status(404).json({error:'Cette demande n’est plus ouverte.'})}
      if(minimumQuantity>Number(request.rows[0].quantity)){await client.query('ROLLBACK');return res.status(400).json({error:'La quantité minimale du fournisseur dépasse la quantité demandée.'})}
      if(availableQuantity<Number(request.rows[0].quantity)){await client.query('ROLLBACK');return res.status(400).json({error:'Indiquez une quantité disponible au moins égale au besoin complet de l’acheteur.'})}
      if(validUntil&&validUntil<new Date().toISOString().slice(0,10)){await client.query('ROLLBACK');return res.status(400).json({error:'La date de validité de l’offre est déjà dépassée.'})}
      if(request.rows[0].buyer_id===req.session.userId){await client.query('ROLLBACK');return res.status(403).json({error:'Vous ne pouvez pas répondre à votre propre demande.'})}
      const listing=await client.query("SELECT id,title,currency,owner_id FROM klik_marketplace_listings WHERE id=$1 AND owner_id=$2 AND status='approved' AND availability='available' AND stock_quantity>0 AND deleted_at IS NULL FOR SHARE",[listingId,req.session.userId]);
      if(!listing.rowCount){await client.query('ROLLBACK');return res.status(400).json({error:'Seuls vos produits approuvés et disponibles peuvent être proposés.'})}
      const offer=await client.query("INSERT INTO klik_marketplace_request_offers(request_id,seller_id,listing_id,price,currency,message,delivery_fee,lead_time_days,minimum_quantity,available_quantity,valid_until,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'pending') ON CONFLICT(request_id,seller_id) DO UPDATE SET listing_id=EXCLUDED.listing_id,price=EXCLUDED.price,currency=EXCLUDED.currency,message=EXCLUDED.message,delivery_fee=EXCLUDED.delivery_fee,lead_time_days=EXCLUDED.lead_time_days,minimum_quantity=EXCLUDED.minimum_quantity,available_quantity=EXCLUDED.available_quantity,valid_until=EXCLUDED.valid_until,status='pending',created_at=now() RETURNING id,status",[req.params.id,req.session.userId,listingId,price,listing.rows[0].currency,message,deliveryFee,leadTime,minimumQuantity,availableQuantity,validUntil||null]);
      await client.query("INSERT INTO klik_user_notifications(user_id,actor_id,kind,title,body,target_url) VALUES($1,$2,'marketplace_request_offer','Nouvelle proposition pour votre recherche',$3,'/marketplace')",[request.rows[0].buyer_id,req.session.userId,'Un vendeur vous a proposé '+listing.rows[0].title+'. Consultez votre espace Demandes d’achat.']);
      await client.query('COMMIT');if(notifyUser)await notifyUser(request.rows[0].buyer_id,'KLIK · Nouvelle proposition reçue','Un vendeur vous a proposé '+listing.rows[0].title+'. Consultez vos demandes d’achat.','/marketplace','klik-marketplace-request-'+req.params.id);res.status(201).json({offer:offer.rows[0],message:'Votre proposition a été envoyée à l’acheteur dans KLIK.'});
    }catch(e){try{await client.query('ROLLBACK')}catch{}console.error('Marketplace offer create:',e.message);res.status(500).json({error:'Envoi de votre proposition impossible.'})}finally{client.release()}
  });
  app.patch('/api/marketplace/requests/:requestId/offers/:offerId',auth,async(req,res)=>{
    const status=String(req.body.status||'');
    if(!['accepted','rejected'].includes(status))return res.status(400).json({error:'Réponse invalide.'});
    const client=await pool.connect();
    let notify=null,order=null;
    try{
      await client.query('BEGIN');
      const result=await client.query("SELECT o.id,o.request_id,o.seller_id,o.listing_id,o.price,o.currency,o.delivery_fee,o.lead_time_days,o.minimum_quantity,o.available_quantity,o.valid_until,o.status AS offer_status,r.buyer_id,r.organization_id,r.approval_status,r.title AS request_title,r.quantity,r.unit_label,r.needed_by,r.delivery_mode,r.recurrence,r.location_label,r.region_label,r.country_code,r.country_name,r.status AS request_status,r.expires_at AS request_expires_at,l.title AS listing_title,l.category AS listing_category,l.item_condition AS listing_condition,l.status AS listing_status,l.availability,l.stock_quantity,l.deleted_at FROM klik_marketplace_request_offers o JOIN klik_marketplace_requests r ON r.id=o.request_id JOIN klik_marketplace_listings l ON l.id=o.listing_id WHERE o.id=$1 AND o.request_id=$2 FOR UPDATE OF o,r,l",[req.params.offerId,req.params.requestId]);
      if(!result.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Proposition introuvable.'})}
      const x=result.rows[0];
      if(x.organization_id){const member=await client.query('SELECT role FROM klik_procurement_organization_members WHERE organization_id=$1 AND user_id=$2 FOR SHARE',[x.organization_id,req.session.userId]);if(!member.rowCount||!['owner','requester'].includes(member.rows[0].role)){await client.query('ROLLBACK');return res.status(404).json({error:'Proposition introuvable.'})}}else if(x.buyer_id!==req.session.userId){await client.query('ROLLBACK');return res.status(404).json({error:'Proposition introuvable.'})}
      if(x.approval_status==='pending'||x.approval_status==='rejected'){await client.query('ROLLBACK');return res.status(409).json({error:'Cette demande professionnelle doit obtenir toutes ses approbations avant toute acceptation fournisseur.'})}
      if(x.request_status!=='open'||new Date(x.request_expires_at)<=new Date()){await client.query('ROLLBACK');return res.status(409).json({error:'Cette demande est clôturée ou a expiré. Publiez une nouvelle demande si le besoin est toujours actuel.'})}
      if(x.offer_status!=='pending'){await client.query('ROLLBACK');return res.status(409).json({error:'Cette proposition a déjà reçu une réponse.'})}
      if(status==='accepted'){
        if(x.valid_until&&new Date(x.valid_until).toISOString().slice(0,10)<new Date().toISOString().slice(0,10)){await client.query('ROLLBACK');return res.status(409).json({error:'Cette offre fournisseur a expiré. Demandez une nouvelle proposition.'})}
        if(Number(x.minimum_quantity)>Number(x.quantity)||Number(x.available_quantity)<Number(x.quantity)){await client.query('ROLLBACK');return res.status(409).json({error:'La quantité minimale du fournisseur dépasse votre besoin.'})}
        if(x.listing_status!=='approved'||x.availability!=='available'||x.deleted_at||Number(x.stock_quantity)<1){await client.query('ROLLBACK');return res.status(409).json({error:'Le produit du fournisseur n’est plus disponible. Demandez une nouvelle proposition.'})}
        await client.query("UPDATE klik_marketplace_request_offers SET status='accepted',updated_at=now() WHERE id=$1",[x.id]);
        await client.query("UPDATE klik_marketplace_requests SET status='fulfilled',updated_at=now() WHERE id=$1",[x.request_id]);
        await client.query("UPDATE klik_marketplace_request_offers SET status='rejected',updated_at=now() WHERE request_id=$1 AND id<>$2 AND status='pending'",[x.request_id,x.id]);
        const isService=x.listing_condition==='service'||/réparation|entretien|service/i.test(x.listing_category||'');
        if(isService){
          notify={userId:x.seller_id,actorId:req.session.userId,title:'Votre devis de prestation a été accepté',body:'Votre devis pour « '+x.request_title+' » a été accepté. Le client peut maintenant demander un rendez-vous dans KLIK.'};
        }else{
          const created=await client.query("INSERT INTO klik_marketplace_procurement_orders(request_id,offer_id,listing_id,buyer_id,seller_id,title_snapshot,quantity,unit_label,total_amount,delivery_fee,currency,lead_time_days,delivery_mode,recurrence,delivery_location,region_label,destination_country_code,destination_country_name,needed_by,status,organization_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,'awaiting_supplier_confirmation',$20) RETURNING id,request_id,offer_id,title_snapshot,quantity,unit_label,total_amount,delivery_fee,currency,lead_time_days,delivery_mode,delivery_location,region_label,destination_country_code,destination_country_name,needed_by,status,created_at",[x.request_id,x.id,x.listing_id,x.buyer_id,x.seller_id,x.listing_title,x.quantity,x.unit_label,x.price,x.delivery_fee,x.currency,x.lead_time_days,x.delivery_mode,x.recurrence,x.location_label,x.region_label,x.country_code,x.country_name,x.needed_by,x.organization_id||null]);
          order=created.rows[0];
          await client.query("INSERT INTO klik_marketplace_procurement_order_events(procurement_order_id,actor_id,previous_status,new_status,note) VALUES($1,$2,NULL,'awaiting_supplier_confirmation','Offre fournisseur acceptée par l’acheteur.')",[order.id,req.session.userId]);
          notify={userId:x.seller_id,actorId:req.session.userId,title:'Nouvelle commande d’approvisionnement PME',body:'Votre offre a été acceptée pour « '+x.request_title+' ». Confirmez la disponibilité et le délai dans KLIK.'};
        }
      }else{
        await client.query("UPDATE klik_marketplace_request_offers SET status='rejected',updated_at=now() WHERE id=$1",[x.id]);
        notify={userId:x.seller_id,actorId:req.session.userId,title:'Votre proposition n’a pas été retenue',body:'Votre proposition pour « '+x.request_title+' » a été refusée par l’acheteur.'};
      }
      await client.query("INSERT INTO klik_user_notifications(user_id,actor_id,kind,title,body,target_url) VALUES($1,$2,'marketplace_procurement',$3,$4,'/marketplace')",[notify.userId,notify.actorId,notify.title,notify.body]);
      await client.query('COMMIT');
      if(notifyUser)await notifyUser(notify.userId,'KLIK · '+notify.title,notify.body,'/marketplace','klik-procurement-'+(order?.id||x.id));
      res.json({ok:true,order,message:status==='accepted'?(order?'Offre acceptée. Une commande d’approvisionnement a été créée ; le fournisseur doit maintenant confirmer la disponibilité et le délai. Aucun paiement n’a été effectué.':'Devis accepté. Vous pouvez maintenant demander un rendez-vous avec le prestataire dans KLIK.'):'Proposition refusée.'});
    }catch(e){try{await client.query('ROLLBACK')}catch{}console.error('Marketplace offer decision:',e.message);res.status(500).json({error:'Mise à jour de la proposition impossible.'})}finally{client.release()}
  });

  // Supplier invoices: a three-way control between purchase order, accepted receipts and invoice.
  app.post('/api/marketplace/procurement-orders/:id/invoices',auth,async(req,res)=>{
    const invoiceNumber=cleanText(req.body.invoice_number,80);
    const normalizedNumber=invoiceNumber.normalize('NFKC').replace(/\s+/g,'').toUpperCase();
    const invoiceDate=cleanText(req.body.invoice_date,10),dueDate=cleanText(req.body.due_date,10);
    const invoiceQuantity=Number(req.body.invoice_quantity),subtotal=Number(req.body.subtotal),taxAmount=Number(req.body.tax_amount||0),additionalFees=Number(req.body.additional_fees||0);
    const currency=cleanText(req.body.currency,3).toUpperCase(),supplierNote=cleanText(req.body.supplier_note,500);
    const validMoney=v=>Number.isFinite(v)&&v>=0&&v<=999999999999.99&&Math.abs(v*100-Math.round(v*100))<1e-7;
    if(invoiceNumber.length<1||normalizedNumber.length<1||!isValidDateOnly(invoiceDate)||!invoiceDate||!isValidDateOnly(dueDate)||!Number.isSafeInteger(invoiceQuantity)||invoiceQuantity<1||invoiceQuantity>1000000||![subtotal,taxAmount,additionalFees].every(validMoney)||! /^[A-Z]{3}$/.test(currency)||supplierNote.length>500)return res.status(400).json({error:'Vérifiez le numéro, les dates, la quantité, les montants et la devise de la facture.'});
    if(dueDate&&dueDate<invoiceDate)return res.status(400).json({error:'La date d’échéance ne peut pas précéder la date de facture.'});
    const totalAmount=Math.round((subtotal+taxAmount+additionalFees)*100)/100;
    if(!validMoney(totalAmount))return res.status(400).json({error:'Le total de la facture dépasse la limite autorisée.'});
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const found=await client.query('SELECT * FROM klik_marketplace_procurement_orders WHERE id=$1 FOR UPDATE',[req.params.id]);
      if(!found.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Commande d’approvisionnement introuvable.'})}
      const order=found.rows[0];
      if(order.seller_id!==req.session.userId){await client.query('ROLLBACK');return res.status(404).json({error:'Commande d’approvisionnement introuvable.'})}
      if(['awaiting_supplier_confirmation','cancelled','rejected'].includes(order.status)){await client.query('ROLLBACK');return res.status(409).json({error:'Une facture ne peut être déposée qu’après confirmation du fournisseur et jamais sur une commande annulée ou refusée.'})}
      const invoiced=await client.query("SELECT COALESCE(sum(invoice_quantity),0)::int AS quantity FROM klik_marketplace_procurement_invoices WHERE procurement_order_id=$1 AND status<>'void'",[order.id]);
      const alreadyInvoiced=Number(invoiced.rows[0].quantity||0);
      if(alreadyInvoiced+invoiceQuantity>Number(order.quantity)){await client.query('ROLLBACK');return res.status(409).json({error:'La quantité facturée cumulée dépasserait la quantité du bon de commande.'})}
      const accepted=await client.query('SELECT COALESCE(sum(accepted_quantity),0)::int AS quantity FROM klik_marketplace_procurement_receipts WHERE procurement_order_id=$1',[order.id]);
      const acceptedQuantity=Number(accepted.rows[0].quantity||0);
      const expectedSubtotal=Math.round((Number(order.total_amount)*invoiceQuantity/Number(order.quantity))*100)/100;
      const amountMatches=currency===String(order.currency).trim()&&Math.abs(subtotal-expectedSubtotal)<=0.01;
      const quantityReceived=alreadyInvoiced+invoiceQuantity<=acceptedQuantity;
      const status=!amountMatches?'disputed':quantityReceived?'matched':'under_review';
      const reconciliation={ordered_quantity:Number(order.quantity),accepted_quantity:acceptedQuantity,invoiced_quantity:invoiceQuantity,expected_subtotal:expectedSubtotal,invoice_subtotal:subtotal,currency_matches:currency===String(order.currency).trim(),amount_matches:amountMatches,quantity_received:quantityReceived,delivery_fee_on_order:Number(order.delivery_fee),note:!amountMatches?'Écart de devise ou de montant à vérifier.':!quantityReceived?'Facture en attente de réception et d’acceptation des quantités facturées.':'Quantité acceptée et montant rapprochés.'};
      const inserted=await client.query("INSERT INTO klik_marketplace_procurement_invoices(procurement_order_id,buyer_id,seller_id,invoice_number,invoice_number_normalized,invoice_date,due_date,invoice_quantity,subtotal,tax_amount,additional_fees,total_amount,currency,supplier_note,status,reconciliation) VALUES($1,$2,$3,$4,$5,$6::date,$7::date,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb) RETURNING id,procurement_order_id,invoice_number,invoice_date,due_date,invoice_quantity,subtotal,tax_amount,additional_fees,total_amount,currency,status,reconciliation,created_at",[order.id,order.buyer_id,order.seller_id,invoiceNumber,normalizedNumber,invoiceDate,dueDate||null,invoiceQuantity,subtotal,taxAmount,additionalFees,totalAmount,currency,supplierNote,status,JSON.stringify(reconciliation)]);
      const invoice=inserted.rows[0];
      await client.query("INSERT INTO klik_marketplace_procurement_invoice_events(invoice_id,actor_id,previous_status,new_status,note) VALUES($1,$2,NULL,$3,$4)",[invoice.id,req.session.userId,status,reconciliation.note]);
      await client.query("INSERT INTO klik_user_notifications(user_id,actor_id,kind,title,body,target_url) VALUES($1,$2,'marketplace_procurement_invoice','Facture fournisseur reçue',$3,'/marketplace')",[order.buyer_id,req.session.userId,'Une facture fournisseur a été déposée pour la commande '+(order.purchase_order_number||order.id)+'. Vérifiez le rapprochement avant toute approbation.']);
      await client.query('COMMIT');
      if(notifyUser)await notifyUser(order.buyer_id,'KLIK · Facture fournisseur reçue','Une facture a été déposée. Vérifiez la commande, les réceptions et les montants avant toute approbation.','/marketplace','klik-procurement-invoice-'+invoice.id);
      res.status(201).json({invoice,message:status==='matched'?'Facture déposée et rapprochée automatiquement. L’acheteur doit encore la vérifier et l’approuver.':status==='disputed'?'Facture déposée avec un écart de montant ou de devise : elle est signalée pour vérification.':'Facture déposée. Elle reste en attente de réception des quantités facturées.'});
    }catch(e){
      try{await client.query('ROLLBACK')}catch{}
      if(e.code==='23505')return res.status(409).json({error:'Ce numéro de facture existe déjà pour ce fournisseur. Vérifiez les doublons.'});
      console.error('Marketplace procurement invoice create:',e.message);
      res.status(500).json({error:'Dépôt de la facture impossible.'});
    }finally{client.release()}
  });

  app.get('/api/marketplace/procurement-invoices/mine',auth,async(req,res)=>{
    try{
      const r=await pool.query("SELECT i.id,i.procurement_order_id,i.invoice_number,i.invoice_date,i.due_date,i.invoice_quantity,i.subtotal,i.tax_amount,i.additional_fees,i.total_amount,i.currency,i.supplier_note,i.status,i.reconciliation,i.reviewed_at,i.created_at,p.purchase_order_number,p.title_snapshot,p.quantity AS ordered_quantity,p.unit_label,CASE WHEN i.seller_id=$1 THEN 'seller' ELSE 'buyer' END AS my_role,(SELECT m.role FROM klik_marketplace_procurement_orders p JOIN klik_procurement_organization_members m ON m.organization_id=p.organization_id WHERE p.id=i.procurement_order_id AND m.user_id=$1) AS organization_role,(SELECT count(*)::int FROM klik_procurement_invoice_approvals ia WHERE ia.invoice_id=i.id) AS approvals_count,CASE WHEN p.organization_id IS NOT NULL AND EXISTS(SELECT 1 FROM klik_procurement_spend_policies sp WHERE sp.organization_id=p.organization_id AND sp.currency=i.currency AND i.total_amount>sp.approval_threshold) THEN COALESCE((SELECT sp.required_approvals FROM klik_procurement_spend_policies sp WHERE sp.organization_id=p.organization_id AND sp.currency=i.currency),1) ELSE 1 END AS required_approvals,bu.display_name AS buyer_name,su.display_name AS supplier_name,COALESCE((SELECT jsonb_agg(jsonb_build_object('previous_status',ev.previous_status,'new_status',ev.new_status,'note',ev.note,'created_at',ev.created_at,'actor_name',u.display_name) ORDER BY ev.created_at ASC) FROM klik_marketplace_procurement_invoice_events ev LEFT JOIN klik_users u ON u.id=ev.actor_id WHERE ev.invoice_id=i.id),'[]'::jsonb) AS events FROM klik_marketplace_procurement_invoices i JOIN klik_marketplace_procurement_orders p ON p.id=i.procurement_order_id JOIN klik_users bu ON bu.id=i.buyer_id JOIN klik_users su ON su.id=i.seller_id WHERE (i.seller_id=$1 OR EXISTS(SELECT 1 FROM klik_marketplace_procurement_orders p0 WHERE p0.id=i.procurement_order_id AND p0.organization_id IS NULL AND i.buyer_id=$1) OR EXISTS(SELECT 1 FROM klik_marketplace_procurement_orders p JOIN klik_procurement_organization_members m ON m.organization_id=p.organization_id WHERE p.id=i.procurement_order_id AND m.user_id=$1)) ORDER BY i.created_at DESC LIMIT 100",[req.session.userId]);
      res.set('Cache-Control','private, no-store');res.json({invoices:r.rows});
    }catch(e){console.error('Marketplace procurement invoices:',e.message);res.status(500).json({error:'Chargement des factures fournisseurs impossible.'})}
  });

  app.patch('/api/marketplace/procurement-invoices/:id/review',auth,async(req,res)=>{
    const decision=String(req.body.status||''),note=cleanText(req.body.note,500);
    if(!['approved','disputed','void'].includes(decision))return res.status(400).json({error:'Décision de facture invalide.'});
    if(['disputed','void'].includes(decision)&&!isValidProcurementDecisionNote(note))return res.status(400).json({error:decision==='void'?'Ajoutez un motif précis pour annuler cette facture.':'Ajoutez un motif précis pour signaler un écart.'});
    const client=await pool.connect();let supplierId=null;
    try{
      await client.query('BEGIN');
      const found=await client.query('SELECT * FROM klik_marketplace_procurement_invoices WHERE id=$1 FOR UPDATE',[req.params.id]);
      if(!found.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Facture introuvable.'})}
      const invoice=found.rows[0];
      const orderOrg=await client.query('SELECT organization_id FROM klik_marketplace_procurement_orders WHERE id=$1',[invoice.procurement_order_id]);const organizationId=orderOrg.rows[0]?.organization_id||null;if(organizationId){const member=await client.query('SELECT role FROM klik_procurement_organization_members WHERE organization_id=$1 AND user_id=$2 FOR SHARE',[organizationId,req.session.userId]);if(!member.rowCount||!['owner','approver'].includes(member.rows[0].role)||invoice.buyer_id===req.session.userId){await client.query('ROLLBACK');return res.status(404).json({error:'Facture introuvable ou validation non autorisée.'})}}else if(invoice.buyer_id!==req.session.userId){await client.query('ROLLBACK');return res.status(404).json({error:'Facture introuvable.'})}
      if(!['under_review','matched','disputed'].includes(invoice.status)){await client.query('ROLLBACK');return res.status(409).json({error:'Cette facture a déjà été clôturée.'})}
      if(decision==='approved'&&invoice.status!=='matched'){await client.query('ROLLBACK');return res.status(409).json({error:'Seule une facture rapprochée sans écart peut être approuvée.'})}
      if(decision==='void'&&invoice.status==='approved'){await client.query('ROLLBACK');return res.status(409).json({error:'Une facture approuvée ne peut pas être annulée ici.'})}
      if(decision==='approved'&&organizationId){
        const policy=await client.query('SELECT approval_threshold,required_approvals FROM klik_procurement_spend_policies WHERE organization_id=$1 AND currency=$2',[organizationId,invoice.currency]);
        const required=policy.rowCount&&Number(invoice.total_amount)>Number(policy.rows[0].approval_threshold)?Number(policy.rows[0].required_approvals):1;
        await client.query('INSERT INTO klik_procurement_invoice_approvals(invoice_id,organization_id,approver_id) VALUES($1,$2,$3)',[invoice.id,organizationId,req.session.userId]);
        const votes=await client.query('SELECT count(*)::int AS approved FROM klik_procurement_invoice_approvals WHERE invoice_id=$1',[invoice.id]);
        const approvedCount=Number(votes.rows[0].approved);
        if(approvedCount<required){
          await client.query("INSERT INTO klik_marketplace_procurement_invoice_events(invoice_id,actor_id,previous_status,new_status,note) VALUES($1,$2,'matched','matched',$3)",[invoice.id,req.session.userId,'Approbation interne enregistrée ('+approvedCount+'/'+required+').']);
          await client.query('COMMIT');
          return res.json({invoice:{id:invoice.id,status:'matched',invoice_number:invoice.invoice_number,total_amount:invoice.total_amount,currency:invoice.currency},approval_status:'pending',approvals_count:approvedCount,required_approvals:required,message:'Votre approbation est enregistrée. La facture ne sera approuvée qu’après toutes les validations requises.'});
        }
      }
      const updated=await client.query('UPDATE klik_marketplace_procurement_invoices SET status=$1,reviewed_by=$2,reviewed_at=now(),updated_at=now() WHERE id=$3 RETURNING id,status,invoice_number,total_amount,currency',[decision,req.session.userId,invoice.id]);
      await client.query('INSERT INTO klik_marketplace_procurement_invoice_events(invoice_id,actor_id,previous_status,new_status,note) VALUES($1,$2,$3,$4,$5)',[invoice.id,req.session.userId,invoice.status,decision,note]);
      supplierId=invoice.seller_id;
      await client.query("INSERT INTO klik_user_notifications(user_id,actor_id,kind,title,body,target_url) VALUES($1,$2,'marketplace_procurement_invoice_review','Mise à jour de votre facture',$3,'/marketplace')",[supplierId,req.session.userId,decision==='approved'?'Votre facture a été vérifiée et approuvée dans KLIK.':decision==='disputed'?'Votre facture fait l’objet d’une demande de vérification : '+note:decision==='void'?'Votre facture a été annulée par l’acheteur. Motif : '+note:'La facture a été marquée comme annulée.']);
      await client.query('COMMIT');
      if(notifyUser)await notifyUser(supplierId,'KLIK · Facture mise à jour',decision==='approved'?'Votre facture a été approuvée.':decision==='disputed'?'Votre facture nécessite une correction : '+note:decision==='void'?'Votre facture a été annulée par l’acheteur. Motif : '+note:'La facture a été annulée.','/marketplace','klik-procurement-invoice-review-'+invoice.id);
      res.json({invoice:updated.rows[0],message:decision==='approved'?'Facture approuvée. Aucun paiement n’a été effectué.':decision==='disputed'?'Écart signalé au fournisseur.':'Facture annulée.'});
    }catch(e){try{await client.query('ROLLBACK')}catch{}if(e.code==='23505')return res.status(409).json({error:'Vous avez déjà approuvé cette facture.'});console.error('Marketplace procurement invoice review:',e.message);res.status(500).json({error:'Vérification de la facture impossible.'})}finally{client.release()}
  });

  app.get('/api/marketplace/procurement-orders/:id/document',auth,async(req,res)=>{
    try{
      const r=await pool.query("SELECT p.id,p.purchase_order_number,p.purchase_order_issued_at,p.title_snapshot,p.quantity,p.unit_label,p.total_amount,p.delivery_fee,p.currency,p.lead_time_days,p.delivery_mode,p.delivery_location,p.region_label,p.destination_country_name,p.needed_by,p.status,p.supplier_confirmed_quantity,bu.display_name AS buyer_name,su.display_name AS supplier_name,req.buyer_kind,req.organization_name,req.business_sector FROM klik_marketplace_procurement_orders p JOIN klik_users bu ON bu.id=p.buyer_id JOIN klik_users su ON su.id=p.seller_id JOIN klik_marketplace_requests req ON req.id=p.request_id WHERE p.id=$1 AND ((p.organization_id IS NULL AND p.buyer_id=$2) OR p.seller_id=$2 OR EXISTS(SELECT 1 FROM klik_procurement_organization_members m WHERE m.organization_id=p.organization_id AND m.user_id=$2))",[req.params.id,req.session.userId]);
      if(!r.rowCount)return res.status(404).json({error:'Bon de commande introuvable.'});
      res.set('Cache-Control','private, no-store');
      res.json({document:r.rows[0],terms:'Conditions de paiement et modalités finales à convenir directement entre les parties. Ce bon ne constitue pas une preuve de paiement.'});
    }catch(e){console.error('Marketplace purchase order document:',e.message);res.status(500).json({error:'Génération du bon de commande impossible.'})}
  });

  app.get('/api/marketplace/procurement-orders/mine',auth,async(req,res)=>{
    try{
      const r=await pool.query("SELECT p.id,p.purchase_order_number,p.purchase_order_issued_at,p.request_id,p.offer_id,p.title_snapshot,p.quantity,p.unit_label,p.total_amount,p.delivery_fee,p.currency,p.lead_time_days,p.delivery_mode,p.recurrence,p.delivery_location,p.region_label,p.destination_country_code,p.destination_country_name,p.needed_by,p.status,p.receipt_quality_status,p.supplier_note,p.supplier_confirmed_quantity,p.created_at,p.updated_at,COALESCE((SELECT jsonb_agg(jsonb_build_object('id',rc.id,'received_quantity',rc.received_quantity,'accepted_quantity',rc.accepted_quantity,'damaged_quantity',rc.damaged_quantity,'rejected_quantity',rc.rejected_quantity,'note',rc.note,'received_at',rc.received_at) ORDER BY rc.received_at ASC) FROM klik_marketplace_procurement_receipts rc WHERE rc.procurement_order_id=p.id),'[]'::jsonb) AS receipts,COALESCE((SELECT jsonb_agg(jsonb_build_object('previous_status',ev.previous_status,'new_status',ev.new_status,'note',ev.note,'created_at',ev.created_at,'actor_name',au.display_name) ORDER BY ev.created_at ASC) FROM klik_marketplace_procurement_order_events ev LEFT JOIN klik_users au ON au.id=ev.actor_id WHERE ev.procurement_order_id=p.id),'[]'::jsonb) AS events,CASE WHEN p.seller_id=$1 THEN 'seller' ELSE 'buyer' END AS my_role,(SELECT m.role FROM klik_procurement_organization_members m WHERE m.organization_id=p.organization_id AND m.user_id=$1) AS organization_role,bu.display_name AS buyer_name,su.display_name AS seller_name FROM klik_marketplace_procurement_orders p JOIN klik_users bu ON bu.id=p.buyer_id JOIN klik_users su ON su.id=p.seller_id WHERE (p.organization_id IS NULL AND p.buyer_id=$1) OR p.seller_id=$1 OR EXISTS(SELECT 1 FROM klik_procurement_organization_members m WHERE m.organization_id=p.organization_id AND m.user_id=$1) ORDER BY p.created_at DESC LIMIT 100",[req.session.userId]);
      res.set('Cache-Control','private, no-store');res.json({orders:r.rows});
    }catch(e){console.error('Marketplace procurement orders:',e.message);res.status(500).json({error:'Chargement des commandes d’approvisionnement impossible.'})}
  });

  app.get('/api/marketplace/procurement-dashboard',auth,async(req,res)=>{
    try{
      const userId=req.session.userId;
      const [orders,invoices,commitments,suppliers,quality]=await Promise.all([
        pool.query("SELECT COUNT(*)::int AS total,COUNT(*) FILTER(WHERE status NOT IN ('completed','cancelled','rejected'))::int AS active,COUNT(*) FILTER(WHERE status='awaiting_supplier_confirmation')::int AS awaiting_supplier,COUNT(*) FILTER(WHERE needed_by<CURRENT_DATE AND status NOT IN ('completed','cancelled','rejected'))::int AS overdue FROM klik_marketplace_procurement_orders WHERE (organization_id IS NULL AND buyer_id=$1) OR seller_id=$1 OR EXISTS(SELECT 1 FROM klik_procurement_organization_members m WHERE m.organization_id=klik_marketplace_procurement_orders.organization_id AND m.user_id=$1)",[userId]),
        pool.query("SELECT status,COUNT(*)::int AS count FROM klik_marketplace_procurement_invoices i WHERE buyer_id=$1 OR seller_id=$1 OR EXISTS(SELECT 1 FROM klik_marketplace_procurement_orders p JOIN klik_procurement_organization_members m ON m.organization_id=p.organization_id WHERE p.id=i.procurement_order_id AND m.user_id=$1) GROUP BY status ORDER BY status",[userId]),
        pool.query("SELECT currency,COALESCE(sum(total_amount+delivery_fee),0)::numeric(14,2) AS amount FROM klik_marketplace_procurement_orders p WHERE ((p.organization_id IS NULL AND buyer_id=$1) OR seller_id=$1 OR EXISTS(SELECT 1 FROM klik_procurement_organization_members m WHERE m.organization_id=p.organization_id AND m.user_id=$1)) AND status NOT IN ('cancelled','rejected') GROUP BY currency ORDER BY currency",[userId]),
        pool.query("SELECT CASE WHEN p.seller_id=$1 THEN p.buyer_id ELSE p.seller_id END AS counterparty_id,CASE WHEN p.seller_id=$1 THEN bu.display_name ELSE su.display_name END AS counterparty_name,COUNT(*)::int AS orders_count,COUNT(*) FILTER(WHERE p.status='completed')::int AS completed_orders,COUNT(*) FILTER(WHERE p.receipt_quality_status='quality_discrepancy')::int AS quality_issue_orders,(SELECT COUNT(*)::int FROM klik_marketplace_procurement_invoices i JOIN klik_marketplace_procurement_orders io ON io.id=i.procurement_order_id WHERE i.status='approved' AND io.seller_id=CASE WHEN p.seller_id=$1 THEN p.buyer_id ELSE p.seller_id END AND ((io.organization_id IS NULL AND io.buyer_id=$1) OR EXISTS(SELECT 1 FROM klik_procurement_organization_members mm WHERE mm.organization_id=io.organization_id AND mm.user_id=$1))) AS approved_invoices,MAX(p.created_at) AS last_order_at FROM klik_marketplace_procurement_orders p JOIN klik_users bu ON bu.id=p.buyer_id JOIN klik_users su ON su.id=p.seller_id WHERE (p.organization_id IS NULL AND p.buyer_id=$1) OR p.seller_id=$1 OR EXISTS(SELECT 1 FROM klik_procurement_organization_members m WHERE m.organization_id=p.organization_id AND m.user_id=$1) GROUP BY counterparty_id,counterparty_name ORDER BY orders_count DESC,last_order_at DESC LIMIT 20",[userId]),
        pool.query("SELECT COUNT(DISTINCT p.id)::int AS orders_with_quality_issues FROM klik_marketplace_procurement_orders p WHERE (p.buyer_id=$1 OR p.seller_id=$1 OR EXISTS(SELECT 1 FROM klik_procurement_organization_members m WHERE m.organization_id=p.organization_id AND m.user_id=$1)) AND p.receipt_quality_status='quality_discrepancy'",[userId])
      ]);
      res.set('Cache-Control','private, no-store');
      res.json({summary:orders.rows[0],invoice_statuses:invoices.rows,commitments_by_currency:commitments.rows,counterparties:suppliers.rows,quality:quality.rows[0],as_of:new Date().toISOString()});
    }catch(e){console.error('Marketplace procurement dashboard:',e.message);res.status(500).json({error:'Chargement du tableau de bord des achats impossible.'})}
  });

  app.post('/api/marketplace/procurement-orders/:id/receipts',auth,async(req,res)=>{
    const received=Number(req.body.received_quantity),accepted=Number(req.body.accepted_quantity),damaged=Number(req.body.damaged_quantity||0),rejected=Number(req.body.rejected_quantity||0),note=cleanText(req.body.note,500);
    const client=await pool.connect();let supplierId=null,orderTitle='',finalReceipt=false;
    try{
      await client.query('BEGIN');
      const found=await client.query('SELECT * FROM klik_marketplace_procurement_orders WHERE id=$1 FOR UPDATE',[req.params.id]);
      if(!found.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Commande d’approvisionnement introuvable.'})}
      const order=found.rows[0];
      if(order.organization_id){const member=await client.query('SELECT role FROM klik_procurement_organization_members WHERE organization_id=$1 AND user_id=$2 FOR SHARE',[order.organization_id,req.session.userId]);if(!member.rowCount||!['owner','requester'].includes(member.rows[0].role)){await client.query('ROLLBACK');return res.status(404).json({error:'Commande d’approvisionnement introuvable.'})}}else if(order.buyer_id!==req.session.userId){await client.query('ROLLBACK');return res.status(404).json({error:'Commande d’approvisionnement introuvable.'})}
      if(!(order.status==='delivered'||(order.status==='ready'&&order.delivery_mode!=='delivery'))){await client.query('ROLLBACK');return res.status(409).json({error:'La réception ne peut être enregistrée qu’après la livraison ou la mise à disposition pour retrait.'})}
      const prior=await client.query('SELECT COALESCE(sum(received_quantity),0)::int AS received FROM klik_marketplace_procurement_receipts WHERE procurement_order_id=$1',[order.id]);
      const previouslyReceived=Number(prior.rows[0].received||0);
      if(!isValidProcurementReceipt(Number(order.quantity),previouslyReceived,received,accepted,damaged,rejected,note)){await client.query('ROLLBACK');return res.status(400).json({error:'Quantités incohérentes. Les quantités acceptées, endommagées et refusées doivent correspondre au reçu. Un motif est obligatoire pour une réception partielle ou un écart.'})}
      const receipt=await client.query("INSERT INTO klik_marketplace_procurement_receipts(procurement_order_id,received_quantity,accepted_quantity,damaged_quantity,rejected_quantity,note,received_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,received_quantity,accepted_quantity,damaged_quantity,rejected_quantity,note,received_at",[order.id,received,accepted,damaged,rejected,note,req.session.userId]);
      const totalReceived=previouslyReceived+received;finalReceipt=totalReceived===Number(order.quantity);
      const acceptedTotal=await client.query('SELECT COALESCE(sum(accepted_quantity),0)::int AS quantity,COALESCE(sum(damaged_quantity+rejected_quantity),0)::int AS discrepancy FROM klik_marketplace_procurement_receipts WHERE procurement_order_id=$1',[order.id]);
      const acceptedCumulative=Number(acceptedTotal.rows[0].quantity||0),qualityDiscrepancy=Number(acceptedTotal.rows[0].discrepancy||0);
      const qualityStatus=qualityDiscrepancy>0?'quality_discrepancy':finalReceipt?'fully_accepted':'partially_received';
      await client.query('UPDATE klik_marketplace_procurement_orders SET receipt_quality_status=$2,updated_at=now() WHERE id=$1',[order.id,qualityStatus]);
      const newlyMatched=await client.query("WITH ranked AS (SELECT id,SUM(invoice_quantity) OVER (PARTITION BY procurement_order_id ORDER BY created_at,id) AS cumulative_quantity FROM klik_marketplace_procurement_invoices WHERE procurement_order_id=$1 AND status<>'void') UPDATE klik_marketplace_procurement_invoices i SET status='matched',reconciliation=jsonb_set(i.reconciliation,'{accepted_quantity}',to_jsonb($2::int),true),updated_at=now() FROM ranked r WHERE i.id=r.id AND i.status='under_review' AND i.reconciliation->>'amount_matches'='true' AND r.cumulative_quantity<=$2 RETURNING i.id",[order.id,acceptedCumulative]);
      for(const invoice of newlyMatched.rows)await client.query("INSERT INTO klik_marketplace_procurement_invoice_events(invoice_id,actor_id,previous_status,new_status,note) VALUES($1,$2,'under_review','matched','Rapprochement automatique après enregistrement de la réception acceptée.')",[invoice.id,req.session.userId]);
      if(finalReceipt)await client.query("UPDATE klik_marketplace_procurement_orders SET status='completed',updated_at=now() WHERE id=$1",[order.id]);
      const eventNote='Réception '+(finalReceipt?'complète':'partielle')+' : '+received+' reçu(s), '+accepted+' accepté(s), '+damaged+' endommagé(s), '+rejected+' refusé(s). Cumul reçu : '+totalReceived+'/'+order.quantity+'.'+(note?' Motif : '+note:'');
      await client.query("INSERT INTO klik_marketplace_procurement_order_events(procurement_order_id,actor_id,previous_status,new_status,note) VALUES($1,$2,$3,$4,$5)",[order.id,req.session.userId,order.status,finalReceipt?'completed':order.status,eventNote]);
      supplierId=order.seller_id;orderTitle=order.title_snapshot;
      const notificationTitle=finalReceipt?'Réception complète confirmée':'Réception partielle enregistrée';
      const notificationBody='La réception de « '+orderTitle+' » : '+totalReceived+'/'+order.quantity+' unité(s) réceptionnée(s).';
      await client.query("INSERT INTO klik_user_notifications(user_id,actor_id,kind,title,body,target_url) VALUES($1,$2,'marketplace_procurement',$3,$4,'/marketplace')",[supplierId,req.session.userId,notificationTitle,notificationBody]);
      await client.query('COMMIT');
      if(notifyUser)await notifyUser(supplierId,'KLIK · '+notificationTitle,notificationBody,'/marketplace','klik-procurement-'+order.id);
      res.status(201).json({receipt:receipt.rows[0],total_received:totalReceived,ordered_quantity:Number(order.quantity),completed:finalReceipt,receipt_quality_status:qualityStatus,message:notificationTitle+'.'});
    }catch(e){try{await client.query('ROLLBACK')}catch{}console.error('Marketplace procurement receipt:',e.message);res.status(500).json({error:'Enregistrement de la réception impossible.'})}finally{client.release()}
  });

  app.patch('/api/marketplace/procurement-orders/:id',auth,async(req,res)=>{
    const nextStatus=String(req.body.status||''),note=cleanText(req.body.supplier_note,500),availableQuantityConfirmed=Number(req.body.available_quantity_confirmed);
    const client=await pool.connect();let recipient=null,title='',body='';
    try{
      await client.query('BEGIN');
      const found=await client.query('SELECT * FROM klik_marketplace_procurement_orders WHERE id=$1 FOR UPDATE',[req.params.id]);
      if(!found.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Commande d’approvisionnement introuvable.'})}
      const order=found.rows[0];let isBuyer=false;if(order.organization_id){const member=await client.query('SELECT role FROM klik_procurement_organization_members WHERE organization_id=$1 AND user_id=$2 FOR SHARE',[order.organization_id,req.session.userId]);isBuyer=member.rowCount>0&&['owner','requester'].includes(member.rows[0].role)}else{isBuyer=order.buyer_id===req.session.userId}const isSeller=order.seller_id===req.session.userId;
      if(!isBuyer&&!isSeller){await client.query('ROLLBACK');return res.status(404).json({error:'Commande d’approvisionnement introuvable.'})}
      const noteToSave=isSeller?note:'';
      if(nextStatus==='confirmed'&&(!isSeller||!isValidSupplierQuantityConfirmation(Number(order.quantity),availableQuantityConfirmed))){await client.query('ROLLBACK');return res.status(400).json({error:'Confirmez une quantité réellement disponible au moins égale à la quantité commandée.'})}
      if(['cancelled','rejected'].includes(nextStatus)&&!isValidProcurementDecisionNote(note)){await client.query('ROLLBACK');return res.status(400).json({error:'Indiquez un motif précis (au moins 5 caractères) pour annuler ou refuser cette commande.'})}
      if(!canTransitionProcurementOrder(isSeller?'seller':'buyer',order.status,nextStatus,order.delivery_mode)){await client.query('ROLLBACK');return res.status(409).json({error:'Cette étape n’est pas autorisée pour votre rôle ou le statut actuel de la commande.'})}
      if(nextStatus==='confirmed'){
        const stock=await client.query("SELECT o.available_quantity,o.valid_until,l.status AS listing_status,l.availability,l.stock_quantity,l.deleted_at FROM klik_marketplace_request_offers o JOIN klik_marketplace_listings l ON l.id=o.listing_id WHERE o.id=$1 FOR UPDATE OF o,l",[order.offer_id]);
        const current=stock.rows[0];
        if(!current||current.listing_status!=='approved'||current.availability!=='available'||current.deleted_at||Number(current.stock_quantity)<1||(current.valid_until&&new Date(current.valid_until).toISOString().slice(0,10)<new Date().toISOString().slice(0,10))){await client.query('ROLLBACK');return res.status(409).json({error:'Le produit ou le devis n’est plus disponible. La commande ne peut pas être confirmée.'})}
        if(Number(current.available_quantity)<Number(order.quantity)){await client.query('ROLLBACK');return res.status(409).json({error:'La quantité déclarée dans votre offre ne couvre plus la commande. Contactez l’acheteur avant toute confirmation.'})}
      }
      if(nextStatus==='rejected'||nextStatus==='cancelled'){
        await client.query("UPDATE klik_marketplace_request_offers SET status='rejected',updated_at=now() WHERE id=$1",[order.offer_id]);
        await client.query("UPDATE klik_marketplace_requests SET status=CASE WHEN expires_at>now() THEN 'open' ELSE 'closed' END,updated_at=now() WHERE id=$1 AND status='fulfilled'",[order.request_id]);
      }
      const updated=await client.query("UPDATE klik_marketplace_procurement_orders SET status=$1,supplier_note=CASE WHEN $2<>'' THEN $2 ELSE supplier_note END,supplier_confirmed_quantity=CASE WHEN $1='confirmed' THEN $4 ELSE supplier_confirmed_quantity END,updated_at=now() WHERE id=$3 RETURNING id,request_id,offer_id,title_snapshot,quantity,unit_label,total_amount,delivery_fee,currency,lead_time_days,delivery_mode,recurrence,delivery_location,region_label,destination_country_code,destination_country_name,needed_by,status,supplier_note,supplier_confirmed_quantity,created_at,updated_at",[nextStatus,noteToSave,order.id,availableQuantityConfirmed]);
      const eventNote=nextStatus==='confirmed'?'Disponibilité reconfirmée par le fournisseur : '+availableQuantityConfirmed+' '+order.unit_label+'.'+(noteToSave?' '+noteToSave:''):(['cancelled','rejected'].includes(nextStatus)?'Motif : '+note.trim():(noteToSave||null));
      await client.query("INSERT INTO klik_marketplace_procurement_order_events(procurement_order_id,actor_id,previous_status,new_status,note) VALUES($1,$2,$3,$4,$5)",[order.id,req.session.userId,order.status,nextStatus,eventNote]);
      recipient=isBuyer?order.seller_id:order.buyer_id;
      const labels={confirmed:'Commande confirmée par le fournisseur',rejected:'Commande refusée par le fournisseur',preparing:'Préparation de la commande commencée',ready:'Commande prête',shipped:'Commande expédiée',delivered:'Commande livrée ou remise',completed:'Réception confirmée par l’acheteur',cancelled:'Commande annulée'};
      title=labels[nextStatus]||'Commande mise à jour';
      body='La commande « '+order.title_snapshot+' » est maintenant au statut : '+title.toLowerCase()+'.'+(['cancelled','rejected'].includes(nextStatus)?' Motif : '+note.trim(): '');
      await client.query("INSERT INTO klik_user_notifications(user_id,actor_id,kind,title,body,target_url) VALUES($1,$2,'marketplace_procurement',$3,$4,'/marketplace')",[recipient,req.session.userId,title,body]);
      await client.query('COMMIT');
      if(notifyUser)await notifyUser(recipient,'KLIK · '+title,body,'/marketplace','klik-procurement-'+order.id);
      res.json({order:updated.rows[0],message:title+'.'});
    }catch(e){try{await client.query('ROLLBACK')}catch{}console.error('Marketplace procurement order update:',e.message);res.status(500).json({error:'Mise à jour de la commande d’approvisionnement impossible.'})}finally{client.release()}
  });

  // Repair appointments: only the buyer of an accepted service quote can request a slot.
  const appointmentLimiter = rate({ windowMs: 60 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false });
  app.get('/api/marketplace/appointments/availability/mine',auth,async(req,res)=>{
    try{
      const [calendar,hours]=await Promise.all([pool.query("SELECT time_zone FROM klik_marketplace_service_calendar WHERE seller_id=$1",[req.session.userId]),pool.query("SELECT weekday,to_char(start_time,'HH24:MI') AS start_time,to_char(end_time,'HH24:MI') AS end_time FROM klik_marketplace_service_hours WHERE seller_id=$1 ORDER BY weekday",[req.session.userId])]);
      res.set('Cache-Control','private, no-store');res.json({time_zone:calendar.rows[0]?.time_zone||'Africa/Porto-Novo',hours:hours.rows});
    }catch(e){console.error('Marketplace service hours:',e.message);res.status(500).json({error:'Chargement des horaires impossible.'})}
  });
  app.put('/api/marketplace/appointments/availability/mine',auth,async(req,res)=>{
    const zone=cleanText(req.body.time_zone,80),hours=req.body.hours;
    if(!Array.isArray(hours)||hours.length!==7||new Set(hours.map(x=>Number(x.weekday))).size!==7||hours.some(x=>!Number.isInteger(Number(x.weekday))||Number(x.weekday)<1||Number(x.weekday)>7))return res.status(400).json({error:'Les sept jours de la semaine doivent être renseignés.'});
    try{new Intl.DateTimeFormat('en',{timeZone:zone}).format(new Date())}catch{return res.status(400).json({error:'Fuseau horaire invalide. Exemple : Africa/Porto-Novo.'})}
    const normalized=[];
    for(const x of hours){const day=Number(x.weekday),start=String(x.start_time||''),end=String(x.end_time||''),enabled=x.enabled===true;if(enabled&&(!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(end)||start>=end))return res.status(400).json({error:'Pour chaque jour actif, choisissez une heure de début et une heure de fin cohérentes.'});if(enabled)normalized.push({day,start,end})}
    const client=await pool.connect();
    try{await client.query('BEGIN');await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[req.session.userId]);await client.query("INSERT INTO klik_marketplace_service_calendar(seller_id,time_zone,updated_at) VALUES($1,$2,now()) ON CONFLICT(seller_id) DO UPDATE SET time_zone=EXCLUDED.time_zone,updated_at=now()",[req.session.userId,zone]);await client.query('DELETE FROM klik_marketplace_service_hours WHERE seller_id=$1',[req.session.userId]);for(const x of normalized)await client.query("INSERT INTO klik_marketplace_service_hours(seller_id,weekday,start_time,end_time) VALUES($1,$2,$3::time,$4::time)",[req.session.userId,x.day,x.start,x.end]);await client.query('COMMIT');res.json({ok:true,message:'Vos disponibilités ont été enregistrées.',active_days:normalized.length,time_zone:zone})}
    catch(e){try{await client.query('ROLLBACK')}catch{}console.error('Marketplace save service hours:',e.message);res.status(500).json({error:'Enregistrement des horaires impossible.'})}finally{client.release()}
  });
  app.get('/api/marketplace/appointments/availability/offer/:offerId',auth,async(req,res)=>{
    try{
      const offer=await pool.query("SELECT o.id,o.status,r.buyer_id,o.seller_id,r.status AS request_status FROM klik_marketplace_request_offers o JOIN klik_marketplace_requests r ON r.id=o.request_id WHERE o.id=$1",[req.params.offerId]);
      if(!offer.rowCount||offer.rows[0].status!=='accepted'||offer.rows[0].request_status!=='fulfilled'||![offer.rows[0].buyer_id,offer.rows[0].seller_id].includes(req.session.userId))return res.status(404).json({error:'Disponibilités introuvables pour cette prestation.'});
      const [calendar,hours]=await Promise.all([pool.query("SELECT time_zone FROM klik_marketplace_service_calendar WHERE seller_id=$1",[offer.rows[0].seller_id]),pool.query("SELECT weekday,to_char(start_time,'HH24:MI') AS start_time,to_char(end_time,'HH24:MI') AS end_time FROM klik_marketplace_service_hours WHERE seller_id=$1 ORDER BY weekday",[offer.rows[0].seller_id])]);
      res.set('Cache-Control','private, no-store');res.json({time_zone:calendar.rows[0]?.time_zone||'Africa/Porto-Novo',hours:hours.rows});
    }catch(e){console.error('Marketplace public service availability:',e.message);res.status(500).json({error:'Disponibilités indisponibles.'})}
  });
  app.get('/api/marketplace/appointments/mine',auth,async(req,res)=>{
    try{
      const r=await pool.query("SELECT a.id,a.offer_id,a.request_id,a.buyer_id,a.seller_id,a.scheduled_at,a.time_zone,a.location_label,a.buyer_note,a.status,a.created_at,a.updated_at,r.title AS request_title,o.price,o.currency,l.title AS service_title,bu.display_name AS buyer_name,su.display_name AS seller_name FROM klik_marketplace_appointments a JOIN klik_marketplace_requests r ON r.id=a.request_id JOIN klik_marketplace_request_offers o ON o.id=a.offer_id JOIN klik_marketplace_listings l ON l.id=o.listing_id JOIN klik_users bu ON bu.id=a.buyer_id JOIN klik_users su ON su.id=a.seller_id WHERE a.buyer_id=$1 OR a.seller_id=$1 ORDER BY a.scheduled_at ASC LIMIT 100",[req.session.userId]);
      res.set('Cache-Control','private, no-store');res.json({appointments:r.rows});
    }catch(e){console.error('Marketplace appointments:',e.message);res.status(500).json({error:'Chargement des rendez-vous impossible.'})}
  });
  app.post('/api/marketplace/requests/:requestId/offers/:offerId/appointments',auth,appointmentLimiter,async(req,res)=>{
    const scheduledAt=new Date(req.body.scheduled_at),location=cleanText(req.body.location_label,180),note=cleanText(req.body.buyer_note,500);
    const now=Date.now();
    if(!Number.isFinite(scheduledAt.getTime())||scheduledAt.getTime()<now+30*60*1000||scheduledAt.getTime()>now+90*24*60*60*1000||location.length<2)return res.status(400).json({error:'Choisissez un créneau dans au moins 30 minutes et dans les 90 prochains jours, puis indiquez le lieu.'});
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const row=await client.query("SELECT o.id,o.status,o.seller_id,o.listing_id,r.id AS request_id,r.buyer_id,r.status AS request_status,l.item_condition,l.category FROM klik_marketplace_request_offers o JOIN klik_marketplace_requests r ON r.id=o.request_id JOIN klik_marketplace_listings l ON l.id=o.listing_id WHERE o.id=$1 AND o.request_id=$2 FOR UPDATE OF o,r",[req.params.offerId,req.params.requestId]);
      if(!row.rowCount||row.rows[0].buyer_id!==req.session.userId){await client.query('ROLLBACK');return res.status(404).json({error:'Proposition introuvable.'})}
      const x=row.rows[0];
      if(x.status!=='accepted'||x.request_status!=='fulfilled'){await client.query('ROLLBACK');return res.status(409).json({error:'Acceptez d’abord le devis du prestataire.'})}
      if(x.item_condition!=='service'&&!/réparation|entretien|service/i.test(x.category||'')){await client.query('ROLLBACK');return res.status(400).json({error:'Cette proposition ne correspond pas à une prestation de service.'})}
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[x.seller_id]);
      const calendar=await client.query("SELECT c.time_zone,h.weekday,to_char(h.start_time,'HH24:MI') AS start_time,to_char(h.end_time,'HH24:MI') AS end_time FROM klik_marketplace_service_calendar c JOIN klik_marketplace_service_hours h ON h.seller_id=c.seller_id WHERE c.seller_id=$1",[x.seller_id]);
      if(!calendar.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'Ce prestataire doit d’abord définir ses horaires de disponibilité.'})}
      const timeZone=calendar.rows[0].time_zone,localParts=new Intl.DateTimeFormat('en-US',{timeZone,weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(scheduledAt);
      const part=k=>localParts.find(p=>p.type===k)?.value,dayMap={Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6,Sun:7},weekday=dayMap[part('weekday')],localTime=part('hour')+':'+part('minute'),dayHours=calendar.rows.find(v=>Number(v.weekday)===weekday);
      const localMinutes=Number(part('hour'))*60+Number(part('minute')),endParts=dayHours?.end_time.split(':').map(Number),endMinutes=endParts?endParts[0]*60+endParts[1]:0;
      if(!dayHours||localTime<dayHours.start_time||localMinutes+60>endMinutes){await client.query('ROLLBACK');return res.status(409).json({error:'Le rendez-vous complet de 60 minutes doit tenir dans les horaires de disponibilité du prestataire.'})}
      if(Number(part('minute'))%15!==0){await client.query('ROLLBACK');return res.status(400).json({error:'Choisissez un créneau sur un quart d’heure.'})}
      const existing=await client.query("SELECT id,status FROM klik_marketplace_appointments WHERE offer_id=$1 FOR UPDATE",[x.id]);
      const conflict=await client.query("SELECT id FROM klik_marketplace_appointments WHERE seller_id=$1 AND status IN ('requested','confirmed') AND scheduled_at < $2::timestamptz + interval '60 minutes' AND scheduled_at + interval '60 minutes' > $2::timestamptz AND ($3::uuid IS NULL OR id<>$3) LIMIT 1",[x.seller_id,scheduledAt.toISOString(),existing.rows[0]?.id||null]);
      if(conflict.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'Ce prestataire a déjà un rendez-vous à cette heure. Choisissez un autre créneau.'})}
      if(existing.rowCount&&existing.rows[0].status!=='cancelled'&&existing.rows[0].status!=='declined'){await client.query('ROLLBACK');return res.status(409).json({error:'Un rendez-vous existe déjà pour ce devis.'})}
      const appointment=existing.rowCount
        ? await client.query("UPDATE klik_marketplace_appointments SET scheduled_at=$1,time_zone=$2,location_label=$3,buyer_note=$4,status='requested',updated_at=now() WHERE id=$5 RETURNING id,status,scheduled_at",[scheduledAt.toISOString(),location,note,existing.rows[0].id])
        : await client.query("INSERT INTO klik_marketplace_appointments(offer_id,request_id,buyer_id,seller_id,scheduled_at,time_zone,location_label,buyer_note) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,status,scheduled_at",[x.id,x.request_id,req.session.userId,x.seller_id,scheduledAt.toISOString(),timeZone,location,note]);
      await client.query("INSERT INTO klik_user_notifications(user_id,actor_id,kind,title,body,target_url) VALUES($1,$2,'marketplace_appointment','Nouvelle demande de rendez-vous',$3,'/marketplace')",[x.seller_id,req.session.userId,'Un client propose un rendez-vous pour une prestation. Consultez vos demandes Marketplace.']);
      await client.query('COMMIT');
      if(notifyUser)await notifyUser(x.seller_id,'KLIK · Demande de rendez-vous','Un client souhaite réserver un créneau pour votre prestation.','/marketplace','klik-appointment-'+appointment.rows[0].id);
      res.status(201).json({appointment:appointment.rows[0],message:'Demande de rendez-vous envoyée. Le prestataire doit encore la confirmer.'});
    }catch(e){try{await client.query('ROLLBACK')}catch{}console.error('Marketplace appointment create:',e.message);res.status(500).json({error:'Création du rendez-vous impossible.'})}finally{client.release()}
  });
  app.patch('/api/marketplace/appointments/:id',auth,async(req,res)=>{
    const status=String(req.body.status||'');
    if(!['confirmed','declined','cancelled','completed'].includes(status))return res.status(400).json({error:'Action de rendez-vous invalide.'});
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const a=await client.query('SELECT id,buyer_id,seller_id,status,scheduled_at FROM klik_marketplace_appointments WHERE id=$1 FOR UPDATE',[req.params.id]);
      if(!a.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Rendez-vous introuvable.'})}
      const x=a.rows[0],isBuyer=x.buyer_id===req.session.userId,isSeller=x.seller_id===req.session.userId;
      if(!isBuyer&&!isSeller){await client.query('ROLLBACK');return res.status(404).json({error:'Rendez-vous introuvable.'})}
      if((status==='confirmed'||status==='declined'||status==='completed')&&!isSeller){await client.query('ROLLBACK');return res.status(403).json({error:'Seul le prestataire peut effectuer cette action.'})}
      if(status==='cancelled'&&!isBuyer&&!isSeller){await client.query('ROLLBACK');return res.status(403).json({error:'Action non autorisée.'})}
      if((status==='confirmed'||status==='declined')&&x.status!=='requested'){await client.query('ROLLBACK');return res.status(409).json({error:'Cette demande a déjà reçu une réponse.'})}
      if(status==='completed'&&x.status!=='confirmed'){await client.query('ROLLBACK');return res.status(409).json({error:'Seul un rendez-vous confirmé peut être terminé.'})}
      if(status==='cancelled'&&!['requested','confirmed'].includes(x.status)){await client.query('ROLLBACK');return res.status(409).json({error:'Ce rendez-vous ne peut plus être annulé.'})}
      await client.query('UPDATE klik_marketplace_appointments SET status=$1,updated_at=now() WHERE id=$2',[status,x.id]);
      const recipient=isBuyer?x.seller_id:x.buyer_id;
      const title=status==='confirmed'?'Rendez-vous confirmé':status==='declined'?'Rendez-vous refusé':status==='completed'?'Prestation terminée':'Rendez-vous annulé';
      await client.query("INSERT INTO klik_user_notifications(user_id,actor_id,kind,title,body,target_url) VALUES($1,$2,'marketplace_appointment',$3,$4,'/marketplace')",[recipient,req.session.userId,title,'Le statut de votre rendez-vous KLIK a été mis à jour.']);
      await client.query('COMMIT');
      if(notifyUser)await notifyUser(recipient,'KLIK · '+title,'Le statut de votre rendez-vous KLIK a été mis à jour.','/marketplace','klik-appointment-'+x.id);
      res.json({ok:true,status,message:title+'.'});
    }catch(e){try{await client.query('ROLLBACK')}catch{}console.error('Marketplace appointment update:',e.message);res.status(500).json({error:'Mise à jour du rendez-vous impossible.'})}finally{client.release()}
  });

  app.patch('/api/marketplace/requests/:id/status',auth,async(req,res)=>{
    const status=String(req.body.status||'');
    if(!['closed','open'].includes(status))return res.status(400).json({error:'Statut invalide.'});
    try{const r=await pool.query("UPDATE klik_marketplace_requests SET status=$1,updated_at=now() WHERE id=$2 AND buyer_id=$3 AND (status='open' OR $1='open') RETURNING id,status",[status,req.params.id,req.session.userId]);if(!r.rowCount)return res.status(404).json({error:'Demande introuvable ou déjà traitée.'});res.json({request:r.rows[0]})}catch(e){res.status(500).json({error:'Modification de la demande impossible.'})}
  });
  app.get('/api/marketplace/listings/:id',async(req,res)=>{
    try{const r=await pool.query("SELECT l.id,l.owner_id AS seller_id,l.title,l.description,l.price,l.currency,l.category,l.item_condition,l.availability,l.stock_quantity,l.location_label,l.country_code,l.country_name,l.region_label,l.category_attributes,l.image_data,l.image_gallery,l.view_count,l.is_featured,l.featured_until,l.created_at,u.display_name AS seller_name FROM klik_marketplace_listings l JOIN klik_users u ON u.id=l.owner_id WHERE l.id=$1 AND l.status='approved' AND l.deleted_at IS NULL",[req.params.id]);if(!r.rowCount)return res.status(404).json({error:'Produit introuvable.'});res.set('Cache-Control','private, no-store');res.json({listing:r.rows[0]})}catch(e){res.status(500).json({error:'Chargement du produit impossible.'})}
  });

  app.get('/api/marketplace/favorites',auth,async(req,res)=>{res.set('Cache-Control','private, no-store');try{const r=await pool.query("SELECT l.id,l.owner_id AS seller_id,l.title,l.description,l.price,l.currency,l.category,l.item_condition,l.availability,l.stock_quantity,l.location_label,l.country_code,l.country_name,l.region_label,l.category_attributes,l.image_data,l.image_gallery,l.view_count,l.is_featured,l.featured_until,l.created_at,u.display_name AS seller_name FROM klik_marketplace_favorites f JOIN klik_marketplace_listings l ON l.id=f.listing_id JOIN klik_users u ON u.id=l.owner_id WHERE f.user_id=$1 AND l.status='approved' AND l.deleted_at IS NULL ORDER BY f.created_at DESC",[req.session.userId]);res.json({listings:r.rows})}catch(e){res.status(500).json({error:'Chargement des favoris impossible.'})}});
  app.post('/api/marketplace/listings/:id/favorite',auth,async(req,res)=>{try{const r=await pool.query("SELECT id FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);if(!r.rowCount)return res.status(404).json({error:'Annonce introuvable.'});await pool.query("INSERT INTO klik_marketplace_favorites(user_id,listing_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[req.session.userId,req.params.id]);res.status(201).json({saved:true})}catch(e){res.status(500).json({error:'Enregistrement du favori impossible.'})}});
  app.delete('/api/marketplace/listings/:id/favorite',auth,async(req,res)=>{try{await pool.query("DELETE FROM klik_marketplace_favorites WHERE user_id=$1 AND listing_id=$2",[req.session.userId,req.params.id]);res.json({saved:false})}catch(e){res.status(500).json({error:'Suppression du favori impossible.'})}});
  app.patch('/api/marketplace/listings/:id/availability',auth,async(req,res)=>{const a=String(req.body.availability||'');if(!['available','reserved','sold'].includes(a))return res.status(400).json({error:'Disponibilité invalide.'});try{const r=await pool.query("UPDATE klik_marketplace_listings SET availability=$1,stock_quantity=CASE WHEN $1='sold' THEN 0 ELSE stock_quantity END,updated_at=now() WHERE id=$2 AND owner_id=$3 AND status='approved' AND deleted_at IS NULL AND ($1<>'available' OR stock_quantity>0) RETURNING id,availability,stock_quantity",[a,req.params.id,req.session.userId]);if(!r.rowCount)return res.status(409).json({error:'Annonce introuvable ou stock épuisé. Ajoutez du stock avant de la rendre disponible.'});res.json({listing:r.rows[0]})}catch(e){res.status(500).json({error:'Mise à jour impossible.'})}});
  app.post('/api/marketplace/listings/:id/contact',auth,async(req,res)=>{const client=await pool.connect();let sellerId=null,listingTitle='';try{await client.query('BEGIN');const l=await client.query("SELECT owner_id,title FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL FOR SHARE",[req.params.id]);if(!l.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Annonce introuvable.'})}sellerId=l.rows[0].owner_id;listingTitle=String(l.rows[0].title||'cette annonce').slice(0,120);if(sellerId===req.session.userId){await client.query('ROLLBACK');return res.status(400).json({error:'Vous êtes le vendeur de cette annonce.'})}const old=await client.query("SELECT id,status,requester_id FROM klik_contacts WHERE least(requester_id,recipient_id)=least($1,$2) AND greatest(requester_id,recipient_id)=greatest($1,$2) FOR UPDATE",[req.session.userId,sellerId]);const rel=old.rows[0];if(rel?.status==='accepted'){await client.query('COMMIT');return res.json({ok:true,status:'accepted',message:'Ce vendeur est déjà dans vos contacts. Ouvrez vos discussions KLIK pour lui écrire.'})}if(rel?.status==='pending'){await client.query('COMMIT');return res.json({ok:true,status:'pending',message:'Votre demande de contact est déjà envoyée. Elle est en attente de réponse du vendeur.'})}if(rel?.status==='blocked'){await client.query('ROLLBACK');return res.status(403).json({error:'Cette relation ne peut pas être créée.'})}if(rel)await client.query("UPDATE klik_contacts SET requester_id=$1,recipient_id=$2,status='pending',updated_at=now() WHERE id=$3",[req.session.userId,sellerId,rel.id]);else await client.query("INSERT INTO klik_contacts(requester_id,recipient_id) VALUES($1,$2)",[req.session.userId,sellerId]);const body='Un acheteur souhaite vous contacter au sujet de « '+listingTitle+' ». Consultez vos demandes de contacts KLIK.';await client.query("INSERT INTO klik_user_notifications(user_id,actor_id,kind,title,body,target_url) VALUES($1,$2,'marketplace_contact_request','Nouvelle demande de contact',$3,'/?tab=contacts')",[sellerId,req.session.userId,body]);await client.query('COMMIT');if(notifyUser)await notifyUser(sellerId,'KLIK · Nouvelle demande de contact',body,'/?tab=contacts','klik-marketplace-contact-'+req.params.id+'-'+req.session.userId);return res.status(201).json({ok:true,status:'pending',message:'Demande envoyée au vendeur. Il a été notifié. Vous pourrez discuter dans KLIK après son acceptation.'})}catch(e){try{await client.query('ROLLBACK')}catch{}console.error('Marketplace contact request:',e.message);return res.status(500).json({error:'Demande de contact impossible pour le moment. Réessayez.'})}finally{client.release()}});
  app.post('/api/marketplace/listings/:id/view',async(req,res)=>{try{await pool.query("UPDATE klik_marketplace_listings SET view_count=view_count+1 WHERE id=$1 AND status='approved' AND deleted_at IS NULL",[req.params.id]);res.json({ok:true})}catch(e){res.status(500).json({error:'Comptage de la vue impossible.'})}});
  app.get('/api/marketplace/sellers/:id',async(req,res)=>{try{const s=await pool.query("SELECT id,display_name FROM klik_users WHERE id=$1",[req.params.id]);if(!s.rowCount)return res.status(404).json({error:'Vendeur introuvable.'});const l=await pool.query("SELECT id,owner_id AS seller_id,title,description,price,currency,category,item_condition,availability,stock_quantity,location_label,country_code,country_name,region_label,category_attributes,image_data,image_gallery,view_count,created_at FROM klik_marketplace_listings WHERE owner_id=$1 AND status='approved' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 60",[req.params.id]);res.json({seller:s.rows[0],listings:l.rows})}catch(e){res.status(500).json({error:'Profil vendeur indisponible.'})}});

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
    const stockQuantity = parseStockQuantity(req.body.stock_quantity, 1);
    const image = validImage(req.body.image_data),images=validImages(req.body.images_data);
    const categoryAttributes=validCategoryAttributes(req.body.category_attributes);
    if(categoryAttributes===null)return res.status(400).json({error:'Les caractéristiques de cette annonce sont invalides.'});
    if (category === 'Dons gratuits' && price !== 0) return res.status(400).json({ error: 'Une annonce dans « Dons gratuits » doit avoir un prix de 0.' });
    if (!title || title.length < 3 || !description || !category || !location || !/^[A-Z]{2}$/.test(countryCode) || !countryName ||
        !Number.isFinite(price) || price < 0 || price > 1e12 || stockQuantity === null ||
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
        "INSERT INTO klik_marketplace_listings(owner_id,shop_id,title,description,price,currency,category,item_condition,location_label,country_code,country_name,region_label,image_data,image_gallery,category_attributes,stock_quantity,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15::jsonb,$16,'pending') RETURNING id,title,status,created_at",
        [req.session.userId, shopId, title, description, price, currency, category, condition, location, countryCode, countryName, region||null, image || (images&&images[0]) || null, JSON.stringify(images || (image?[image]:[])), JSON.stringify(categoryAttributes), stockQuantity]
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
        "SELECT id,title,description,price,currency,category,item_condition,location_label,country_code,country_name,region_label,category_attributes,image_data,image_gallery,shop_id,availability,stock_quantity,status,moderation_note,created_at,updated_at FROM klik_marketplace_listings WHERE owner_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100",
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
    const stockQuantity = parseStockQuantity(req.body.stock_quantity, 1);
    const image = validImage(req.body.image_data),images=validImages(req.body.images_data);
    const categoryAttributes=validCategoryAttributes(req.body.category_attributes);
    if(categoryAttributes===null)return res.status(400).json({error:'Les caractéristiques de cette annonce sont invalides.'});
    if (category === 'Dons gratuits' && price !== 0) return res.status(400).json({ error: 'Une annonce dans « Dons gratuits » doit avoir un prix de 0.' });
    if (!title || title.length < 3 || !description || !category || !location || !/^[A-Z]{2}$/.test(countryCode) || !countryName ||
        !Number.isFinite(price) || price < 0 || price > 1e12 || stockQuantity === null ||
        !/^[A-Z]{3}$/.test(currency) || !['new','like_new','good','fair','service'].includes(condition) ||
        image === undefined || images === undefined) return res.status(400).json({ error: 'Données de l’annonce invalides.' });
    const client=await pool.connect();
    try {
      await client.query('BEGIN');
      const current=await client.query("SELECT id,stock_quantity FROM klik_marketplace_listings WHERE id=$1 AND owner_id=$2 AND deleted_at IS NULL FOR UPDATE",[req.params.id,req.session.userId]);
      if(!current.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Annonce introuvable.'});}
      const reservations=await client.query("SELECT COALESCE(sum(quantity),0)::int AS quantity FROM klik_marketplace_orders WHERE listing_id=$1 AND stock_reserved=true AND status NOT IN ('cancelled','completed')",[req.params.id]);
      if(Number(reservations.rows[0].quantity)>0&&stockQuantity!==Number(current.rows[0].stock_quantity)){
        await client.query('ROLLBACK');
        return res.status(409).json({error:'Le stock ne peut pas être modifié tant qu’une commande réserve des unités. Attendez sa clôture ou son annulation.'});
      }
      const result = await client.query(
        "UPDATE klik_marketplace_listings SET title=$1,description=$2,price=$3,currency=$4,category=$5,item_condition=$6,location_label=$7,country_code=$8,country_name=$9,region_label=$10,image_data=COALESCE($11,image_data),image_gallery=CASE WHEN $12::jsonb IS NULL THEN image_gallery ELSE $12::jsonb END,category_attributes=$13::jsonb,stock_quantity=$14,availability=CASE WHEN $14=0 AND availability='available' THEN 'reserved' ELSE availability END,status='pending',moderation_note=NULL,approved_at=NULL,updated_at=now() WHERE id=$15 AND owner_id=$16 AND deleted_at IS NULL RETURNING id,status",
        [title, description, price, currency, category, condition, location, countryCode, countryName, region||null, image || (images&&images[0]) || null, images===null?null:JSON.stringify(images), JSON.stringify(categoryAttributes), stockQuantity, req.params.id, req.session.userId]
      );
      await client.query('COMMIT');
      res.json({ listing: result.rows[0], message: 'Modification envoyée pour une nouvelle vérification.' });
    } catch (error) {
      try{await client.query('ROLLBACK')}catch{}
      console.error('Marketplace listing update:', error.message);
      res.status(500).json({ error: 'Modification impossible.' });
    } finally { client.release(); }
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


  // Transactions Marketplace: demande d'achat et paiement sandbox facultatif.
  app.post('/api/marketplace/listings/:id/orders', auth, listingLimiter, async (req,res)=>{
    const delivery=String(req.body.delivery_method||'pickup'),payment=String(req.body.payment_method||'cash_pickup');
    const area=cleanText(req.body.delivery_area,160),destinationCountry=cleanText(req.body.destination_country_code,2).toUpperCase(),destinationName=cleanText(req.body.destination_country_name,100),note=cleanText(req.body.note,500),quantity=Number(req.body.quantity||1);
    if(!['pickup','delivery'].includes(delivery)||!['cash_pickup','cash_delivery','mobile_money_agreed','bank_transfer_agreed','cinetpay'].includes(payment)||!Number.isInteger(quantity)||quantity<1||quantity>20||(delivery==='delivery'&&(!area||!/^[A-Z]{2}$/.test(destinationCountry)||!destinationName)))return res.status(400).json({error:'Vérifiez la quantité, le mode de remise, le lieu et le mode de paiement.'});
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const l=await client.query("SELECT id,owner_id,title,price,currency,availability,stock_quantity,country_code,country_name FROM klik_marketplace_listings WHERE id=$1 AND status='approved' AND deleted_at IS NULL FOR UPDATE",[req.params.id]);
      if(!l.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Annonce introuvable.'});}
      const item=l.rows[0];
      const sellerCinetPayConfig=payment==='cinetpay'?getCinetPayConfig(item.country_code):null;
      if(payment==='cinetpay'&&!isCinetPayOrderEligible(item.country_code,item.currency,sellerCinetPayConfig.enabled)){await client.query('ROLLBACK');return res.status(400).json({error:'Le paiement CinetPay sandbox n’est pas configuré pour le pays et la devise de ce vendeur. Choisissez un autre mode de paiement.'});}
      if(item.owner_id===req.session.userId){await client.query('ROLLBACK');return res.status(400).json({error:'Vous ne pouvez pas commander votre propre annonce.'});}
      if(item.availability!=='available'){await client.query('ROLLBACK');return res.status(409).json({error:'Cette annonce n’est pas disponible.'});}
      if(!Number.isInteger(Number(item.stock_quantity))||quantity>Number(item.stock_quantity)){await client.query('ROLLBACK');return res.status(409).json({error:'Stock insuffisant. Quantité disponible : '+Number(item.stock_quantity||0)+'.'});}
      const r=await client.query("INSERT INTO klik_marketplace_orders(listing_id,buyer_id,seller_id,title_snapshot,unit_price,quantity,currency,delivery_method,delivery_area,destination_country_code,destination_country_name,payment_method,buyer_note,reservation_expires_at,stock_reserved) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,now()+interval '48 hours',true) RETURNING id,status,created_at,total,currency",[item.id,req.session.userId,item.owner_id,item.title,item.price,quantity,item.currency,delivery,area||null,delivery==='delivery'?destinationCountry:item.country_code,delivery==='delivery'?destinationName:item.country_name,payment,note||null]);
      await client.query("UPDATE klik_marketplace_listings SET stock_quantity=stock_quantity-$1,availability=CASE WHEN stock_quantity-$1=0 THEN 'reserved' ELSE availability END,updated_at=now() WHERE id=$2",[quantity,item.id]);
      await client.query('COMMIT');
      res.status(201).json({order:r.rows[0],message:'Demande envoyée au vendeur. Le stock est réservé pendant le traitement de la demande. Aucun paiement n’a été prélevé.'});
    }catch(e){try{await client.query('ROLLBACK')}catch{}console.error('Marketplace order create:',e.message);res.status(500).json({error:'Création de la demande impossible.'})}
    finally{client.release()}
  });

  const cinetpayWebhookLimiter = rate({ windowMs: 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false });
  const cinetpayCurrencies = new Set(Object.values(CINETPAY_COUNTRY_CURRENCIES));

  app.get('/api/marketplace/payments/config', (req,res)=>{
    const countries=Object.entries(CINETPAY_COUNTRY_CURRENCIES).map(([countryCode,currency])=>{
      const config=getCinetPayConfig(countryCode);
      return {countryCode,currency,enabled:config.enabled};
    });
    const enabled=countries.filter(item=>item.enabled);
    res.set('Cache-Control','no-store');
    res.json({enabled:enabled.length>0,environment:'sandbox',countries,currencies:[...cinetpayCurrencies],message:enabled.length?'Paiement de démonstration uniquement. Aucun argent réel ne sera encaissé.':'Paiement en ligne indisponible : configurez les identifiants sandbox des pays concernés.'});
  });

  async function syncCinetPayPayment(payment, expectedTransactionId) {
    const config=getCinetPayConfig(payment.provider_country_code || 'BJ');
    if(!config.enabled)throw new Error('CinetPay sandbox is not configured for payment country');
    const status=await getCinetPayClient(config.countryCode).payment.getStatus(payment.merchant_transaction_id,config.countryCode);
    if(!status||status.merchantTransactionId!==payment.merchant_transaction_id||!status.transactionId||status.transactionId!==payment.transaction_id||(expectedTransactionId&&status.transactionId!==expectedTransactionId)) {
      throw new Error('CinetPay canonical transaction identifiers do not match');
    }
    const normalized=status.status==='SUCCESS'?'succeeded':status.status==='FAILED'?'failed':'initiated';
    const db=await pool.connect();
    try{
      await db.query('BEGIN');
      const locked=await db.query('SELECT id,order_id,status FROM klik_marketplace_payments WHERE id=$1 FOR UPDATE',[payment.id]);
      if(!locked.rowCount){await db.query('ROLLBACK');throw new Error('Payment record not found');}
      const current=locked.rows[0];
      if(current.status==='succeeded'){await db.query('COMMIT');return 'succeeded';}
      if(normalized==='succeeded'||normalized==='failed'){
        await db.query('UPDATE klik_marketplace_payments SET status=$1,processed_at=COALESCE(processed_at,now()),updated_at=now() WHERE id=$2',[normalized,payment.id]);
        await db.query('UPDATE klik_marketplace_orders SET payment_status=$1,updated_at=now() WHERE id=$2',[normalized==='succeeded'?'paid':'failed',current.order_id]);
      }
      await db.query('COMMIT');
      return normalized;
    }catch(error){try{await db.query('ROLLBACK')}catch{}throw error}
    finally{db.release()}
  }

  app.post('/api/marketplace/payments/cinetpay/webhook',cinetpayWebhookLimiter,async(req,res)=>{
    try{
      const payload=req.body&&typeof req.body==='object'?req.body:{};
      const merchantId=String(payload.merchant_transaction_id||'').trim();
      const transactionId=String(payload.transaction_id||'').trim();
      const notifyToken=String(payload.notify_token||'');
      if(!merchantId||!transactionId||!notifyToken)return res.status(400).send('Invalid notification');
      const found=await pool.query("SELECT * FROM klik_marketplace_payments WHERE merchant_transaction_id=$1 AND provider='cinetpay'",[merchantId]);
      if(!found.rowCount)return res.status(404).send('Payment not found');
      const payment=found.rows[0];
      if(!verifyNotifyTokenHash(payment.notify_token_hash,notifyToken))return res.status(401).send('Invalid notification token');
      if(payment.status==='succeeded')return res.status(200).send('Already processed');
      const status=await syncCinetPayPayment(payment,transactionId);
      return res.status(200).send(status==='succeeded'?'Payment confirmed':'Notification checked');
    }catch(error){
      console.warn('CinetPay webhook verification failed:',error.name||'provider error');
      return res.status(503).send('Notification verification temporarily unavailable');
    }
  });

  app.post('/api/marketplace/orders/:id/pay',auth,rate({windowMs:15*60*1000,limit:6,standardHeaders:true,legacyHeaders:false}),async(req,res)=>{
    const db=await pool.connect();
    let paymentRecord=null,order=null,appUrl='',paymentConfig=null;
    try{
      await db.query('BEGIN');
      const found=await db.query("SELECT o.*,u.email AS buyer_email,u.display_name AS buyer_name,l.country_code AS seller_country_code FROM klik_marketplace_orders o JOIN klik_users u ON u.id=o.buyer_id JOIN klik_marketplace_listings l ON l.id=o.listing_id WHERE o.id=$1 FOR UPDATE OF o",[req.params.id]);
      if(!found.rowCount){await db.query('ROLLBACK');return res.status(404).json({error:'Commande introuvable.'});}
      order=found.rows[0];
      if(order.buyer_id!==req.session.userId){await db.query('ROLLBACK');return res.status(403).json({error:'Seul l’acheteur peut payer cette commande.'});}
      if(order.payment_method!=='cinetpay'){await db.query('ROLLBACK');return res.status(409).json({error:'Cette commande ne prévoit pas un paiement CinetPay.'});}
      paymentConfig=getCinetPayConfig(order.seller_country_code);
      if(!paymentConfig.enabled){await db.query('ROLLBACK');return res.status(503).json({error:'Le paiement CinetPay sandbox n’est pas configuré pour le pays du vendeur. Aucun paiement n’a été lancé.'});}
      if(order.status!=='accepted'){await db.query('ROLLBACK');return res.status(409).json({error:'Le vendeur doit accepter la demande avant le paiement.'});}
      if(order.payment_status==='paid'){await db.query('COMMIT');return res.json({paid:true,message:'Cette commande est déjà marquée comme payée.'});}
      const active=await db.query("SELECT status,payment_url FROM klik_marketplace_payments WHERE order_id=$1 AND status IN ('initializing','initiated','unknown') ORDER BY created_at DESC LIMIT 1",[order.id]);
      if(active.rowCount){
        const existing=active.rows[0];
        await db.query('COMMIT');
        if(existing.status==='initiated'&&isCinetPayPaymentUrl(existing.payment_url))return res.json({paymentUrl:existing.payment_url,reused:true});
        return res.status(409).json({error:'Un paiement est déjà en cours de vérification. Actualisez le statut avant toute nouvelle tentative.'});
      }
      if(order.seller_country_code!==paymentConfig.countryCode){await db.query('ROLLBACK');return res.status(400).json({error:'Pays du compte marchand CinetPay incompatible avec cette annonce.'});}
      const amount=Number(order.total),currency=String(order.currency||'').toUpperCase();
      if(!Number.isSafeInteger(amount)||amount<100||amount>2500000||currency!==paymentConfig.currency||!cinetpayCurrencies.has(currency)){await db.query('ROLLBACK');return res.status(400).json({error:'Montant ou devise non pris en charge pour le pays du vendeur (100 à 2 500 000 unités, montant entier).'});}
      const names=splitBuyerName(order.buyer_name);
      if(!names||!/^\S+@\S+\.\S+$/.test(String(order.buyer_email||''))){await db.query('ROLLBACK');return res.status(400).json({error:'Votre compte KLIK doit contenir votre prénom, nom et une adresse email valide avant le paiement.'});}
      const rawUrl=String(process.env.PUBLIC_APP_URL||process.env.RENDER_EXTERNAL_URL||'').trim();
      let parsedUrl;try{parsedUrl=new URL(rawUrl)}catch{parsedUrl=null}
      if(!parsedUrl||parsedUrl.protocol!=='https:'){await db.query('ROLLBACK');return res.status(503).json({error:'Adresse HTTPS publique du site non configurée pour les notifications de paiement.'});}
      appUrl=parsedUrl.origin;
      const merchantId=makeMerchantTransactionId();
      const inserted=await db.query("INSERT INTO klik_marketplace_payments(order_id,buyer_id,seller_id,provider,merchant_transaction_id,amount,currency,provider_country_code,status) VALUES($1,$2,$3,'cinetpay',$4,$5,$6,$7,'initializing') RETURNING *",[order.id,order.buyer_id,order.seller_id,merchantId,amount,currency,paymentConfig.countryCode]);
      paymentRecord=inserted.rows[0];
      await db.query("UPDATE klik_marketplace_orders SET payment_status='pending',updated_at=now() WHERE id=$1",[order.id]);
      await db.query('COMMIT');
    }catch(error){
      try{await db.query('ROLLBACK')}catch{}
      console.error('CinetPay payment reservation failed:',error.code||error.name||'database error');
      return res.status(500).json({error:'Préparation du paiement impossible.'});
    }finally{db.release()}

    try{
      const names=splitBuyerName(order.buyer_name);
      const initialized=await getCinetPayClient(paymentConfig.countryCode).payment.initialize({
        currency:paymentRecord.currency,
        merchantTransactionId:paymentRecord.merchant_transaction_id,
        amount:Number(paymentRecord.amount),
        lang:'fr',
        designation:'KLIK commande '+String(order.id).slice(0,8),
        clientEmail:order.buyer_email,
        clientFirstName:names.firstName,
        clientLastName:names.lastName,
        successUrl:appUrl+'/marketplace?payment=return&order='+encodeURIComponent(order.id),
        failedUrl:appUrl+'/marketplace?payment=return&order='+encodeURIComponent(order.id),
        notifyUrl:appUrl+'/api/marketplace/payments/cinetpay/webhook',
        channel:'PUSH'
      },config.countryCode);
      if(!initialized||!initialized.transactionId||!initialized.notifyToken||!isCinetPayPaymentUrl(initialized.paymentUrl)||!initialized.details?.mustBeRedirected)throw new Error('Unexpected CinetPay initialization response');
      await pool.query("UPDATE klik_marketplace_payments SET transaction_id=$1,notify_token_hash=$2,payment_url=$3,status='initiated',updated_at=now() WHERE id=$4",[initialized.transactionId,hashNotifyToken(initialized.notifyToken),initialized.paymentUrl,paymentRecord.id]);
      res.set('Cache-Control','private, no-store');
      return res.status(201).json({paymentUrl:initialized.paymentUrl,environment:'sandbox',message:'Paiement de test initialisé. Aucun argent réel ne sera encaissé.'});
    }catch(error){
      await pool.query("UPDATE klik_marketplace_payments SET status='unknown',updated_at=now() WHERE id=$1 AND status='initializing'",[paymentRecord.id]).catch(()=>{});
      console.warn('CinetPay sandbox initialization failed:',error.name||'provider error');
      return res.status(502).json({error:'CinetPay n’a pas confirmé la création du paiement. Son état est conservé pour éviter un double débit; contactez le support avant une nouvelle tentative.'});
    }
  });

  app.get('/api/marketplace/orders/:id/payment-status',auth,async(req,res)=>{
    try{
      const orderResult=await pool.query('SELECT id,buyer_id,seller_id,payment_status,payment_method FROM klik_marketplace_orders WHERE id=$1',[req.params.id]);
      if(!orderResult.rowCount)return res.status(404).json({error:'Commande introuvable.'});
      const order=orderResult.rows[0];
      if(order.buyer_id!==req.session.userId&&order.seller_id!==req.session.userId)return res.status(403).json({error:'Accès refusé.'});
      const latest=await pool.query("SELECT * FROM klik_marketplace_payments WHERE order_id=$1 ORDER BY created_at DESC LIMIT 1",[order.id]);
      if(latest.rowCount&&latest.rows[0].status==='initiated'){
        try{await syncCinetPayPayment(latest.rows[0])}catch(error){console.warn('CinetPay status refresh deferred:',error.name||'provider error')}
      }
      const refreshed=await pool.query('SELECT payment_status FROM klik_marketplace_orders WHERE id=$1',[order.id]);
      res.set('Cache-Control','private, no-store');
      res.json({paymentStatus:refreshed.rows[0].payment_status});
    }catch(error){res.status(500).json({error:'Vérification du paiement indisponible.'})}
  });

  app.get('/api/marketplace/orders',auth,async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    try{const r=await pool.query("SELECT o.*,CASE WHEN o.buyer_id=$1 THEN 'buyer' ELSE 'seller' END AS my_role,u.display_name AS other_name FROM klik_marketplace_orders o JOIN klik_users u ON u.id=CASE WHEN o.buyer_id=$1 THEN o.seller_id ELSE o.buyer_id END WHERE o.buyer_id=$1 OR o.seller_id=$1 ORDER BY o.created_at DESC LIMIT 100",[req.session.userId]);res.json({orders:r.rows})}
    catch(e){res.status(500).json({error:'Chargement des demandes impossible.'})}
  });
  app.patch('/api/marketplace/orders/:id/tracking',auth,async(req,res)=>{
    const carrier=cleanText(req.body.tracking_carrier,80),trackingNumber=cleanText(req.body.tracking_number,120),trackingUrl=cleanText(req.body.tracking_url,500),estimatedDelivery=cleanText(req.body.estimated_delivery,10);
    if(!carrier||!trackingNumber)return res.status(400).json({error:'Indiquez le transporteur et le numéro de suivi.'});
    if(!isSafeTrackingUrl(trackingUrl))return res.status(400).json({error:'Le lien de suivi doit être une adresse HTTPS valide.'});
    if(estimatedDelivery&&!isValidDateOnly(estimatedDelivery))return res.status(400).json({error:'La date estimée doit être au format AAAA-MM-JJ.'});
    const db=await pool.connect();
    try{
      await db.query('BEGIN');
      const found=await db.query('SELECT id,seller_id,delivery_method,status FROM klik_marketplace_orders WHERE id=$1 FOR UPDATE',[req.params.id]);
      if(!found.rowCount){await db.query('ROLLBACK');return res.status(404).json({error:'Commande introuvable.'});}
      const order=found.rows[0];
      if(order.seller_id!==req.session.userId){await db.query('ROLLBACK');return res.status(403).json({error:'Seul le vendeur peut renseigner le suivi.'});}
      if(order.delivery_method!=='delivery'||['cancelled','completed'].includes(order.status)){await db.query('ROLLBACK');return res.status(409).json({error:'Le suivi ne peut pas être modifié pour cette commande.'});}
      const updated=await db.query('UPDATE klik_marketplace_orders SET tracking_carrier=$1,tracking_number=$2,tracking_url=$3,estimated_delivery=$4::date,updated_at=now() WHERE id=$5 RETURNING id,tracking_carrier,tracking_number,tracking_url,estimated_delivery',[carrier,trackingNumber,trackingUrl||null,estimatedDelivery||null,order.id]);
      await db.query('COMMIT');
      res.set('Cache-Control','private, no-store');
      res.json({tracking:updated.rows[0],message:'Informations de suivi enregistrées.'});
    }catch(error){try{await db.query('ROLLBACK')}catch{}console.error('Marketplace tracking update:',error.message);res.status(500).json({error:'Enregistrement du suivi impossible.'})}
    finally{db.release()}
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
       if(seller&&o.payment_method==='cinetpay'&&o.payment_status==='pending'&&status==='cancelled'){await client.query('ROLLBACK');return res.status(409).json({error:'Un paiement CinetPay est en cours. Vérifiez son statut avant d’annuler la commande.'})}
       if(seller&&o.payment_method==='cinetpay'&&o.payment_status!=='paid'&&['preparing','ready','shipped','delivered'].includes(status)){await client.query('ROLLBACK');return res.status(409).json({error:'La commande CinetPay doit être payée et confirmée avant sa préparation ou son expédition.'})}
      if(buyer&&!((status==='completed'&&o.status==='delivered')||(status==='cancelled'&&o.status==='pending'))){await client.query('ROLLBACK');return res.status(400).json({error:'Cette action acheteur n’est pas autorisée à ce stade.'})}
      const allowed={pending:['accepted','cancelled'],accepted:['preparing','ready','cancelled'],preparing:['ready','cancelled'],ready:['shipped','delivered','cancelled'],shipped:['delivered'],delivered:['completed'],completed:[],cancelled:[]};
      if(!(allowed[o.status]||[]).includes(status)){await client.query('ROLLBACK');return res.status(409).json({error:'Transition de suivi non autorisée.'})}
      if(status==='cancelled'&&o.stock_reserved)await client.query("UPDATE klik_marketplace_listings SET stock_quantity=LEAST(10000,stock_quantity+$1),availability=CASE WHEN availability='sold' THEN 'sold' WHEN stock_quantity+$1>0 THEN 'available' ELSE 'reserved' END,updated_at=now() WHERE id=$2",[o.quantity,o.listing_id]);
      if(status==='completed'&&o.stock_reserved)await client.query("UPDATE klik_marketplace_listings SET availability=CASE WHEN stock_quantity=0 THEN 'sold' ELSE availability END,updated_at=now() WHERE id=$1",[o.listing_id]);
      const u=await client.query('UPDATE klik_marketplace_orders SET status=$1,tracking_note=COALESCE($2,tracking_note),reservation_expires_at=CASE WHEN $1=\'pending\' THEN reservation_expires_at ELSE NULL END,stock_reserved=CASE WHEN $1 IN (\'cancelled\',\'completed\') THEN false ELSE stock_reserved END,updated_at=now(),completed_at=CASE WHEN $1=\'completed\' THEN now() ELSE completed_at END WHERE id=$3 RETURNING *',[status,note||null,o.id]);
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
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS category_attributes jsonb NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS availability text NOT NULL DEFAULT 'available' CHECK(availability IN ('available','reserved','sold'));
    ALTER TABLE klik_marketplace_listings ADD COLUMN IF NOT EXISTS stock_quantity integer NOT NULL DEFAULT 1 CHECK(stock_quantity BETWEEN 0 AND 10000);
    UPDATE klik_marketplace_listings SET stock_quantity=0 WHERE availability='sold' AND stock_quantity>0;
    ALTER TABLE klik_marketplace_listings DROP CONSTRAINT IF EXISTS klik_marketplace_listings_stock_available_check;
    ALTER TABLE klik_marketplace_listings ADD CONSTRAINT klik_marketplace_listings_stock_available_check CHECK(availability<>'available' OR stock_quantity>0);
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
    ALTER TABLE klik_marketplace_orders ADD COLUMN IF NOT EXISTS reservation_expires_at timestamptz;
    ALTER TABLE klik_marketplace_orders ADD COLUMN IF NOT EXISTS stock_reserved boolean NOT NULL DEFAULT false;
    ALTER TABLE klik_marketplace_orders ADD COLUMN IF NOT EXISTS tracking_carrier text;
    ALTER TABLE klik_marketplace_orders ADD COLUMN IF NOT EXISTS tracking_number text;
    ALTER TABLE klik_marketplace_orders ADD COLUMN IF NOT EXISTS tracking_url text;
    ALTER TABLE klik_marketplace_orders ADD COLUMN IF NOT EXISTS estimated_delivery date;
    CREATE INDEX IF NOT EXISTS klik_marketplace_orders_buyer_idx ON klik_marketplace_orders(buyer_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS klik_marketplace_orders_seller_idx ON klik_marketplace_orders(seller_id,created_at DESC);
    ALTER TABLE klik_marketplace_orders ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid';
    ALTER TABLE klik_marketplace_orders DROP CONSTRAINT IF EXISTS klik_marketplace_orders_payment_method_check;
    ALTER TABLE klik_marketplace_orders ADD CONSTRAINT klik_marketplace_orders_payment_method_check CHECK(payment_method IN ('cash_pickup','cash_delivery','mobile_money_agreed','bank_transfer_agreed','cinetpay'));
    ALTER TABLE klik_marketplace_orders DROP CONSTRAINT IF EXISTS klik_marketplace_orders_payment_status_check;
    ALTER TABLE klik_marketplace_orders ADD CONSTRAINT klik_marketplace_orders_payment_status_check CHECK(payment_status IN ('unpaid','pending','paid','failed'));
    CREATE TABLE IF NOT EXISTS klik_marketplace_payments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id uuid NOT NULL REFERENCES klik_marketplace_orders(id) ON DELETE RESTRICT,
      buyer_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      provider text NOT NULL CHECK(provider='cinetpay'),
      merchant_transaction_id varchar(30) NOT NULL UNIQUE,
      transaction_id text UNIQUE,
      notify_token_hash char(64),
      amount numeric(14,2) NOT NULL CHECK(amount>=100 AND amount<=2500000),
      currency char(3) NOT NULL CHECK(length(currency)=3),
      provider_country_code char(2) NOT NULL DEFAULT 'BJ',
      status text NOT NULL CHECK(status IN ('initializing','initiated','succeeded','failed','unknown')),
      payment_url text,
      processed_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE klik_marketplace_payments ADD COLUMN IF NOT EXISTS provider_country_code char(2) NOT NULL DEFAULT 'BJ';
    CREATE INDEX IF NOT EXISTS klik_marketplace_payments_order_idx ON klik_marketplace_payments(order_id,created_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS klik_marketplace_payments_one_active_idx ON klik_marketplace_payments(order_id) WHERE status IN ('initializing','initiated','unknown');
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
    CREATE TABLE IF NOT EXISTS klik_marketplace_requests (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      buyer_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      title text NOT NULL CHECK(length(title) BETWEEN 3 AND 120),
      description text NOT NULL CHECK(length(description) BETWEEN 5 AND 1200),
      image_data text,
      category text NOT NULL CHECK(length(category) BETWEEN 1 AND 60),
      condition_preference text CHECK(condition_preference IS NULL OR condition_preference IN ('new','like_new','good','fair')),
      quantity integer NOT NULL DEFAULT 1 CHECK(quantity BETWEEN 1 AND 1000000),
      budget_max numeric(14,2) CHECK(budget_max IS NULL OR budget_max>=0),
      currency char(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      country_code char(2) NOT NULL,
      country_name text NOT NULL,
      region_label text,
      location_label text NOT NULL CHECK(length(location_label) BETWEEN 2 AND 120),
      status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','fulfilled','closed')),
      expires_at timestamptz NOT NULL DEFAULT (now()+interval '30 days'),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE klik_marketplace_requests DROP CONSTRAINT IF EXISTS klik_marketplace_requests_quantity_check;
    ALTER TABLE klik_marketplace_requests ADD CONSTRAINT klik_marketplace_requests_quantity_check CHECK(quantity BETWEEN 1 AND 1000000);
    ALTER TABLE klik_marketplace_requests ADD COLUMN IF NOT EXISTS image_data text;\n    ALTER TABLE klik_marketplace_requests ADD COLUMN IF NOT EXISTS image_gallery jsonb NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE klik_marketplace_requests ADD COLUMN IF NOT EXISTS buyer_kind text NOT NULL DEFAULT 'individual' CHECK(buyer_kind IN ('individual','business'));
    ALTER TABLE klik_marketplace_requests ADD COLUMN IF NOT EXISTS organization_name text;
    ALTER TABLE klik_marketplace_requests ADD COLUMN IF NOT EXISTS business_sector text;
    ALTER TABLE klik_marketplace_requests ADD COLUMN IF NOT EXISTS unit_label text NOT NULL DEFAULT 'unité' CHECK(length(unit_label) BETWEEN 1 AND 24);
    ALTER TABLE klik_marketplace_requests ADD COLUMN IF NOT EXISTS needed_by date;
    ALTER TABLE klik_marketplace_requests ADD COLUMN IF NOT EXISTS recurrence text NOT NULL DEFAULT 'one_time' CHECK(recurrence IN ('one_time','weekly','monthly','quarterly'));
    ALTER TABLE klik_marketplace_requests ADD COLUMN IF NOT EXISTS delivery_mode text NOT NULL DEFAULT 'flexible' CHECK(delivery_mode IN ('pickup','delivery','flexible'));
    CREATE INDEX IF NOT EXISTS klik_marketplace_requests_open_idx ON klik_marketplace_requests(status,created_at DESC) WHERE status='open';
    CREATE INDEX IF NOT EXISTS klik_marketplace_requests_buyer_idx ON klik_marketplace_requests(buyer_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS klik_marketplace_request_offers (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      request_id uuid NOT NULL REFERENCES klik_marketplace_requests(id) ON DELETE CASCADE,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE RESTRICT,
      price numeric(14,2) NOT NULL CHECK(price>=0),
      currency char(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      message text NOT NULL CHECK(length(message) BETWEEN 5 AND 700),
      status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','rejected')),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(request_id,seller_id)
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_request_offers_seller_idx ON klik_marketplace_request_offers(seller_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS klik_marketplace_request_offers_request_idx ON klik_marketplace_request_offers(request_id,created_at DESC);
    ALTER TABLE klik_marketplace_request_offers ADD COLUMN IF NOT EXISTS delivery_fee numeric(14,2) NOT NULL DEFAULT 0 CHECK(delivery_fee>=0);
    ALTER TABLE klik_marketplace_request_offers ADD COLUMN IF NOT EXISTS lead_time_days integer CHECK(lead_time_days IS NULL OR lead_time_days BETWEEN 0 AND 365);
    ALTER TABLE klik_marketplace_request_offers ADD COLUMN IF NOT EXISTS minimum_quantity integer NOT NULL DEFAULT 1 CHECK(minimum_quantity BETWEEN 1 AND 1000000);
    ALTER TABLE klik_marketplace_request_offers ADD COLUMN IF NOT EXISTS valid_until date;
    ALTER TABLE klik_marketplace_request_offers ADD COLUMN IF NOT EXISTS available_quantity integer;
    UPDATE klik_marketplace_request_offers o SET available_quantity=r.quantity FROM klik_marketplace_requests r WHERE r.id=o.request_id AND o.available_quantity IS NULL;
    ALTER TABLE klik_marketplace_request_offers ALTER COLUMN available_quantity SET DEFAULT 1;
    ALTER TABLE klik_marketplace_request_offers ALTER COLUMN available_quantity SET NOT NULL;
    ALTER TABLE klik_marketplace_request_offers DROP CONSTRAINT IF EXISTS klik_marketplace_request_offers_available_quantity_check;
    ALTER TABLE klik_marketplace_request_offers ADD CONSTRAINT klik_marketplace_request_offers_available_quantity_check CHECK(available_quantity BETWEEN 1 AND 1000000);
    CREATE TABLE IF NOT EXISTS klik_marketplace_procurement_orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      request_id uuid NOT NULL REFERENCES klik_marketplace_requests(id) ON DELETE RESTRICT,
      offer_id uuid NOT NULL REFERENCES klik_marketplace_request_offers(id) ON DELETE RESTRICT,
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE RESTRICT,
      buyer_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      title_snapshot text NOT NULL,
      quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),
      unit_label text NOT NULL CHECK(length(unit_label) BETWEEN 1 AND 24),
      total_amount numeric(14,2) NOT NULL CHECK(total_amount>=0),
      delivery_fee numeric(14,2) NOT NULL DEFAULT 0 CHECK(delivery_fee>=0),
      currency char(3) NOT NULL CHECK(currency ~ '^[A-Z]{3}$'),
      lead_time_days integer CHECK(lead_time_days IS NULL OR lead_time_days BETWEEN 0 AND 365),
      delivery_mode text NOT NULL CHECK(delivery_mode IN ('pickup','delivery','flexible')),
      recurrence text NOT NULL DEFAULT 'one_time' CHECK(recurrence IN ('one_time','weekly','monthly','quarterly')),
      delivery_location text NOT NULL DEFAULT '',
      region_label text,
      destination_country_code char(2),
      destination_country_name text NOT NULL DEFAULT '',
      needed_by date,
      status text NOT NULL DEFAULT 'awaiting_supplier_confirmation' CHECK(status IN ('awaiting_supplier_confirmation','confirmed','preparing','ready','shipped','delivered','completed','cancelled','rejected')),
      supplier_note text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK(buyer_id<>seller_id)
    );
    ALTER TABLE klik_marketplace_procurement_orders ADD COLUMN IF NOT EXISTS receipt_quality_status text NOT NULL DEFAULT 'not_received' CHECK(receipt_quality_status IN ('not_received','partially_received','fully_accepted','quality_discrepancy'));
    CREATE TABLE IF NOT EXISTS klik_marketplace_service_calendar (seller_id uuid PRIMARY KEY REFERENCES klik_users(id) ON DELETE CASCADE,time_zone text NOT NULL DEFAULT 'Africa/Porto-Novo',updated_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS klik_marketplace_service_hours (seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,weekday smallint NOT NULL CHECK(weekday BETWEEN 1 AND 7),start_time time NOT NULL,end_time time NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(seller_id,weekday),CHECK(start_time<end_time));
    CREATE TABLE IF NOT EXISTS klik_marketplace_appointments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      offer_id uuid NOT NULL UNIQUE REFERENCES klik_marketplace_request_offers(id) ON DELETE CASCADE,
      request_id uuid NOT NULL REFERENCES klik_marketplace_requests(id) ON DELETE CASCADE,
      buyer_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE CASCADE,
      scheduled_at timestamptz NOT NULL,
      time_zone text NOT NULL DEFAULT 'Africa/Porto-Novo',
      location_label text NOT NULL CHECK(length(location_label) BETWEEN 2 AND 180),
      buyer_note text NOT NULL DEFAULT '' CHECK(length(buyer_note)<=500),
      status text NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','confirmed','declined','cancelled','completed')),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK(buyer_id<>seller_id)
    );
    ALTER TABLE klik_marketplace_appointments ADD COLUMN IF NOT EXISTS time_zone text NOT NULL DEFAULT 'Africa/Porto-Novo';
    CREATE INDEX IF NOT EXISTS klik_marketplace_appointments_buyer_idx ON klik_marketplace_appointments(buyer_id,scheduled_at);
    CREATE INDEX IF NOT EXISTS klik_marketplace_appointments_seller_idx ON klik_marketplace_appointments(seller_id,scheduled_at,status);
    CREATE TABLE IF NOT EXISTS klik_marketplace_moderation_log (
      id bigserial PRIMARY KEY,
      listing_id uuid NOT NULL REFERENCES klik_marketplace_listings(id) ON DELETE CASCADE,
      admin_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      action text NOT NULL CHECK(action IN ('approved','rejected','needs_changes','suspended')),
      note text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_log_listing_idx ON klik_marketplace_moderation_log(listing_id,created_at DESC);
    ALTER TABLE klik_marketplace_procurement_orders ADD COLUMN IF NOT EXISTS recurrence text NOT NULL DEFAULT 'one_time' CHECK(recurrence IN ('one_time','weekly','monthly','quarterly'));
    ALTER TABLE klik_marketplace_procurement_orders ADD COLUMN IF NOT EXISTS delivery_location text NOT NULL DEFAULT '';
    ALTER TABLE klik_marketplace_procurement_orders ADD COLUMN IF NOT EXISTS region_label text;
    ALTER TABLE klik_marketplace_procurement_orders ADD COLUMN IF NOT EXISTS destination_country_code char(2);
    ALTER TABLE klik_marketplace_procurement_orders ADD COLUMN IF NOT EXISTS destination_country_name text NOT NULL DEFAULT '';
    ALTER TABLE klik_marketplace_procurement_orders ADD COLUMN IF NOT EXISTS supplier_confirmed_quantity integer CHECK(supplier_confirmed_quantity IS NULL OR supplier_confirmed_quantity BETWEEN 1 AND 1000000);
    CREATE SEQUENCE IF NOT EXISTS klik_marketplace_procurement_po_seq;
    ALTER TABLE klik_marketplace_procurement_orders ADD COLUMN IF NOT EXISTS purchase_order_number text;
    ALTER TABLE klik_marketplace_procurement_orders ALTER COLUMN purchase_order_number SET DEFAULT ('KLIK-PO-' || to_char(now(),'YYYY') || '-' || lpad(nextval('klik_marketplace_procurement_po_seq')::text,6,'0'));
    UPDATE klik_marketplace_procurement_orders SET purchase_order_number='KLIK-PO-' || to_char(created_at,'YYYY') || '-' || lpad(nextval('klik_marketplace_procurement_po_seq')::text,6,'0') WHERE purchase_order_number IS NULL;
    ALTER TABLE klik_marketplace_procurement_orders ALTER COLUMN purchase_order_number SET NOT NULL;
    ALTER TABLE klik_marketplace_procurement_orders ADD COLUMN IF NOT EXISTS purchase_order_issued_at timestamptz NOT NULL DEFAULT now();
    CREATE UNIQUE INDEX IF NOT EXISTS klik_marketplace_procurement_po_number_idx ON klik_marketplace_procurement_orders(purchase_order_number);
    CREATE INDEX IF NOT EXISTS klik_marketplace_procurement_orders_buyer_idx ON klik_marketplace_procurement_orders(buyer_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS klik_marketplace_procurement_orders_seller_idx ON klik_marketplace_procurement_orders(seller_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS klik_marketplace_procurement_orders_status_idx ON klik_marketplace_procurement_orders(status,updated_at DESC);
    CREATE TABLE IF NOT EXISTS klik_marketplace_procurement_order_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      procurement_order_id uuid NOT NULL REFERENCES klik_marketplace_procurement_orders(id) ON DELETE CASCADE,
      actor_id uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      previous_status text,
      new_status text NOT NULL CHECK(new_status IN ('awaiting_supplier_confirmation','confirmed','preparing','ready','shipped','delivered','completed','cancelled','rejected')),
      note text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_procurement_order_events_order_idx ON klik_marketplace_procurement_order_events(procurement_order_id,created_at ASC);
    CREATE TABLE IF NOT EXISTS klik_marketplace_procurement_receipts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      procurement_order_id uuid NOT NULL REFERENCES klik_marketplace_procurement_orders(id) ON DELETE RESTRICT,
      received_quantity integer NOT NULL CHECK(received_quantity BETWEEN 1 AND 1000000),
      accepted_quantity integer NOT NULL CHECK(accepted_quantity BETWEEN 0 AND 1000000),
      damaged_quantity integer NOT NULL DEFAULT 0 CHECK(damaged_quantity BETWEEN 0 AND 1000000),
      rejected_quantity integer NOT NULL DEFAULT 0 CHECK(rejected_quantity BETWEEN 0 AND 1000000),
      note text NOT NULL DEFAULT '' CHECK(length(note)<=500),
      received_by uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      received_at timestamptz NOT NULL DEFAULT now(),
      CHECK(received_quantity=accepted_quantity+damaged_quantity+rejected_quantity)
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_procurement_receipts_order_idx ON klik_marketplace_procurement_receipts(procurement_order_id,received_at ASC);
    UPDATE klik_marketplace_procurement_orders p SET receipt_quality_status=CASE WHEN COALESCE(rc.discrepancy,0)>0 THEN 'quality_discrepancy' WHEN COALESCE(rc.received,0)>=p.quantity THEN 'fully_accepted' WHEN COALESCE(rc.received,0)>0 THEN 'partially_received' ELSE 'not_received' END FROM (SELECT procurement_order_id,SUM(received_quantity)::int AS received,SUM(damaged_quantity+rejected_quantity)::int AS discrepancy FROM klik_marketplace_procurement_receipts GROUP BY procurement_order_id) rc WHERE p.id=rc.procurement_order_id;
    CREATE TABLE IF NOT EXISTS klik_marketplace_procurement_invoices (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      procurement_order_id uuid NOT NULL REFERENCES klik_marketplace_procurement_orders(id) ON DELETE RESTRICT,
      buyer_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      seller_id uuid NOT NULL REFERENCES klik_users(id) ON DELETE RESTRICT,
      invoice_number text NOT NULL CHECK(length(invoice_number) BETWEEN 1 AND 80),
      invoice_number_normalized text NOT NULL CHECK(length(invoice_number_normalized) BETWEEN 1 AND 80),
      invoice_date date NOT NULL,
      due_date date,
      invoice_quantity integer NOT NULL CHECK(invoice_quantity BETWEEN 1 AND 1000000),
      subtotal numeric(14,2) NOT NULL CHECK(subtotal>=0),
      tax_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK(tax_amount>=0),
      additional_fees numeric(14,2) NOT NULL DEFAULT 0 CHECK(additional_fees>=0),
      total_amount numeric(14,2) NOT NULL CHECK(total_amount>=0),
      currency char(3) NOT NULL CHECK(length(currency)=3),
      supplier_note text NOT NULL DEFAULT '' CHECK(length(supplier_note)<=500),
      status text NOT NULL DEFAULT 'under_review' CHECK(status IN ('under_review','matched','disputed','approved','void')),
      reconciliation jsonb NOT NULL DEFAULT '{}'::jsonb,
      reviewed_by uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      reviewed_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK(buyer_id<>seller_id),
      CHECK(total_amount=subtotal+tax_amount+additional_fees),
      CHECK(due_date IS NULL OR due_date>=invoice_date)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS klik_marketplace_procurement_invoice_number_idx ON klik_marketplace_procurement_invoices(seller_id,invoice_number_normalized);
    CREATE INDEX IF NOT EXISTS klik_marketplace_procurement_invoices_order_idx ON klik_marketplace_procurement_invoices(procurement_order_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS klik_marketplace_procurement_invoice_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      invoice_id uuid NOT NULL REFERENCES klik_marketplace_procurement_invoices(id) ON DELETE RESTRICT,
      actor_id uuid REFERENCES klik_users(id) ON DELETE SET NULL,
      previous_status text,
      new_status text NOT NULL CHECK(new_status IN ('under_review','matched','disputed','approved','void')),
      note text NOT NULL DEFAULT '' CHECK(length(note)<=500),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS klik_marketplace_procurement_invoice_events_idx ON klik_marketplace_procurement_invoice_events(invoice_id,created_at ASC);

  `);
  await migrateProcurementOrganizations(pool);
  await migrateProcurementPublicProfiles(pool);
  await migrateProcurementApprovals(pool);
  await migrateProcurementSupplierDossier(pool);
  await migrateProcurementDisputes(pool);
  await migrateEnterpriseOperations(pool);
  await migrateKLIKAnalytics(pool);
  await migrateMarketplaceModeration(pool);
}

async function expireMarketplaceReservations(pool) {
  const result = await pool.query(`
    WITH expired AS (
      UPDATE klik_marketplace_orders
      SET status='cancelled',tracking_note='Demande expirée après 48 heures sans réponse du vendeur.',reservation_expires_at=NULL,stock_reserved=false,updated_at=now()
      WHERE status='pending' AND stock_reserved=true AND reservation_expires_at IS NOT NULL AND reservation_expires_at<=now()
      RETURNING listing_id,quantity
    ), totals AS (
      SELECT listing_id,sum(quantity)::int AS quantity FROM expired GROUP BY listing_id
    ), restored AS (
      UPDATE klik_marketplace_listings l
      SET stock_quantity=LEAST(10000,l.stock_quantity+t.quantity),
          availability=CASE WHEN l.availability='sold' THEN 'sold' WHEN l.stock_quantity+t.quantity>0 THEN 'available' ELSE 'reserved' END,
          updated_at=now()
      FROM totals t WHERE l.id=t.listing_id
      RETURNING l.id
    )
    SELECT (SELECT count(*)::int FROM expired) AS expired_count,
           (SELECT count(*)::int FROM restored) AS restored_count
  `);
  return result.rows[0] || { expired_count: 0, restored_count: 0 };
}

module.exports = { registerMarketplace, migrateMarketplace, expireMarketplaceReservations };
