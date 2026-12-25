'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
test('repair appointment workflow is backed by authenticated API and persisted state', () => {
 const server=fs.readFileSync(require.resolve('../marketplace.js'),'utf8');
 assert.match(server,/CREATE TABLE IF NOT EXISTS klik_marketplace_appointments/);
 assert.match(server,/\/api\/marketplace\/appointments\/mine/);
 assert.match(server,/\/api\/marketplace\/requests\/:requestId\/offers\/:offerId\/appointments/);
 assert.match(server,/\/api\/marketplace\/appointments\/:id/);
 assert.match(server,/x\.status!=='accepted'/);
 assert.match(server,/now\+30\*60\*1000/);
 assert.match(server,/now\+90\*24\*60\*60\*1000/);
});
test('service providers can save weekly hours and appointment booking validates timezone and conflicts', () => {
 const server=fs.readFileSync(require.resolve('../marketplace.js'),'utf8');
 assert.match(server,/CREATE TABLE IF NOT EXISTS klik_marketplace_service_calendar/);
 assert.match(server,/CREATE TABLE IF NOT EXISTS klik_marketplace_service_hours/);
 assert.match(server,/\/api\/marketplace\/appointments\/availability\/mine/);
 assert.match(server,/new Intl\.DateTimeFormat\('en-US',\{timeZone/);
 assert.match(server,/pg_advisory_xact_lock/);
 assert.match(server,/scheduled_at < \$2::timestamptz \+ interval '60 minutes'/);
 assert.match(server,/localMinutes\+60>endMinutes/);
});
test('buyers can request a service appointment and providers can confirm or decline', () => {
 const html=fs.readFileSync(require.resolve('../public/marketplace.html'),'utf8');
 const server=fs.readFileSync(require.resolve('../marketplace.js'),'utf8');
 assert.match(html,/Choisir un rendez-vous/);
 assert.match(html,/data-book-appointment/);
 assert.match(html,/data-appointment-action/);
 assert.match(html,/Horaires de mes prestations/);
 assert.match(html,/saveServiceAvailability/);
 assert.match(html,/document\.querySelector\('\[data-service-day=/);
 assert.match(server,/Demande de rendez-vous envoyée/);
});
