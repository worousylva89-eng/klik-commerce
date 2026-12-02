# KLIK — Connected multi-merchant MVP

KLIK aims to help small merchants create a public storefront, share a link, accept orders without requiring customers to register, and manage sales.

## Connected MVP (pilot)
- Node.js/Express API and responsive web interface
- PostgreSQL shared database
- Merchant accounts, password hashing, session cookies
- Merchant-scoped products and orders
- Public storefront URL: /s/<slug>
- Basket and server-side order validation
- Order reference and status management
- JSON export of merchant catalogue and orders
- Request rate limits for authentication and checkout
- Render free hosting configuration

## Pilot restrictions — do not treat as production-ready
- Email verification and password recovery are not implemented.
- Email/SMS notifications to merchants are not implemented.
- Payments, stock control, refunds, shipping, invoicing, and taxation are not implemented.
- No independent security audit yet.
- Render free resources can sleep and free database storage has an expiry; arrange backups and migration before using real commercial records.
- Test tenant isolation, restore process, abusive checkout, cookies, and signup/login before onboarding merchants.

## URLs
- Main connected app: https://klik-api-1wij.onrender.com/
- Old demo URL redirects to the connected app: https://klik-commerce.onrender.com/
- Health endpoint: https://klik-api-1wij.onrender.com/api/healthz

## Local setup
Use Node.js 20+, PostgreSQL, DATABASE_URL and SESSION_SECRET, then run npm install and npm start.


## TURN relay configuration
KLIK supports short-lived TURN credentials from Turnix. Create a free Turnix project/API token and add it to the Render service as the secret environment variable `TURNIX_API_TOKEN`. The token stays server-side; KLIK requests 1-hour ICE credentials from `https://turnix.io/api/v1/credentials/ice` for each call setup and forwards the caller IP. Without this secret, calls use STUN only and relay is not active. See https://turnix.io/docs/getting-started/quickstart.

## Commerce chat encryption and key recovery
New buyer/seller messages are encrypted in the browser with AES-GCM content keys wrapped per registered participant device using ECDH P-256 and HKDF-SHA-256. The server stores ciphertext and generic placeholders only. Existing commerce messages remain legacy plaintext and are marked as such. New participant devices receive only messages encrypted after their registration. Merchant recovery files are encrypted with a user passphrase (PBKDF2-SHA-256 + AES-GCM); keep the file and passphrase separately. Recovery cannot restore old message envelopes unless the recovery device was already registered when those messages were sent.
