# Viscometer Web - Phase 1: Hosted Video Repo (design)

**Date:** 2026-07-16
**Status:** Approved, ready for implementation planning
**Domain:** `viscometer.acb-apps.com`

## Context and relationship to earlier specs

This is Phase 1 of deploying the video viscometer as an always-on web app.
The 2026-07-14 spec (`2026-07-14-cloud-deployment-viscometer-acb-apps.md`) sketched the full vision including the Python processing backend.
That vision is now split in two: Phase 1 (this spec) is a pure Cloudflare Pages app with no Python, and Phase 2 (a later spec) hosts the measurement UI and stands up the Python compute.
The two phases meet at one seam: an authenticated video-list API that Phase 1 provides and Phase 2 consumes.

The deployment pattern is modeled directly on the owner's existing FaceBack project (`github.com/acbecquet/FaceBack`): Cloudflare Pages + Pages Functions, D1 for metadata, R2 for large objects, secrets managed through `wrangler pages secret`, and a `DEPLOY.md` runbook so the whole stack is infra-as-code that Claude authors and drives through `wrangler`.
Phase 1 does not use Resend or any email (FaceBack does, for its email-code login); the single shared account here needs no email at all.

## Goals

Ship a hosted, access-controlled video repository at `viscometer.acb-apps.com`:

1. A one-way upload page at `/upload`: pick a video, optionally label it, upload. Write-only.
2. A management page at `/manage`: list uploaded videos, see total storage usage, download or delete any video.
3. Single shared-account access control over the whole site (browser session), plus a bearer API-token path for headless clients.
4. An integration API (list + download) that a headless client can call, so the local app can consume the repo in Phase 1.5 without anything else being hosted.
5. All bytes stored in R2, all metadata in D1, deployable and testable end to end.

## Non-goals (deferred to later phases)

**Phase 1.5** (its own spec, next): the "pick from server" option inside the *local* app's New Measurement flow, and the local Python backend changes that call this repo's API to list and pull a chosen video into local processing.
Phase 1 builds the list + download API and the API-token auth those changes will use, so Phase 1.5 is purely local-app work against an existing, tested cloud API. No hosting of the local app is required for Phase 1.5.

**Phase 2** (its own spec, later): hosting the React measurement UI at `/home`; the Python video-processing backend (OpenCV tracking, ML inference) and its compute home; "in use / safe to delete" indicators (which require measurements referencing videos).

**Not planned:** per-user identity, email verification, allowlist management (intentionally replaced by a single shared account for now).

## Architecture

### Stack

| Layer | Technology |
| --- | --- |
| Hosting + API | Cloudflare Pages + Pages Functions (`functions/api/**`) |
| Metadata | Cloudflare D1 (SQLite): `videos`, `devices` |
| Video bytes | Cloudflare R2 bucket `viscometer-videos`, content-addressed keys |
| Ephemeral state | Cloudflare KV: login rate-limit counters |
| Client | React 18 + Vite + TypeScript, same-origin API, session cookie |

Framework-agnostic request handlers live in `shared/` and are unit-tested directly; the thin files under `functions/api/` adapt Cloudflare routing to those handlers.
This mirrors FaceBack's structure so the two codebases stay familiar.

### Repository

A new, separate repository (working name `viscometer-web`), independently deployable, kept apart from the heavy Python `video-viscometer` repo.
Phase 2 will bridge the two.

```
shared/       Framework-agnostic handlers, auth, data access, crypto
functions/    Cloudflare Pages Functions adapting routing to shared handlers
migrations/   D1 schema
web/          React + Vite client (/login, /upload, /manage)
test/         Handler tests against the Workers runtime + local D1/R2
docs/         This spec, the implementation plan, and DEPLOY.md
```

### Domain and deploy

DNS for `acb-apps.com` stays at Squarespace.
A `viscometer` CNAME points at the Pages project's `*.pages.dev` subdomain, and the custom domain `viscometer.acb-apps.com` is added in the Cloudflare Pages project so Cloudflare issues TLS automatically.
Ongoing deploys run through `wrangler pages deploy` (or Git-connected builds); `wrangler.toml` declares the D1, R2, and KV bindings so both paths pick them up with no dashboard binding step.

## Authentication

A single shared account gates the entire site.

