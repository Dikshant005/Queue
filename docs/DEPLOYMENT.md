# FLOWGUARD Deployment Guide (Render + Vercel + Managed PostgreSQL)

This guide covers native cloud deployment for **FLOWGUARD**:
- **Backend API:** Render native Node.js Web Service (`backend/`)
- **Dashboard:** Vercel Vite static SPA (`dashboard/`)
- **Database:** External Managed PostgreSQL (RDS, Neon, Supabase, Render PostgreSQL, or Cloud SQL)
- **Customer App:** Flutter Android application (`frontend/`) consuming the deployed Render backend API URL

---

## 1. Environment Strategy (Staging vs Production)

Maintain completely isolated environments with separate databases, secrets, Render services, and Vercel environments:

| Layer | Staging | Production |
| --- | --- | --- |
| **PostgreSQL** | Dedicated staging database (`flowguard_staging`) | Dedicated production database (`flowguard_prod`, automated backups + PITR) |
| **Render Backend** | Staging Web Service (e.g. from `staging` branch or PR/staging deploy) | Production Web Service (from protected release/main branch) |
| **Vercel Dashboard** | Vercel Preview / Staging environment pointing `VITE_API_BASE_URL` to staging Render API | Vercel Production environment pointing `VITE_API_BASE_URL` to production Render API |
| **Flutter Android** | Build pointing `--dart-define=API_BASE_URL=...` to staging Render API | Release build pointing `--dart-define=API_BASE_URL=...` to production Render API |

Never share `JWT_SECRET`, `OTP_SECRET`, `DATABASE_URL`, or SMS provider quotas between staging and production.

---

## 2. Managed PostgreSQL (Neon) Setup & Migrations

1. Provision a PostgreSQL instance (e.g. Neon PostgreSQL 16+ with TLS required).
2. Obtain **both** Neon connection strings with SSL enforced (`?sslmode=require`):
   - **Pooled URL (`DATABASE_URL`)**: Neon `-pooler` endpoint used by the Express runtime (`src/lib/prisma.ts`) for application queries.
   - **Direct URL (`DIRECT_URL`)**: Neon direct non-pooled endpoint used strictly by Prisma CLI (`prisma7.config.ts`) for `prisma migrate` commands (advisory locks and DDL require a non-pooled session). Missing `DIRECT_URL` causes Prisma CLI migration commands to fail immediately without falling back to `DATABASE_URL`.
3. Apply Prisma schema migrations from a controlled CI step or administrator workstation **targeting `DIRECT_URL` for the intended environment only** (never the local dev `flowguard` database):

```sh
cd backend
npx prisma migrate deploy --config prisma7.config.ts
```

4. **Backup & Recovery**:
   - Enable automated daily snapshots and Point-in-Time Recovery (PITR) before staging beta or production launch.
   - Test a restore drill into an isolated database and verify schema/table integrity before go-live.

---

## 3. Backend on Render (Native Node.js Web Service)

1. Connect the GitHub repository in Render (`New +` -> `Web Service`).
2. Configure service settings:
   - **Root Directory:** `backend`
   - **Runtime:** `Node` (Node 22 recommended; matches `node:22` ESM + native `fetch` support)
   - **Build Command:** (includes `--include=dev` so `NODE_ENV=production` does not omit `typescript`, `prisma`, and `@types/*` packages needed at build time)
     ```sh
     npm ci --include=dev && npx prisma generate --schema prisma/schema.prisma && npm run build
     ```
   - **Start Command:**
     ```sh
     node dist/src/index.js
     ```
   - **Health Check Path:** `/health/ready`

3. Configure Render **Environment Variables** (all validated at boot by `validateRuntimeEnvironment()`):

