# KLIK PME Procurement — operational security notes

## Supplier evidence encryption

Supplier evidence is stored in PostgreSQL as AES-256-GCM ciphertext. The application does not create public document URLs. Document downloads are authenticated, private, marked `no-store`, and sent as attachments with `nosniff`.

The application accepts PDF, JPEG and PNG files only, checks their file signatures, limits each file to 5 MiB and limits each supplier dossier to 10 files.

Before enabling uploads in any environment, configure `KLIK_PROCUREMENT_DOCS_KEY` as a 32-byte key encoded as either:
- 64 hexadecimal characters, or
- Base64 encoding of exactly 32 bytes.

Generate a key locally with `openssl rand -base64 32` or `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Put the value directly into the environment's secret manager. Never commit it, paste it into source code, or send it in chat.

**Key continuity is mandatory.** Back up the key separately from the database. If the key is lost or rotated without re-encrypting existing documents, those documents cannot be decrypted. A key rotation procedure and a tested backup/restore exercise are required before production use.

## Verification policy

A supplier profile is not publicly visible as verified until:
1. the supplier submits its profile and at least one supporting document;
2. an administrator downloads and examines the private evidence;
3. the administrator marks at least one document as accepted; and
4. the administrator explicitly verifies the profile.

Rejecting a document on an already verified profile downgrades the profile to draft, removing its public verified status. The public supplier endpoint exposes only verified business name, legal name, sector, country and optional website; registration numbers and evidence remain private.

Every supplier upload is now sent to ClamAV through its `INSTREAM` protocol before encryption or database storage. The upload is accepted only when the scanner explicitly returns `stream: OK`; a detection is rejected, and a missing/unreachable/timed-out scanner blocks the upload with a service-unavailable response. There is no manual-review bypass for an unscanned file.\n\nConfigure `KLIK_CLAMD_HOST` with the private hostname of a ClamAV daemon and optionally `KLIK_CLAMD_PORT` (default `3310`). The daemon must be reachable only over the private service network, must have current virus definitions, and must support the ClamAV `INSTREAM` protocol. Do not expose the daemon publicly. Before production activation, verify definition updates, scanner health monitoring, timeout behavior, and an EICAR test file in a non-production environment. Without these settings, supplier document uploads intentionally remain unavailable.

## Administrator access

Supplier verification routes use the existing Marketplace administrator middleware. The environment must have both `KLIK_ADMIN_EMAIL` and `KLIK_ADMIN_USER_ID` set to the same verified administrator account. Do not grant this access until the intended account is verified.

## SME approval policy

- A request attached to an organization is hidden from the supplier discovery feed while approval is pending.
- The request creator cannot approve their own request.
- Distinct approvers are recorded uniquely; a rejection closes the request.
- The spend threshold is evaluated within the request/invoice currency. No cross-currency conversion is performed.
- Supplier invoice approval for an organization requires the configured number of distinct approvals when the invoice total exceeds the currency threshold.
- Purchase-order acceptance does not trigger payment.

## Rollout boundary

These changes are development-branch work. Do not run migrations against production or deploy the supplier upload routes until the test database migration, key handling, access-control tests, two-account workflow and file restore procedure have been validated.
