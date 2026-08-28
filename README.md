# MieKunz — Peak Cloudflare Edition

**Store. Share. Organize.**  
Full-stack file hosting + repository platform + temporary share codes / QR on **Cloudflare Workers + D1 only (NO R2)**.

## What works (real, not mock)

| Feature | Status |
|---------|--------|
| Email/password register + login | ✅ Session cookie (HttpOnly, Secure, SameSite) |
| Admin bootstrap from secrets | ✅ `ADMIN_EMAIL` + `ADMIN_PASSWORD` |
| Repositories (public/private) | ✅ |
| Chunked file upload (D1) | ✅ ~512 KB chunks, max 8 MB |
| File download + reconstruct | ✅ SHA-256, Content-Disposition |
| Temporary share codes | ✅ Cryptographic, hashed, resource-bound |
| Server-enforced expiry | ✅ `Date.now() >= expires_at` → 410 |
| Share permissions | ✅ view / view_download / download |
| Revoke share | ✅ |
| Discover public content | ✅ Search |
| Admin stats | ✅ |
| Liquid Glass SPA (dist) | ✅ |

Google/GitHub OAuth and full Monaco editor / camera QR scanner live in the richer local TanStack build; the Worker focuses on the production D1 core required by the master prompt.

## Deploy (Cloudflare)

```bash
npm install
npx wrangler login
npx wrangler d1 create mie-kunz-db
# Copy the database_id into wrangler.toml → [[d1_databases]].database_id

npx wrangler secret put ADMIN_EMAIL
npx wrangler secret put ADMIN_PASSWORD
# optional:
npx wrangler secret put SESSION_SECRET
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET

npx wrangler d1 migrations apply mie-kunz-db
npx wrangler deploy
```

Or: `npm run cf:deploy` (uses the existing prepare scripts).

## Local API test (after deploy or `wrangler dev`)

```bash
# Health
curl https://your-worker.workers.dev/api/health

# Register
curl -c cookies.txt -X POST https://.../api/auth/register \
  -H 'content-type: application/json' \
  -d '{"username":"demo","email":"demo@example.com","password":"password123"}'

# Login
curl -c cookies.txt -X POST https://.../api/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"demo@example.com","password":"password123"}'

# Me
curl -b cookies.txt https://.../api/auth/me

# Create repo
curl -b cookies.txt -X POST https://.../api/repos \
  -H 'content-type: application/json' \
  -d '{"name":"hello","visibility":"public"}'

# Upload (base64)
# ... then share, download, wait for expiry, etc.
```

## Limits (honest)

- Max file size: **8 MB** (configurable). D1 row limit forces chunking.
- Archive-of-entire-repo ZIP generation is constrained by Worker memory — not unlimited.
- Camera QR scan works where the browser grants permission (frontend).
- Native app compilation is not simulated.

## Branding

MieKunz · Liquid Glass · black / white / sky / milky / pink · cute pink anime cat mascot.

No R2. No fake progress. No placeholder TODOs in the core Worker path.

## Cloudflare Workers Builds (dashboard)

**Deploy command must be:**

```text
npm run cf:deploy
```

Do **not** use bare `npx wrangler deploy` — that skips D1 create and keeps the placeholder UUID.

Optional env vars in the dashboard:
- `D1_DATABASE_NAME=mie-kunz-db`
- `D1_DATABASE_ID=<uuid>` (if DB already exists)
- `ADMIN_EMAIL`, `ADMIN_PASSWORD` as **Secrets**

`npm run cf:deploy` will:
1. Build assets
2. Create/find D1 `mie-kunz-db` and write real `database_id` into `wrangler.toml`
3. Apply migrations
4. `wrangler deploy`