- **Username** `SDR`, carried as plain config (not sensitive).
- **Password** stored only as a hashed Pages secret `APP_PASSWORD_HASH` (a salted hash; the plaintext never enters git, the spec, or any committed file).
- `POST /api/auth/login` with `{username, password}` hashes the submitted password and constant-time-compares it to the stored hash.
  On success it mints an HMAC-signed, HttpOnly, Secure session cookie (reusing FaceBack's `session.ts` signing approach), valid for a fixed window (default 30 days).
- `POST /api/auth/logout` clears the cookie.
- `functions/_middleware.ts` gates every page and API route except the login screen and `/api/auth/login`.
  A request with no valid session is redirected to `/login` (pages) or returned a 401 JSON envelope (API).
- Login attempts are rate-limited by IP via KV counters so the shared password cannot be brute-forced.
  KV is eventually consistent, so the cap is approximate under bursts; acceptable at this scale.

### Headless clients (bearer API token)

Interactive browser access uses the session cookie above.
A headless client (the local app in Phase 1.5) instead sends `Authorization: Bearer <token>`, checked against a `API_TOKEN` secret by constant-time compare.
The middleware accepts a request that carries *either* a valid session cookie or a valid bearer token, so the same `/api/videos` and download routes serve both the browser and the local backend with no separate surface.
The token is a single long-lived shared secret the local app holds in its config, consistent with the single-shared-account model; it is never exposed to the browser client.

Accepted tradeoff: a shared account gives no per-person accountability and rotating the password means re-sharing it.
This is a deliberate ease-of-use choice for the current internal use, revisited if needed.

## Upload flow (`/upload`)

A single screen: file picker, an optional **label** field, an Upload button, a progress bar, and a success confirmation.
Write-only: no listing, no download on this page.

### Default label and the per-device counter

On first visit the page generates a random **device tag** and stores it in the browser's `localStorage`; every upload request carries it.
The server keeps a per-device `upload_seq` in D1.
On load, the page requests the next default label, `viscosity_{upload_seq + 1}`, which the user can accept or override.
`upload_seq` increments on every successful upload from that device regardless of whether the default or a custom label was used.

Caveat: "device" is scoped to that browser's storage, so a different browser or a cleared cache restarts that device's sequence at 1.
Sequences are per-device, so two phones count independently and could both produce `viscosity_5`.
Both are acceptable because the label is only a default and is always editable; switching to a single global counter is a one-line change if unique labels are ever wanted.

### Large-file upload (browser-direct to R2)

Videos are multi-GB, which exceeds Cloudflare's 100 MB request-body limit, so bytes must never flow through a Function.
Upload goes browser-direct to R2 using presigned S3 multipart URLs:

1. **Hash.** The client computes a streaming SHA-256 of the file in a single chunked pass (via a WASM incremental hasher such as `hash-wasm`, so GB-scale files never load fully into memory).
   This hash is the dedup key and content-integrity checksum.
2. **Presign.** `POST /api/uploads/presign` with `{sha256, filename, size, contentType, label, deviceTag}`.
   The server checks D1 for an existing row with that `sha256`.
   If found, it returns "already uploaded as `<label>`" and no upload happens (dedup saves the bandwidth).
   Otherwise it opens an R2 multipart upload (S3-compatible API) keyed by the `sha256`, and returns presigned PUT URLs for each part plus the upload id.
3. **Upload parts.** The browser splits the file into parts (>= 5 MiB each per R2's minimum) and PUTs them directly to the presigned URLs, updating the progress bar, collecting each part's ETag.
4. **Complete.** `POST /api/uploads/complete` with `{uploadId, sha256, parts, filename, size, contentType, label, deviceTag}`.
   The server completes the R2 multipart upload, writes the `videos` row, and bumps the device's `upload_seq`.

Presigning requires R2 S3 API credentials held as Pages secrets (`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`); the browser only ever sees short-lived presigned URLs scoped to specific object keys.

## Data model

### R2

Bucket `viscometer-videos`.
Object key is the file's SHA-256, so identical bytes are stored exactly once.

### D1

```sql
CREATE TABLE videos (
  id                TEXT PRIMARY KEY,
  sha256            TEXT UNIQUE NOT NULL,
  r2_key            TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  label             TEXT NOT NULL,
  size_bytes        INTEGER NOT NULL,
  content_type      TEXT NOT NULL,
  device_id         TEXT,
  uploaded_at       TEXT NOT NULL
);

CREATE TABLE devices (
  device_id  TEXT PRIMARY KEY,
  upload_seq INTEGER NOT NULL DEFAULT 0,
  first_seen TEXT NOT NULL,
  last_seen  TEXT NOT NULL
);
```

One row per distinct content (enforced by `sha256 UNIQUE`), so a delete removes exactly one R2 object with no reference-counting needed.

## Management page (`/manage`)

An authenticated table, one row per video: label, original filename, size, upload date, a **Download** button, and a **Delete** button with a confirm step.
A usage meter at the top sums `size_bytes` across all videos ("14.2 GB across 9 videos").
Download hands back a short-lived presigned R2 GET URL so you can pull the original bytes to your machine and process them locally (the immediate, zero-integration way to use a cloud video).
Delete removes the D1 row and the R2 object.
Every video is shown and deletable; in-use awareness arrives in Phase 2.

## Integration API (consumed by Phase 1.5 and Phase 2)

Two authenticated endpoints (session cookie or bearer token) form the seam the later phases build on:

- `GET /api/videos` returns the list as JSON: `{id, label, original_filename, size_bytes, content_type, uploaded_at, sha256}` per video.
- `GET /api/videos/:id/download` returns a short-lived presigned R2 GET URL (`{url, expires_at}`) for the object bytes.

In Phase 1.5, the local Python backend sends its bearer token, calls `GET /api/videos` to populate the "pick from server" list, then calls the download endpoint and streams the original file into its normal processing path.
In Phase 2, the hosted UI and compute consume the same two endpoints.
The `/manage` Download button uses the same download endpoint from the browser.
Building this in Phase 1 means the later phases only wire UI and compute to an existing, tested API.

## Error handling

- A global `functions/_middleware.ts` error boundary catches unhandled exceptions and returns a JSON error envelope with the error name and message (mirrors FaceBack), so failures are diagnosable instead of opaque 500s.
- All API responses use a consistent `{ error: { code, message } }` envelope on failure.
- Upload failures are recoverable: an incomplete R2 multipart upload is abandoned and auto-expires (R2 aborts incomplete multipart uploads after 7 days by default); the client can retry, and dedup means a retry of an already-completed file is a no-op.
- `presign`/`complete` validate inputs (content type is a video type, size within a sane cap, label non-empty after defaulting) and reject with `bad_input` otherwise.

## Security

- The shared password lives only as a salted hash in a Pages secret, never in git or this spec.
- The bearer `API_TOKEN` is a Pages secret, compared in constant time, and never sent to the browser client.
- Sessions are HMAC-signed, HttpOnly, Secure cookies; login is rate-limited.
- Presigned R2 URLs are short-lived and scoped to a single object key; R2 credentials stay server-side.
- The whole site (every page and API route except login) is behind the session gate.
- Uploads are content-addressed, so a malicious or accidental re-upload cannot overwrite a different video.

## Testing

Following FaceBack's approach with `@cloudflare/vitest-pool-workers`, shared handlers run against the real Workers runtime with local D1, R2, and KV:

- Auth: correct/incorrect credentials, session issue/verify, middleware gating, login rate-limit; bearer-token accepted, bad/absent token rejected, cookie-or-token equivalence on the integration routes.
- Upload: presign dedup hit vs miss, complete writes the row and bumps `upload_seq`, per-device counter isolation, input validation.
- List: returns expected shape; requires auth (cookie or token).
- Download: returns a presigned URL for an existing id, 404 for a missing one; requires auth.
- Delete: removes both the D1 row and the R2 object; requires auth.
- Client: upload page state machine (idle -> hashing -> uploading -> done -> error), default-label fetch, management table and delete confirm.

## Deploy runbook (`DEPLOY.md`)

Modeled on FaceBack's runbook, the owner-facing steps:

1. Provision resources: `wrangler d1 create`, `wrangler r2 bucket create viscometer-videos`, `wrangler kv namespace create`, paste ids into `wrangler.toml`, apply D1 migrations `--remote`.
2. Create the Pages project and connect the repo (or first-deploy via `wrangler pages deploy web/dist`).
3. Set secrets: `SESSION_SECRET`, `APP_PASSWORD_HASH`, `API_TOKEN`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (via `wrangler pages secret put`). `API_TOKEN` is the long-lived value the local app will hold in Phase 1.5.
4. Add the `viscometer` CNAME at Squarespace DNS and the custom domain in Cloudflare Pages.
5. Smoke test: log in as `SDR`, upload a small video (watch dedup on a second identical upload), confirm it appears in `/manage`, delete it, confirm the usage meter and R2 both drop.

Claude authors all infra-as-code and can drive the `wrangler` commands; the owner supplies the Squarespace DNS change and the secret values (the password, R2 credentials).

## Open decisions (resolved)

- Separate `viscometer-web` repo, not a monorepo subfolder.
- Routes: `/login`, `/upload`, `/manage`.
- Per-device default label counter (`viscosity_{n}`), not global.
- Storage guardrails: manual delete + SHA-256 dedup + usage meter; no auto-expiry.
- Phase 1.5 (local app "pick from server") is confirmed as the planned follow-on; Phase 1 builds the bearer-token auth, `GET /api/videos`, and `GET /api/videos/:id/download` it needs, but the local-app changes themselves are a separate spec.
