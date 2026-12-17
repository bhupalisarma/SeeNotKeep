# SeeNotKeep: Project Brief

## What this is
A zero-knowledge ID-sharing web app. A user picks an ID image (Aadhaar, PAN, etc.), the browser watermarks it with the recipient's name and purpose, encrypts it, and uploads only the encrypted copy. The user gets a link that works until the expiry they chose (e.g. 1 year for a landlord, 2 days for an Airbnb) or until its view limit is reached. The user can revoke any link at any time and see an access log.

## Hard rules (do not deviate)
- Zero-knowledge: the server must never receive the plaintext image or the decryption key. The key lives only in the URL fragment (after `#`).
- No user accounts, no PIN, no WhatsApp integration.
- MVP accepts images only (JPEG/PNG). Encrypted upload must be ≤ 5 MB.
- No local Docker and no local database. All tests must run without Docker (use H2 in PostgreSQL mode for backend tests).
- Never commit secrets. All config comes from environment variables.
- Work phase by phase (see Build Order). After each phase: build, run all tests, fix failures, then give a short summary before moving on.

## Hosting (target)
- Frontend: Vercel
- Backend: Render (deploy via Dockerfile)
- Database: Neon Postgres
- Render free instances sleep when idle, so expiry must be enforced on every request, not only by the cleanup job.

## Repo layout
```
/backend   Spring Boot (Maven wrapper, latest stable Spring Boot, matching LTS Java)
/frontend  React + Vite + TypeScript
CLAUDE.md
README.md
```

## Backend

### Dependencies
spring-boot-starter-web, spring-boot-starter-data-jpa, spring-boot-starter-validation, postgresql driver, flyway, bucket4j, h2 (test scope), spring-boot-starter-test.

### Schema (Flyway V1)
shares:
- id UUID PK (random v4)
- manage_token_hash VARCHAR(64) NOT NULL (SHA-256 hex)
- blob BYTEA NULL (set to NULL when deleted)
- iv VARCHAR NOT NULL (base64)
- recipient VARCHAR(100) NOT NULL
- purpose VARCHAR(100) NOT NULL
- expires_at TIMESTAMPTZ NOT NULL
- max_views INT NULL (NULL = unlimited)
- view_count INT NOT NULL DEFAULT 0
- revoked_at TIMESTAMPTZ NULL
- created_at TIMESTAMPTZ NOT NULL

access_logs:
- id BIGSERIAL PK
- share_id UUID FK -> shares(id) ON DELETE CASCADE
- viewed_at TIMESTAMPTZ NOT NULL
- ip VARCHAR(64)
- user_agent VARCHAR(512)
- result VARCHAR(20) NOT NULL  (OK | EXPIRED | REVOKED | LIMIT_REACHED)

Index: shares(expires_at), access_logs(share_id).

### Endpoints
1. POST /api/shares (multipart/form-data)
   - fields: blob (binary, ≤5 MB), iv (base64), recipient, purpose, expiresAt (ISO-8601), maxViews (optional, ≥1)
   - validate: expiresAt in the future and ≤ 366 days ahead; recipient/purpose non-blank, ≤100 chars
   - generate manageToken = 32 random bytes, base64url; store only its SHA-256 hash
   - response 201: { id, manageToken, expiresAt }
2. GET /api/s/{id}
   - response: { status: ACTIVE | EXPIRED | REVOKED | LIMIT_REACHED | NOT_FOUND, expiresAt }
   - does NOT count a view
3. POST /api/s/{id}/open
   - single atomic update:
     UPDATE shares SET view_count = view_count + 1
     WHERE id = :id AND revoked_at IS NULL AND blob IS NOT NULL
       AND expires_at > now() AND (max_views IS NULL OR view_count < max_views)
   - if 1 row updated: log OK, return { iv, blob (base64) }
   - else: determine reason, log it, return 410 with { status }
   - unknown id: 404
4. GET /api/shares/{id} (header X-Manage-Token)
   - returns status, expiresAt, maxViews, viewCount, createdAt, recipient, purpose, logs[]
   - wrong/missing token: 404 (do not reveal existence)
5. DELETE /api/shares/{id} (header X-Manage-Token)
   - set revoked_at = now(), blob = NULL; 204
6. GET /api/health -> 200 (for uptime pinger)

