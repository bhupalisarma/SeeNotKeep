# SeeNotKeep

Zero-knowledge ID sharing. Your browser watermarks an ID image (Aadhaar, PAN, passport…) with the
recipient's name and purpose, encrypts it, and uploads only the encrypted copy. You get a link that
works until the expiry you chose (for example 1 year for a landlord, 2 days for an Airbnb host) or
until its view limit is reached. You can revoke any link at any time and see who opened it.

- **Server never sees the document or the key.** The key lives only in the link's `#fragment`.
- **No accounts.** Owner rights (revoke, access log) are a random token kept in your browser.
- **Watermarked and metadata-free.** "For {recipient} · {purpose} · {date}" is drawn across the
  image; EXIF data such as GPS location is removed before encryption.

Contents: [Architecture](#architecture) · [Running locally](#running-locally) ·
[Running the tests](#running-the-tests) · [Deployment](#deployment) ·
[Environment variables](#environment-variables) · [API](#api) ·
[Security model](#security-model) · [Known limitations](#known-limitations)

## Architecture

```
 Owner's browser (Vercel SPA)                 Backend (Render, Docker)          Neon Postgres
 ──────────────────────────────               ────────────────────────          ─────────────
 pick image → upright, ≤2000 px,
 watermark, JPEG, strip metadata
 AES-GCM-256 encrypt (Web Crypto)
        │  ciphertext + IV + settings
        └──────────── POST /api/shares ──────▶ validate, store ───────────────▶ shares
        ◀──────── { id, manageToken } ───────┘
 link = https://app/s/{id}#{key}
 localStorage: { id, manageToken, … }   (never the key)

 Recipient's browser
 /s/{id}#{key}  (key stays in the browser)
        ├── GET  /api/s/{id} ─────────────────▶ status only (no view counted)
        └── POST /api/s/{id}/open  (on click) ─▶ atomic view count + access log ──▶ access_logs
            ◀──────── { iv, blob } ───────────┘
 decrypt locally → <img src="blob:…">

 cron-job.org ── GET /api/health every 10 min (keeps the free Render instance awake)
```

**Backend** (`backend/`): Spring Boot 4.2, Java 21, Maven wrapper. Spring MVC, Spring Data JPA,
Flyway (schema in `src/main/resources/db/migration`), Bucket4j rate limiting. An hourly cleanup
job (also run at startup) deletes the ciphertext of expired, revoked or used-up links and deletes
rows 30 days after expiry. Expiry is also checked on every request, because a sleeping free
instance may have missed the job.

**Frontend** (`frontend/`): React 19, Vite, TypeScript, react-router. Pages: `/` (create),
`/s/:id` (viewer), `/links` (my links, backup/restore). All crypto uses the browser's Web Crypto API.

```
backend/    Spring Boot API, Dockerfile
frontend/   React SPA, vercel.json, unit tests (src/**/*.test.ts), browser tests (e2e/)
CLAUDE.md   project brief
README.md
```

## Running locally

The project has no local database or Docker by design.

**Quickest: backend with an in-memory database** (Java 21; local only):
```bash
cd backend
./mvnw spring-boot:run -Plocal     # http://localhost:8080
```
The `local` Maven profile adds the H2 driver and `src/local/resources/application-local.properties`
(H2 in PostgreSQL mode, CORS for `http://localhost:5173`) and activates the `local` Spring profile.
Data is lost when the backend stops. Neither H2 nor that file is in the production jar or Docker
image, so production can't run on it. Use `http://localhost:5173` (not `127.0.0.1`) in the browser
so the CORS origin matches.

**Backend against a real Neon database** (a separate Neon **branch** for development is ideal;
branches are free and isolated):
```bash
cd backend
export DATABASE_URL='jdbc:postgresql://<neon-host>/<db>?sslmode=require'
export DB_USERNAME='<neon-user>'
export DB_PASSWORD='<neon-password>'
export FRONTEND_ORIGIN='http://localhost:5173'
./mvnw spring-boot:run          # http://localhost:8080, migrations run automatically
```
See [Converting Neon's connection string](#converting-neons-connection-string-to-jdbc) for the
URL format. Never commit these values.

**Frontend** (Node 24; `frontend/.nvmrc` pins it):
```bash
cd frontend
nvm use
npm install
cp .env.example .env.local      # VITE_API_BASE_URL=http://localhost:8080
npm run dev                     # http://localhost:5173
```

## Running the tests

No Docker and no local database are needed.

**Backend** (tests use H2 in PostgreSQL mode):
```bash
cd backend
./mvnw verify
```

**Frontend unit tests:**
```bash
cd frontend
nvm use
npm test
```

**Frontend browser (e2e) tests**, dev-only and not part of `npm test`:
```bash
cd frontend
nvm use
npx playwright install chromium   # first time only (downloads a headless Chromium)
npm run test:e2e
```
Playwright builds the app with `VITE_API_BASE_URL=https://api.test`, serves it with `vite preview`
on port 4173 using the **same security headers as production** (read from `vercel.json`), and
replaces the backend with an in-memory mock (`frontend/e2e/mockApi.ts`). The suite covers:
- **Create page** (`e2e/create.spec.ts`): photos tagged with EXIF orientations 1, 3, 6 and 8
  (plus GPS data) come out upright, both in a browser that applies EXIF orientation and in a
  simulated browser that ignores it. The upload is decrypted with the key from the link and checked
  to contain no EXIF, GPS, XMP or ICC data. Also checks the key never appears in any request.
- **Viewer** (`e2e/viewer.spec.ts`): create-then-view round trip; `/open` is not called until
  "View document" is clicked; the object URL is revoked when you leave the page; messages for
  expired, revoked, limit-reached and not-found links; invalid or missing keys; wrong key; network
  errors; the app works under the production Content-Security-Policy.
- **My links** (`e2e/links.spec.ts`): status, live countdown, views and access log; hold-to-revoke
  (a click or early release does nothing, a 1.2 s pointer or keyboard hold revokes); backup file
  contents (no decryption key); restore merge with dedupe and skipped invalid entries; rejecting a
  non-backup file; removing a link the server no longer has; the offline error with retry; at most
  4 status requests at a time; the empty state and the 404 page.
- **Redesigned screens** (`e2e/create-ui.spec.ts`, `ready.spec.ts`, `viewer-ui.spec.ts`): progress
  steps in order, "Location data removed" only after stripping, copy feedback, the stamp's real
  expiry date, every unavailable state, and `Retry-After` handling on 429.
- **Sweeps over every page and state** (`e2e/scenes.ts`):
  - `sweeps.spec.ts`: no WCAG 2.2 AA violations from [axe](https://github.com/dequelabs/axe-core)
    (`@axe-core/playwright`), no horizontal scroll at 390×844, and no animations or transitions
    with `prefers-reduced-motion: reduce`;
  - `keyboard.spec.ts`: every tab stop shows the focus ring, plus a keyboard-only create → copy →
    open → close → revoke run;
  - `perf.spec.ts`: no layout shift (CLS < 0.01), one preview redraw per typing pause, fonts
    preloaded from the same origin and downloaded once.

## Deployment

Order: **Neon → Render → Vercel → back to Render (CORS) → cron-job.org.** Free tiers of all four
are enough. Free-tier limits change; check each provider's current pricing page.

### 1. Neon (database)

1. Create a project at [neon.tech](https://neon.tech). Pick the region closest to where you will
   run the Render service.
2. Open **Connect** on the project dashboard and copy the connection string. Turn **off**
   "Connection pooling" first, so you get the *direct* host (without `-pooler` in the name).
   Flyway runs migrations at startup, and migrations should use a direct connection.
3. Convert it to JDBC format (next section).

The schema is created automatically by Flyway the first time the backend starts.

#### Converting Neon's connection string to JDBC

Neon gives a URL like:
```
postgresql://alex:AbC123xyz@ep-cool-river-a1b2c3d4.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require
             └user┘ └password┘ └──────────────────────── host ─────────────────────┘ └ db ─┘
```
Split it into three environment variables:

| Variable | Value |
|---|---|
| `DATABASE_URL` | `jdbc:postgresql://ep-cool-river-a1b2c3d4.ap-southeast-1.aws.neon.tech/neondb?sslmode=require` |
| `DB_USERNAME` | `alex` |
| `DB_PASSWORD` | `AbC123xyz` |

Rules:
- Replace `postgresql://` (or `postgres://`) with `jdbc:postgresql://`.
- Remove `user:password@`; they go in `DB_USERNAME` / `DB_PASSWORD`. Keeping them separate also
  means a password with special characters needs no URL-encoding.
- Keep `?sslmode=require`. Drop `channel_binding=require`; it's a libpq option name, not a JDBC
  one, and TLS is already enforced by `sslmode=require`.

### 2. Render (backend)

1. Push this repo to GitHub (or GitLab).
2. In [Render](https://render.com): **New → Web Service**, connect the repo.
3. Settings:
   - **Language / Runtime:** Docker
   - **Root Directory:** `backend`
   - **Dockerfile Path:** `./Dockerfile` (relative to the root directory)
   - **Instance type:** Free
   - **Region:** the same region as Neon, or the nearest one
   - **Health Check Path** (Advanced): `/api/health`
4. Environment variables (see [Render variables](#render-backend)): `DATABASE_URL`,
   `DB_USERNAME`, `DB_PASSWORD`, and `FRONTEND_ORIGIN`. You don't know the Vercel URL yet, so set
   `FRONTEND_ORIGIN` to a placeholder such as `https://example.invalid` and fix it in step 4.
   Do **not** set `PORT`; Render provides it.
5. Deploy. When it is live, check `https://<your-service>.onrender.com/api/health` returns
   `{"status":"UP"}`. The first build takes a few minutes; the Docker image is built on Render.

The image is a multi-stage build (Maven wrapper on a Java 21 JDK → Java 21 JRE, non-root user)
tuned for 512 MB. See the comments in `backend/Dockerfile`.

### 3. Vercel (frontend)

1. In [Vercel](https://vercel.com): **Add New → Project**, import the repo.
2. Settings:
   - **Root Directory:** `frontend`
   - **Framework Preset:** Vite (build command `npm run build`, output directory `dist`)
   - **Node.js Version** (Project Settings → Build and Deployment): 24.x
3. Environment variable (see [Vercel variables](#vercel-frontend)):
   `VITE_API_BASE_URL = https://<your-service>.onrender.com` (no trailing slash).
   The CSP in `frontend/vercel.json` only allows `https://seenotkeep-api.onrender.com`; if your
   service URL is different, update `connect-src` there to the same origin before deploying.
4. Deploy and note the production URL, e.g. `https://seenotkeep.vercel.app`.

`frontend/vercel.json` rewrites every path (including `/s/:id` and `/links`) to `index.html` and
sets security headers (Content-Security-Policy, `Referrer-Policy: no-referrer`, `X-Frame-Options`,
and more).

`VITE_API_BASE_URL` is baked in at build time, so **redeploy** after changing it.

### 4. Back to Render: allow the frontend origin (CORS)

Set `FRONTEND_ORIGIN` on Render to the exact Vercel production origin, for example
`https://seenotkeep.vercel.app` (scheme + host, no path, no trailing slash). Save; Render redeploys.

Only one origin is allowed. If you add a custom domain, set `FRONTEND_ORIGIN` to that domain
instead. Vercel *preview* deployments have different URLs and will be blocked by CORS; that is
intentional.

### 5. cron-job.org (keep the backend awake)

Free Render web services spin down after about 15 minutes without traffic, and the next request
waits for a cold start (often 30–60 s). A ping every 10 minutes prevents that.

1. Create a free account at [cron-job.org](https://cron-job.org).
2. **Create cronjob**:
   - **Title:** SeeNotKeep health
   - **URL:** `https://<your-service>.onrender.com/api/health`
   - **Execution schedule:** every 10 minutes
   - **Request method** (Advanced): GET
3. Enable failure notifications if you want an email when the backend is down, then save.
4. Check the job's history shows HTTP 200.

Notes:
- `/api/health` doesn't query the database, so Neon's free compute can still scale to zero
  when idle. The first database request after a quiet period may take a moment while Neon resumes.
- Render's free tier includes a monthly allowance of instance hours. One always-on service uses
  roughly a month's worth, so don't run a second free service on the same account with a keep-alive.
- Keeping the instance awake is only for speed. Correctness doesn't depend on it: expiry and view
  limits are checked on every request.

### After deploying

1. Open the Vercel URL, create a link with a test image, and copy it.
2. Open the link in a private window: you should see "View document", and the image after clicking.
3. Open **My links**: the link shows 1 view and an access-log entry. Revoke it; the viewer then
   shows "This link was revoked".
4. **Download a backup** of your links (the manage tokens live only in that browser).

## Environment variables

Configuration comes only from environment variables. Never commit real values.

### Render (backend)

| Variable | Required | Example | Notes |
|---|---|---|---|
| `DATABASE_URL` | yes | `jdbc:postgresql://ep-….neon.tech/neondb?sslmode=require` | JDBC format, [converted from Neon's URL](#converting-neons-connection-string-to-jdbc). |
| `DB_USERNAME` | yes | `alex` | Neon role name. |
| `DB_PASSWORD` | yes | `••••••` | Neon role password. Keep it secret. |
| `FRONTEND_ORIGIN` | yes | `https://seenotkeep.vercel.app` | The only origin allowed by CORS. Exact match: scheme + host, no trailing slash. |
| `PORT` | set by Render | `10000` | Render injects it; don't set it yourself. Defaults to 8080 locally. |
| `JAVA_OPTS` | no | see `backend/Dockerfile` | Overrides the JVM memory settings baked into the image. Only change if you move off the 512 MB instance. |

### Vercel (frontend)

| Variable | Required | Example | Notes |
|---|---|---|---|
| `VITE_API_BASE_URL` | yes | `https://seenotkeep-api.onrender.com` | Backend origin, no trailing slash. Read at **build time**: redeploy after changing it. It is public (shipped in the JavaScript bundle), so never put a secret in any `VITE_` variable. |

## API

Base URL: the Render service. All errors use `{ "error": "...", "message": "..." }`.

| Method & path | Purpose | Notes |
|---|---|---|
| `POST /api/shares` | Create a share | `multipart/form-data`: `blob` (ciphertext, ≤ 5 MB), `iv` (base64, 12 bytes), `recipient`, `purpose` (≤ 100 chars), `expiresAt` (ISO-8601, future, ≤ 366 days), optional `maxViews` (≥ 1). Returns `201 { id, manageToken, expiresAt }`. 10/min per IP. |
| `GET /api/s/{id}` | Status | `{ status, expiresAt }`; status is `ACTIVE`, `EXPIRED`, `REVOKED`, `LIMIT_REACHED` or `NOT_FOUND` (404). Never counts a view. 30/min per IP. |
| `POST /api/s/{id}/open` | Get ciphertext | Counts one view atomically. `200 { iv, blob }`, or `410 { status }`, or `404`. Logged. 30/min per IP (shared with status). |
| `GET /api/shares/{id}` | Owner details | Header `X-Manage-Token`. Status, expiry, views, recipient, purpose, access log (newest 500). Wrong or missing token → 404. |
| `DELETE /api/shares/{id}` | Revoke | Header `X-Manage-Token`. Deletes the ciphertext; `204`. Wrong or missing token → 404. |
| `GET /api/health` | Health | `200 {"status":"UP"}`. Doesn't touch the database. |

Over the rate limit: `429` with `Retry-After`.

## Security model

### Zero-knowledge encryption
- The image is encrypted in the browser with AES-GCM (256-bit key, random 12-byte IV) using the
  Web Crypto API. The server stores only ciphertext and the IV.
- The decryption key exists only in the link's fragment (the part after `#`). Browsers never send
  the fragment to the server, and the frontend sets `<meta name="referrer" content="no-referrer">`
  so the link is not leaked through the `Referer` header. The API also sends
  `Referrer-Policy: no-referrer` and `Cache-Control: no-store` on recipient and owner endpoints.
- The manage token (used to view the access log and revoke) is 32 random bytes. The server stores
  only its SHA-256 hash and compares hashes in constant time. A wrong token, a missing token and
  an unknown link all return the same `404`.
- Uploads are held in memory while processed, never written to the server's disk.

### Content-Security-Policy
The frontend is served with a strict CSP (`frontend/vercel.json`): scripts and styles only from the
app's own origin, no inline scripts, no plugins, images from the app and `blob:` only, and no
framing (`frame-ancestors 'none'`). This matters because the viewer page holds the key in its URL:
an injected script is the main way it could be stolen. `connect-src` allows only the app itself
and the API, `https://seenotkeep-api.onrender.com`, so even an injected script could not send data
anywhere else. **If your Render service has a different URL, change `connect-src` in
`frontend/vercel.json` to match `VITE_API_BASE_URL`**, or every API call will be blocked. (The e2e
tests serve this same policy with only that origin swapped for their mock API.)

### Image metadata is removed before encryption
Photos from phones usually carry EXIF metadata, which can include **GPS location**, the time the
photo was taken and the device model. SeeNotKeep never uploads the original file:

1. The image is decoded and redrawn on a canvas (upright, downscaled so the long side is at most
   2000 px, and watermarked).
2. The canvas is exported as a brand-new JPEG. A canvas only contains pixels, so the original
   file's EXIF (including GPS), XMP and comments are not carried over.
3. The exported JPEG is then checked segment by segment. Any EXIF, XMP, ICC profile, comment or
   other application segment is removed, and if any metadata were still found the upload is
   refused. (Chrome's encoder, for example, embeds a generic sRGB ICC colour profile; it is removed
   too. Viewers assume sRGB when no profile is present, so the image looks the same.)

Only that metadata-free JPEG is encrypted and uploaded.

**Orientation:** phone cameras often store pixels sideways and record the rotation in the EXIF
`Orientation` tag. The app reads this tag before the metadata is discarded and draws the image
upright, so the stripped copy still displays correctly. Modern browsers apply the tag when decoding;
for browsers that don't, the app detects this and applies the rotation itself.

**What this does not remove:** anything visible in the image itself (the ID's printed details, or
whatever else is in the frame). Crop the photo to the document before sharing.

### Viewing
- The viewer page first checks the link's status, which never counts a view. The document is
  fetched (`POST /api/s/{id}/open`, which counts a view) only when the recipient clicks
  "View document", so link-preview bots in chat apps don't use up views.
- The image is decrypted in the browser and shown from an in-memory object URL, which is revoked
  when the recipient leaves the page. Dragging and the right-click menu are disabled on the image.
  This only deters casual saving; it can't stop screenshots (see Known limitations).

### Client IP addresses (rate limiting and access log)
The backend runs on Render behind Cloudflare. The client IP is taken from the `CF-Connecting-IP`
header, which Cloudflare sets on public requests and refuses to accept from clients (a public
request that supplies its own value is rejected with HTTP 403). `X-Forwarded-For` is **not** used:
Cloudflare appends to it, so its leftmost entry is controlled by the caller. When
`CF-Connecting-IP` is absent (local development, Render private network), the TCP peer address is
used. IPs in the access log are a useful signal, but VPNs and proxies mean they don't prove who
viewed a document.

### Secrets
All configuration comes from environment variables; the repo contains no credentials. `.env` files
are git-ignored. `VITE_` variables end up in the public JavaScript bundle, so they must never hold
secrets (the only one, `VITE_API_BASE_URL`, is a public URL).

## Known limitations

- **Screenshots.** Recipients can screenshot or photograph the screen; the watermark only makes
  copies traceable to the person and purpose they were shared for.
- **Anyone with the full link can view** the document until it expires or its view limit is reached.
  Treat the link like the document itself.
- **Share links can't be recovered from My links.** Decryption keys are never stored, not on the
  server and not in your browser, so My links can revoke a link and show its access log, but can't
  show or copy the link again. If you lose a link, revoke it and create a new one.
- **Clearing browser data loses manage tokens** (revoke and access log) unless you restore them from
  a backup. Download a backup after creating links.
- **Render free tier sleeps** when idle; the first request after a pause is slow. The cron-job.org
  ping avoids this, within Render's free instance-hour allowance.
- **Rate limits are per instance.** Counters are kept in memory, which suits a single Render
  instance; several instances would each keep their own.
- **Logged IPs are approximate.** They come from Cloudflare's `CF-Connecting-IP` and can be a VPN or
  proxy address.
- **One allowed frontend origin.** Vercel preview deployments can't call the production API.