| Variable | Value / Guidance |
| --- | --- |
| `NODE_ENV` | `production` |
| `PORT` | Injected automatically by Render; `index.ts` listens on `process.env.PORT` bound to all interfaces (`0.0.0.0` / `::`). |
| `SHUTDOWN_TIMEOUT_MS` | `10000` (bounded graceful drain timeout for Render `SIGTERM` restarts/deploys). |
| `DATABASE_URL` | External managed PostgreSQL **pooled** URI used by backend runtime (`postgresql://...-pooler...?sslmode=require`). |
| `DIRECT_URL` | External managed PostgreSQL **direct (non-pooled)** URI required by Prisma CLI migrations (`postgresql://...?sslmode=require`). Recommended on Render if running pre-deploy migrations; never falls back to `DATABASE_URL`. |
| `JWT_SECRET` | Cryptographically random secret (`>= 32` chars, distinct from `OTP_SECRET`, no placeholders). |
| `JWT_EXPIRES_IN` | `15m` |
| `REFRESH_TOKEN_EXPIRES_IN` | `30d` |
| `OTP_SECRET` | Cryptographically random HMAC secret (`>= 32` chars, distinct from `JWT_SECRET`). |
| `OTP_EXPIRY` | `5` |
| `OTP_RESEND_COOLDOWN_SECONDS` | `30` |
| `OTP_PROVIDER` | `textplate` |
| `OTP_TEST_MODE` | `false` (startup fails if `true` in production). |
| `TEXTPLATE_API_TOKEN` | Your Textplate API token. |
| `TEXTPLATE_OTP_TEMPLATE_ID` | Your approved Textplate OTP template ID. |
| `TEXTPLATE_TRIAL_MAX_SENDS` | Positive integer quota cap matching your Textplate plan. |
| `CORS_ORIGINS` | Exact Vercel HTTPS origins, comma-separated without trailing slashes or `*` (e.g. `https://<your-vercel-domain>`). Note: mobile Flutter Android requests omit `Origin` and work without listing mobile schemes in `CORS_ORIGINS`. |
| `TRUST_PROXY` | `1` (Render routes external HTTPS traffic through its proxy tier and sets `X-Forwarded-For`). |
| `NO_SHOW_WORKER_ENABLED` | `true` (run on a single backend instance or coordinate via DB advisory locks cleanly). |
| `NOTIFICATION_WORKER_ENABLED` | `true` (note FCM push credentials are needed if live push notifications are enabled). |

4. **Health, Readiness & Graceful Shutdown**:
   - Render checks `/health/ready`: returns `200 { "status": "ready", "checks": { "database": "connected" } }` when PostgreSQL responds within 3s, and `503` if degraded or draining.
   - `/health/live` returns `200` independently of database state.
   - On Render deploy/scale-down (`SIGTERM`), the backend flips `/health/ready` to `503`, closes idle sockets, drains active requests within `SHUTDOWN_TIMEOUT_MS`, stops background workers, and closes both Prisma and `pg.Pool`.

> **Single-instance note:** Auth/OTP rate limiting is currently in-process memory. Before scaling Render horizontally (`> 1` instance), configure edge rate limiting (e.g., Cloudflare/WAF) or add a shared Redis rate-limit store.

---

## 4. Dashboard on Vercel (Vite SPA)

1. Import the GitHub repository in Vercel (`Add New...` -> `Project`).
2. Configure project settings:
   - **Root Directory:** `dashboard`
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build` (default Vite/package script `tsc -b && vite build`)
   - **Output Directory:** `dist`
3. SPA routing is handled by [dashboard/vercel.json](../dashboard/vercel.json), rewriting non-file routes cleanly to `/index.html` so deep-linking (`/queue`, `/appointments`, `/businesses`, `/admin`) works on refresh.
4. Set Vercel **Environment Variables** separately for **Preview** (staging) and **Production**:
   - `VITE_API_BASE_URL` = `https://<your-render-backend-service>/api/v1` (no trailing slash).
   - **Never put backend secrets in Vercel `VITE_*` variables** (all `VITE_*` values are compiled into browser JavaScript).
5. Trigger a Vercel redeploy whenever `VITE_API_BASE_URL` changes (Vite inlines it at build time), and verify the exact Vercel domain is listed in Render's `CORS_ORIGINS`.

---

## 5. Safe Local Pre-Deploy Verification

```sh
# Backend compile, build, and non-DB unit tests
npm --prefix backend run typecheck
npm --prefix backend run build
npm --prefix backend run test:unit

# Dashboard build, lint, and tests
npm --prefix dashboard run build
npm --prefix dashboard run lint
npm --prefix dashboard test
```
