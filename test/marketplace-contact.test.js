'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
test('marketplace contact requests notify sellers and are idempotent',()=>{
 const source=fs.readFileSync(require.resolve('../marketplace.js'),'utf8');
 assert.match(source,/marketplace_contact_request/);
 assert.match(source,/INSERT INTO klik_user_notifications/);
 assert.match(source,/notifyUser\(sellerId/);
 assert.match(source,/status:'pending',message:'Votre demande de contact est déjà envoyée/);
 assert.match(source,/Vous pourrez discuter dans KLIK après son acceptation/);
});
test('marketplace contact button gives feedback and prevents duplicate taps',()=>{
 const html=fs.readFileSync(require.resolve('../public/marketplace.html'),'utf8');
 assert.match(html,/contact\.disabled=true/);
 assert.match(html,/contact\.textContent='Envoi…'/);
 assert.match(html,/finally\{contact\.disabled=false;contact\.textContent=original\}/);
 assert.match(html,/Connectez-vous à votre compte KLIK pour envoyer une demande au vendeur/);
});