### Other backend rules
- Compare manage tokens by hashing input and using constant-time comparison.
- Cleanup job: @Scheduled hourly AND once at startup; set blob = NULL where expires_at < now() OR revoked_at IS NOT NULL OR view limit reached. Delete share rows (and logs) 30 days after expiry.
- Rate limit (Bucket4j, per IP): /api/s/** 30 requests/min; POST /api/shares 10/min. Return 429.
- CORS: allow only FRONTEND_ORIGIN.
- Headers on /api/s/**: Cache-Control: no-store; Referrer-Policy: no-referrer.
- Max multipart size 6 MB.
- Consistent JSON error body: { error, message }.
- Read client IP from X-Forwarded-For first entry when present (Render is behind a proxy).

### Env vars
DATABASE_URL (jdbc:postgresql://<host>/<db>?sslmode=require; Neon gives a postgres:// URL, convert it), DB_USERNAME, DB_PASSWORD, FRONTEND_ORIGIN, PORT.

### Dockerfile
Multi-stage (build with Maven wrapper, run on JRE). Tune JVM for 512 MB RAM (e.g. -Xmx350m). Listen on $PORT.

## Frontend

### Setup
React + Vite + TypeScript + react-router. Env: VITE_API_BASE_URL. Add vercel.json SPA rewrite so /s/:id and /links load index.html. Add <meta name="referrer" content="no-referrer">.

### Pages
1. / (Create link)
   - File input: image/jpeg, image/png only.
   - Presets (hardcoded): Landlord (1 year, unlimited views), Airbnb (2 days, 3 views), Hotel (1 day, 3 views), HR/Job (30 days, 5 views). Also allow custom expiry date (max 1 year) and custom view limit or unlimited.
   - Required: recipient, purpose.
   - Watermark on canvas: downscale so the long side ≤ 2000 px, draw image, overlay repeated diagonal semi-transparent text: "For {recipient} · {purpose} · {dd-MMM-yyyy}". Show live preview.
   - Export canvas as JPEG (quality 0.85).
   - Encrypt with Web Crypto: AES-GCM 256, random 12-byte IV, extractable key.
   - Upload blob + iv + settings. If the encrypted size is > 5 MB, show an error asking for a smaller image.
   - Link = `${window.location.origin}/s/${id}#${base64url(rawKey)}`.
   - Buttons: Copy link; Share (navigator.share, hidden if unsupported).
   - Save to localStorage "seenotkeep.links": { id, manageToken, recipient, purpose, expiresAt, maxViews, createdAt }. NEVER store the decryption key.
   - After creation, prompt: "Back up your links".
2. /s/:id (Viewer)
   - Read id from path, key from fragment. Missing/invalid key: show error.
   - Call GET status first. If ACTIVE, show a "View document" button; call /open ONLY on click (so link-preview bots don't consume views).
   - Decrypt in the browser, show via object URL in <img> (draggable=false, context menu disabled), revoke the object URL on unmount.
   - Clear messages for EXPIRED, REVOKED, LIMIT_REACHED, NOT_FOUND.
3. /links (My links)
   - List from localStorage; for each, fetch GET /api/shares/{id} with X-Manage-Token.
   - Show recipient, purpose, time left, views used / limit, status, expandable access log.
   - Revoke button (confirm first).
   - Backup: download JSON of stored links. Restore: import JSON, merge, dedupe by id, validate shape.

## Tests (must pass before a phase is done)
Backend (JUnit + H2 PostgreSQL mode):
- create share: valid / invalid expiry / oversized blob
- open: increments view_count and logs OK
- open: EXPIRED, REVOKED, LIMIT_REACHED return 410 and log the reason
- concurrency: max_views=3, 20 parallel opens, exactly 3 succeed
- manage endpoints: wrong token returns 404, correct token works
- revoke nulls the blob
- cleanup job nulls expired blobs
- rate limit returns 429
Frontend (Vitest):
- encrypt/decrypt round trip
- link build/parse (id + fragment key)
- backup/restore merge and dedupe
- preset → expiry/view-limit mapping

## Build order
1. Backend skeleton, Flyway schema, POST /api/shares, GET /api/s/{id}, health
2. /open with atomic update + logs, manage GET, revoke
3. Cleanup job, rate limiting, CORS, headers, error format
4. Frontend Create page (watermark, encrypt, upload, copy/share, localStorage)
5. Viewer page
6. My links page + backup/restore
7. Deployment files (Dockerfile, vercel.json), README (setup, env vars, deploy steps for Vercel/Render/Neon, architecture, security model, known limitations)

## Known limitations (document in README)
- Recipients can screenshot; the watermark only makes copies traceable.
- Anyone with the full link can view until expiry or view limit.
- Clearing browser data loses manage tokens unless the user restored from a backup.
- Render free tier sleeps; the first request after idle is slow.
