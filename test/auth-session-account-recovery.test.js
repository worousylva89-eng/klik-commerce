'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('legacy seller accounts with an owned shop are restored to seller role', () => {
  const server = fs.readFileSync(require.resolve('../server.js'), 'utf8');
  const unlock = server.indexOf('DROP TRIGGER IF EXISTS klik_account_type_immutable ON klik_users');
  const repair = server.indexOf("UPDATE klik_users u SET account_type='seller'");
  const relock = server.indexOf('CREATE TRIGGER klik_account_type_immutable BEFORE UPDATE OF account_type');
  assert.ok(unlock >= 0 && unlock < repair && repair < relock, 'legacy repair must run only inside the migration window before the immutable-role trigger is restored');
  assert.match(server, /UPDATE klik_users u SET account_type='seller' WHERE u\.account_type IS DISTINCT FROM 'seller' AND EXISTS \(SELECT 1 FROM klik_shops s WHERE s\.owner_id=u\.id\)/);
});

test('phone login accepts canonical and legacy stored phone formats without ambiguous matches', () => {
  const server = fs.readFileSync(require.resolve('../server.js'), 'utf8');
  assert.match(server, /const digits=phone\.slice\(1\),legacyDigits=\[digits,'00'\+digits\]/);
  assert.match(server, /if\(!r\.rowCount\)\{r=await pool\.query\("select \* from klik_users where regexp_replace/);
  assert.match(server, /if\(r\.rowCount>1\)r=\{rowCount:0,rows:\[\]\}/);
});

test('login and registration persist regenerated sessions before confirming success', () => {
  const server = fs.readFileSync(require.resolve('../server.js'), 'utf8');
  assert.ok(server.includes("req.session.save(saveError=>{if(saveError)return res.status(500).json({error:'Session indisponible'});res.set('Cache-Control','no-store');res.json({user:publicUser(r.rows[0])})"));
  assert.ok(server.includes("req.session.userId=u.rows[0].id;req.session.save(saveError=>"));
});

test('current-user endpoint is not cached between buyer and seller sessions', () => {
  const server = fs.readFileSync(require.resolve('../server.js'), 'utf8');
  assert.match(server, /app\.get\('\/api\/me',auth,async\(req,res\)=>\{[\s\S]*?res\.set\('Cache-Control','no-store'\);res\.json\(\{user:publicUser/);
});


test('successful login renders with the user returned by the login response without a second /me request', () => {
  const app = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  assert.match(app, /if\(isStore&&user\)\{renderStorePage\(\);return\}await start\(result\.user\)/);
  assert.match(app, /async function start\(authenticatedUser=null\)[\s\S]*?user=authenticatedUser\|\|\(await Promise\.race\(\[api\('\/me'\)/);
});

test('startup errors after an authenticated login do not replace the login screen or erase form state', () => {
  const app = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  assert.match(app, /catch\(error\)\{console\.error\('KLIK app startup:',error\);if\(!authenticatedUser\)renderAuth\(\);else notice\(/);
});


test('main login screen handles the admin MFA challenge instead of restarting an unauthenticated session', () => {
  const app = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  assert.match(app, /if\(result\.requiresTwoFactor\)\{adminMfaChallenge=true;[\s\S]*?loginTwoFactorRow/);
  assert.match(app, /api\('\/auth\/admin\/verify-2fa',[\s\S]*?api\('\/me'\)[\s\S]*?start\(me\.user\)/);
  assert.doesNotMatch(app, /if\(result\.requiresTwoFactor\)\{await start\(\);return\}/);
  assert.match(app, /loginTwoFactorCode/);
});
