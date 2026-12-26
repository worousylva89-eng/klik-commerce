'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('public business builder is visible and guides visitors through three steps', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  assert.match(html, /id="openBusinessBuilder"/);
  assert.match(html, /id="businessBuilderPanel"/);
  assert.match(html, /data-business-step="1"/);
  assert.match(html, /data-business-step="2"/);
  assert.match(html, /data-business-step="3"/);
  assert.match(html, /businessBuilderNext/);
  assert.match(html, /businessBuilderBack/);
});

test('business builder creates a private workspace through the existing authenticated organization API', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  assert.match(html, /api\('\/marketplace\/procurement-organizations'/);
  assert.match(html, /country_code:\$\('businessBuilderCountry'\)\.value/);
  assert.match(html, /if\(!currentUser\)/);
  assert.match(html, /Connectez-vous à votre compte KLIK/);
  assert.match(html, /loadProcurementOrganizations\(\)/);
  assert.match(html, /Vous en êtes le propriétaire/);
});

test('business builder explains legal registration limits and does not activate payments', () => {
  const html = fs.readFileSync(require.resolve('../public/marketplace.html'), 'utf8');
  assert.match(html, /ne constitue pas une immatriculation légale/);
  assert.match(html, /aucun service externe ni paiement n’a été activé/);
  assert.match(html, /name="businessGoal"/);
});
