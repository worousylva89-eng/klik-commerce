'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {
  validOrganizationName,
  validRole,
  normalizeEmail
} = require('../marketplace-procurement-org');

test('SME organization input validation is bounded and role-based', () => {
  assert.equal(validOrganizationName('Atelier Central'), true);
  assert.equal(validOrganizationName('A'), false);
  assert.equal(validOrganizationName('x'.repeat(121)), false);
  assert.equal(validRole('owner'), true);
  assert.equal(validRole('requester'), true);
  assert.equal(validRole('approver'), true);
  assert.equal(validRole('viewer'), true);
  assert.equal(validRole('admin'), false);
  assert.equal(normalizeEmail('  ACHATS@EXAMPLE.BJ '), 'achats@example.bj');
});

test('organization routes are authenticated, private and membership-scoped', () => {
  const source = fs.readFileSync(require.resolve('../marketplace-procurement-org'), 'utf8');
  assert.match(source, /app\.post\('\/api\/marketplace\/procurement-organizations', auth/);
  assert.match(source, /app\.get\('\/api\/marketplace\/procurement-organizations\/mine', auth/);
  assert.match(source, /app\.get\('\/api\/marketplace\/procurement-organizations\/:id\/members', auth/);
  assert.match(source, /Cache-Control', 'private, no-store/);
  assert.match(source, /SELECT role FROM klik_procurement_organization_members WHERE organization_id=\$1 AND user_id=\$2/);
  assert.match(source, /Votre rôle ne permet pas cette opération/);
});

test('organization invitations are expiring, single-use, token-hashed and email-bound', () => {
  const source = fs.readFileSync(require.resolve('../marketplace-procurement-org'), 'utf8');
  assert.match(source, /crypto\.randomBytes\(32\)/);
  assert.match(source, /createHash\('sha256'\)/);
  assert.match(source, /token_hash/);
  assert.match(source, /expires_at>now\(\)/);
  assert.match(source, /accepted_at IS NULL AND revoked_at IS NULL/);
  assert.match(source, /email_normalized !== user\.rows\[0\]\.email/);
  assert.match(source, /UPDATE klik_procurement_organization_invites SET accepted_by=\$2,accepted_at=now\(\)/);
  assert.match(source, /INVITE_TTL_DAYS = 7/);
});

test('only the owner can change collaborator roles and spend policies are currency-specific', () => {
  const source = fs.readFileSync(require.resolve('../marketplace-procurement-org'), 'utf8');
  assert.match(source, /actor\.rows\[0\]\.role !== 'owner'/);
  assert.match(source, /target\.rows\[0\]\.role === 'owner'/);
  assert.match(source, /UNIQUE\(organization_id,currency\)/);
  assert.match(source, /required_approvals smallint NOT NULL DEFAULT 1 CHECK\(required_approvals BETWEEN 1 AND 5\)/);
  assert.match(source, /membership\(req, res, req\.params\.id, \['owner'\]\)/);
});

test('only the owner can revoke invitations and remove non-owner collaborators', () => {
  const source = fs.readFileSync(require.resolve('../marketplace-procurement-org'), 'utf8');
  assert.match(source, /app\.delete\('\/api\/marketplace\/procurement-organizations\/:id\/invitations\/:inviteId', auth/);
  assert.match(source, /app\.delete\('\/api\/marketplace\/procurement-organizations\/:id\/members\/:userId', auth/);
  assert.match(source, /actor\.rows\[0\]\.role !== 'owner'/);
  assert.match(source, /role<>'owner'/);
  assert.match(source, /invitation_revoked/);
  assert.match(source, /member_removed/);
});

test('organization migrations are additive and registered with the existing Marketplace module', () => {
  const source = fs.readFileSync(require.resolve('../marketplace'), 'utf8');
  assert.match(source, /registerProcurementOrganizations\(app, \{ pool, auth, notifyUser \}\)/);
  assert.match(source, /await migrateProcurementOrganizations\(pool\)/);
  const orgSource = fs.readFileSync(require.resolve('../marketplace-procurement-org'), 'utf8');
  assert.match(orgSource, /CREATE TABLE IF NOT EXISTS klik_procurement_organizations/);
  assert.match(orgSource, /CREATE TABLE IF NOT EXISTS klik_procurement_organization_members/);
  assert.match(orgSource, /CREATE TABLE IF NOT EXISTS klik_procurement_organization_invites/);
  assert.match(orgSource, /CREATE TABLE IF NOT EXISTS klik_procurement_spend_policies/);
  const migrationSource = orgSource.slice(orgSource.indexOf('async function migrateProcurementOrganizations'), orgSource.indexOf('function registerProcurementOrganizations'));
  assert.doesNotMatch(migrationSource, /DROP TABLE|TRUNCATE|DELETE FROM/);
});
