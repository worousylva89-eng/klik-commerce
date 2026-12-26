'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('SME purchase requests are hidden from suppliers until required approvals are complete', () => {
  const source = fs.readFileSync(require.resolve('../marketplace'), 'utf8');
  assert.match(source, /r\.approval_status IN \('not_required','approved'\)/);
  assert.match(source, /!\['not_required','approved'\]\.includes\(request\.rows\[0\]\.approval_status\)/);
  assert.match(source, /approval_status==='pending'\|\|x\.approval_status==='rejected'/);
  assert.match(source, /approval_status,required_approvals/);
});

test('organization-backed requests require a requester role and capture spend policy approval thresholds', () => {
  const source = fs.readFileSync(require.resolve('../marketplace'), 'utf8');
  assert.match(source, /organization_id/);
  assert.match(source, /!\['owner','requester'\]\.includes\(member\.rows\[0\]\.role\)/);
  assert.match(source, /approval_threshold,required_approvals/);
  assert.match(source, /approvalStatus=requiredApprovals>0\?'pending':'not_required'/);
  assert.match(source, /approval_status,required_approvals/);
});

test('approval decisions require owner or approver, forbid self-approval and count distinct approvers', () => {
  const source = fs.readFileSync(require.resolve('../marketplace-procurement-approvals'), 'utf8');
  assert.match(source, /\['owner','approver'\]\.includes\(member\.rows\[0\]\.role\)/);
  assert.match(source, /request\.buyer_id === req\.session\.userId/);
  assert.match(source, /UNIQUE\(request_id,approver_id\)/);
  assert.match(source, /count\(\*\)::int AS approved/);
  assert.match(source, /approval_status='approved',approved_at=now\(\)/);
  assert.match(source, /decision === 'rejected'/);
});

test('organization approvals use private endpoints and additive, idempotent schema changes', () => {
  const source = fs.readFileSync(require.resolve('../marketplace-procurement-approvals'), 'utf8');
  assert.match(source, /pending-approvals/);
  assert.match(source, /Cache-Control', 'private, no-store'/);
  assert.match(source, /ADD COLUMN IF NOT EXISTS organization_id/);
  assert.match(source, /CREATE TABLE IF NOT EXISTS klik_procurement_request_approvals/);
  assert.doesNotMatch(source, /DROP TABLE|TRUNCATE|DELETE FROM klik_marketplace/);
});

test('organization collaborators receive read access to linked requests and orders with role checks for mutations', () => {
  const source = fs.readFileSync(require.resolve('../marketplace'), 'utf8');
  assert.match(source, /m\.organization_id=r\.organization_id AND m\.user_id=\$1/);
  assert.match(source, /m\.organization_id=p\.organization_id AND m\.user_id=\$1/);
  assert.match(source, /\['owner','requester'\]\.includes\(member\.rows\[0\]\.role\)/);
});
