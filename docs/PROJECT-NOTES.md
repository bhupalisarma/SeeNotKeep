# SeeNotKeep: Project Notes

A self-contained record of what SeeNotKeep is, how it is built, why, and how to run, test and deploy
it. Written 18 Dec 2026.

## How to read this document: source labels

Every factual statement says where it comes from:

| Label | Meaning |
|---|---|
| **[Repo: `path`]** | Backed by a file in this repository (code, config, tests, Dockerfile, `vercel.json`, `CLAUDE.md`, `UI-REDESIGN.md`, README). |
| **[Setup]** | Deployment setup (dashboard), not in code. Done by the project owner outside the repo and confirmed in the Claude Code sessions. |
| **[Owner]** | A planning decision or instruction the project owner gave in the sessions; not recorded in the repo. |
| **[Session, date]** | Something Claude ran or measured in the Claude Code sessions (test runs, builds, memory measurements), with the date and where it is recorded. |
| **[Brief/README claim, unverified]** | A statement about a third-party service or browser behaviour that appears in `CLAUDE.md` or the README but was not verified. |
| **[Analysis]** / **[Plan]** | Opinion, reasoning or future plans. Not facts. |

"Reason not recorded" means the choice is in the code, but nothing in the repo or the sessions
records why it was preferred over the alternatives.

Phase names: **Build phase 1–7** = the "Build order" in `CLAUDE.md` (phases 4–6 there are frontend
phases). **UI 1–6** = the "Build order" in `UI-REDESIGN.md`.

