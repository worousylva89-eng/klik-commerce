# KLIK phase 2 — multi-merchant connected MVP
The next implementation introduces a Node/Express API, Render PostgreSQL, session-based login, merchant isolation through ownership checks, server-side product pricing during checkout, transactional orders/items, public store routes, and order status management.

## Important pilot limitations
- No email verification or password reset yet.
- No automatic seller/customer email/SMS notifications.
- No stock/inventory reservation, payments, refunds, shipping, receipts, or tax features.
- Free Render PostgreSQL is temporary and may expire; free web service can sleep.
- This is an MVP/pilot, not security-audited or suitable for sensitive data.
- Validate backup/restore, cross-merchant access isolation, session expiry, abuse controls, and test checkout before onboarding real users.
