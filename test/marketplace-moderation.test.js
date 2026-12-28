'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {registerMarketplaceModeration}=require('../marketplace-moderation');

function harness(){
 const routes={};const statements=[];
 const client={query:async(sql,params=[])=>{statements.push({sql,params});if(/^SELECT id,title/.test(sql.trim()))return {rowCount:1,rows:[{id:'listing-id',title:'Offre test'}]};return {rowCount:1,rows:[{id:'listing-id'}]}},release(){}};
 const pool={query:async(sql)=>{statements.push({sql});return {rowCount:0,rows:[]}},connect:async()=>client};
 const app={get:(path,...handlers)=>routes['GET '+path]=handlers,post:(path,...handlers)=>routes['POST '+path]=handlers};
 const admin=(req,res,next)=>next();
 registerMarketplaceModeration(app,{pool,admin});
 return {routes,statements};
}
function response(){return {statusCode:200,body:null,set(){return this},status(n){this.statusCode=n;return this},json(v){this.body=v;return this}}}
test('moderation queue is registered behind the admin middleware and filters pending posts',async()=>{
 const h=harness(),handlers=h.routes['GET /api/marketplace/admin/moderation/queue'];
 assert.equal(handlers.length,2);
 let next=false;handlers[0]({},response(),()=>{next=true});assert.equal(next,true);
 const res=response();await handlers[1]({},{...res,json(v){res.body=v;return this},set(){return this}});
 assert.ok(h.statements.some(x=>x.sql.includes("l.status='pending'")));
 assert.ok(h.statements.some(x=>x.sql.includes("r.moderation_status='pending'")));
});
test('reject requires a reason before opening a database transaction',async()=>{
 const h=harness(),handler=h.routes['POST /api/marketplace/admin/moderation/:kind/:id/:decision'][1],res=response();
 await handler({params:{kind:'listing',id:'listing-id',decision:'reject'},body:{note:'no'}},res);
 assert.equal(res.statusCode,400);
 assert.equal(h.statements.length,0);
});
test('approving a buyer request changes moderation status without bypassing company approvals',async()=>{
 const h=harness(),handler=h.routes['POST /api/marketplace/admin/moderation/:kind/:id/:decision'][1],res=response();
 await handler({params:{kind:'request',id:'request-id',decision:'approve'},body:{},session:{userId:'admin-id'}},res);
 const update=h.statements.find(x=>x.sql.includes("SET moderation_status='approved'"));
 assert.ok(update);
 assert.equal(update.sql.includes('approval_status='),false);
 assert.ok(h.statements.some(x=>x.sql.includes('INSERT INTO klik_marketplace_moderation_events')));
 assert.equal(res.statusCode,200);
});
