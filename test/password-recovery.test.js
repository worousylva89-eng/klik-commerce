'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

test('password recovery supports phone OTP and real email only, not synthetic phone emails',()=>{
 const server=fs.readFileSync(require.resolve('../server.js'),'utf8');
 assert.match(server,/app\.post\('\/api\/auth\/recovery\/request'/);
 assert.match(server,/email NOT LIKE '%@phone\.klik\.invalid'/);
 assert.match(server,/robaseRequest\('otp\/send'/);
 assert.match(server,/RESEND_API_KEY/);
 assert.match(server,/RESEND_FROM_EMAIL/);
});
test('password recovery uses expiring single-use credentials and invalidates sessions',()=>{
 const server=fs.readFileSync(require.resolve('../server.js'),'utf8');
 assert.match(server,/randomBytes\(32\)/);
 assert.match(server,/interval '30 minutes'/);
 assert.match(server,/interval '10 minutes'/);
 assert.match(server,/token_hash/);
 assert.match(server,/DELETE FROM klik_sessions WHERE sess->>'userId'=\$1/);
 assert.match(server,/DELETE FROM klik_email_password_recovery WHERE user_id=\$1/);
 assert.match(server,/DELETE FROM klik_phone_password_recovery WHERE user_id=\$1/);
});
test('password recovery cannot reset the protected administrator account or bypass MFA',()=>{
 const server=fs.readFileSync(require.resolve('../server.js'),'utf8');
 assert.match(server,/function isProtectedAdminAccount/);
 assert.match(server,/if\(isProtectedAdminAccount\(\{id:row\.user_id,email:row\.email\}\)\)/);
 assert.match(server,/Ce compte nécessite sa procédure de sécurité administrateur/);
 assert.match(server,/adminMfaVerified=true/);
});
test('password recovery remains implemented but its unavailable entry point stays hidden',()=>{
 const app=fs.readFileSync(require.resolve('../public/app.js'),'utf8');
 assert.doesNotMatch(app,/id="forgotPassword"/);
 assert.doesNotMatch(app,/\$\('#forgotPassword'\)\.addEventListener/);
 const html=fs.readFileSync(require.resolve('../public/index.html'),'utf8');
 assert.match(html,/app\.js\?v=klik-product-name-currency-guidance-20261229-1/);
 const sw=fs.readFileSync(require.resolve('../public/sw.js'),'utf8');
 assert.match(sw,/klik-shell-v142-product-name-currency-guidance/);
 assert.match(app,/id="recoveryContinue" class="btn onboard-submit" type="button"/);
 assert.match(app,/\$\('#recoveryContinue'\)\.addEventListener\('click',\(\)=>\{\$\('#recoveryRequestForm'\)\.requestSubmit\(\)\}\)/);
 assert.match(app,/showPasswordRecovery/);
 assert.match(app,/\/auth\/recovery\/verify-phone/);
 assert.match(app,/\/auth\/recovery\/reset-email/);
 assert.match(app,/password-reset/);
});
test('administrator MFA code field stays hidden until the server issues a challenge',()=>{
 const app=fs.readFileSync(require.resolve('../public/app.js'),'utf8');
 assert.match(app,/id="loginTwoFactorRow" hidden style="display:none"/);
 assert.match(app,/loginTwoFactorRow'\)\.style\.display='grid'/);
 assert.match(app,/row\.style\.display='none'/);
 assert.match(app,/adminMfaChallenge=true/);
});


test('product name offers brand suggestions while allowing free text',()=>{
 const app=fs.readFileSync(require.resolve('../public/app.js'),'utf8');
 assert.match(app,/list="productBrandSuggestions"/);
 assert.match(app,/<datalist id="productBrandSuggestions">/);
 assert.match(app,/<option value="Toyota">/);
 assert.match(app,/<option value="Mercedes-Benz">/);
 assert.match(app,/saisissez librement la marque et le modèle/);
 assert.match(app,/id="pn" list="productBrandSuggestions" required maxlength="150"/);
});
