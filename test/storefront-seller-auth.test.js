'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('seller login from a public shop opens the seller workspace', () => {
  const app = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  assert.match(app, /const result=await api\('\/auth\/login'/);
  assert.match(app, /if\(isStore&&user\?\.accountType==='seller'\)\{location\.replace\('\/'\);return\}/);
  assert.match(app, /if\(isStore&&user\)\{renderStorePage\(\);return\}/);
});

test('login normalizes international phone formats before authentication', () => {
  const app = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  assert.match(app, /compact\.startsWith\('00'\)/);
  assert.match(app, /compact\.startsWith\('\+'\)/);
  assert.match(app, /loginCountry/);
});

test('public storefront always renders a visible, escaped shop name', () => {
  const app = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  assert.match(app, /class="shophero-name"/);
  assert.match(app, /visibility:visible!important/);
  assert.match(app, /color:#fff!important/);
  assert.match(app, /esc\(String\(shop\?\.name\|\|''\)\.trim\(\)\|\|'Boutique KLIK'\)/);
});