**Contents**
1. [Overview and current status](#1-overview-and-current-status)
2. [Tech stack](#2-tech-stack)
3. [Tech stack walkthrough (interview prep)](#3-tech-stack-walkthrough-interview-prep)
4. [Architecture and data flows](#4-architecture-and-data-flows)
5. [Security model](#5-security-model)
6. [Decision log](#6-decision-log)
7. [Repository map](#7-repository-map)
8. [Working on it locally](#8-working-on-it-locally)
9. [Testing](#9-testing)
10. [Deployment](#10-deployment)
11. [Open items and known limitations](#11-open-items-and-known-limitations)
12. [Milestones](#12-milestones)
13. [Resuming work with Claude](#13-resuming-work-with-claude)

---

## 1. Overview and current status

**What it is** [Repo: `CLAUDE.md`, README]. A zero-knowledge ID-sharing web app. The user picks an
ID image (JPEG/PNG). The browser draws a watermark across it ("For {recipient} · {purpose} ·
{date}"), removes metadata, encrypts it with AES-GCM-256, and uploads only the encrypted copy. The
user gets a link that works until a chosen expiry or until its view limit is reached, and can revoke
it and see an access log. The decryption key is placed only in the link's `#fragment`
[Repo: `frontend/src/lib/link.ts`].

**Live URLs** [Setup]:
- Frontend: https://seenotkeep.vercel.app (Vercel)
- Backend API: https://seenotkeep-api.onrender.com (Render, Docker, Singapore region)
- Database: Neon Postgres (Singapore region)

**Status (18 Dec 2026)**
- Build phases 1–7 complete; UI 1–6 complete [Session, 16–17 Dec 2026].
- On `main` and pushed [Repo: git history; push confirmed by the owner]:
  - `6ded618` "Restrict CSP connect-src to Render API" (from branch `csp-connect-src`, merged).
  - `6342597` "Stop tracking tsconfig.tsbuildinfo" (`*.tsbuildinfo` in `.gitignore`).
- The `Retry-After` CORS change is live on Render: `/api/health` returns
  `access-control-expose-headers: Retry-After` [Setup: verified by the owner].
- The live site was retested end to end after the CSP change (create, view in an incognito window,
  revoke): all working, no CSP errors [Setup: retest by the owner].

---

## 2. Tech stack

Versions come from `backend/pom.xml` and Maven's resolved dependencies, `frontend/package.json`
and the installed `node_modules`, `frontend/.nvmrc`, and the Maven wrapper (read 18 Dec 2026).

### Backend [Repo: `backend/pom.xml`]

| Technology | Version | Used for |
|---|---|---|
| Java | 21 | Language/runtime |
| Spring Boot | 4.2.0 (parent) | Framework; starters `spring-boot-starter-webmvc`, `-data-jpa`, `-validation`, `-flyway` |
| Spring Framework | 7.1.0 | MVC, transactions, scheduling |
| Tomcat (embedded) | 11.0.27 | HTTP server |
| Hibernate ORM | 7.4.15.Final | JPA implementation |
| Flyway | 12.11.0 (+ `flyway-database-postgresql`) | Migrations |
| PostgreSQL JDBC driver | 42.7.14 | Production DB driver |
| Bucket4j | 8.23.0 (`bucket4j_jdk17-core`) | Rate limiting |
| Jackson | 3.1.8 (`tools.jackson`) | JSON |
| H2 | 2.5.252 (test scope and the `local` profile) | In-memory DB in PostgreSQL mode |
| JUnit Jupiter | 6.1.3 | Tests |
| Mockito | 5.24.0 | Comes with `spring-boot-starter-test`; loaded as a Java agent by Surefire |
| Maven (wrapper) | 3.9.16 | Build |

### Frontend [Repo: `frontend/package.json`, `frontend/.nvmrc`]

| Technology | Version | Used for |
|---|---|---|
| Node.js | 24 (`.nvmrc`; `engines.node >=24`) | Tooling |
| React / React DOM | 19.3.1 | UI |
| react-router | 8.5.4 | Routes `/`, `/s/:id`, `/links`, `*` [Repo: `src/App.tsx`] |
| TypeScript | 7.0.2 | Language |
| Vite | 8.4.4 (+ `@vitejs/plugin-react` 6.3.1) | Dev server, build |
| lucide-react | 1.94.0 | Icons (18 distinct icons imported across `src/`) |
| @fontsource/space-grotesk | 5.3.1 | UI font (self-hosted WOFF2) |
| @fontsource/ibm-plex-mono | 5.3.2 | Mono font (self-hosted WOFF2) |
| Vitest | 5.1.2 | Unit tests |
| @playwright/test | 1.66.0 | Browser tests (headless Chromium) |
| @axe-core/playwright | 4.14.1 | Accessibility checks in browser tests |

Browser APIs used: Web Crypto (`crypto.subtle`), Canvas, `localStorage`, `navigator.share`,
`navigator.clipboard` [Repo: `src/lib/crypto.ts`, `src/lib/image.ts`, `src/lib/storage.ts`,
`src/components/LinkReady.tsx`, `src/components/CopyButton.tsx`].

### Hosting and services [Setup]

| Service | Role |
|---|---|
| Vercel | Hosts the frontend; headers and SPA rewrite come from `frontend/vercel.json` [Repo] |
| Render (free web service, Docker) | Runs the backend container built from `backend/Dockerfile` [Repo] |
| Neon (Postgres) | Database |
| cron-job.org | GET `/api/health` every 10 minutes |
| GitHub | Source; Vercel and Render deploy from it |

---

## 3. Tech stack walkthrough (interview prep)

### 3.1 Layer by layer

#### Browser

- **Web Crypto API** [Repo: `frontend/src/lib/crypto.ts`]
  - What: the browser's built-in cryptography interface (`crypto.subtle`).
  - Where: `generateKey`, `encrypt`, `decrypt`, `exportKey`, `importKey`.
  - Settings: AES-GCM, 256-bit key, random 12-byte IV per encryption (`crypto.getRandomValues`).
    The generated key is extractable (so it can go into the link); the viewer imports it as
    non-extractable and decrypt-only.
  - Why: `CLAUDE.md` specifies "Encrypt with Web Crypto: AES-GCM 256". Alternatives (e.g. a JS
    crypto library): reason not recorded.
  - Tested: round trip, fresh IV per encryption, rejection of a wrong key and of tampered
    ciphertext, rejection of malformed keys [Repo: `src/lib/crypto.test.ts`].
- **Canvas API** [Repo: `frontend/src/lib/image.ts`]
  - Where: `loadImage`, `renderWatermarked`, `exportJpeg`, `fitWithin`,
    `browserAppliesExifOrientation`.
  - Settings: long side ≤ 2000 px (`MAX_LONG_SIDE`), JPEG quality 0.85 (`JPEG_QUALITY`), white
    background before drawing (code comment: PNG transparency would otherwise turn black in JPEG).
  - Why: `CLAUDE.md` specifies watermarking on a canvas and exporting JPEG at 0.85.
- **localStorage** [Repo: `frontend/src/lib/storage.ts`]
  - Key `seenotkeep.links`; stores `{ id, manageToken, recipient, purpose, expiresAt, maxViews,
    createdAt }` only (the `pick` function drops any other field). Never the key.
  - Backup/restore: `downloadBackup`, `parseBackup` (max 1 MB, invalid entries skipped and
    counted), `mergeLinks` (dedupe by id).
  - Tested: the key is not in localStorage [Repo: `e2e/ready.spec.ts`] or in a backup file
    [Repo: `e2e/links.spec.ts`]; merge/dedupe [Repo: `src/lib/backup.test.ts`,
    `src/lib/storage.test.ts`].
- **URL fragment** [Repo: `frontend/src/lib/link.ts`]
  - `buildShareLink` returns `${origin}/s/${id}#${key}`; `parseShareLink` checks the id is a UUID and
    the key decodes to 32 bytes.
  - What is tested: during link creation, no request the app makes (URL, body or headers) contains
    the key [Repo: `frontend/e2e/create.spec.ts`, "the decryption key never reaches the server";
    headless Chromium, mocked API]; the mock API's request log doesn't contain it either
    [Repo: `e2e/ready.spec.ts`].
  - `CLAUDE.md` and the README rely on browsers not sending the fragment to servers
    [Brief/README claim, unverified beyond the tests above].

#### Frontend app

- **React 19 + TypeScript** [Repo: `frontend/src/`]
  - Pages: `pages/CreatePage.tsx`, `ViewerPage.tsx`, `LinksPage.tsx`, `NotFoundPage.tsx`.
  - Components: `components/` (`Button`, `TextField`, `Pill`, `Stamp`, `DocumentFrame`, `DropZone`,
    `WatermarkPreview`, `ProgressButton`, `LinkReady`, `CopyButton`, `Countdown`, `HoldButton`,
    `RollingNumber`, `SealedPlaceholder`, `Header`, `HeaderAction`, `Icon`, `useNow`).
  - Logic in `lib/` (`api`, `crypto`, `encoding`, `image`, `jpeg`, `link`, `presets`, `storage`,
    `format`, `viewer`), unit-tested in `lib/*.test.ts`.
- **react-router 8** [Repo: `src/App.tsx`, `src/main.tsx`]: `BrowserRouter` with routes `/`,
  `/s/:id`, `/links`, `*`. `vercel.json` rewrites every path to `/index.html`.
- **Vite 8** [Repo: `frontend/vite.config.ts`]
  - `preloadFonts()` build plugin adds `<link rel="preload">` for five WOFF2 files.
  - `preview.headers = previewHeaders()`: `vite preview` serves the headers from `vercel.json`;
    when `E2E_API_ORIGIN` is set, only the API origin in `connect-src` is replaced.
  - `server.watch` uses polling when `VITE_POLL` is set. The code comment says projects on a
    Windows drive under WSL get no file-change events.
- **Plain CSS with tokens** [Repo: `src/styles/`]: `tokens.css`, `fonts.css`, `base.css`,
  `components.css`, `create.css`, `ready.css`, `viewer.css`, `links.css`. Dark only
  (`UI-REDESIGN.md`: "Dark theme only"). Plain CSS instead of a framework: reason not recorded.
- **Self-hosted fonts** [Repo: `src/styles/fonts.css`]: `UI-REDESIGN.md` requires self-hosted
  WOFF2, no Google Fonts requests, and `font-src 'self'`. Tested in `e2e/perf.spec.ts` ("fonts: five
  same-origin preloads, each font downloaded once, nothing from Google") and
  `e2e/foundations.spec.ts`.
- **lucide-react** [Repo: `components/Icon.tsx`]: rendered with `strokeWidth={1.5}`, as
  `UI-REDESIGN.md` requires.

#### Network headers

- **Frontend headers** [Repo: `frontend/vercel.json`]: Content-Security-Policy (see §5),
  `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`. `index.html` also has
  `<meta name="referrer" content="no-referrer">`.
- **Backend CORS** [Repo: `backend/.../config/WebConfig.java`]: allowed origin =
  `app.frontend-origin` (`FRONTEND_ORIGIN`); methods GET, POST, DELETE, OPTIONS; request headers
  `Content-Type`, `X-Manage-Token`; max age 3600; exposed header `Retry-After`.
- **Client IP** [Repo: `web/ClientInfo.java`, `application.properties`]: `ClientInfo.clientIp` reads
  `CF-Connecting-IP` (trimmed, max 64 characters); if it is absent or blank, it uses the TCP peer
  address (`request.getRemoteAddr()`). `X-Forwarded-For` is not read.
  `server.forward-headers-strategy=none` stops Spring/Tomcat rewriting the peer address from
  forwarding headers. Test: `Phase3Test.spoofedXForwardedForDoesNotBypassRateLimit`.

#### Backend API (Spring Boot) [Repo: `backend/src/main/java/com/seenotkeep/`]

- **Controllers** (`web/`): `ShareController` (`/api/shares`: create, details, revoke),
  `PublicShareController` (`/api/s`: status, open), `HealthController` (`/api/health` returns
  `{"status":"UP"}` and has no database access).
- **Errors**: `ApiException`, `GlobalExceptionHandler`, `JsonErrorController`: every error body is
  `{ error, message }`.
- **Services** (`share/`): `ShareService` (create, status, validation), `ViewService` (open +
  access log), `ManageService` (token check, details, revoke); `Tokens` (token helpers).
- **Persistence**: Spring Data JPA repositories `ShareRepository`, `AccessLogRepository`; entities
  `Share`, `AccessLog`; read models `ShareState`, `ShareDetails` (no blob loaded).
- **Filters** (`config/WebConfig.java`, in order): CORS filter at `HIGHEST_PRECEDENCE`,
  `SecurityHeadersFilter` at +1, `RateLimitFilter` at +2.
- **Bucket4j** (`web/RateLimitFilter.java`): `/api/s/**` 30 requests/min per IP; `POST /api/shares`
  10/min per IP; OPTIONS not counted. Over the limit: 429, `Retry-After` (seconds), JSON body
  `{"error":"RATE_LIMITED","message":"Too many requests. Try again in N s."}`. Buckets are kept in a
  `ConcurrentHashMap` keyed `group|ip`; full (idle) buckets are evicted every 5 minutes. Why Bucket4j:
  named in `CLAUDE.md`. Why in memory: the class comment says in-memory buckets suit a single Render
  instance and that multiple instances would each keep their own.
- **Scheduling**: `config/SchedulingConfig.java` (`@EnableScheduling`), `cleanup/CleanupJob.java`.
- **Clock**: `config/ClockConfig.java` provides `Clock.systemUTC()`; services take a `Clock`.
- **Settings** (`src/main/resources/application.properties`, with the file's own comments):
  - `server.forward-headers-strategy=none` — comment: client IP comes from CF-Connecting-IP; do not
    rewrite remoteAddr from X-Forwarded-For.
  - `spring.servlet.multipart.max-file-size=6MB`, `max-request-size=6MB` — comment: the 5 MB blob
    limit is enforced in code; multipart allows 6 MB for overhead.
  - `spring.servlet.multipart.file-size-threshold=6MB` — comment: keep parts in memory, no temp file
    on disk and no full-size temporary direct buffer.
  - `server.tomcat.threads.max=40` — comment: small thread pool keeps memory predictable on 512 MB.
  - `spring.datasource.hikari.maximum-pool-size=5`.
  - `spring.jpa.hibernate.ddl-auto=none`, `spring.flyway.enabled=true`,
    `spring.jpa.open-in-view=false`, `hibernate.jdbc.time_zone=UTC`.
  - `app.max-blob-bytes=5242880`, `app.max-expiry-days=366`, `app.rate-limit.public-per-minute=30`,
    `app.rate-limit.create-per-minute=10`.

#### Database [Repo: `backend/src/main/resources/db/migration/V1__init.sql`]

- `shares`: `id UUID PK`, `manage_token_hash VARCHAR(64)`, `blob BYTEA NULL`, `iv VARCHAR(64)`,
  `recipient`/`purpose VARCHAR(100)`, `expires_at`, `max_views INT NULL`, `view_count INT DEFAULT 0`,
  `revoked_at`, `created_at`; index on `expires_at`.
- `access_logs`: identity `id`, `share_id` FK `ON DELETE CASCADE`, `viewed_at`, `ip VARCHAR(64)`,
  `user_agent VARCHAR(512)`, `result VARCHAR(20)`; index on `share_id`.
- File comment: types were chosen to run unchanged on PostgreSQL and on H2 in PostgreSQL mode.
- Production: Neon Postgres [Setup]. Tests and local profile: H2 in PostgreSQL mode [Repo].

#### Hosting

- **Backend image** [Repo: `backend/Dockerfile`]: build stage `eclipse-temurin:21-jdk-alpine`
  (dependencies resolved in their own layer; `-DskipTests package`); run stage
  `eclipse-temurin:21-jre-alpine`, non-root user `app`; `JAVA_OPTS` and `MALLOC_ARENA_MAX=2` (see
  §3.3); reads `PORT` via `server.port=${PORT:8080}`.
- **Render** [Setup]: free web service, Docker, Singapore, Root Directory `backend/`, health check
  `/api/health`.
- **Vercel** [Setup]: imported from GitHub, `VITE_API_BASE_URL` set. The README instructs Root
  Directory `frontend`, Vite preset and Node 24.x [Repo: README].
- **Neon** [Setup]: Singapore, direct (non-pooler) host, JDBC URL with `sslmode=require`.
- **cron-job.org** [Setup]: GET `/api/health` every 10 minutes.

#### Testing [Repo]

- Backend: JUnit + `@SpringBootTest` + MockMvc on H2 in PostgreSQL mode
  (`backend/src/test/resources/application.properties`); 37 `@Test` methods.
- Frontend unit: Vitest, `src/lib/*.test.ts`.
- Frontend browser: Playwright (`frontend/e2e/`, `playwright.config.ts`): builds to `e2e/.dist`,
  runs `vite preview` on port 4173 with the production headers, API mocked with `page.route`
  (`e2e/mockApi.ts`); axe-core checks in `e2e/sweeps.spec.ts`.

#### Tooling [Repo]

- Node 24 pinned by `frontend/.nvmrc`. (The machine's default Node was 20.5
  [Session, 16–17 Dec 2026].)
- Maven wrapper `./mvnw`.
- Surefire `argLine`: `@{argLine} -javaagent:${org.mockito:mockito-core:jar} -Xshare:off`. The
  `pom.xml` comment: load Mockito as an agent at startup instead of self-attaching, "which newer
  JDKs warn about (and will eventually disallow)"; `-Xshare:off` avoids a CDS notice.
- Maven profile `local` [Repo: `pom.xml`, `src/local/resources/application-local.properties`]: adds
  H2 and the local properties; comments say never to use it for deployment.

### 3.2 Request walkthroughs

#### Create a link

1. **File pick** [Repo: `components/DropZone.tsx`, `pages/CreatePage.tsx`]. `loadImage` sniffs the
   magic bytes (`sniffImageKind`) and rejects anything that isn't JPEG or PNG.
2. **EXIF orientation** [Repo: `lib/jpeg.ts` `readOrientation`, `lib/image.ts` `loadImage`]. The
   orientation tag is read from the original bytes. `browserAppliesExifOrientation()` probes whether
   the browser already rotated the decoded image; if not, `orientationLayout` supplies a canvas
   transform. Tested for orientations 1/3/6/8 with and without a simulated EXIF-ignoring browser
   [Repo: `e2e/create.spec.ts`].
3. **Watermark** [Repo: `lib/image.ts` `renderWatermarked`, `lib/presets.ts` `watermarkText`]:
   downscale to long side ≤ 2000 px, white background, draw upright, overlay repeated diagonal text
   "For {recipient} · {purpose} · {dd-MMM-yyyy}". The preview (`components/WatermarkPreview.tsx`)
   uses the same function, debounced 120 ms (`REFLOW_DEBOUNCE_MS`).
4. **Metadata strip** [Repo: `lib/image.ts` `exportJpeg`, `lib/jpeg.ts`]: export the canvas as JPEG
   0.85; if `findMetadata` finds EXIF, XMP, ICC, comment or other APP segments, `stripMetadata`
   removes them; if any remain, it throws "Could not remove image metadata." The UI shows "Location
   data removed" only after this step (`metadataRemoved` in `CreatePage.tsx`). The e2e test checks
   uploaded bytes contain no `Exif|GPS|xmp|ICC_PROFILE` [Repo: `e2e/create.spec.ts`].
5. **Encrypt** [Repo: `lib/crypto.ts`]: new key, random 12-byte IV, AES-GCM. Ciphertext over 5 MB →
   "This image is too large after encryption (over 5 MB). Please choose a smaller image."
   [Repo: `CreatePage.tsx`].
6. **Upload** [Repo: `lib/api.ts` `createShare`]: `POST /api/shares`, multipart fields `blob`, `iv`,
   `recipient`, `purpose`, `expiresAt`, optional `maxViews`. Button labels follow the real steps:
   "Removing metadata…", "Encrypting…", "Uploading…" (`CreatePage.tsx`; each label is committed with
   `flushSync` and a `nextFrame()` wait before the step runs).
7. **Filters** [Repo: `config/WebConfig.java`]: CORS → security headers → rate limit (10/min).
8. **Controller** [Repo: `ShareController.create`]: reads the parts (`blob.getBytes()`), calls the
   service.
9. **Service** [Repo: `ShareService.create`]: blob present and ≤ 5 MB (413 `PAYLOAD_TOO_LARGE`);
   IV base64 of exactly 12 bytes; recipient/purpose non-blank, trimmed, ≤ 100 chars; `expiresAt`
   ISO-8601 with offset, in the future, ≤ 366 days ahead; `maxViews` ≥ 1 if given. Token:
   `Tokens.newManageToken()` = 32 `SecureRandom` bytes, base64url; stored as `Tokens.sha256Hex`.
10. **Database** [Repo: `ShareRepository.save`, `V1__init.sql`]: one `shares` row,
    id `UUID.randomUUID()`.
11. **Response** `201 { id, manageToken, expiresAt }` with a `Location` header
    [Repo: `ResponseEntity.created(...)`].
12. **Link** [Repo: `lib/link.ts`, `lib/storage.ts` `addLink`]: `${origin}/s/${id}#${key}`; the link
    record (without the key) is saved to localStorage; the Link ready screen offers Copy, Share
    (only when `navigator.share` exists) and the backup prompt.

#### Open a link

1. [Repo: `ViewerPage.tsx`, `lib/link.ts`, `lib/viewer.ts`] The id comes from the path, the key from
   `window.location.hash`. A malformed id shows NOT_FOUND and a missing/malformed key shows the
   "couldn't decrypt" state without using a view (`unavailableFromLink`); no API call is made.
2. **GET /api/s/{id}** [Repo: `PublicShareController.status`, `ShareService.status`,
   `ShareRepository.findState`, `ShareState.statusAt`]: loads lifecycle fields only (no blob) and
   computes the status at the current time: revoked → expired → limit reached → active. It does not
   change `view_count` [Repo test: `ShareApiTest.statusIsActiveAndDoesNotCountAView`].
3. If ACTIVE, the page shows "View document" with expiry and countdown.
4. **POST /api/s/{id}/open** on click [Repo: `ViewService.open`, one `@Transactional` method]:
   - `ShareRepository.consumeView`: `update Share s set s.viewCount = s.viewCount + 1 where s.id = :id
     and s.revokedAt is null and s.blob is not null and s.expiresAt > :now and (s.maxViews is null
     or s.viewCount < s.maxViews)`.
   - 1 row → load `iv` and `blob`, save an `OK` access log, return `200 { iv, blob }` (blob base64).
   - 0 rows → read the state, save the reason (`EXPIRED`, `REVOKED`, `LIMIT_REACHED`), return
     `410 { status }`; unknown id → `404 { status: NOT_FOUND }`.
5. **Decrypt** [Repo: `lib/viewer.ts` `decryptShare`, `ViewerPage.tsx`]: import key, AES-GCM decrypt,
   check the result is a JPEG (`isJpeg`), show it from an object URL in an `<img>` with
   `draggable={false}` and the context menu disabled. The redaction overlay is removed on the image's
   `onLoad`. The object URL is revoked on close/unmount (`URL.revokeObjectURL`).

#### Manage

1. [Repo: `LinksPage.tsx`] Links are loaded from localStorage; statuses are fetched at most 4 at a
   time (`CONCURRENCY = 4`) via **GET /api/shares/{id}** with `X-Manage-Token`.
2. [Repo: `ManageService.authorise`, `Tokens.matches`] Load the row; if the id is unknown, use a fixed
   dummy hash (`DUMMY_HASH`; code comment: "so both paths do the same hashing work"). Hash the
   presented token with SHA-256 and compare with `MessageDigest.isEqual`. Unknown id, wrong token
   and missing token all return 404 `NOT_FOUND`.
3. Success: status, expiry, views, recipient, purpose, the newest 500 log entries
   (`findTop500ByShareIdOrderByViewedAtDescIdDesc`).
4. **Revoke** [Repo: `components/HoldButton.tsx` `HOLD_MS = 1200`, `ShareRepository.revoke`]: hold
   1.2 s → `DELETE /api/shares/{id}` → `revoked_at = coalesce(revoked_at, now)`, `blob = NULL` →
   204. The UI shows REVOKED only after the 204 [Repo: `UI-REDESIGN.md` rule; `e2e/links.spec.ts`].

#### Background

- **Cleanup** [Repo: `cleanup/CleanupJob.java`]: runs on `ApplicationReadyEvent` and then
  `@Scheduled(fixedDelayString = "PT1H", initialDelayString = "PT1H")`, inside
  `TransactionTemplate.execute`:
  1. `clearUnviewableBlobs(now)`: `blob = NULL` where expired, revoked or limit reached;
  2. `deleteExpiredBefore(now − 30 days)`: deletes `shares` rows; `access_logs` rows go with them
     via `ON DELETE CASCADE`.

  Every request computes status itself (`ShareState.statusAt`), so correctness doesn't depend on
  the job. The class comment gives the reason for the startup run: Render free instances sleep, so
  the hourly schedule may have been missed [Brief/README claim, unverified: `CLAUDE.md` says Render
  free instances sleep when idle].
- **Bucket eviction** [Repo: `RateLimitFilter.evictIdle`, every 5 minutes].
- **Keep-alive** [Setup]: cron-job.org GET `/api/health` every 10 minutes. `/api/health` does not
  touch the database [Repo: `HealthController`].

### 3.3 Java / Spring Boot deep dive

**Layering** [Repo]. Controllers translate HTTP; for example `PublicShareController.open` switches
over the sealed interface `ViewService.OpenResult` (`Granted` → 200, `Denied` → 410,
`NotFound` → 404). Services hold rules and `@Transactional` boundaries (read-only where they only
read). Repositories are Spring Data interfaces with explicit JPQL; status checks use JPQL
constructor expressions into `ShareState` / `ShareDetails`, which don't include the blob.

**Validation and errors** [Repo: `ShareService`, `GlobalExceptionHandler`, `JsonErrorController`].
Validation is plain code (`validateIv`, `validateText`, `validateExpiry`) throwing `ApiException`.
`spring-boot-starter-validation` is a dependency, but no Bean Validation annotations are used
(reason not recorded). Mappings: `ApiException` → its status; `MaxUploadSizeExceededException` → 413
`PAYLOAD_TOO_LARGE`; missing parts/params/headers, type mismatch, `MultipartException` → 400
`VALIDATION_ERROR`; 415; 405; unknown route → 404; anything else → 500 `INTERNAL_ERROR` with
"Unexpected error" (code comment: never echo internal details).

**Atomic UPDATE** [Repo: `ShareRepository.consumeView` and its Javadoc, `ViewService.open`]. The
check (`view_count < max_views` and the other conditions) and the increment are one UPDATE
statement. The Javadoc says the row lock taken by the UPDATE serialises concurrent opens. Test:
`OpenAndManageTest.concurrentOpensNeverExceedMaxViews` (max_views = 3, 20 threads released together,
exactly 3 succeed). This runs on H2 in PostgreSQL mode, not on real Postgres.
[Analysis] With a separate SELECT followed by UPDATE, two requests could both read the same count
and both pass the check; the single conditional UPDATE avoids that without a version column or
retries.

**Cleanup transactions** [Repo: `CleanupJob.run` comment]: "Explicit transaction: run() is also
called from within this class, which bypasses @Transactional." [Session, 16 Dec 2026, Build
phase 3]: the first version failed with no transaction; replaced by `TransactionTemplate`. Test:
`Phase3Test.scheduledEntryPointsRunInATransaction`.

**Client IP and rate limiting** [Repo: `ClientInfo`, `RateLimitFilter`]. Bucket key =
`group|clientIp`, where `clientIp` = `CF-Connecting-IP` (trimmed, ≤ 64 chars) or the TCP peer
address; `X-Forwarded-For` is ignored; `server.forward-headers-strategy=none`. Test:
`Phase3Test.spoofedXForwardedForDoesNotBypassRateLimit`. `CLAUDE.md` asked for the first
X-Forwarded-For entry; the owner overrode that at the start of Build phase 3 because clients can
spoof it [Owner; Session, 16 Dec 2026].

**CORS and security headers** [Repo: `WebConfig`, `SecurityHeadersFilter`]. CORS is a servlet
filter at highest precedence, ahead of the rate limiter; a test checks a cross-origin 429 carries
CORS headers and exposes `Retry-After` [Repo: `Phase3Test.corsExposesRetryAfterOnCrossOrigin429`].
`Retry-After` is listed in `exposedHeaders` so frontend code can read it cross-origin.
`SecurityHeadersFilter` sets `Cache-Control: no-store` and `Referrer-Policy: no-referrer` on
`/api/s/**` and `/api/shares/**` and `X-Content-Type-Options: nosniff` everywhere, before the chain
runs (class comment: so errors and 429s carry them too) [Repo test:
`Phase3Test.publicEndpointsSendNoStoreAndNoReferrer`].

**Flyway** [Repo]. `ddl-auto=none`; Flyway applies `V1__init.sql` at startup in production and in
tests.

**H2 test setup** [Repo: `backend/src/test/resources/application.properties`]:
`jdbc:h2:mem:seenotkeep;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;
DB_CLOSE_DELAY=-1;LOCK_TIMEOUT=10000`, Hikari pool 10. Flyway logs a warning that H2 2.5.252 is newer
than the versions it was verified with [Session, 17 Dec 2026, seen in `./mvnw verify` output]; left
as is.

**JVM tuning for 512 MB** [Repo: `backend/Dockerfile`, overridable with `JAVA_OPTS`]:
`-Xms64m -Xmx256m -XX:MaxMetaspaceSize=128m -XX:ReservedCodeCacheSize=32m -XX:TieredStopAtLevel=1
-Xss512k -XX:+UseSerialGC -XX:MaxDirectMemorySize=64m -Djdk.nio.maxCachedBufferSize=262144
-XX:+ExitOnOutOfMemoryError`, plus `ENV MALLOC_ARENA_MAX=2`.
- Dockerfile comments: sized for a 512 MB instance; breakdown "heap 256 MB | metaspace ~75 MB
  (cap 128) | code cache 32 MB (C1 only) | symbols ~33 MB"; `jdk.nio.maxCachedBufferSize` "stops the
  JDK caching multi-MB temporary direct buffers per thread"; `MALLOC_ARENA_MAX` "limits native
  allocator fragmentation".
- Measurements [Session, 16 Dec 2026, Build phase 7; jar run locally with H2; load = 8 × 5 MB uploads
  and 24 concurrent opens]:
  - earlier flags with `-Xmx300m`: RSS 563 MB; a 5 MB upload also failed with
    `OutOfMemoryError: Cannot reserve 5000000 bytes of direct buffer memory`;
  - final flags + `file-size-threshold=6MB`: RSS ~455 MB (recorded in the Dockerfile comment:
    "~455 MB RSS with an in-memory test DB holding the blobs, less with Postgres").
  - Not measured on Render itself.
- Why SerialGC and C1 specifically: reason not recorded beyond the memory figures above.

### 3.4 Interview Q&A

Answers state what the code does; labelled exceptions are setup facts, session measurements or
analysis.

1. **What does SeeNotKeep do?** The browser watermarks, strips metadata from and encrypts an ID
   image, uploads only ciphertext, and gives a link that stops working at an expiry or view limit;
   the owner can revoke it and see an access log [Repo: `CLAUDE.md`, README].
2. **What does "zero-knowledge" mean here?** The server receives ciphertext, a 12-byte IV, recipient,
   purpose, expiry and view limit, never the image or the key [Repo: `ShareController.create`
   parameters; `lib/api.ts`]. The key is generated in the browser and placed after `#` in the link.
   The database holds no key, so nothing stored server-side can decrypt the blobs.
3. **Why the fragment and not a query parameter?** A query parameter is part of the request URL the
   server receives. The code keeps the key in the fragment, and e2e tests check that no request
   made by the app contains the key [Repo: `e2e/create.spec.ts`, `e2e/ready.spec.ts`]. The app also
   sets `no-referrer` (meta tag, Vercel header, API header).
4. **Can anyone with the link view the document?** Yes, until expiry, revocation or the view limit
   [Repo: README "Known limitations"].
5. **Is the encryption Java code?** No. It's TypeScript in the browser using Web Crypto
   (`frontend/src/lib/crypto.ts`). The Java backend stores and returns bytes it can't read.
6. **Why AES-GCM rather than AES-CBC?** `CLAUDE.md` specifies AES-GCM 256; the reason over CBC is not
   recorded. What the code shows: decryption rejects a wrong key or modified ciphertext
   [Repo: `crypto.test.ts`]. Each share has its own key and a random 12-byte IV.
7. **Why watermark in the browser?** The server never has the plaintext, so it can't
   [Repo: architecture]. The watermark makes copies traceable; it doesn't prevent screenshots
   [Repo: README].
8. **How is photo metadata removed?** Canvas re-encode, then segment-level stripping of EXIF, XMP,
   ICC, comments and other APP segments, then a check that refuses the upload if any remain;
   orientation is read first so the photo stays upright [Repo: `lib/image.ts`, `lib/jpeg.ts`,
   `e2e/create.spec.ts`]. TypeScript, not Java.
9. **How do owners revoke without accounts?** Create returns a 32-byte random manage token; the
   browser stores it in localStorage with JSON backup/restore; the server stores only its SHA-256
   hash [Repo: `Tokens`, `storage.ts`].
10. **Why SHA-256 and not bcrypt?** `CLAUDE.md` specifies SHA-256. [Analysis] bcrypt's slowness
    protects guessable secrets like passwords; a 32-byte random token isn't guessable, so a fast hash
    is enough.
11. **What timing attack is handled?** Tokens are compared as SHA-256 hashes with
    `MessageDigest.isEqual`, and unknown ids are compared against a dummy hash so both paths do the
    same hashing work (code comment). Unknown id and wrong token return the same 404
    [Repo: `Tokens.matches`, `ManageService`].
12. **Why can't a 3-view link be opened 4 times?** One conditional UPDATE does the check and the
    increment; the test runs 20 parallel opens against max_views = 3 and expects exactly 3 successes
    (on H2) [Repo: `ShareRepository.consumeView`, `OpenAndManageTest`].
13. **Why not optimistic locking?** [Analysis] `@Version` would detect conflicts and need retries;
    the conditional UPDATE needs neither. (The brief also specified this UPDATE [Repo: `CLAUDE.md`].)
14. **What if the cleanup job doesn't run?** Every request computes the status from `expires_at`,
    `revoked_at`, `max_views` and `view_count`; the job only nulls blobs and deletes old rows; it also
    runs at startup [Repo: `ShareState.statusAt`, `CleanupJob`; test
    `ShareApiTest.statusReportsExpiredEvenBeforeCleanupRuns`].
15. **Why is status separate from open?** `CLAUDE.md` requires calling `/open` only on click "so
    link-preview bots don't consume views". GET status never increments `view_count` [Repo test].
16. **How is rate limiting done?** Bucket4j buckets in memory keyed by client IP: `CF-Connecting-IP`
    if present, else the TCP peer address; `X-Forwarded-For` is ignored. 30/min on `/api/s/**`,
    10/min on creates; 429 with `Retry-After`. A test shows a spoofed `X-Forwarded-For` doesn't get
    a fresh bucket [Repo: `ClientInfo`, `RateLimitFilter`, `Phase3Test`].
17. **What does the CSP restrict?** Directive by directive [Repo: `frontend/vercel.json`]:
    scripts, styles and fonts only from the app's origin; images from the app's origin, `blob:` and
    `data:`; `fetch`/XHR/WebSocket (`connect-src`) only to the app's origin and
    `https://seenotkeep-api.onrender.com`; no plugins (`object-src 'none'`); no `<base>` tag
    (`base-uri 'none'`); forms submit only to the app's origin; the page can't be framed
    (`frame-ancestors 'none'`); other resource types default to the app's origin
    (`default-src 'self'`). An e2e test confirms a `fetch` to another origin fails
    [Repo: `e2e/viewer.spec.ts`].
    **What it does not do:** it doesn't restrict navigation. A script running in the page could
    still send the browser (and the URL) to another site, for example by changing
    `window.location`. So it limits how an injected script could send data out; it doesn't make
    that impossible.
18. **What breaks at 10,000 users?** [Analysis] Blobs of up to 5 MB each in Postgres would grow the
    database quickly (object storage would fit better); in-memory rate limits are per instance (a
    shared store such as Redis would be needed with several instances); blobs are sent as base64
    JSON and held in memory; one 512 MB instance limits concurrent large uploads; the cleanup job
    has no cross-instance lock.
19. **Why store ciphertext in Postgres?** The `CLAUDE.md` schema specifies `blob BYTEA`. Revoke and
    cleanup are single-statement updates that null it [Repo]. [Analysis] Cost: database size and
    memory.
20. **Why UUIDs?** `CLAUDE.md` specifies a random v4 UUID; the code uses `UUID.randomUUID()`.
    [Analysis] Random ids can't be walked like sequential ones, and don't reveal how many links
    exist.
21. **How is it tested without Docker?** Backend: 37 Spring Boot tests with MockMvc on H2 in
    PostgreSQL mode, schema built by Flyway. Frontend: 59 Vitest unit tests and 179 Playwright
    tests with a mocked API under the production headers, including axe, 390 px, reduced-motion,
    keyboard and layout-shift checks [Repo: test files; counts: Session, 17 Dec 2026].
22. **Why H2 and not Testcontainers?** `CLAUDE.md`: "No local Docker and no local database… use H2
    in PostgreSQL mode". [Analysis] Trade-off: H2's PostgreSQL mode isn't Postgres; the concurrency
    test in particular hasn't run on Postgres.
23. **What deployment problems came up?** [Setup, reported by the owner] The first Render deploy
    failed because `DATABASE_URL` didn't start with `jdbc`; the fix was the JDBC form
    `jdbc:postgresql://<host>/<db>?sslmode=require` with `channel_binding` removed and the
    credentials in `DB_USERNAME`/`DB_PASSWORD`. Render's instance type defaulted to a paid plan, so
    Free had to be selected manually.
24. **What memory problems came up?** [Session, 16 Dec 2026] With `-Xmx300m` the jar reached 563 MB
    RSS under load, and a 5 MB upload hit `OutOfMemoryError` on direct buffer memory. Fixes now in
    the repo: in-memory multipart parts (`file-size-threshold=6MB`), `jdk.nio.maxCachedBufferSize`,
    heap 256 MB, C1 only, SerialGC; measured ~455 MB afterwards (Dockerfile comment).
25. **What Spring proxy bug came up?** The cleanup job called its own `@Transactional` method from
    inside the class, which bypasses the proxy, so it ran without a transaction; fixed with
    `TransactionTemplate` [Repo: `CleanupJob` comment; Session, 16 Dec 2026].
26. **How does the UI stay honest about security?** `UI-REDESIGN.md` requires security visuals to
    reflect real state. In code: "Location data removed" only after `exportJpeg`; progress labels
    set just before each real step; REVOKED only after the 204; a countdown reaching zero triggers
    one server re-check per `expiresAt` value (`recheckOnExpiry`) [Repo: `CreatePage.tsx`,
    `ViewerPage.tsx`, `LinksPage.tsx`; tests in `e2e/`].
27. **How is accessibility checked?** axe WCAG 2.2 AA on every scene, a focus-ring check on every tab
    stop, a keyboard-only create → copy → open → close → revoke test, and hold-to-revoke by holding
    Enter/Space with an `aria-describedby` hint [Repo: `e2e/sweeps.spec.ts`, `e2e/keyboard.spec.ts`,
    `components/HoldButton.tsx`].
28. **Main limitations?** Screenshots can't be prevented; anyone with the link can view; links can't
    be recovered from My links; clearing browser data loses manage tokens without a backup; rate
    limits are per instance; one allowed frontend origin [Repo: README].
29. **What would you do differently?** [Plan] Object storage for blobs; binary responses instead of
    base64 JSON; run the backend tests against real Postgres; a shared rate-limit store if scaling
    out; run the e2e suite in CI; consider an optional passphrase.
30. **What was decided during the build vs given by the brief?** The brief fixed the core
    (zero-knowledge, schema, endpoints, presets, hosting) [Repo: `CLAUDE.md`]. Decided during the
    sessions: `CF-Connecting-IP` instead of `X-Forwarded-For`, keeping Java 21, the memory settings,
    orientation-preserving metadata stripping, the dev-only e2e suite, the local H2 profile,
    exposing `Retry-After`, and the CSP `connect-src` restriction (see §6).

### 3.5 Pitches

Every claim below is covered by the sources above; the last bullet of the 2-minute version is a plan.

**60 seconds.** "SeeNotKeep is a way to share an ID photo without handing over a file. Your browser
watermarks the photo with who it's for and why, strips metadata such as GPS, encrypts it with
AES-256-GCM using the browser's Web Crypto API, and uploads only the encrypted copy. You get a link
that stops working at the expiry or view limit you chose, and you can revoke it and see an access
log. The key goes after the hash sign in the link; it's never sent to my API or stored on the
server, so nothing the server stores can decrypt the document. It's React and TypeScript on Vercel,
a Java 21 Spring Boot API on Render, and Postgres on Neon."

**2 minutes.** The 60-second version, then:
- "View limits are enforced with a single conditional UPDATE that checks and increments in one
  statement. A test fires 20 simultaneous opens at a 3-view link and exactly 3 succeed.
- The owner's revoke token is 32 random bytes; the server keeps only its SHA-256 hash and compares
  in constant time, and an unknown link and a wrong token both get the same 404.
- Rate limiting is per IP with Bucket4j. The code ignores `X-Forwarded-For`, and a test proves a
  spoofed one doesn't bypass the limit.
- The frontend has a strict Content-Security-Policy: scripts only from the app, and fetch/XHR only to
  the app and the API. A test proves a fetch to any other origin is blocked. It doesn't restrict
  navigation, so it narrows the ways an injected script could send data out rather than ruling it
  out.
- The backend targets a 512 MB instance. I load-tested the jar locally, found an out-of-memory with
  5 MB uploads, and fixed it with in-memory uploads and JVM tuning: about 455 MB under my test load.
- Tests: 37 backend integration tests on H2, 59 frontend unit tests and 179 Playwright tests
  including accessibility and keyboard checks.
- If I scaled it, I'd move the encrypted files to object storage and the rate limits to a shared
  store."

---

## 4. Architecture and data flows

Diagram [Repo: README "Architecture"; the cron-job.org line is Setup]:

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
 /s/{id}#{key}
        ├── GET  /api/s/{id} ─────────────────▶ status only (no view counted)
        └── POST /api/s/{id}/open  (on click) ─▶ atomic view count + access log ──▶ access_logs
            ◀──────── { iv, blob } ───────────┘
 decrypt locally → <img src="blob:…">

 cron-job.org ── GET /api/health every 10 min
```

### API [Repo: controllers; README "API"]

All errors use `{ "error": "...", "message": "..." }`.

| Method & path | Purpose | Notes |
|---|---|---|
| `POST /api/shares` | Create | multipart: `blob` (≤ 5 MB), `iv` (base64, 12 bytes), `recipient`, `purpose` (≤ 100 chars), `expiresAt` (ISO-8601 with offset, future, ≤ 366 days), optional `maxViews` (≥ 1). `201 { id, manageToken, expiresAt }`. 10/min per IP. |
| `GET /api/s/{id}` | Status | `{ status, expiresAt }`; `ACTIVE`, `EXPIRED`, `REVOKED`, `LIMIT_REACHED`, or `NOT_FOUND` (404). No view counted. 30/min per IP. |
| `POST /api/s/{id}/open` | Ciphertext | Counts one view atomically. `200 { iv, blob }`, `410 { status }`, or `404`. Logged. Shares the 30/min bucket. |
| `GET /api/shares/{id}` | Owner details | `X-Manage-Token`. Status, expiry, views, created/revoked times, recipient, purpose, newest 500 log entries. Wrong/missing token → 404. |
| `DELETE /api/shares/{id}` | Revoke | `X-Manage-Token`. Nulls the blob, sets `revoked_at`; `204`. Wrong/missing token → 404. Idempotent. |
| `GET /api/health` | Health | `200 {"status":"UP"}`; no database access. |

### Frontend screens [Repo: pages and `lib/viewer.ts`]

- `/` Create: drop zone → chosen file with live preview → progress button → Link ready (link field,
  Copy, Share when supported, countdown, views, backup prompt, "SEEN · NOT KEPT" stamp).
- `/s/:id` Viewer: checking → sealed placeholder with expiry and "View document" → document open
  (countdown, redaction overlay, Close) → unavailable kinds `EXPIRED`, `REVOKED`, `LIMIT_REACHED`,
  `NOT_FOUND`, `DECRYPT`, `NETWORK`, `RATE_LIMITED`, `ERROR`.
- `/links` My links: count, Back up, Restore, rows with status, recipient/purpose, countdown, views,
  Log expansion, Hold to revoke / Remove / Retry; empty state.
- `*` 404 page.

---

## 5. Security model

Everything here is [Repo] unless labelled.

- **Encryption**: AES-GCM-256 in the browser, random 12-byte IV, one key per share
  (`lib/crypto.ts`). The server stores ciphertext and IV (`V1__init.sql`).
- **Key handling**: the key is only in the link fragment (`lib/link.ts`). Tests check it is not in
  localStorage (`e2e/ready.spec.ts`), not in a backup file (`e2e/links.spec.ts`), and not in any
  request made during creation (`e2e/create.spec.ts`). `no-referrer` is set by `index.html`,
  `vercel.json` and `SecurityHeadersFilter` (API paths `/api/s/**` and `/api/shares/**`, together
  with `Cache-Control: no-store`). That browsers don't transmit the fragment is a
  [Brief/README claim] relied on, not tested beyond those checks.
- **Manage tokens**: 32 `SecureRandom` bytes (base64url); SHA-256 hex stored; constant-time compare;
  dummy hash for unknown ids; one 404 for unknown/wrong/missing (`Tokens`, `ManageService`;
  `OpenAndManageTest`, `TokensTest`).
- **Ids**: `UUID.randomUUID()` (`ShareService`).
- **Metadata**: canvas re-encode, segment strip, verify-or-refuse; orientation preserved
  (`image.ts`, `jpeg.ts`; `e2e/create.spec.ts`).
- **View control**: status never counts a view; `/open` only on click; atomic counting; expiry,
  revocation and limits checked on every request; blob nulled on revoke and by cleanup.
- **Client IP**: `CF-Connecting-IP` if present, else TCP peer; `X-Forwarded-For` ignored;
  `forward-headers-strategy=none`. README: logged IPs are a signal, not proof of who viewed.
- **Rate limits**: 30/min `/api/s/**`, 10/min create, per IP, in memory; 429 + `Retry-After`.
- **CORS**: one allowed origin (`FRONTEND_ORIGIN`).
- **Content-Security-Policy** (`frontend/vercel.json`), directive by directive:

  | Directive | Restricts |
  |---|---|
  | `default-src 'self'` | Fallback for resource types not listed below: app origin only |
  | `script-src 'self'` | Scripts only from the app origin; no inline scripts or `eval` (no `'unsafe-inline'` / `'unsafe-eval'`) |
  | `style-src 'self'` | Stylesheets only from the app origin; no inline styles |
  | `img-src 'self' blob: data:` | Images from the app origin, `blob:` URLs (the decrypted document) and `data:` URLs |
  | `font-src 'self'` | Fonts only from the app origin |
  | `connect-src 'self' https://seenotkeep-api.onrender.com` | `fetch`, XHR, WebSocket and similar connections only to the app origin and the API |
  | `object-src 'none'` | No `<object>`/`<embed>` plugins |
  | `base-uri 'none'` | No `<base>` element |
  | `form-action 'self'` | Form submissions only to the app origin |
  | `frame-ancestors 'none'` | The app can't be embedded in a frame (also `X-Frame-Options: DENY`) |

  Not restricted by this policy: top-level navigation (e.g. a script setting `window.location` to
  another site, taking the URL with it). Tests: `src/lib/csp.test.ts` (directive values) and
  `e2e/viewer.spec.ts` (a cross-origin `fetch` fails under the policy).
- **Other frontend headers**: `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`.
- **Secrets**: config comes from environment variables (`application.properties` uses
  `${DATABASE_URL}`, `${DB_USERNAME}`, `${DB_PASSWORD}`, `${FRONTEND_ORIGIN}`, `${PORT}`); README:
  `.env` files are git-ignored and `VITE_` variables end up in the public bundle.
- **Uploads**: multipart parts kept in memory up to 6 MB (`file-size-threshold=6MB` and its comment).
- **Viewer image**: object URL revoked on close/unmount; `draggable={false}` and context menu
  disabled (README: a deterrent; screenshots can't be prevented).

---

## 6. Decision log

Columns: **Decision (A)** | **Alternatives (B, C)** | **Why A over B** | **Trade-off / cost of A** |
**Phase** | **Where in code / source**. Rationale is labelled [Analysis] when it is reasoning rather
than a recorded reason.

### Planning decisions (Phase = Planning)

| # | Decision (A) | Alternatives (B, C) | Why A over B | Trade-off / cost of A | Phase | Where / source |
|---|---|---|---|---|---|---|
| 1 | Zero-knowledge: encrypt in the browser; key only in the URL fragment | Server-side encryption; encryption at rest | `CLAUDE.md` hard rule; reason over B not recorded. [Analysis] The server can't read what it stores | Lost link = lost access; anyone with the link can view (README) | Planning | `CLAUDE.md`; `lib/crypto.ts`, `lib/link.ts` |
| 2 | No accounts, no PIN, no WhatsApp; sharing is just a link | Accounts; PIN; WhatsApp integration | `CLAUDE.md` hard rule; reason not recorded | Owner rights tied to one browser (see #6) | Planning | `CLAUDE.md` |
| 3 | A new link per recipient, each with its own expiry and view limit | One link for many recipients | Reason not recorded. Each link's watermark names one recipient and purpose [Repo] | More links to manage | Planning | [Owner]; `CreatePage.tsx` |
| 4 | Presets: Landlord 1 year/unlimited, Airbnb 2 days/3, Hotel 1 day/3, HR/Job 30 days/5, plus custom | Free-form only | Specified in `CLAUDE.md`; reason not recorded | Fixed list in code | Planning | `lib/presets.ts` `PRESETS` |
| 5 | The file is picked fresh each time; nothing stored on the device | Keep a copy of the ID | Reason not recorded | User re-selects the photo each time | Planning | [Owner]; no file persistence in `CreatePage.tsx` |
| 6 | Manage tokens in localStorage, with backup/restore | Accounts; email links | Specified in `CLAUDE.md`; reason not recorded | Clearing browser data without a backup loses revoke/log access (README) | Planning | `lib/storage.ts`, `LinksPage.tsx` |
| 7 | Copy link + native Share sheet (hidden if unsupported) | Dedicated messaging buttons | Specified in `CLAUDE.md`; reason not recorded | No Share button where `navigator.share` is missing | Planning | `LinkReady.tsx`, `CopyButton.tsx` |
| 8 | Free hosting (Vercel + Render + Neon); no local DB or Docker | Paid hosting; local Postgres/Docker | `CLAUDE.md` hosting and hard rules; reason not recorded | Tests use H2, not Postgres; 512 MB instance | Planning | `CLAUDE.md` |
| 9 | UI "Stamp", chosen from Vault, Ledger and Stamp; dark only; desktop and phone layouts designed before coding | Vault; Ledger | Reason not recorded | Single theme | Planning | [Owner] for the choice among three; `UI-REDESIGN.md` for "approved Stamp design", dark only, desktop/phone specs |
| 10 | Name: SeeNotKeep | — | Reason not recorded | — | Planning | [Owner]; `CLAUDE.md` title |

### Backend and data decisions

| # | Decision (A) | Alternatives (B, C) | Why A over B | Trade-off / cost of A | Phase | Where / source |
|---|---|---|---|---|---|---|
| 11 | Atomic conditional UPDATE to consume a view | B: SELECT then UPDATE; C: optimistic locking | Query specified in `CLAUDE.md`. [Analysis] B can let two requests pass the same check; C needs retries | Denial reason needs a second query; concurrency test only on H2 | Build 2 | `ShareRepository.consumeView`; `OpenAndManageTest.concurrentOpensNeverExceedMaxViews` |
| 12 | Ciphertext in Postgres (`BYTEA`, nullable) | Object storage | Schema specified in `CLAUDE.md`; reason not recorded | [Analysis] DB size; whole blob in memory, base64 in JSON | Build 1 | `V1__init.sql`, `Share.blob` |
| 13 | SHA-256 for manage tokens | bcrypt/argon2 | Specified in `CLAUDE.md`. [Analysis] Token is 256-bit random, so a slow hash adds nothing | [Analysis] Unsuitable for low-entropy secrets (none are hashed this way) | Build 1 | `share/Tokens.java` |
| 14 | Constant-time compare, dummy hash for unknown ids, 404 for wrong token | `equals`; 401/403 | Constant-time compare and 404 specified in `CLAUDE.md`; dummy hash: code comment "so both paths do the same hashing work" | Owners get a generic 404 on a bad token | Build 2 | `Tokens.matches`, `ManageService.authorise` |
| 15 | Key in the URL fragment | Query parameter | `CLAUDE.md` hard rule (server must never receive the key); reason for fragment over other options not recorded | Key visible in the address bar (kept: #36) | Planning | `lib/link.ts`; `e2e/create.spec.ts` |
| 16 | AES-GCM-256 | AES-CBC | Specified in `CLAUDE.md`; reason over CBC not recorded. Code shows wrong key/tampering is rejected | IV must not repeat per key (one key per share, random IV) | Build 4 | `lib/crypto.ts`, `crypto.test.ts` |
| 17 | UUID v4 ids | Sequential ids | Specified in `CLAUDE.md`. [Analysis] Not enumerable | [Analysis] 16-byte keys | Build 1 | `ShareService.create` |
| 18 | Status check separate from `/open`; open only on click | Count on page load | `CLAUDE.md`: "so link-preview bots don't consume views" | One extra request per view | Build 1–2, 5 | `PublicShareController`, `ViewerPage.tsx` |
| 19 | Status computed on every request | Rely on the cleanup job | `CLAUDE.md` (because Render free instances sleep [Brief claim, unverified]) | Small per-request work | Build 1 | `ShareState.statusAt` |
| 20 | `@Scheduled` cleanup hourly + at startup | DB-level TTL | Specified in `CLAUDE.md`; reason over B not recorded | Assumes one instance | Build 3 | `CleanupJob` |
| 21 | `TransactionTemplate` in the cleanup job | `@Transactional` on a self-invoked method | Self-invocation bypassed the proxy and the job failed (code comment; Session, 16 Dec 2026) | Slightly more code | Build 3 | `CleanupJob.run` |
| 22 | Bucket4j, in memory | Redis-backed; hand-written | Bucket4j named in `CLAUDE.md`; in memory: class comment "In-memory buckets suit a single Render instance" | Per-instance counters (README); lost on restart | Build 3 | `RateLimitFilter` |
| 23 | Client IP from `CF-Connecting-IP` (else TCP peer); XFF ignored; `forward-headers-strategy=none` | First `X-Forwarded-For` entry (as `CLAUDE.md` said) | The owner rejected XFF's first entry because clients can spoof it [Owner; Session, 16 Dec 2026]. Test: spoofed XFF doesn't bypass the limit | Deviates from `CLAUDE.md`; correctness depends on whatever sets `CF-Connecting-IP` upstream, which the repo doesn't verify | Build 3 | `ClientInfo`, `application.properties`, `Phase3Test` |
| 24 | Flyway, `ddl-auto=none` | `ddl-auto=update` | Flyway V1 specified in `CLAUDE.md`; reason over B not recorded | Hand-written migrations | Build 1 | `V1__init.sql`, `application.properties` |
| 25 | H2 in PostgreSQL mode for tests | Testcontainers | `CLAUDE.md`: no local Docker, use H2 | Not real Postgres | Build 1 | `src/test/resources/application.properties` |
| 26 | Validation in code + `ApiException` + one JSON error shape | Bean Validation annotations | Error shape specified in `CLAUDE.md`; plain-code validation: reason not recorded | Validation starter unused | Build 1, 3 | `ShareService`, `GlobalExceptionHandler` |
| 27 | JVM: `-Xmx256m`, C1 only, SerialGC, capped metaspace/code cache/direct memory, `MALLOC_ARENA_MAX=2` | `-Xmx350m` (example in `CLAUDE.md`); JVM defaults | Measured: `-Xmx300m` gave 563 MB RSS; final flags ~455 MB [Session, 16 Dec 2026; Dockerfile comment] | [Analysis] Lower peak throughput; not measured on Render | Build 7 | `backend/Dockerfile` |
| 28 | Uploads in memory (`file-size-threshold=6MB`) + `jdk.nio.maxCachedBufferSize` | Default temp files | A 5 MB upload hit `OutOfMemoryError` on direct buffer memory [Session, 16 Dec 2026]; comments in `application.properties` and the Dockerfile describe the cause | Each in-flight upload holds up to 6 MB of heap | Build 7 | `application.properties`, `Dockerfile` |
| 29 | Java 21 | Newer Java | `CLAUDE.md`: "matching LTS Java"; owner said "Keep Java 21" [Session, 16 Dec 2026] | — | Build 1 | `pom.xml`, `Dockerfile` |
| 30 | Mockito as a Java agent in Surefire | Dynamic self-attach | `pom.xml` comment: newer JDKs warn about self-attaching "and will eventually disallow" it; owner asked to fix the warnings [Session, 17 Dec 2026] | Extra plugin config | After Build 7 (warnings fix) | `pom.xml` |
| 31 | Local backend on H2 via `-Plocal` | Local Postgres; Docker | No local DB/Docker (`CLAUDE.md`); owner asked for an in-memory H2 dev profile [Session, 17 Dec 2026] | Data lost on restart | After Build 7 (local run) | `pom.xml` profile, `application-local.properties` |
| 32 | Expose `Retry-After` via CORS | Parse the message text | Frontend reads the header to show the wait time (`lib/api.ts` `parseRetryAfter`). Approved by the owner as an exception to the UI brief's "frontend only" rule | Backend change | UI 5 (approved 17 Dec 2026 after the UI 5 summary, before UI 6 began) | `WebConfig`, `Phase3Test.corsExposesRetryAfterOnCrossOrigin429` |

### Frontend decisions

| # | Decision (A) | Alternatives (B, C) | Why A over B | Trade-off / cost of A | Phase | Where / source |
|---|---|---|---|---|---|---|
| 33 | Watermark in the browser | Server-side | `CLAUDE.md` (canvas watermark); the server never has plaintext | [Analysis] A modified client could skip it | Build 4 | `lib/image.ts` |
| 34 | Canvas re-encode, then strip metadata segments; refuse the upload if any remain | Trust the canvas export alone | Owner asked to confirm the export carries no metadata [Session, 16 Dec 2026]. The export is verified and refused if any metadata segment remains | Any embedded colour profile is removed too | Build 4 | `exportJpeg`, `jpeg.ts`, `e2e/create.spec.ts` |
| 35 | Read EXIF orientation before stripping; detect whether the browser already applies it | Ignore orientation | Owner asked that phone photos keep the correct orientation [Session, 16 Dec 2026] | Extra probe at load | Build 4 | `readOrientation`, `browserAppliesExifOrientation`; `e2e/create.spec.ts` |
| 36 | Keep the key in the address bar on the viewer | Remove it with `history.replaceState` | Owner's decision [Session, 16 Dec 2026]; reason not recorded | Key stays in browser history | Build 5 | `ViewerPage.tsx` |
| 37 | Playwright e2e as a dev-only suite with a mocked API | Part of `npm test`; real backend | Owner asked for it as a dev-only test with a separate npm script [Session, 16 Dec 2026] | Mock must track the real API | Build 5 | `frontend/e2e/`, `package.json` `test:e2e` |
| 38 | Self-hosted fonts + preload of five WOFF2 files | Google Fonts; no preload | `UI-REDESIGN.md` requires self-hosting. Preload: CLS measured 0.0227 before the fix [Session, 17 Dec 2026]; `perf.spec.ts` now requires < 0.01 | 85,124 bytes of WOFF2 [Session, 17 Dec 2026] | UI 1, UI 6 | `fonts.css`, `vite.config.ts` |
| 39 | "NO LIMIT" instead of "∞" | B: "∞" as `UI-REDESIGN.md` specifies (line 152 "VIEWS {used} / {limit or ∞}", line 203 "∞ for unlimited"); C: adding a font that has the glyph | No IBM Plex Mono Fontsource subset contains U+221E [Session, 17 Dec 2026, checked with fontTools], so "NO LIMIT" is shown instead. This is a deviation from `UI-REDESIGN.md`, which has no NO LIMIT fallback. Decided by the owner [Session, 17 Dec 2026]: Claude Code reported that "∞" falls outside the Latin font subset and offered to add the subset that contains it; the owner instructed: check whether an IBM Plex Mono Fontsource subset contains U+221E, add it if so, "otherwise display "NO LIMIT" instead" | Longer label; differs from the brief | UI 1–2 | `lib/format.ts` `formatViewCount`, `lib/presets.ts` |
| 40 | "Location data will be removed" until stripping has run, then "Location data removed" | Show "removed" up front | `UI-REDESIGN.md` rule | — | UI 2 | `CreatePage.tsx` `metadataRemoved` |
| 41 | Progress labels set with `flushSync` + `nextFrame()` before each real step | Timer-driven progress | `UI-REDESIGN.md` forbids timers. Code comment: lets the label paint before the step runs; in the session "Encrypting…" was otherwise never visible [Session, 17 Dec 2026] | One frame per step | UI 2 | `CreatePage.tsx` |
| 42 | 429 shown as "Too many attempts" + wait time from `Retry-After` | Server's raw message | Owner's instruction [Session, 17 Dec 2026] | Falls back to "a minute" if the header can't be read | Approved after UI 4, built in UI 5 | `lib/api.ts`, `lib/viewer.ts` |
| 43 | Countdown at zero re-checks the server once per `expiresAt` | Trust the device clock; repeat checks | `UI-REDESIGN.md` (statuses from real API responses). [Analysis] Once per value avoids a request loop if clocks differ | One extra request at expiry | UI 4–5 | `ViewerPage.tsx` `recheckOnExpiry`, `LinksPage.tsx` |
| 44 | Hold-to-revoke (1.2 s, pointer or Enter/Space) | `window.confirm` | `UI-REDESIGN.md` ("Hold to Confirm") | Slower; needs a screen-reader hint (`aria-describedby`) | UI 5 | `HoldButton.tsx` |
| 45 | File row in the preview column on Create | Above the form fields | Removed a layout shift measured in UI 6 [Session, 17 Dec 2026] | Differs from the brief's layout | UI 6 | `CreatePage.tsx` |
| 46 | `overflow-x: clip` on `.page` | `overflow-x: hidden` | Owner's instruction: `clip` doesn't create a scroll container or cut focus rings [Owner; Session, 17 Dec 2026] | — | Approved after UI 3 | `styles/components.css` |
| 47 | CSP `connect-src 'self' https://seenotkeep-api.onrender.com` (was `'self' https:`); e2e preview swaps only that origin | Keep `https:` | Owner's request. Effect: `fetch`/XHR/WebSocket from the page can reach only the app and the API, so an injected script can't use them to send data to other origins (`e2e/viewer.spec.ts`). It does not restrict navigation | Changing the Render URL needs a `vercel.json` change | Post-deploy | `vercel.json`, `vite.config.ts` `previewHeaders()`, `csp.test.ts` |
| 48 | Opt-in polling watcher `VITE_POLL=1` | Default watching | Code comment: no file-change events for `/mnt/c` under WSL. In the session the dev server served stale code until restarted with polling [Session, 17 Dec 2026] | CPU for polling; off by default | Dev tooling (between UI 2 and UI 3) | `vite.config.ts` |

---

## 7. Repository map [Repo]

```
backend/
  Dockerfile                         multi-stage build, JVM settings for 512 MB
  pom.xml                            Spring Boot 4.2.0, Java 21, Bucket4j, H2 (test/local), Surefire agent
  src/main/java/com/seenotkeep/
    SeeNotKeepApplication.java
    config/  AppProperties, ClockConfig, RateLimitProperties, SchedulingConfig, WebConfig
    share/   Share, AccessLog, ShareRepository, AccessLogRepository, ShareService, ViewService,
             ManageService, Tokens, ShareState, ShareDetails, ShareStatus, AccessResult
    web/     ShareController, PublicShareController, HealthController, ClientInfo,
             RateLimitFilter, SecurityHeadersFilter, GlobalExceptionHandler, JsonErrorController,
             ApiException, ErrorResponse
    cleanup/ CleanupJob
  src/main/resources/application.properties, db/migration/V1__init.sql
  src/local/resources/application-local.properties   (only with -Plocal)
  src/test/java/com/seenotkeep/      ShareApiTest, OpenAndManageTest, Phase3Test, TokensTest
  src/test/resources/application.properties          (H2 in PostgreSQL mode)
frontend/
  vercel.json, vite.config.ts, playwright.config.ts, index.html, .nvmrc, .env.example
  src/App.tsx, main.tsx
  src/pages/       CreatePage, ViewerPage, LinksPage, NotFoundPage
  src/components/  shared UI components
  src/lib/         api, crypto, encoding, image, jpeg, link, presets, storage, format, viewer (+ tests)
  src/styles/      tokens, fonts, base, components, create, ready, viewer, links
  e2e/             Playwright specs, mockApi.ts, scenes.ts, helpers.ts
docs/PROJECT-NOTES.md   this file
CLAUDE.md               project brief
UI-REDESIGN.md          "Stamp" redesign brief
README.md               setup, deployment, API, security model, limitations
```

---

## 8. Working on it locally

From the README [Repo: README "Running locally"]; no local database or Docker.

**Backend with in-memory H2** (Java 21):
```bash
cd backend
./mvnw spring-boot:run -Plocal     # http://localhost:8080
```
Adds H2 and `application-local.properties` (H2 in PostgreSQL mode, CORS for
`http://localhost:5173`); data is lost on stop; not in the production jar or image.

**Backend against a Neon database**:
```bash
cd backend
export DATABASE_URL='jdbc:postgresql://<host>/<db>?sslmode=require'
export DB_USERNAME='<user>'
export DB_PASSWORD='<password>'
export FRONTEND_ORIGIN='http://localhost:5173'
./mvnw spring-boot:run
```

**Frontend** (Node 24):
```bash
cd frontend
nvm use
npm install
cp .env.example .env.local      # VITE_API_BASE_URL=http://localhost:8080
npm run dev                     # http://localhost:5173
```
The README says to use `http://localhost:5173` (not `127.0.0.1`) so the CORS origin matches.

**Observed in the sessions** [Session, 16–17 Dec 2026]
- The machine's default Node was 20.5; `nvm use` (Node 24) was needed before npm commands.
- On `/mnt/c` under WSL the dev server served stale code until started with polling:
  `VITE_POLL=1 VITE_API_BASE_URL=http://localhost:8080 npx vite --port 5173`.
- A broad `pkill -f` pattern killed the shell running it; Java processes were afterwards stopped by
  PID.

---

## 9. Testing

**Latest runs** [Session, 17 Dec 2026; recorded only in the session, not in the repo]:

| Suite | Command | Result | When |
|---|---|---|---|
| Backend | `cd backend && ./mvnw verify` | 37 passed (OpenAndManageTest 9, Phase3Test 12, ShareApiTest 15, TokensTest 1) | 17 Dec 2026, final UI 6 run (after the `Retry-After` test was added) |
| Frontend unit | `cd frontend && npm test` | 59 passed | 17 Dec 2026, run for the CSP change |
| Frontend browser | `npx playwright install chromium` (first time), then `npm run test:e2e` | 179 passed | 17 Dec 2026, run for the CSP change |

No suite was re-run for this document. The per-class counts match the `@Test` annotations in the repo
(9 + 12 + 15 + 1 = 37) [Repo].

**Backend tests** [Repo: `backend/src/test/java/com/seenotkeep/`]
- `ShareApiTest`: create valid / without maxViews / past expiry / malformed expiry / oversized blob
  / blank or long text / bad IV and zero maxViews / missing blob; status active without counting a
  view, expired before cleanup, revoked and limit reached, unknown/malformed id; health.
- `OpenAndManageTest`: open increments and logs OK; 410 reasons logged; concurrency (20 opens,
  max 3); manage with wrong/correct token; revoke nulls blob and is idempotent.
- `Phase3Test`: cleanup nulls blobs, deletes after 30 days, runs in a transaction; 30/min and
  10/min limits; spoofed XFF; manage/health not limited; CORS allowed/rejected/`Retry-After`
  exposed; no-store/no-referrer; JSON error bodies.
- `TokensTest`: uniqueness and hash matching.

**Frontend unit tests** [Repo: `frontend/src/lib/*.test.ts`]: crypto, link, backup, storage,
presets, format, jpeg, viewer, csp.

**Browser tests** [Repo: `frontend/e2e/`]: `create.spec.ts` (orientations, no metadata, key never in
requests), `create-ui`, `ready` (incl. key not in localStorage or mock request log), `viewer`
(incl. CSP `connect-src`), `viewer-ui`, `links` (incl. hold-to-revoke, key not in backup), `sweeps`
(axe WCAG 2.2 AA, no horizontal scroll at 390×844, reduced motion), `keyboard` (focus ring on every
stop; keyboard-only flow), `perf` (CLS < 0.01, preview redraws, fonts), `foundations`.

**Measurements** [Session, 17 Dec 2026]
- Build sizes (Vite output): at the start of UI 1, before any redesign change: JS 284.28 kB
  (90.71 kB gzip), CSS 3.35 kB (1.22 kB gzip). After UI 5–6: JS 312.49 kB (99.52 kB gzip), CSS
  22.11 kB (5.44 kB gzip). Fonts: 85,124 bytes of WOFF2.
- Contrast ratios computed from the tokens: text 15.71, text-2 6.26, placeholder on surface 4.60,
  accent 9.17, danger-text 7.72, input border 1.33 (against the background unless stated).

---

## 10. Deployment

### Actual deployment [Setup: deployment setup (dashboard), not in code]

- **Frontend**: Vercel, imported from GitHub, https://seenotkeep.vercel.app;
  `VITE_API_BASE_URL=https://seenotkeep-api.onrender.com`.
- **Backend**: Render free web service, Docker, Singapore, Root Directory `backend/`, health check
  path `/api/health`, https://seenotkeep-api.onrender.com;
  `FRONTEND_ORIGIN=https://seenotkeep.vercel.app`.
- **Database**: Neon Postgres, Singapore, direct (non-pooler) host; `DATABASE_URL` in JDBC form
  `jdbc:postgresql://<host>/<db>?sslmode=require`, `channel_binding` removed.
- **Keep-alive**: cron-job.org pings `/api/health` every 10 minutes.
- **Issues hit**: the first deploy failed because the URL didn't start with `jdbc`; Render's
  instance type defaulted to a paid plan and Free had to be selected manually.

### Steps

Copied from the README [Repo: README "Deployment"], with placeholders. Statements about provider
behaviour from the README are marked.

Order: **Neon → Render → Vercel → back to Render (CORS) → cron-job.org.**

#### 1. Neon (database)

1. Create a project at neon.tech, in the region closest to the Render service.
2. Open **Connect** and copy the connection string with "Connection pooling" turned off (direct
   host, no `-pooler` in the name). The README's reason: Flyway runs migrations at startup and
   migrations should use a direct connection.
3. Convert it to JDBC format (below). Flyway creates the schema on first start [Repo].

**Converting the connection string.** Neon's URL has the form
`postgresql://<user>:<password>@<host>/<db>?sslmode=require&channel_binding=require`. Split it:

| Variable | Value |
|---|---|
| `DATABASE_URL` | `jdbc:postgresql://<host>/<db>?sslmode=require` |
| `DB_USERNAME` | `<user>` |
| `DB_PASSWORD` | `<password>` |

- Replace `postgresql://` (or `postgres://`) with `jdbc:postgresql://`.
- Move `user:password` into `DB_USERNAME` / `DB_PASSWORD` (no URL-encoding needed then).
- Keep `?sslmode=require`; drop `channel_binding=require` (README: it's a libpq option name, not a
  JDBC one).

#### 2. Render (backend)

1. Push the repo to GitHub.
2. **New → Web Service**, connect the repo.
3. Settings: Language/Runtime **Docker**; Root Directory `backend`; Dockerfile Path `./Dockerfile`;
   Instance type **Free** (select it explicitly [Setup: the default was a paid plan]); Region: same
   as Neon or nearest; Health Check Path `/api/health`.
4. Env vars: `DATABASE_URL`, `DB_USERNAME`, `DB_PASSWORD`, `FRONTEND_ORIGIN` (a placeholder such as
   `https://example.invalid` until the Vercel URL exists). Don't set `PORT` (README: Render
   provides it).
5. Deploy; check `https://<your-service>.onrender.com/api/health` returns `{"status":"UP"}`.

#### 3. Vercel (frontend)

1. **Add New → Project**, import the repo.
2. Root Directory `frontend`; Framework Preset Vite (build `npm run build`, output `dist`); Node.js
   24.x.
3. `VITE_API_BASE_URL = https://<your-service>.onrender.com` (no trailing slash). If the service URL
   differs from `https://seenotkeep-api.onrender.com`, change `connect-src` in `frontend/vercel.json`
   too [Repo].
4. Deploy and note the production URL.

`VITE_API_BASE_URL` is read through `import.meta.env` [Repo: `lib/api.ts`]; the README says it is
fixed at build time, so redeploy after changing it.

#### 4. Back to Render: CORS

Set `FRONTEND_ORIGIN` to the exact Vercel origin (scheme + host, no path, no trailing slash). Only
one origin is allowed [Repo: `WebConfig`], so other origins such as Vercel preview URLs are blocked.

#### 5. cron-job.org (keep-alive)

1. Create an account at cron-job.org.
2. Create a cronjob: GET `https://<your-service>.onrender.com/api/health`, every 10 minutes.
3. Optionally enable failure notifications; check the history shows HTTP 200.

Why [Brief/README claims about Render and Neon, not verified]: the README says free Render services
spin down after about 15 minutes idle with 30–60 s cold starts, that the free tier has a monthly
instance-hour allowance that one always-on service roughly uses up, and that Neon's compute can
scale to zero when idle. `CLAUDE.md` says Render free instances sleep and the first request after
idle is slow. None of these were measured in the sessions. Repo facts: `/api/health` doesn't touch
the database, and expiry/view limits don't depend on the instance staying awake.

#### After deploying

1. Create a link with a test image; copy it.
2. Open it in a private window: "View document", then the image.
3. My links shows 1 view and a log entry; hold to revoke; the viewer then shows the revoked state
   ("The sender revoked this link." [Repo: `lib/viewer.ts`]).
4. Back up your links.

### Environment variables [Repo: `application.properties`, README]

**Render (backend)**

| Variable | Required | Example | Notes |
|---|---|---|---|
| `DATABASE_URL` | yes | `jdbc:postgresql://<host>/<db>?sslmode=require` | JDBC format |
| `DB_USERNAME` | yes | `<user>` | Neon role |
| `DB_PASSWORD` | yes | `<password>` | Keep secret |
| `FRONTEND_ORIGIN` | yes | `https://seenotkeep.vercel.app` | Only CORS origin; exact match |
| `PORT` | set by Render (README) | — | `server.port=${PORT:8080}` (8080 locally) |
| `JAVA_OPTS` | no | see `backend/Dockerfile` | Overrides the JVM settings |

**Vercel (frontend)**

| Variable | Required | Example | Notes |
|---|---|---|---|
| `VITE_API_BASE_URL` | yes | `https://seenotkeep-api.onrender.com` | No trailing slash; build-time (README); public, in the bundle (README); must match `connect-src` in `vercel.json` |

**Dev/test only**

| Variable | Where | Purpose |
|---|---|---|
| `VITE_POLL=1` | local Vite dev server | Polling watcher [Repo: `vite.config.ts`] |
| `E2E_API_ORIGIN` | set by `playwright.config.ts` | Swaps the API origin in `connect-src` for the mock API [Repo] |

---

## 11. Open items and known limitations

**Open items**
- **Input border contrast**: 1.33:1 against the background [Session, 17 Dec 2026, computed from
  `tokens.css`]. [Analysis] Below WCAG 1.4.11's 3:1 for field boundaries; axe didn't flag it; each
  field has a visible label. Not changed.
- **Render URL hard-coded in the CSP** [Repo: `vercel.json`]: moving the backend needs a
  `vercel.json` change.
- **Flyway H2 warning** in backend test output [Session, 17 Dec 2026]: left as is.
- **Unused dependency** [Repo: `pom.xml`]: `spring-boot-starter-validation`, no annotations used.
- **README wording**: README "After deploying" step 3 says "This link was revoked"; the app says
  "The sender revoked this link." [Repo: README, `lib/viewer.ts`].
- **Concurrency test not run on Postgres** [Repo: tests use H2]. [Analysis] Worth one run against a
  Neon branch.
- **Unexplained dev-server stop** [Session, 17 Dec 2026]: both local dev servers exited with code 143
  (a stop signal) from an unknown source; not reproduced.

**Known limitations** [Repo: README "Known limitations", `CLAUDE.md`]
- Recipients can screenshot; the watermark only makes copies traceable.
- Anyone with the full link can view until expiry or view limit.
- Share links can't be recovered from My links (keys are never stored).
- Clearing browser data loses manage tokens unless restored from a backup.
- Render free tier sleeps; the first request after idle is slow [Brief claim, unverified; the
  cron-job.org ping is meant to avoid it].
- Rate limits are per instance (in memory).
- Logged IPs are approximate.
- One allowed frontend origin; Vercel preview deployments can't call the API.

---

## 12. Milestones

- **Planning and design decisions** [Owner; `CLAUDE.md`, `UI-REDESIGN.md`]: zero-knowledge model,
  no accounts, presets, free hosting, "Stamp" UI, name.
- **Build phases 1–7** [Session, 16 Dec 2026]: backend API, schema, cleanup/rate limits/CORS;
  frontend Create, Viewer, My links; Dockerfile, `vercel.json`, README. Follow-ups on 17 Dec: warning
  fixes, local H2 profile.
- **UI redesign phases 1–6** [Session, 17 Dec 2026]: foundations; Create; Link ready; Viewer; My
  links/empty/404; responsive, reduced-motion, accessibility and performance pass.
- **Deployment** [Setup]: Neon, Render (Docker, Free), Vercel, cron-job.org; live site tested.
- **Post-deploy hardening** [Repo: commits `6ded618`, `6342597`; Setup: `Retry-After` verified
  live]: CSP `connect-src` restricted, `Retry-After` exposed via CORS, `*.tsbuildinfo` untracked.

---

## 13. Resuming work with Claude

Point Claude at, in order:
1. `CLAUDE.md`: hard rules and build order.
2. `docs/PROJECT-NOTES.md`: this file.
3. `UI-REDESIGN.md`: design brief.
4. `README.md`: setup and deployment.

Reminders:
- `nvm use` (Node 24) in `frontend/` before npm commands.
- Backend: `./mvnw verify`. Frontend: `npm test`, then `npm run test:e2e` (`tsc -p e2e --noEmit`,
  then Playwright [Repo: `package.json`]).
- Use `VITE_POLL=1` for the dev server on `/mnt/c`; stop servers started for a task when done.
- Don't commit or push unless asked; branch first when on `main`.
