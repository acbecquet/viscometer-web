# Viscometer Web Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build `viscometer-web`, a standalone Cloudflare Pages app at `viscometer.acb-apps.com` that lets a shared `SDR` account upload videos one-way to R2, manage and delete them, and exposes a token-authenticated list/download API for the local app to consume in Phase 1.5.

**Architecture:** Cloudflare Pages + Pages Functions. Framework-agnostic handlers in `shared/` (unit-tested against the real Workers runtime), thin adapters in `functions/api/**`, React+Vite client in `web/`. D1 holds metadata (`videos`, `devices`), R2 holds video bytes (content-addressed by SHA-256), KV holds login rate-limit counters. Large videos upload browser-direct to R2 via presigned S3 multipart URLs (bypassing the 100 MB Function body limit).

**Tech Stack:** TypeScript, Cloudflare Pages/Functions/D1/R2/KV, `wrangler`, `@cloudflare/vitest-pool-workers` (Vitest 4), `aws4fetch` (R2 S3 presigning), React 18 + Vite, `hash-wasm` (streaming SHA-256 in the browser).

**Reference implementation:** `github.com/acbecquet/FaceBack`. This plan reuses its `shared/tokens.ts`, `shared/http.ts`, `shared/auth/session.ts`, `shared/data/ratelimit.ts`, the `vitest.config.ts` pool-workers setup, and `test/apply-migrations.ts` near-verbatim; their exact content is inlined in the tasks below.

**Spec:** `docs/superpowers/specs/2026-07-16-viscometer-web-phase1-video-repo-design.md`.

## Global Constraints

- Repo location: a new git repository at `N:\viscometer-web` (sibling to the owner's other web projects). Everything below is relative to that repo root unless noted.
- `compatibility_date = "2026-06-01"` in `wrangler.toml`.
- Never commit secrets. The plaintext password, `API_TOKEN`, and R2 credentials live only in Cloudflare Pages secrets and (for local dev) a gitignored `.dev.vars`. `.gitignore` must exclude `.dev.vars`, `node_modules`, `.wrangler`, `web/dist`, `functions/node_modules`.
- API error responses use the envelope `{ "error": { "code": string, "message": string } }`.
- All timestamps are ISO-8601 strings (`new Date(nowMs).toISOString()`); handlers take `nowMs: number` as a parameter (never call `Date.now()` inside testable logic) so tests are deterministic.
- Session cookie name: `vw_session`. Bearer token header: `Authorization: Bearer <token>`.
- R2 bucket name: `viscometer-videos`. Object key = the file's lowercase hex SHA-256.
- Multipart part size: 8 MiB (`8 * 1024 * 1024`), except the final part.
- Default label format: `viscosity_{n}` where `n = device.upload_seq + 1`.
- Username is the literal string `SDR` (config, in `env.APP_USERNAME`).
- Tests run with `npm test` at the repo root (pool-workers, `shared/**/*.test.ts`), `npm --prefix web test` (jsdom) for the client.

---

## File Structure

```
N:\viscometer-web
  package.json                      root: pool-workers test scripts
  tsconfig.json                     root TS config (shared/)
  wrangler.toml                     bindings: DB (D1), KV, BUCKET (R2), vars
  vitest.config.ts                  @cloudflare/vitest-pool-workers, shared/ only
  .gitignore
  .dev.vars.example                 documents required local secrets (no real values)
  migrations/
    0001_init.sql                   videos, devices tables
  test/
    apply-migrations.ts             applies migrations to local D1 before suite
    cloudflare-env.d.ts             ambient types for cloudflare:test bindings
  shared/
    env.ts                          Env binding interface
    http.ts                         json(), errorResponse()
    tokens.ts                       HMAC sign/verify, timingSafeEqual
    auth/
      session.ts                    signSession/verifySession/cookie helpers
      password.ts                   PBKDF2 hash + verify (parse pbkdf2$... format)
      apiToken.ts                   constant-time bearer check
      authenticate.ts               resolve a request to authed|null (cookie OR token)
    storage/
      presigner.ts                  Presigner interface + types
      r2Presigner.ts                aws4fetch S3 implementation
    data/
      videos.ts                     D1 access: findBySha, insert, list, get, delete, usage
      devices.ts                    D1 access: nextSeq, bumpSeq
      ratelimit.ts                  KV counter (from FaceBack)
    handlers/
      health.ts
      me.ts
      auth/login.ts
      auth/logout.ts
      uploads/nextLabel.ts
      uploads/presign.ts
      uploads/complete.ts
      videos/list.ts
      videos/usage.ts
      videos/download.ts
      videos/delete.ts
  functions/
    _middleware.ts                  error boundary + API auth gate
    tsconfig.json
    api/
      health.ts
      me.ts
      auth/login.ts
      auth/logout.ts
      uploads/next-label.ts
      uploads/presign.ts
      uploads/complete.ts
      videos/index.ts               GET list
      videos/usage.ts
      videos/[id]/download.ts
      videos/[id]/index.ts          DELETE
    scripts/
      hash-password.mjs             dev tool: plaintext -> pbkdf2$ string for the secret
  web/
    package.json, tsconfig.json, vite.config.ts, vitest.config.ts, index.html
    src/
      main.tsx, App.tsx, api.ts, setupTests.ts
      pages/Login.tsx, Upload.tsx, Manage.tsx
      lib/hashFile.ts, upload.ts, deviceTag.ts, format.ts
```

Scaffolding/config are folded into the first task; each later task owns one handler (plus its function adapter) or one page, and ends with a passing test.

---

## Task 1: Repo scaffold, toolchain, and a passing smoke test

**Files:**
- Create: `package.json`, `tsconfig.json`, `wrangler.toml`, `vitest.config.ts`, `.gitignore`, `.dev.vars.example`, `migrations/0001_init.sql` (placeholder table for the smoke test, replaced in Task 2 is NOT needed - we create the real schema here), `test/apply-migrations.ts`, `test/cloudflare-env.d.ts`, `shared/env.ts`, `shared/http.ts`, `shared/handlers/health.ts`, `shared/handlers/health.test.ts`

**Interfaces:**
- Produces: `Env` (D1 `DB`, KV `KV`, R2 `BUCKET`, string vars `APP_USERNAME`, `R2_ACCOUNT_ID`, `R2_BUCKET`, secrets `SESSION_SECRET`, `APP_PASSWORD_HASH`, `API_TOKEN`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`); `json`, `errorResponse`.

- [ ] **Step 1: Init the repo and directories**

```bash
mkdir -p /n/viscometer-web && cd /n/viscometer-web
git init
mkdir -p migrations test shared/handlers functions/api
```

- [ ] **Step 2: Write `package.json`**

```json
{
  "name": "viscometer-web",
  "private": true,
  "version": "0.0.0",
  "type": "module",
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit"
  },
  "devDependencies": {
    "@cloudflare/vitest-pool-workers": "^0.18.2",
    "@cloudflare/workers-types": "^5.20260708.1",
    "@types/node": "^22.5.4",
    "typescript": "^5.5.4",
    "vitest": "^4.1.10",
    "wrangler": "^4.108.0"
  },
  "dependencies": {
    "aws4fetch": "^1.0.20"
  }
}
```

- [ ] **Step 3: Write `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ES2022",
    "moduleResolution": "Bundler",
    "lib": ["ES2022"],
    "types": ["@cloudflare/workers-types"],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "esModuleInterop": true
  },
  "include": ["shared", "test", "functions"]
}
```

- [ ] **Step 4: Write `wrangler.toml`** (placeholder resource ids; real ids filled at deploy per DEPLOY.md)

```toml
name = "viscometer-web"
compatibility_date = "2026-06-01"
pages_build_output_dir = "web/dist"

[vars]
APP_USERNAME = "SDR"
R2_BUCKET = "viscometer-videos"
# R2_ACCOUNT_ID is set at deploy time (or in .dev.vars for local); the S3
# endpoint is https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com

[[d1_databases]]
binding = "DB"
database_name = "viscometer-web"
database_id = "local"

[[kv_namespaces]]
binding = "KV"
id = "local"

[[r2_buckets]]
binding = "BUCKET"
bucket_name = "viscometer-videos"
```

- [ ] **Step 5: Write `.gitignore` and `.dev.vars.example`**

`.gitignore`:
```
node_modules
functions/node_modules
web/node_modules
.wrangler
web/dist
.dev.vars
```

`.dev.vars.example` (documents the required secrets; copied to `.dev.vars` locally and filled with dev values):
```
SESSION_SECRET=dev-session-secret-change-me
APP_PASSWORD_HASH=pbkdf2$210000$<saltb64>$<hashb64>
API_TOKEN=dev-api-token-change-me
R2_ACCOUNT_ID=dev-account-id
R2_ACCESS_KEY_ID=dev-access-key
R2_SECRET_ACCESS_KEY=dev-secret-key
```

- [ ] **Step 6: Write the real schema `migrations/0001_init.sql`**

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

- [ ] **Step 7: Write `test/cloudflare-env.d.ts`**

```typescript
declare module "cloudflare:test" {
  interface ProvidedEnv {
    DB: D1Database;
    KV: KVNamespace;
    BUCKET: R2Bucket;
    APP_USERNAME: string;
    SESSION_SECRET: string;
    APP_PASSWORD_HASH: string;
    API_TOKEN: string;
    R2_ACCOUNT_ID: string;
    R2_BUCKET: string;
    R2_ACCESS_KEY_ID: string;
    R2_SECRET_ACCESS_KEY: string;
    TEST_MIGRATIONS: D1Migration[];
  }
}
```

- [ ] **Step 8: Write `test/apply-migrations.ts`** (verbatim from FaceBack)

```typescript
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

// Applies migrations/*.sql to the local D1 before the suite runs.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
```

- [ ] **Step 9: Write `vitest.config.ts`** (adapted from FaceBack: our bindings, `shared/` only)

```typescript
import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(__dirname, "migrations"));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.toml" },
        miniflare: {
          bindings: {
            APP_USERNAME: "SDR",
            SESSION_SECRET: "test-session-secret-value",
            // Password "test-pw" hashed with the Task 4 scheme; regenerate if the
            // scheme changes. Used by the auth tests in Task 5.
            APP_PASSWORD_HASH: "REPLACE_IN_TASK_4",
            API_TOKEN: "test-api-token",
            R2_ACCOUNT_ID: "test-account",
            R2_BUCKET: "viscometer-videos",
            R2_ACCESS_KEY_ID: "test-access-key",
            R2_SECRET_ACCESS_KEY: "test-secret-key",
            TEST_MIGRATIONS: migrations,
          },
        },
      }),
    ],
    test: {
      globals: true,
      setupFiles: ["./test/apply-migrations.ts"],
      include: ["shared/**/*.test.ts"],
    },
  };
});
```

- [ ] **Step 10: Write `shared/env.ts`**

```typescript
export interface Env {
  DB: D1Database;
  KV: KVNamespace;
  BUCKET: R2Bucket;
  APP_USERNAME: string;
  SESSION_SECRET: string;
  APP_PASSWORD_HASH: string;
  API_TOKEN: string;
  R2_ACCOUNT_ID: string;
  R2_BUCKET: string;
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;
}
```

- [ ] **Step 11: Write `shared/http.ts`** (verbatim from FaceBack)

```typescript
export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export function errorResponse(code: string, message: string, status: number): Response {
  return json({ error: { code, message } }, status);
}
```

- [ ] **Step 12: Write the smoke-test handler `shared/handlers/health.ts`**

```typescript
import type { Env } from "../env";
import { json } from "../http";

export async function handleHealth(_req: Request, env: Env): Promise<Response> {
  const rows = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('videos','devices') ORDER BY name",
  ).all<{ name: string }>();
  return json({ ok: true, tables: rows.results.map((r) => r.name) });
}
```

- [ ] **Step 13: Write the failing test `shared/handlers/health.test.ts`**

```typescript
import { env } from "cloudflare:test";
import { handleHealth } from "./health";

test("health reports the migrated tables", async () => {
  const res = await handleHealth(new Request("http://x/api/health"), env as any);
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body).toEqual({ ok: true, tables: ["devices", "videos"] });
});
```

- [ ] **Step 14: Install deps and run the test to verify it passes**

Run: `npm install && npm test`
Expected: PASS (proves the pool-workers harness, D1 bindings, and migrations all work). If `functions/node_modules` was created, `rm -rf functions/node_modules` before running (FaceBack DEPLOY.md note).

- [ ] **Step 15: Commit**

```bash
git add -A
git commit -m "chore: scaffold viscometer-web (Pages+D1+R2+KV toolchain, health smoke test)"
```

---

## Task 2: D1 data-access for videos and devices

**Files:**
- Create: `shared/data/videos.ts`, `shared/data/devices.ts`, `shared/data/videos.test.ts`, `shared/data/devices.test.ts`

**Interfaces:**
- Produces:
  - `interface VideoRow { id, sha256, r2_key, original_filename, label, size_bytes, content_type, device_id, uploaded_at }` (all the D1 columns; `size_bytes:number`, rest `string`, `device_id:string|null`).
  - `findVideoBySha(db, sha256): Promise<VideoRow | null>`
  - `insertVideo(db, row: VideoRow): Promise<void>`
  - `listVideos(db): Promise<VideoRow[]>` (newest first)
  - `getVideo(db, id): Promise<VideoRow | null>`
  - `deleteVideo(db, id): Promise<VideoRow | null>` (returns the deleted row or null)
  - `usage(db): Promise<{ total_bytes: number; count: number }>`
  - `nextDeviceSeq(db, deviceId): Promise<number>` (returns current `upload_seq`; 0 if unknown)
  - `bumpDeviceSeq(db, deviceId, nowIso): Promise<number>` (upsert; returns the NEW seq)

- [ ] **Step 1: Write failing tests `shared/data/videos.test.ts`**

```typescript
import { env } from "cloudflare:test";
import { findVideoBySha, insertVideo, listVideos, getVideo, deleteVideo, usage } from "./videos";

const base = {
  id: "v1", sha256: "abc", r2_key: "abc", original_filename: "IMG_1.mov",
  label: "viscosity_1", size_bytes: 100, content_type: "video/quicktime",
  device_id: "d1", uploaded_at: "2026-07-16T00:00:00.000Z",
};

test("insert then find by sha and id", async () => {
  await insertVideo(env.DB, base);
  expect((await findVideoBySha(env.DB, "abc"))?.id).toBe("v1");
  expect((await getVideo(env.DB, "v1"))?.sha256).toBe("abc");
  expect(await findVideoBySha(env.DB, "missing")).toBeNull();
});

test("list newest first, usage sums, delete removes", async () => {
  await insertVideo(env.DB, { ...base, id: "v2", sha256: "def", r2_key: "def", size_bytes: 50, uploaded_at: "2026-07-16T01:00:00.000Z" });
  const list = await listVideos(env.DB);
  expect(list.map((v) => v.id)).toEqual(["v2", "v1"]);
  expect(await usage(env.DB)).toEqual({ total_bytes: 150, count: 2 });
  const del = await deleteVideo(env.DB, "v2");
  expect(del?.r2_key).toBe("def");
  expect(await getVideo(env.DB, "v2")).toBeNull();
});
```

- [ ] **Step 2: Write failing tests `shared/data/devices.test.ts`**

```typescript
import { env } from "cloudflare:test";
import { nextDeviceSeq, bumpDeviceSeq } from "./devices";

test("unknown device seq is 0; bump creates then increments", async () => {
  expect(await nextDeviceSeq(env.DB, "phoneA")).toBe(0);
  expect(await bumpDeviceSeq(env.DB, "phoneA", "2026-07-16T00:00:00.000Z")).toBe(1);
  expect(await bumpDeviceSeq(env.DB, "phoneA", "2026-07-16T00:01:00.000Z")).toBe(2);
  expect(await nextDeviceSeq(env.DB, "phoneA")).toBe(2);
  // isolation between devices
  expect(await bumpDeviceSeq(env.DB, "phoneB", "2026-07-16T00:00:00.000Z")).toBe(1);
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npm test -- shared/data`
Expected: FAIL (modules not found).

- [ ] **Step 4: Implement `shared/data/videos.ts`**

```typescript
export interface VideoRow {
  id: string;
  sha256: string;
  r2_key: string;
  original_filename: string;
  label: string;
  size_bytes: number;
  content_type: string;
  device_id: string | null;
  uploaded_at: string;
}

const COLS = "id, sha256, r2_key, original_filename, label, size_bytes, content_type, device_id, uploaded_at";

export async function findVideoBySha(db: D1Database, sha256: string): Promise<VideoRow | null> {
  return db.prepare(`SELECT ${COLS} FROM videos WHERE sha256 = ?`).bind(sha256).first<VideoRow>();
}

export async function getVideo(db: D1Database, id: string): Promise<VideoRow | null> {
  return db.prepare(`SELECT ${COLS} FROM videos WHERE id = ?`).bind(id).first<VideoRow>();
}

export async function insertVideo(db: D1Database, v: VideoRow): Promise<void> {
  await db
    .prepare(
      `INSERT INTO videos (${COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(v.id, v.sha256, v.r2_key, v.original_filename, v.label, v.size_bytes, v.content_type, v.device_id, v.uploaded_at)
    .run();
}

export async function listVideos(db: D1Database): Promise<VideoRow[]> {
  const rows = await db.prepare(`SELECT ${COLS} FROM videos ORDER BY uploaded_at DESC, id DESC`).all<VideoRow>();
  return rows.results;
}

export async function deleteVideo(db: D1Database, id: string): Promise<VideoRow | null> {
  const existing = await getVideo(db, id);
  if (!existing) return null;
  await db.prepare("DELETE FROM videos WHERE id = ?").bind(id).run();
  return existing;
}

export async function usage(db: D1Database): Promise<{ total_bytes: number; count: number }> {
  const row = await db
    .prepare("SELECT COALESCE(SUM(size_bytes),0) AS total_bytes, COUNT(*) AS count FROM videos")
    .first<{ total_bytes: number; count: number }>();
  return { total_bytes: row?.total_bytes ?? 0, count: row?.count ?? 0 };
}
```

- [ ] **Step 5: Implement `shared/data/devices.ts`**

```typescript
export async function nextDeviceSeq(db: D1Database, deviceId: string): Promise<number> {
  const row = await db.prepare("SELECT upload_seq FROM devices WHERE device_id = ?").bind(deviceId).first<{ upload_seq: number }>();
  return row?.upload_seq ?? 0;
}

export async function bumpDeviceSeq(db: D1Database, deviceId: string, nowIso: string): Promise<number> {
  await db
    .prepare(
      `INSERT INTO devices (device_id, upload_seq, first_seen, last_seen)
       VALUES (?, 1, ?, ?)
       ON CONFLICT(device_id) DO UPDATE SET upload_seq = upload_seq + 1, last_seen = excluded.last_seen`,
    )
    .bind(deviceId, nowIso, nowIso)
    .run();
  const row = await db.prepare("SELECT upload_seq FROM devices WHERE device_id = ?").bind(deviceId).first<{ upload_seq: number }>();
  return row!.upload_seq;
}
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npm test -- shared/data`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add -A && git commit -m "feat: D1 data-access for videos and devices"
```

---

## Task 3: Crypto primitives (HMAC tokens, session)

**Files:**
- Create: `shared/tokens.ts`, `shared/auth/session.ts`, `shared/tokens.test.ts`, `shared/auth/session.test.ts`

**Interfaces:**
- Produces:
  - `signToken(secret, payload, ttlSeconds, nowMs): Promise<string>`, `verifyToken(secret, token, nowMs): Promise<Record<string,unknown>|null>`, `timingSafeEqual(a, b): boolean`.
  - `signSession(subject, secret, nowMs): Promise<string>`, `verifySession(token, secret, nowMs): Promise<string|null>`, `sessionCookie(token, maxAgeSeconds?): string`, `clearSessionCookie(): string`, `SESSION_COOKIE_NAME`.

- [ ] **Step 1: Write failing test `shared/tokens.test.ts`**

```typescript
import { signToken, verifyToken, timingSafeEqual } from "./tokens";

test("sign/verify roundtrip, expiry, and tamper", async () => {
  const now = 1_000_000;
  const t = await signToken("s3cret", { sub: "SDR", typ: "session" }, 60, now);
  expect((await verifyToken("s3cret", t, now))?.sub).toBe("SDR");
  expect(await verifyToken("s3cret", t, now + 61_000)).toBeNull(); // expired
  expect(await verifyToken("wrong", t, now)).toBeNull();           // bad secret
  expect(await verifyToken("s3cret", t + "x", now)).toBeNull();    // tampered
});

test("timingSafeEqual", () => {
  expect(timingSafeEqual("abc", "abc")).toBe(true);
  expect(timingSafeEqual("abc", "abd")).toBe(false);
  expect(timingSafeEqual("abc", "ab")).toBe(false);
});
```

- [ ] **Step 2: Write failing test `shared/auth/session.test.ts`**

```typescript
import { signSession, verifySession, sessionCookie, clearSessionCookie } from "./session";

test("session sign/verify and cookie format", async () => {
  const now = 5_000_000;
  const t = await signSession("SDR", "sec", now);
  expect(await verifySession(t, "sec", now)).toBe("SDR");
  expect(await verifySession(t, "sec", now + 400 * 24 * 3600 * 1000)).toBeNull();
  expect(sessionCookie(t)).toContain("vw_session=");
  expect(sessionCookie(t)).toContain("HttpOnly");
  expect(clearSessionCookie()).toContain("Max-Age=0");
});
```

- [ ] **Step 3: Run to verify FAIL** - `npm test -- shared/tokens shared/auth/session` -> FAIL (modules missing).

- [ ] **Step 4: Implement `shared/tokens.ts`** (verbatim from FaceBack)

```typescript
const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlToBytes(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmac(secret: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return new Uint8Array(sig);
}

export function timingSafeEqual(a: string, b: string): boolean {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) {
    diff |= (i < a.length ? a.charCodeAt(i) : 0) ^ (i < b.length ? b.charCodeAt(i) : 0);
  }
  return diff === 0;
}

export async function signToken(secret: string, payload: Record<string, unknown>, ttlSeconds: number, nowMs: number): Promise<string> {
  const body = { ...payload, exp: nowMs + ttlSeconds * 1000 };
  const encoded = b64url(enc.encode(JSON.stringify(body)));
  const sig = b64url(await hmac(secret, encoded));
  return `${encoded}.${sig}`;
}

export async function verifyToken(secret: string, token: string, nowMs: number): Promise<Record<string, unknown> | null> {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = b64url(await hmac(secret, encoded));
  if (!timingSafeEqual(sig, expected)) return null;
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(encoded)));
  } catch {
    return null;
  }
  if (typeof payload.exp !== "number" || payload.exp < nowMs) return null;
  return payload;
}
```

- [ ] **Step 5: Implement `shared/auth/session.ts`** (adapted from FaceBack: cookie name `vw_session`)

```typescript
import { signToken, verifyToken } from "../tokens";

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;
const COOKIE = "vw_session";

export const SESSION_COOKIE_NAME = COOKIE;

export async function signSession(subject: string, secret: string, nowMs: number): Promise<string> {
  return signToken(secret, { sub: subject, typ: "session" }, ONE_YEAR_SECONDS, nowMs);
}

export async function verifySession(token: string, secret: string, nowMs: number): Promise<string | null> {
  const payload = await verifyToken(secret, token, nowMs);
  if (!payload || payload.typ !== "session") return null;
  return typeof payload.sub === "string" ? payload.sub : null;
}

export function sessionCookie(token: string, maxAgeSeconds: number = ONE_YEAR_SECONDS): string {
  return `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}`;
}

export function clearSessionCookie(): string {
  return `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}
```

- [ ] **Step 6: Run to verify PASS** - `npm test -- shared/tokens shared/auth/session` -> PASS.

- [ ] **Step 7: Commit** - `git add -A && git commit -m "feat: HMAC token + session primitives"`

---

## Task 4: Password hashing (PBKDF2) and the hash-generator script

**Files:**
- Create: `shared/auth/password.ts`, `shared/auth/password.test.ts`, `functions/scripts/hash-password.mjs`
- Modify: `vitest.config.ts` (replace `APP_PASSWORD_HASH: "REPLACE_IN_TASK_4"` with the real hash of `test-pw` produced by the script)

**Interfaces:**
- Produces: `hashPassword(plaintext: string, iterations?: number): Promise<string>` returning `pbkdf2$<iterations>$<saltb64>$<hashb64>`; `verifyPassword(plaintext: string, stored: string): Promise<boolean>` (constant-time, returns false on any parse error).

- [ ] **Step 1: Write failing test `shared/auth/password.test.ts`**

```typescript
import { hashPassword, verifyPassword } from "./password";

test("hash then verify; reject wrong password and malformed hashes", async () => {
  const stored = await hashPassword("correct-horse-battery-staple");
  expect(stored.startsWith("pbkdf2$")).toBe(true);
  expect(await verifyPassword("correct-horse-battery-staple", stored)).toBe(true);
  expect(await verifyPassword("wrong", stored)).toBe(false);
  expect(await verifyPassword("x", "not-a-hash")).toBe(false);
  expect(await verifyPassword("x", "pbkdf2$abc$def")).toBe(false);
});
```

- [ ] **Step 2: Run to verify FAIL** - `npm test -- shared/auth/password` -> FAIL.

- [ ] **Step 3: Implement `shared/auth/password.ts`**

```typescript
import { timingSafeEqual } from "../tokens";

const DEFAULT_ITERATIONS = 210_000;
const enc = new TextEncoder();

function b64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function derive(plaintext: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(plaintext), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(plaintext: string, iterations = DEFAULT_ITERATIONS): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(plaintext, salt, iterations);
  return `pbkdf2$${iterations}$${b64(salt)}$${b64(hash)}`;
}

export async function verifyPassword(plaintext: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations <= 0) return false;
  let salt: Uint8Array, expected: Uint8Array;
  try {
    salt = fromB64(parts[2]);
    expected = fromB64(parts[3]);
  } catch {
    return false;
  }
  const actual = await derive(plaintext, salt, iterations);
  return timingSafeEqual(b64(actual), b64(expected));
}
```

- [ ] **Step 4: Run to verify PASS** - `npm test -- shared/auth/password` -> PASS.

- [ ] **Step 5: Write `functions/scripts/hash-password.mjs`** (Node dev tool; uses the same PBKDF2 params so hashes verify in the Worker)

```javascript
// Usage: node functions/scripts/hash-password.mjs 'the-plaintext-password'
// Prints the pbkdf2$... string to paste into `wrangler pages secret put APP_PASSWORD_HASH`.
import { webcrypto as crypto } from "node:crypto";

const plaintext = process.argv[2];
if (!plaintext) {
  console.error("usage: node functions/scripts/hash-password.mjs '<password>'");
  process.exit(1);
}
const iterations = 210_000;
const enc = new TextEncoder();
const b64 = (u8) => Buffer.from(u8).toString("base64");
const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey("raw", enc.encode(plaintext), "PBKDF2", false, ["deriveBits"]);
const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
console.log(`pbkdf2$${iterations}$${b64(salt)}$${b64(new Uint8Array(bits))}`);
```

- [ ] **Step 6: Generate the test hash and wire it into `vitest.config.ts`**

Run: `node functions/scripts/hash-password.mjs 'test-pw'`
Copy the printed `pbkdf2$...` string and replace `APP_PASSWORD_HASH: "REPLACE_IN_TASK_4"` in `vitest.config.ts` with it. Then run `npm test` and confirm still green.

- [ ] **Step 7: Commit** - `git add -A && git commit -m "feat: PBKDF2 password hashing + hash-password dev script"`

---

## Task 5: Auth handlers, bearer token, request authentication, and middleware gate

**Files:**
- Create: `shared/auth/apiToken.ts`, `shared/auth/authenticate.ts`, `shared/handlers/auth/login.ts`, `shared/handlers/auth/logout.ts`, `shared/handlers/me.ts`, `shared/data/ratelimit.ts`, `functions/_middleware.ts`, `functions/api/auth/login.ts`, `functions/api/auth/logout.ts`, `functions/api/me.ts`, `functions/api/health.ts`
- Create tests: `shared/handlers/auth/login.test.ts`, `shared/auth/authenticate.test.ts`

**Interfaces:**
- Consumes: `verifyPassword`, `signSession`/`verifySession`/`sessionCookie`/`clearSessionCookie`/`SESSION_COOKIE_NAME`, `timingSafeEqual`, `checkRateLimit`, `errorResponse`/`json`.
- Produces:
  - `checkApiToken(req, env): boolean` (true iff a valid `Authorization: Bearer <API_TOKEN>` present).
  - `authenticate(req, env, nowMs): Promise<"SDR" | null>` (valid session cookie OR bearer token).
  - `handleLogin(req, env, nowMs)`, `handleLogout()`, `handleMe(req, env, nowMs)`.

- [ ] **Step 1: Write `shared/data/ratelimit.ts`** (verbatim from FaceBack)

```typescript
import type { Env } from "../env";

export async function checkRateLimit(env: Env, scope: string, key: string, limit: number, windowSeconds: number, nowMs: number): Promise<boolean> {
  const bucket = Math.floor(nowMs / 1000 / windowSeconds);
  const k = `rl:${scope}:${key}:${bucket}`;
  const current = parseInt((await env.KV.get(k)) ?? "0", 10) || 0;
  if (current >= limit) return false;
  await env.KV.put(k, String(current + 1), { expirationTtl: windowSeconds * 2 });
  return true;
}
```

- [ ] **Step 2: Write failing test `shared/auth/authenticate.test.ts`**

```typescript
import { env } from "cloudflare:test";
import { authenticate, checkApiToken } from "./authenticate";
import { signSession, sessionCookie } from "./session";

test("bearer token auth", async () => {
  const good = new Request("http://x/api/videos", { headers: { Authorization: "Bearer test-api-token" } });
  const bad = new Request("http://x/api/videos", { headers: { Authorization: "Bearer nope" } });
  expect(checkApiToken(good, env as any)).toBe(true);
  expect(checkApiToken(bad, env as any)).toBe(false);
  expect(await authenticate(good, env as any, 1000)).toBe("SDR");
});

test("session cookie auth", async () => {
  const now = 1000;
  const token = await signSession("SDR", env.SESSION_SECRET, now);
  const req = new Request("http://x/api/videos", { headers: { Cookie: sessionCookie(token) } });
  expect(await authenticate(req, env as any, now)).toBe("SDR");
  expect(await authenticate(new Request("http://x/api/videos"), env as any, now)).toBeNull();
});
```

- [ ] **Step 3: Write failing test `shared/handlers/auth/login.test.ts`**

```typescript
import { env } from "cloudflare:test";
import { handleLogin } from "./login";

function req(body: unknown) {
  return new Request("http://x/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

test("correct credentials mint a session cookie", async () => {
  const res = await handleLogin(req({ username: "SDR", password: "test-pw" }), env as any, 1000);
  expect(res.status).toBe(200);
  expect(res.headers.get("set-cookie")).toContain("vw_session=");
});

test("wrong password and wrong username are rejected 401", async () => {
  expect((await handleLogin(req({ username: "SDR", password: "bad" }), env as any, 2000)).status).toBe(401);
  expect((await handleLogin(req({ username: "nope", password: "test-pw" }), env as any, 3000)).status).toBe(401);
});
```

- [ ] **Step 4: Run to verify FAIL** - `npm test -- shared/auth/authenticate shared/handlers/auth/login` -> FAIL.

- [ ] **Step 5: Implement `shared/auth/apiToken.ts`**

```typescript
import type { Env } from "../env";
import { timingSafeEqual } from "../tokens";

export function checkApiToken(req: Request, env: Env): boolean {
  const header = req.headers.get("Authorization") ?? "";
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) return false;
  return timingSafeEqual(header.slice(prefix.length), env.API_TOKEN);
}
```

- [ ] **Step 6: Implement `shared/auth/authenticate.ts`**

```typescript
import type { Env } from "../env";
import { verifySession, SESSION_COOKIE_NAME } from "./session";
import { checkApiToken } from "./apiToken";

export { checkApiToken };

function cookie(req: Request, name: string): string | null {
  const raw = req.headers.get("Cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

export async function authenticate(req: Request, env: Env, nowMs: number): Promise<"SDR" | null> {
  if (checkApiToken(req, env)) return "SDR";
  const token = cookie(req, SESSION_COOKIE_NAME);
  if (token && (await verifySession(token, env.SESSION_SECRET, nowMs))) return "SDR";
  return null;
}
```

- [ ] **Step 7: Implement `shared/handlers/auth/login.ts`**

```typescript
import type { Env } from "../../env";
import { errorResponse, json } from "../../http";
import { verifyPassword } from "../../auth/password";
import { timingSafeEqual } from "../../tokens";
import { signSession, sessionCookie } from "../../auth/session";
import { checkRateLimit } from "../../data/ratelimit";

export async function handleLogin(req: Request, env: Env, nowMs: number): Promise<Response> {
  const ip = req.headers.get("CF-Connecting-IP") ?? "unknown";
  if (!(await checkRateLimit(env, "login", ip, 10, 300, nowMs))) {
    return errorResponse("rate_limited", "Too many attempts. Wait a few minutes.", 429);
  }
  let body: { username?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return errorResponse("bad_input", "Invalid JSON body.", 400);
  }
  const okUser = typeof body.username === "string" && timingSafeEqual(body.username, env.APP_USERNAME);
  const okPass = typeof body.password === "string" && (await verifyPassword(body.password, env.APP_PASSWORD_HASH));
  if (!okUser || !okPass) {
    return errorResponse("unauthorized", "Incorrect username or password.", 401);
  }
  const token = await signSession(env.APP_USERNAME, env.SESSION_SECRET, nowMs);
  const res = json({ ok: true });
  res.headers.set("Set-Cookie", sessionCookie(token));
  return res;
}
```

- [ ] **Step 8: Implement `shared/handlers/auth/logout.ts` and `shared/handlers/me.ts`**

`logout.ts`:
```typescript
import { json } from "../../http";
import { clearSessionCookie } from "../../auth/session";

export function handleLogout(): Response {
  const res = json({ ok: true });
  res.headers.set("Set-Cookie", clearSessionCookie());
  return res;
}
```

`me.ts`:
```typescript
import type { Env } from "../env";
import { errorResponse, json } from "../http";
import { authenticate } from "../auth/authenticate";

export async function handleMe(req: Request, env: Env, nowMs: number): Promise<Response> {
  const who = await authenticate(req, env, nowMs);
  if (!who) return errorResponse("unauthorized", "Not signed in.", 401);
  return json({ authenticated: true, user: who });
}
```

- [ ] **Step 9: Run to verify PASS** - `npm test -- shared/auth/authenticate shared/handlers/auth/login` -> PASS.

- [ ] **Step 10: Implement `functions/_middleware.ts`** (error boundary + API auth gate)

```typescript
import type { Env } from "../shared/env";
import { errorResponse } from "../shared/http";
import { authenticate } from "../shared/auth/authenticate";

const PUBLIC_PATHS = new Set(["/api/auth/login", "/api/health"]);

export const onRequest = async (context: {
  request: Request;
  env: Env;
  next: () => Promise<Response>;
}): Promise<Response> => {
  const url = new URL(context.request.url);
  try {
    if (url.pathname.startsWith("/api/") && !PUBLIC_PATHS.has(url.pathname)) {
      const who = await authenticate(context.request, context.env, Date.now());
      if (!who) return errorResponse("unauthorized", "Authentication required.", 401);
    }
    return await context.next();
  } catch (e) {
    const detail = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    console.error("Unhandled function error:", detail);
    return errorResponse("internal_error", detail, 500);
  }
};
```

- [ ] **Step 11: Implement the function adapters**

`functions/api/health.ts`:
```typescript
import type { Env } from "../../shared/env";
import { handleHealth } from "../../shared/handlers/health";
export const onRequestGet = (ctx: { request: Request; env: Env }) => handleHealth(ctx.request, ctx.env);
```

`functions/api/auth/login.ts`:
```typescript
import type { Env } from "../../../shared/env";
import { handleLogin } from "../../../shared/handlers/auth/login";
export const onRequestPost = (ctx: { request: Request; env: Env }) => handleLogin(ctx.request, ctx.env, Date.now());
```

`functions/api/auth/logout.ts`:
```typescript
import { handleLogout } from "../../../shared/handlers/auth/logout";
export const onRequestPost = () => handleLogout();
```

`functions/api/me.ts`:
```typescript
import type { Env } from "../../shared/env";
import { handleMe } from "../../shared/handlers/me";
export const onRequestGet = (ctx: { request: Request; env: Env }) => handleMe(ctx.request, ctx.env, Date.now());
```

- [ ] **Step 12: Add `functions/tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ES2022",
    "moduleResolution": "Bundler",
    "types": ["@cloudflare/workers-types"],
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true
  },
  "include": ["./**/*.ts", "../shared/**/*.ts"]
}
```

- [ ] **Step 13: Commit** - `git add -A && git commit -m "feat: shared-account auth (login/logout/me), bearer token, API gate"`

---

## Task 6: R2 presigner (interface + aws4fetch implementation)

**Files:**
- Create: `shared/storage/presigner.ts`, `shared/storage/r2Presigner.ts`, `shared/storage/r2Presigner.test.ts`

**Interfaces:**
- Produces:
  - `interface PresignedPart { partNumber: number; url: string }`
  - `interface CreatedUpload { uploadId: string; key: string; parts: PresignedPart[] }`
  - `interface Presigner { createMultipart(key, contentType, partCount): Promise<CreatedUpload>; completeMultipart(key, uploadId, parts: {partNumber, etag}[]): Promise<void>; presignGet(key, expiresSeconds): Promise<string>; }`
  - `makeR2Presigner(env): Presigner`.

- [ ] **Step 1: Write failing test `shared/storage/r2Presigner.test.ts`** (verifies presigned-URL structure without hitting real R2)

```typescript
import { env } from "cloudflare:test";
import { makeR2Presigner } from "./r2Presigner";

test("presignGet produces a signed URL for the object", async () => {
  const p = makeR2Presigner({ ...env, R2_ACCOUNT_ID: "acct", R2_BUCKET: "viscometer-videos", R2_ACCESS_KEY_ID: "ak", R2_SECRET_ACCESS_KEY: "sk" } as any);
  const url = await p.presignGet("abc123", 3600);
  expect(url).toContain("https://acct.r2.cloudflarestorage.com/viscometer-videos/abc123");
  expect(url).toContain("X-Amz-Signature=");
  expect(url).toContain("X-Amz-Expires=3600");
});
```

- [ ] **Step 2: Run to verify FAIL** - `npm test -- shared/storage/r2Presigner` -> FAIL.

- [ ] **Step 3: Implement `shared/storage/presigner.ts`** (types only)

```typescript
export interface PresignedPart {
  partNumber: number;
  url: string;
}
export interface CreatedUpload {
  uploadId: string;
  key: string;
  parts: PresignedPart[];
}
export interface Presigner {
  createMultipart(key: string, contentType: string, partCount: number): Promise<CreatedUpload>;
  completeMultipart(key: string, uploadId: string, parts: { partNumber: number; etag: string }[]): Promise<void>;
  presignGet(key: string, expiresSeconds: number): Promise<string>;
}
```

- [ ] **Step 4: Implement `shared/storage/r2Presigner.ts`**

```typescript
import { AwsClient } from "aws4fetch";
import type { Env } from "../env";
import type { CreatedUpload, Presigner } from "./presigner";

// R2's S3-compatible endpoint. Region is always "auto" for R2.
export function makeR2Presigner(env: Env): Presigner {
  const client = new AwsClient({
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    service: "s3",
    region: "auto",
  });
  const base = `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${env.R2_BUCKET}`;

  async function xmlText(res: Response): Promise<string> {
    const body = await res.text();
    if (!res.ok) throw new Error(`R2 S3 error ${res.status}: ${body}`);
    return body;
  }

  return {
    async createMultipart(key, contentType, partCount) {
      const res = await client.fetch(`${base}/${key}?uploads`, {
        method: "POST",
        headers: { "content-type": contentType },
      });
      const xml = await xmlText(res);
      const uploadId = xml.match(/<UploadId>([^<]+)<\/UploadId>/)?.[1];
      if (!uploadId) throw new Error("R2 createMultipart: no UploadId in response");
      const parts = [];
      for (let n = 1; n <= partCount; n++) {
        const signed = await client.sign(
          `${base}/${key}?partNumber=${n}&uploadId=${encodeURIComponent(uploadId)}`,
          { method: "PUT", aws: { signQuery: true } },
        );
        parts.push({ partNumber: n, url: signed.url });
      }
      return { uploadId, key, parts } satisfies CreatedUpload;
    },

    async completeMultipart(key, uploadId, parts) {
      const body =
        `<CompleteMultipartUpload>` +
        parts
          .sort((a, b) => a.partNumber - b.partNumber)
          .map((p) => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${p.etag}</ETag></Part>`)
          .join("") +
        `</CompleteMultipartUpload>`;
      const res = await client.fetch(`${base}/${key}?uploadId=${encodeURIComponent(uploadId)}`, {
        method: "POST",
        body,
      });
      await xmlText(res);
    },

    async presignGet(key, expiresSeconds) {
      const signed = await client.sign(`${base}/${key}?X-Amz-Expires=${expiresSeconds}`, {
        method: "GET",
        aws: { signQuery: true },
      });
      return signed.url;
    },
  };
}
```

- [ ] **Step 5: Run to verify PASS** - `npm test -- shared/storage/r2Presigner` -> PASS.

- [ ] **Step 6: Commit** - `git add -A && git commit -m "feat: R2 S3 presigner (aws4fetch) for multipart + download"`

---

## Task 7: Upload presign handler (dedup + default label)

**Files:**
- Create: `shared/handlers/uploads/presign.ts`, `shared/handlers/uploads/presign.test.ts`, `functions/api/uploads/presign.ts`

**Interfaces:**
- Consumes: `findVideoBySha`, `nextDeviceSeq`, `Presigner`, `authenticate`, `errorResponse`/`json`.
- Produces: `handlePresign(req, env, nowMs, presigner: Presigner)`. Request JSON `{ sha256, filename, size, contentType, label?, deviceTag }`. On dedup hit -> `{ duplicate: true, label }` (existing label). On miss -> `{ duplicate: false, uploadId, key, parts, label, partSize }`.

- [ ] **Step 1: Write failing test `shared/handlers/uploads/presign.test.ts`** (uses a fake Presigner)

```typescript
import { env } from "cloudflare:test";
import { handlePresign } from "./presign";
import { insertVideo } from "../../data/videos";
import type { Presigner } from "../../storage/presigner";

const fakePresigner: Presigner = {
  async createMultipart(key, _ct, partCount) {
    return { uploadId: "u1", key, parts: Array.from({ length: partCount }, (_, i) => ({ partNumber: i + 1, url: `https://r2/${key}?part=${i + 1}` })) };
  },
  async completeMultipart() {},
  async presignGet(key) { return `https://r2/${key}`; },
};

function req(body: unknown) {
  return new Request("http://x/api/uploads/presign", { method: "POST", headers: { "content-type": "application/json", Authorization: "Bearer test-api-token" }, body: JSON.stringify(body) });
}

test("miss returns presigned parts and the per-device default label", async () => {
  const res = await handlePresign(req({ sha256: "newsha", filename: "IMG.mov", size: 20 * 1024 * 1024, contentType: "video/quicktime", deviceTag: "phoneZ" }), env as any, 1000, fakePresigner);
  const body = await res.json();
  expect(body.duplicate).toBe(false);
  expect(body.label).toBe("viscosity_1"); // new device -> seq 0 -> default 1
  expect(body.parts.length).toBe(3); // ceil(20MiB / 8MiB) = 3
  expect(body.uploadId).toBe("u1");
});

test("dedup hit returns the existing label and no parts", async () => {
  await insertVideo(env.DB, { id: "vX", sha256: "dupsha", r2_key: "dupsha", original_filename: "a.mov", label: "viscosity_9", size_bytes: 1, content_type: "video/quicktime", device_id: "d", uploaded_at: "2026-07-16T00:00:00.000Z" });
  const res = await handlePresign(req({ sha256: "dupsha", filename: "b.mov", size: 10, contentType: "video/quicktime", deviceTag: "phoneZ" }), env as any, 2000, fakePresigner);
  const body = await res.json();
  expect(body).toEqual({ duplicate: true, label: "viscosity_9" });
});

test("rejects non-video content type", async () => {
  const res = await handlePresign(req({ sha256: "s", filename: "x.txt", size: 10, contentType: "text/plain", deviceTag: "d" }), env as any, 3000, fakePresigner);
  expect(res.status).toBe(400);
});
```

- [ ] **Step 2: Run to verify FAIL** - `npm test -- shared/handlers/uploads/presign` -> FAIL.

- [ ] **Step 3: Implement `shared/handlers/uploads/presign.ts`**

```typescript
import type { Env } from "../../env";
import { errorResponse, json } from "../../http";
import { findVideoBySha } from "../../data/videos";
import { nextDeviceSeq } from "../../data/devices";
import type { Presigner } from "../../storage/presigner";

const PART_SIZE = 8 * 1024 * 1024;
const MAX_SIZE = 20 * 1024 * 1024 * 1024; // 20 GB hard ceiling
const SHA_RE = /^[0-9a-f]{64}$/;

export async function handlePresign(req: Request, env: Env, nowMs: number, presigner: Presigner): Promise<Response> {
  let b: { sha256?: string; filename?: string; size?: number; contentType?: string; label?: string; deviceTag?: string };
  try {
    b = await req.json();
  } catch {
    return errorResponse("bad_input", "Invalid JSON body.", 400);
  }
  if (!b.sha256 || !SHA_RE.test(b.sha256)) return errorResponse("bad_input", "sha256 must be 64 lowercase hex chars.", 400);
  if (!b.filename) return errorResponse("bad_input", "filename is required.", 400);
  if (typeof b.size !== "number" || b.size <= 0 || b.size > MAX_SIZE) return errorResponse("bad_input", "size is out of range.", 400);
  if (!b.contentType || !b.contentType.startsWith("video/")) return errorResponse("bad_input", "Only video/* uploads are allowed.", 400);
  if (!b.deviceTag) return errorResponse("bad_input", "deviceTag is required.", 400);

  const existing = await findVideoBySha(env.DB, b.sha256);
  if (existing) return json({ duplicate: true, label: existing.label });

  const seq = await nextDeviceSeq(env.DB, b.deviceTag);
  const label = (b.label && b.label.trim()) || `viscosity_${seq + 1}`;
  const partCount = Math.max(1, Math.ceil(b.size / PART_SIZE));
  const created = await presigner.createMultipart(b.sha256, b.contentType, partCount);
  return json({ duplicate: false, uploadId: created.uploadId, key: created.key, parts: created.parts, label, partSize: PART_SIZE });
}
```

- [ ] **Step 4: Run to verify PASS** - `npm test -- shared/handlers/uploads/presign` -> PASS.

- [ ] **Step 5: Write the adapter `functions/api/uploads/presign.ts`**

```typescript
import type { Env } from "../../../shared/env";
import { handlePresign } from "../../../shared/handlers/uploads/presign";
import { makeR2Presigner } from "../../../shared/storage/r2Presigner";
export const onRequestPost = (ctx: { request: Request; env: Env }) =>
  handlePresign(ctx.request, ctx.env, Date.now(), makeR2Presigner(ctx.env));
```

- [ ] **Step 6: Commit** - `git add -A && git commit -m "feat: upload presign handler (dedup + per-device default label)"`

---

## Task 8: Upload complete handler (finalize + persist + bump counter)

**Files:**
- Create: `shared/handlers/uploads/complete.ts`, `shared/handlers/uploads/complete.test.ts`, `functions/api/uploads/complete.ts`

**Interfaces:**
- Consumes: `findVideoBySha`, `insertVideo`, `bumpDeviceSeq`, `Presigner.completeMultipart`, `errorResponse`/`json`, `crypto.randomUUID`.
- Produces: `handleComplete(req, env, nowMs, presigner)`. Request JSON `{ uploadId, sha256, filename, size, contentType, label, deviceTag, parts: {partNumber, etag}[] }`. Response `{ id, label }`. Idempotent: if the sha already exists, returns the existing `{id,label}` without a second insert.

- [ ] **Step 1: Write failing test `shared/handlers/uploads/complete.test.ts`**

```typescript
import { env } from "cloudflare:test";
import { handleComplete } from "./complete";
import { findVideoBySha } from "../../data/videos";
import { nextDeviceSeq } from "../../data/devices";
import type { Presigner } from "../../storage/presigner";

const fake: Presigner = { async createMultipart(k){return {uploadId:"u",key:k,parts:[]};}, async completeMultipart(){}, async presignGet(k){return k;} };

function req(body: unknown) {
  return new Request("http://x/api/uploads/complete", { method: "POST", headers: { "content-type": "application/json", Authorization: "Bearer test-api-token" }, body: JSON.stringify(body) });
}

const good = { uploadId: "u1", sha256: "a".repeat(64), filename: "IMG.mov", size: 123, contentType: "video/quicktime", label: "viscosity_1", deviceTag: "phoneC", parts: [{ partNumber: 1, etag: "e1" }] };

test("complete writes the row and bumps the device counter", async () => {
  const res = await handleComplete(req(good), env as any, 1000, fake);
  const body = await res.json();
  expect(body.label).toBe("viscosity_1");
  const row = await findVideoBySha(env.DB, good.sha256);
  expect(row?.original_filename).toBe("IMG.mov");
  expect(await nextDeviceSeq(env.DB, "phoneC")).toBe(1);
});

test("completing an already-stored sha is idempotent (no double insert or double bump)", async () => {
  const res = await handleComplete(req(good), env as any, 2000, fake);
  const body = await res.json();
  expect(body.label).toBe("viscosity_1"); // existing label
  expect(await nextDeviceSeq(env.DB, "phoneC")).toBe(1); // unchanged
});
```

- [ ] **Step 2: Run to verify FAIL** - `npm test -- shared/handlers/uploads/complete` -> FAIL.

- [ ] **Step 3: Implement `shared/handlers/uploads/complete.ts`**

```typescript
import type { Env } from "../../env";
import { errorResponse, json } from "../../http";
import { findVideoBySha, insertVideo } from "../../data/videos";
import { bumpDeviceSeq } from "../../data/devices";
import type { Presigner } from "../../storage/presigner";

const SHA_RE = /^[0-9a-f]{64}$/;

export async function handleComplete(req: Request, env: Env, nowMs: number, presigner: Presigner): Promise<Response> {
  let b: any;
  try {
    b = await req.json();
  } catch {
    return errorResponse("bad_input", "Invalid JSON body.", 400);
  }
  if (!b.sha256 || !SHA_RE.test(b.sha256)) return errorResponse("bad_input", "sha256 must be 64 lowercase hex chars.", 400);
  if (!b.uploadId || !Array.isArray(b.parts) || b.parts.length === 0) return errorResponse("bad_input", "uploadId and parts are required.", 400);
  if (!b.filename || typeof b.size !== "number" || !b.contentType || !b.label || !b.deviceTag) {
    return errorResponse("bad_input", "Missing required fields.", 400);
  }

  // Idempotency: if the content is already stored, do not complete again.
  const existing = await findVideoBySha(env.DB, b.sha256);
  if (existing) return json({ id: existing.id, label: existing.label });

  await presigner.completeMultipart(b.sha256, b.uploadId, b.parts);

  const id = crypto.randomUUID();
  const nowIso = new Date(nowMs).toISOString();
  await insertVideo(env.DB, {
    id,
    sha256: b.sha256,
    r2_key: b.sha256,
    original_filename: b.filename,
    label: b.label,
    size_bytes: b.size,
    content_type: b.contentType,
    device_id: b.deviceTag,
    uploaded_at: nowIso,
  });
  await bumpDeviceSeq(env.DB, b.deviceTag, nowIso);
  return json({ id, label: b.label });
}
```

- [ ] **Step 4: Run to verify PASS** - `npm test -- shared/handlers/uploads/complete` -> PASS.

- [ ] **Step 5: Write adapter `functions/api/uploads/complete.ts`**

```typescript
import type { Env } from "../../../shared/env";
import { handleComplete } from "../../../shared/handlers/uploads/complete";
import { makeR2Presigner } from "../../../shared/storage/r2Presigner";
export const onRequestPost = (ctx: { request: Request; env: Env }) =>
  handleComplete(ctx.request, ctx.env, Date.now(), makeR2Presigner(ctx.env));
```

- [ ] **Step 6: Commit** - `git add -A && git commit -m "feat: upload complete handler (finalize R2, persist, bump counter)"`

---

## Task 9: Next-label endpoint

**Files:**
- Create: `shared/handlers/uploads/nextLabel.ts`, `shared/handlers/uploads/nextLabel.test.ts`, `functions/api/uploads/next-label.ts`

**Interfaces:**
- Consumes: `nextDeviceSeq`, `errorResponse`/`json`.
- Produces: `handleNextLabel(req, env)`. Reads `?deviceTag=`; returns `{ label: "viscosity_{seq+1}" }`.

- [ ] **Step 1: Write failing test `shared/handlers/uploads/nextLabel.test.ts`**

```typescript
import { env } from "cloudflare:test";
import { handleNextLabel } from "./nextLabel";
import { bumpDeviceSeq } from "../../data/devices";

test("returns viscosity_1 for a new device, seq+1 otherwise", async () => {
  const r1 = await handleNextLabel(new Request("http://x/api/uploads/next-label?deviceTag=fresh", { headers: { Authorization: "Bearer test-api-token" } }), env as any);
  expect((await r1.json()).label).toBe("viscosity_1");
  await bumpDeviceSeq(env.DB, "used", "2026-07-16T00:00:00.000Z");
  await bumpDeviceSeq(env.DB, "used", "2026-07-16T00:01:00.000Z");
  const r2 = await handleNextLabel(new Request("http://x/api/uploads/next-label?deviceTag=used", { headers: { Authorization: "Bearer test-api-token" } }), env as any);
  expect((await r2.json()).label).toBe("viscosity_3");
});

test("400 without deviceTag", async () => {
  const res = await handleNextLabel(new Request("http://x/api/uploads/next-label", { headers: { Authorization: "Bearer test-api-token" } }), env as any);
  expect(res.status).toBe(400);
});
```

- [ ] **Step 2: Run to verify FAIL** - `npm test -- shared/handlers/uploads/nextLabel` -> FAIL.

- [ ] **Step 3: Implement `shared/handlers/uploads/nextLabel.ts`**

```typescript
import type { Env } from "../../env";
import { errorResponse, json } from "../../http";
import { nextDeviceSeq } from "../../data/devices";

export async function handleNextLabel(req: Request, env: Env): Promise<Response> {
  const deviceTag = new URL(req.url).searchParams.get("deviceTag");
  if (!deviceTag) return errorResponse("bad_input", "deviceTag query param is required.", 400);
  const seq = await nextDeviceSeq(env.DB, deviceTag);
  return json({ label: `viscosity_${seq + 1}` });
}
```

- [ ] **Step 4: Run to verify PASS** - `npm test -- shared/handlers/uploads/nextLabel` -> PASS.

- [ ] **Step 5: Write adapter `functions/api/uploads/next-label.ts`**

```typescript
import type { Env } from "../../../shared/env";
import { handleNextLabel } from "../../../shared/handlers/uploads/nextLabel";
export const onRequestGet = (ctx: { request: Request; env: Env }) => handleNextLabel(ctx.request, ctx.env);
```

- [ ] **Step 6: Commit** - `git add -A && git commit -m "feat: next-label endpoint (per-device default)"`

---

## Task 10: Videos list + usage endpoints

**Files:**
- Create: `shared/handlers/videos/list.ts`, `shared/handlers/videos/usage.ts`, `shared/handlers/videos/list.test.ts`, `functions/api/videos/index.ts`, `functions/api/videos/usage.ts`

**Interfaces:**
- Consumes: `listVideos`, `usage`, `json`.
- Produces:
  - `handleList(req, env)` -> `{ videos: {id,label,original_filename,size_bytes,content_type,uploaded_at,sha256}[] }` (no `r2_key` in the response).
  - `handleUsage(req, env)` -> `{ total_bytes, count }`.

- [ ] **Step 1: Write failing test `shared/handlers/videos/list.test.ts`**

```typescript
import { env } from "cloudflare:test";
import { handleList } from "./list";
import { handleUsage } from "./usage";
import { insertVideo } from "../../data/videos";

const auth = { headers: { Authorization: "Bearer test-api-token" } };

test("list returns public fields (no r2_key) and usage sums", async () => {
  await insertVideo(env.DB, { id: "L1", sha256: "s1", r2_key: "s1", original_filename: "a.mov", label: "viscosity_1", size_bytes: 100, content_type: "video/quicktime", device_id: "d", uploaded_at: "2026-07-16T00:00:00.000Z" });
  const listRes = await handleList(new Request("http://x/api/videos", auth), env as any);
  const body = await listRes.json();
  expect(body.videos[0]).toEqual({ id: "L1", label: "viscosity_1", original_filename: "a.mov", size_bytes: 100, content_type: "video/quicktime", uploaded_at: "2026-07-16T00:00:00.000Z", sha256: "s1" });
  expect(body.videos[0].r2_key).toBeUndefined();
  const usageRes = await handleUsage(new Request("http://x/api/videos/usage", auth), env as any);
  expect(await usageRes.json()).toEqual({ total_bytes: 100, count: 1 });
});
```

- [ ] **Step 2: Run to verify FAIL** - `npm test -- shared/handlers/videos/list` -> FAIL.

- [ ] **Step 3: Implement `shared/handlers/videos/list.ts`**

```typescript
import type { Env } from "../../env";
import { json } from "../../http";
import { listVideos } from "../../data/videos";

export async function handleList(_req: Request, env: Env): Promise<Response> {
  const rows = await listVideos(env.DB);
  const videos = rows.map((v) => ({
    id: v.id,
    label: v.label,
    original_filename: v.original_filename,
    size_bytes: v.size_bytes,
    content_type: v.content_type,
    uploaded_at: v.uploaded_at,
    sha256: v.sha256,
  }));
  return json({ videos });
}
```

- [ ] **Step 4: Implement `shared/handlers/videos/usage.ts`**

```typescript
import type { Env } from "../../env";
import { json } from "../../http";
import { usage } from "../../data/videos";

export async function handleUsage(_req: Request, env: Env): Promise<Response> {
  return json(await usage(env.DB));
}
```

- [ ] **Step 5: Run to verify PASS** - `npm test -- shared/handlers/videos/list` -> PASS.

- [ ] **Step 6: Write adapters**

`functions/api/videos/index.ts`:
```typescript
import type { Env } from "../../../shared/env";
import { handleList } from "../../../shared/handlers/videos/list";
export const onRequestGet = (ctx: { request: Request; env: Env }) => handleList(ctx.request, ctx.env);
```

`functions/api/videos/usage.ts`:
```typescript
import type { Env } from "../../../shared/env";
import { handleUsage } from "../../../shared/handlers/videos/usage";
export const onRequestGet = (ctx: { request: Request; env: Env }) => handleUsage(ctx.request, ctx.env);
```

- [ ] **Step 7: Commit** - `git add -A && git commit -m "feat: videos list + usage endpoints"`

---

## Task 11: Video download endpoint (presigned GET)

**Files:**
- Create: `shared/handlers/videos/download.ts`, `shared/handlers/videos/download.test.ts`, `functions/api/videos/[id]/download.ts`

**Interfaces:**
- Consumes: `getVideo`, `Presigner.presignGet`, `errorResponse`/`json`.
- Produces: `handleDownload(env, id, nowMs, presigner)` -> `{ url, expires_at }` (200) or 404 when the id is unknown. Download URL valid 3600 s.

- [ ] **Step 1: Write failing test `shared/handlers/videos/download.test.ts`**

```typescript
import { env } from "cloudflare:test";
import { handleDownload } from "./download";
import { insertVideo } from "../../data/videos";
import type { Presigner } from "../../storage/presigner";

const fake: Presigner = { async createMultipart(k){return {uploadId:"u",key:k,parts:[]};}, async completeMultipart(){}, async presignGet(key){ return `https://r2/${key}?sig=x`; } };

test("presigns a GET for an existing id; 404 otherwise", async () => {
  await insertVideo(env.DB, { id: "D1", sha256: "shaD", r2_key: "shaD", original_filename: "a.mov", label: "viscosity_1", size_bytes: 1, content_type: "video/quicktime", device_id: "d", uploaded_at: "2026-07-16T00:00:00.000Z" });
  const ok = await handleDownload(env as any, "D1", 1_000_000, fake);
  const body = await ok.json();
  expect(body.url).toBe("https://r2/shaD?sig=x");
  expect(body.expires_at).toBe(new Date(1_000_000 + 3600_000).toISOString());
  expect((await handleDownload(env as any, "missing", 1_000_000, fake)).status).toBe(404);
});
```

- [ ] **Step 2: Run to verify FAIL** - `npm test -- shared/handlers/videos/download` -> FAIL.

- [ ] **Step 3: Implement `shared/handlers/videos/download.ts`**

```typescript
import type { Env } from "../../env";
import { errorResponse, json } from "../../http";
import { getVideo } from "../../data/videos";
import type { Presigner } from "../../storage/presigner";

const EXPIRES = 3600;

export async function handleDownload(env: Env, id: string, nowMs: number, presigner: Presigner): Promise<Response> {
  const video = await getVideo(env.DB, id);
  if (!video) return errorResponse("not_found", "No such video.", 404);
  const url = await presigner.presignGet(video.r2_key, EXPIRES);
  return json({ url, expires_at: new Date(nowMs + EXPIRES * 1000).toISOString() });
}
```

- [ ] **Step 4: Run to verify PASS** - `npm test -- shared/handlers/videos/download` -> PASS.

- [ ] **Step 5: Write adapter `functions/api/videos/[id]/download.ts`**

```typescript
import type { Env } from "../../../../shared/env";
import { handleDownload } from "../../../../shared/handlers/videos/download";
import { makeR2Presigner } from "../../../../shared/storage/r2Presigner";
export const onRequestGet = (ctx: { request: Request; env: Env; params: { id: string } }) =>
  handleDownload(ctx.env, ctx.params.id, Date.now(), makeR2Presigner(ctx.env));
```

- [ ] **Step 6: Commit** - `git add -A && git commit -m "feat: video download endpoint (presigned R2 GET)"`

---

## Task 12: Video delete endpoint

**Files:**
- Create: `shared/handlers/videos/delete.ts`, `shared/handlers/videos/delete.test.ts`, `functions/api/videos/[id]/index.ts`

**Interfaces:**
- Consumes: `deleteVideo` (D1), `env.BUCKET.delete` (R2 binding), `errorResponse`/`json`.
- Produces: `handleDelete(env, id)` -> `{ ok: true }` (200) after removing the R2 object then the D1 row; 404 when unknown.

- [ ] **Step 1: Write failing test `shared/handlers/videos/delete.test.ts`** (Miniflare provides a real R2 `BUCKET` binding)

```typescript
import { env } from "cloudflare:test";
import { handleDelete } from "./delete";
import { insertVideo, getVideo } from "../../data/videos";

test("delete removes the R2 object and the D1 row", async () => {
  await env.BUCKET.put("shaDEL", new Uint8Array([1, 2, 3]));
  await insertVideo(env.DB, { id: "DEL1", sha256: "shaDEL", r2_key: "shaDEL", original_filename: "a.mov", label: "viscosity_1", size_bytes: 3, content_type: "video/quicktime", device_id: "d", uploaded_at: "2026-07-16T00:00:00.000Z" });
  const res = await handleDelete(env as any, "DEL1");
  expect(res.status).toBe(200);
  expect(await getVideo(env.DB, "DEL1")).toBeNull();
  expect(await env.BUCKET.get("shaDEL")).toBeNull();
});

test("404 for unknown id", async () => {
  expect((await handleDelete(env as any, "nope")).status).toBe(404);
});
```

- [ ] **Step 2: Run to verify FAIL** - `npm test -- shared/handlers/videos/delete` -> FAIL.

- [ ] **Step 3: Implement `shared/handlers/videos/delete.ts`**

```typescript
import type { Env } from "../../env";
import { errorResponse, json } from "../../http";
import { getVideo, deleteVideo } from "../../data/videos";

export async function handleDelete(env: Env, id: string): Promise<Response> {
  const video = await getVideo(env.DB, id);
  if (!video) return errorResponse("not_found", "No such video.", 404);
  await env.BUCKET.delete(video.r2_key);
  await deleteVideo(env.DB, id);
  return json({ ok: true });
}
```

- [ ] **Step 4: Run to verify PASS** - `npm test -- shared/handlers/videos/delete` -> PASS.

- [ ] **Step 5: Write adapter `functions/api/videos/[id]/index.ts`**

```typescript
import type { Env } from "../../../../shared/env";
import { handleDelete } from "../../../../shared/handlers/videos/delete";
export const onRequestDelete = (ctx: { env: Env; params: { id: string } }) => handleDelete(ctx.env, ctx.params.id);
```

- [ ] **Step 6: Commit** - `git add -A && git commit -m "feat: video delete endpoint (R2 object + D1 row)"`

---

## Task 13: Web client scaffold, API client, login page, auth gate

**Files:**
- Create: `web/package.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/vitest.config.ts`, `web/index.html`, `web/src/main.tsx`, `web/src/App.tsx`, `web/src/api.ts`, `web/src/lib/deviceTag.ts`, `web/src/lib/format.ts`, `web/src/setupTests.ts`, `web/src/pages/Login.tsx`, `web/src/pages/Login.test.tsx`

**Interfaces:**
- Produces: `api` object with `me()`, `login(username,password)`, `logout()`, `listVideos()`, `usage()`, `nextLabel(deviceTag)`, `presign(body)`, `deleteVideo(id)`, `downloadUrl(id)`; `getDeviceTag(): string`; `formatBytes(n): string`.

- [ ] **Step 1: Scaffold `web/`**

`web/package.json`:
```json
{
  "name": "viscometer-web-client",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "hash-wasm": "^4.11.0",
    "react": "^18.3.0",
    "react-dom": "^18.3.0",
    "react-router-dom": "^6.23.0"
  },
  "devDependencies": {
    "@testing-library/jest-dom": "^6.9.1",
    "@testing-library/react": "^16.3.2",
    "@testing-library/user-event": "^14.6.1",
    "@types/react": "^18.3.0",
    "@types/react-dom": "^18.3.0",
    "@vitejs/plugin-react": "^4.3.0",
    "jsdom": "^25.0.0",
    "typescript": "^5.5.4",
    "vite": "^5.4.0",
    "vitest": "^4.1.10"
  }
}
```

`web/tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022", "lib": ["ES2022", "DOM", "DOM.Iterable"], "module": "ESNext",
    "moduleResolution": "Bundler", "jsx": "react-jsx", "strict": true, "noEmit": true,
    "skipLibCheck": true, "types": ["vitest/globals", "@testing-library/jest-dom"]
  },
  "include": ["src"]
}
```

`web/vite.config.ts` (dev proxy so `/api` hits `wrangler pages dev` on 8788):
```typescript
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://localhost:8788" } },
});
```

`web/vitest.config.ts`:
```typescript
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  test: { globals: true, environment: "jsdom", setupFiles: ["./src/setupTests.ts"] },
});
```

`web/src/setupTests.ts`:
```typescript
import "@testing-library/jest-dom";
```

`web/index.html`:
```html
<!doctype html>
<html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Viscometer Video Repo</title></head>
<body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>
```

- [ ] **Step 2: Write `web/src/api.ts`, `web/src/lib/deviceTag.ts`, `web/src/lib/format.ts`**

`web/src/lib/deviceTag.ts`:
```typescript
const KEY = "vw_device_tag";
export function getDeviceTag(): string {
  let t = localStorage.getItem(KEY);
  if (!t) {
    t = crypto.randomUUID();
    localStorage.setItem(KEY, t);
  }
  return t;
}
```

`web/src/lib/format.ts`:
```typescript
export function formatBytes(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} MB`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)} KB`;
  return `${n} B`;
}
```

`web/src/api.ts`:
```typescript
async function jsonOrThrow(res: Response) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error?.message ?? `Request failed (${res.status})`);
  return body;
}

export interface VideoDTO {
  id: string; label: string; original_filename: string; size_bytes: number; content_type: string; uploaded_at: string; sha256: string;
}

export const api = {
  async me(): Promise<boolean> {
    const res = await fetch("/api/me");
    return res.ok;
  },
  async login(username: string, password: string) {
    return jsonOrThrow(await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password }) }));
  },
  async logout() {
    return jsonOrThrow(await fetch("/api/auth/logout", { method: "POST" }));
  },
  async listVideos(): Promise<{ videos: VideoDTO[] }> {
    return jsonOrThrow(await fetch("/api/videos"));
  },
  async usage(): Promise<{ total_bytes: number; count: number }> {
    return jsonOrThrow(await fetch("/api/videos/usage"));
  },
  async nextLabel(deviceTag: string): Promise<{ label: string }> {
    return jsonOrThrow(await fetch(`/api/uploads/next-label?deviceTag=${encodeURIComponent(deviceTag)}`));
  },
  async presign(body: unknown) {
    return jsonOrThrow(await fetch("/api/uploads/presign", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  },
  async complete(body: unknown) {
    return jsonOrThrow(await fetch("/api/uploads/complete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  },
  async deleteVideo(id: string) {
    return jsonOrThrow(await fetch(`/api/videos/${id}`, { method: "DELETE" }));
  },
  async downloadUrl(id: string): Promise<{ url: string }> {
    return jsonOrThrow(await fetch(`/api/videos/${id}/download`));
  },
};
```

- [ ] **Step 3: Write `web/src/App.tsx` and `web/src/main.tsx`** (auth gate: check `/api/me`, else show Login)

`web/src/App.tsx`:
```tsx
import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, Navigate, Link } from "react-router-dom";
import { api } from "./api";
import { Login } from "./pages/Login";
import { Upload } from "./pages/Upload";
import { Manage } from "./pages/Manage";

export function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  useEffect(() => { api.me().then(setAuthed); }, []);
  if (authed === null) return <p style={{ padding: 24 }}>Loading...</p>;
  if (!authed) return <Login onSignedIn={() => setAuthed(true)} />;
  return (
    <BrowserRouter>
      <nav style={{ display: "flex", gap: 16, padding: 16, borderBottom: "1px solid #ddd" }}>
        <Link to="/upload">Upload</Link>
        <Link to="/manage">Manage</Link>
        <button onClick={async () => { await api.logout(); setAuthed(false); }}>Sign out</button>
      </nav>
      <Routes>
        <Route path="/upload" element={<Upload />} />
        <Route path="/manage" element={<Manage />} />
        <Route path="*" element={<Navigate to="/upload" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
```

`web/src/main.tsx`:
```tsx
import { createRoot } from "react-dom/client";
import { App } from "./App";
createRoot(document.getElementById("root")!).render(<App />);
```

- [ ] **Step 4: Write failing test `web/src/pages/Login.test.tsx`**

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { Login } from "./Login";
import { api } from "../api";

test("submits credentials and calls onSignedIn on success", async () => {
  vi.spyOn(api, "login").mockResolvedValue({ ok: true } as any);
  const onSignedIn = vi.fn();
  render(<Login onSignedIn={onSignedIn} />);
  await userEvent.type(screen.getByLabelText(/username/i), "SDR");
  await userEvent.type(screen.getByLabelText(/password/i), "pw");
  await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
  expect(api.login).toHaveBeenCalledWith("SDR", "pw");
  expect(onSignedIn).toHaveBeenCalled();
});

test("shows an error on bad credentials", async () => {
  vi.spyOn(api, "login").mockRejectedValue(new Error("Incorrect username or password."));
  render(<Login onSignedIn={vi.fn()} />);
  await userEvent.type(screen.getByLabelText(/username/i), "SDR");
  await userEvent.type(screen.getByLabelText(/password/i), "bad");
  await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
  expect(await screen.findByText(/incorrect username or password/i)).toBeInTheDocument();
});
```

- [ ] **Step 5: Run to verify FAIL** - `npm --prefix web install && npm --prefix web test` -> FAIL (Login missing).

- [ ] **Step 6: Implement `web/src/pages/Login.tsx`**

```tsx
import { useState } from "react";
import { api } from "../api";

export function Login({ onSignedIn }: { onSignedIn: () => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.login(username, password);
      onSignedIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} style={{ maxWidth: 320, margin: "10vh auto", display: "grid", gap: 12 }}>
      <h1>Viscometer Video Repo</h1>
      <label>Username<input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" /></label>
      <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
      {error && <p role="alert" style={{ color: "crimson" }}>{error}</p>}
      <button type="submit" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</button>
    </form>
  );
}
```

- [ ] **Step 7: Run to verify PASS** - `npm --prefix web test` -> PASS.

- [ ] **Step 8: Commit** - `git add -A && git commit -m "feat(web): client scaffold, api client, login + auth gate"`

---

## Task 14: Upload page (streaming hash, multipart PUT, progress, label)

**Files:**
- Create: `web/src/lib/hashFile.ts`, `web/src/lib/upload.ts`, `web/src/pages/Upload.tsx`, `web/src/lib/upload.test.ts`

**Interfaces:**
- Consumes: `api.presign`, `api.complete`, `getDeviceTag`, `hash-wasm`.
- Produces:
  - `hashFile(file: File): Promise<string>` (streaming SHA-256, lowercase hex).
  - `uploadFile(file, label, deviceTag, onProgress): Promise<{ duplicate: boolean; label: string }>` orchestrating hash -> presign -> PUT parts -> complete.

- [ ] **Step 1: Write `web/src/lib/hashFile.ts`**

```typescript
import { createSHA256 } from "hash-wasm";

const CHUNK = 8 * 1024 * 1024;

export async function hashFile(file: File): Promise<string> {
  const hasher = await createSHA256();
  hasher.init();
  for (let offset = 0; offset < file.size; offset += CHUNK) {
    const buf = new Uint8Array(await file.slice(offset, offset + CHUNK).arrayBuffer());
    hasher.update(buf);
  }
  return hasher.digest("hex");
}
```

- [ ] **Step 2: Write `web/src/lib/upload.ts`**

```typescript
import { api } from "../api";
import { hashFile } from "./hashFile";

interface PresignPart { partNumber: number; url: string }

export async function uploadFile(
  file: File,
  label: string,
  deviceTag: string,
  onProgress: (fraction: number) => void,
): Promise<{ duplicate: boolean; label: string }> {
  onProgress(0);
  const sha256 = await hashFile(file);
  const presign = await api.presign({ sha256, filename: file.name, size: file.size, contentType: file.type || "video/mp4", label, deviceTag });
  if (presign.duplicate) {
    onProgress(1);
    return { duplicate: true, label: presign.label };
  }

  const partSize: number = presign.partSize;
  const parts: PresignPart[] = presign.parts;
  const etags: { partNumber: number; etag: string }[] = [];
  for (let i = 0; i < parts.length; i++) {
    const start = i * partSize;
    const blob = file.slice(start, Math.min(start + partSize, file.size));
    const res = await fetch(parts[i].url, { method: "PUT", body: blob });
    if (!res.ok) throw new Error(`Upload failed on part ${parts[i].partNumber} (${res.status})`);
    const etag = res.headers.get("ETag") ?? res.headers.get("etag") ?? "";
    etags.push({ partNumber: parts[i].partNumber, etag });
    onProgress((i + 1) / parts.length);
  }

  const done = await api.complete({ uploadId: presign.uploadId, sha256, filename: file.name, size: file.size, contentType: file.type || "video/mp4", label: presign.label, deviceTag, parts: etags });
  onProgress(1);
  return { duplicate: false, label: done.label };
}
```

- [ ] **Step 3: Write failing test `web/src/lib/upload.test.ts`**

```typescript
import { vi } from "vitest";
import { uploadFile } from "./upload";
import { api } from "../api";
import * as hashMod from "./hashFile";

test("dedup path skips PUT and returns the existing label", async () => {
  vi.spyOn(hashMod, "hashFile").mockResolvedValue("d".repeat(64));
  vi.spyOn(api, "presign").mockResolvedValue({ duplicate: true, label: "viscosity_7" } as any);
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  const file = new File([new Uint8Array(10)], "x.mov", { type: "video/quicktime" });
  const progress: number[] = [];
  const out = await uploadFile(file, "viscosity_7", "dev", (f) => progress.push(f));
  expect(out).toEqual({ duplicate: true, label: "viscosity_7" });
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(progress.at(-1)).toBe(1);
});

test("new upload PUTs each part then completes", async () => {
  vi.spyOn(hashMod, "hashFile").mockResolvedValue("a".repeat(64));
  vi.spyOn(api, "presign").mockResolvedValue({ duplicate: false, uploadId: "u1", key: "a".repeat(64), partSize: 8, label: "viscosity_1", parts: [{ partNumber: 1, url: "https://r2/p1" }, { partNumber: 2, url: "https://r2/p2" }] } as any);
  const completeSpy = vi.spyOn(api, "complete").mockResolvedValue({ id: "v1", label: "viscosity_1" } as any);
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200, headers: { ETag: '"tag"' } }));
  const file = new File([new Uint8Array(12)], "x.mov", { type: "video/quicktime" });
  const out = await uploadFile(file, "viscosity_1", "dev", () => {});
  expect(out.duplicate).toBe(false);
  expect(completeSpy).toHaveBeenCalledWith(expect.objectContaining({ uploadId: "u1", parts: [{ partNumber: 1, etag: '"tag"' }, { partNumber: 2, etag: '"tag"' }] }));
});
```

- [ ] **Step 4: Run to verify FAIL then implement passes** - `npm --prefix web test -- upload` -> FAIL, then (code already written in Steps 1-2) re-run -> PASS. (If ordering matters for TDD, write Step 3 test first, watch fail, then add Steps 1-2 code.)

- [ ] **Step 5: Implement `web/src/pages/Upload.tsx`**

```tsx
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { getDeviceTag } from "../lib/deviceTag";
import { uploadFile } from "../lib/upload";

export function Upload() {
  const [label, setLabel] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const deviceTag = getDeviceTag();

  async function loadDefaultLabel() {
    try {
      const { label } = await api.nextLabel(deviceTag);
      setLabel(label);
    } catch { /* leave blank */ }
  }
  useEffect(() => { loadDefaultLabel(); }, []);

  async function onUpload() {
    const file = fileRef.current?.files?.[0];
    if (!file) { setStatus("Choose a video first."); return; }
    setBusy(true); setStatus(null); setProgress(0);
    try {
      const out = await uploadFile(file, label, deviceTag, setProgress);
      setStatus(out.duplicate ? `Already uploaded as "${out.label}".` : `Uploaded as "${out.label}".`);
      if (fileRef.current) fileRef.current.value = "";
      await loadDefaultLabel();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 480, margin: "5vh auto", display: "grid", gap: 16 }}>
      <h1>Upload a video</h1>
      <input ref={fileRef} type="file" accept="video/*" disabled={busy} />
      <label>Label<input value={label} onChange={(e) => setLabel(e.target.value)} disabled={busy} /></label>
      <button onClick={onUpload} disabled={busy}>{busy ? `Uploading ${Math.round(progress * 100)}%` : "Upload"}</button>
      {busy && <progress value={progress} max={1} style={{ width: "100%" }} />}
      {status && <p role="status">{status}</p>}
    </main>
  );
}
```

- [ ] **Step 6: Run web tests** - `npm --prefix web test` -> PASS.

- [ ] **Step 7: Commit** - `git add -A && git commit -m "feat(web): one-way upload page (streaming hash, multipart PUT, default label)"`

---

## Task 15: Manage page (list, usage meter, download, delete)

**Files:**
- Create: `web/src/pages/Manage.tsx`, `web/src/pages/Manage.test.tsx`

**Interfaces:**
- Consumes: `api.listVideos`, `api.usage`, `api.downloadUrl`, `api.deleteVideo`, `formatBytes`.

- [ ] **Step 1: Write failing test `web/src/pages/Manage.test.tsx`**

```tsx
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { Manage } from "./Manage";
import { api } from "../api";

const videos = [{ id: "v1", label: "viscosity_1", original_filename: "IMG.mov", size_bytes: 1_500_000_000, content_type: "video/quicktime", uploaded_at: "2026-07-16T00:00:00.000Z", sha256: "s" }];

test("renders usage meter and a row; delete calls api after confirm", async () => {
  vi.spyOn(api, "listVideos").mockResolvedValue({ videos } as any);
  vi.spyOn(api, "usage").mockResolvedValue({ total_bytes: 1_500_000_000, count: 1 } as any);
  const del = vi.spyOn(api, "deleteVideo").mockResolvedValue({ ok: true } as any);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<Manage />);
  expect(await screen.findByText(/viscosity_1/)).toBeInTheDocument();
  expect(screen.getByText(/1.5 GB across 1 video/i)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /delete/i }));
  await waitFor(() => expect(del).toHaveBeenCalledWith("v1"));
});
```

- [ ] **Step 2: Run to verify FAIL** - `npm --prefix web test -- Manage` -> FAIL.

- [ ] **Step 3: Implement `web/src/pages/Manage.tsx`**

```tsx
import { useEffect, useState } from "react";
import { api, type VideoDTO } from "../api";
import { formatBytes } from "../lib/format";

export function Manage() {
  const [videos, setVideos] = useState<VideoDTO[]>([]);
  const [usage, setUsage] = useState<{ total_bytes: number; count: number }>({ total_bytes: 0, count: 0 });
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    try {
      const [list, u] = await Promise.all([api.listVideos(), api.usage()]);
      setVideos(list.videos);
      setUsage(u);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load.");
    }
  }
  useEffect(() => { refresh(); }, []);

  async function onDownload(id: string) {
    const { url } = await api.downloadUrl(id);
    window.location.href = url;
  }
  async function onDelete(id: string) {
    if (!window.confirm("Delete this video permanently?")) return;
    await api.deleteVideo(id);
    await refresh();
  }

  return (
    <main style={{ maxWidth: 900, margin: "5vh auto" }}>
      <h1>Manage videos</h1>
      <p><strong>{formatBytes(usage.total_bytes)}</strong> across {usage.count} video{usage.count === 1 ? "" : "s"}</p>
      {error && <p role="alert" style={{ color: "crimson" }}>{error}</p>}
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr><th>Label</th><th>File</th><th>Size</th><th>Uploaded</th><th></th></tr></thead>
        <tbody>
          {videos.map((v) => (
            <tr key={v.id}>
              <td>{v.label}</td>
              <td>{v.original_filename}</td>
              <td>{formatBytes(v.size_bytes)}</td>
              <td>{new Date(v.uploaded_at).toLocaleString()}</td>
              <td>
                <button onClick={() => onDownload(v.id)}>Download</button>{" "}
                <button onClick={() => onDelete(v.id)}>Delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {videos.length === 0 && <p>No videos yet.</p>}
    </main>
  );
}
```

- [ ] **Step 4: Run to verify PASS** - `npm --prefix web test` -> PASS.

- [ ] **Step 5: Full typecheck + test sweep** - `npm run typecheck && npm test && npm --prefix web run typecheck && npm --prefix web test` all green.

- [ ] **Step 6: Commit** - `git add -A && git commit -m "feat(web): manage page (list, usage meter, download, delete)"`

---

## Task 16: DEPLOY.md, README, local-dev instructions

**Files:**
- Create: `docs/superpowers/DEPLOY.md`, `README.md`
- Copy: the spec `docs/superpowers/specs/2026-07-16-viscometer-web-phase1-video-repo-design.md` and this plan into the new repo's `docs/superpowers/`.

**Interfaces:** none (documentation).

- [ ] **Step 1: Copy the spec and plan into the repo**

```bash
mkdir -p docs/superpowers/specs docs/superpowers/plans
# copy from the video-viscometer repo working copy:
cp "/c/Users/Homework/Documents/video-viscometer/docs/superpowers/specs/2026-07-16-viscometer-web-phase1-video-repo-design.md" docs/superpowers/specs/
cp "/c/Users/Homework/Documents/video-viscometer/docs/superpowers/plans/2026-07-16-viscometer-web-phase1.md" docs/superpowers/plans/
```

- [ ] **Step 2: Write `docs/superpowers/DEPLOY.md`** (owner runbook; modeled on FaceBack)

````markdown
# viscometer-web deploy runbook

Serves `viscometer.acb-apps.com`: a Cloudflare Pages project (static React build + `functions/` Pages Functions) backed by one D1 database, one KV namespace, and one R2 bucket. All bindings are declared in `wrangler.toml`; provisioning means creating the real resources and pasting their ids in.

Before you start: a Cloudflare account with Workers Paid, `wrangler` installed and logged in (`npx wrangler login`), an R2 subscription enabled, and access to the Squarespace DNS panel for `acb-apps.com`.

## 1. Provision resources

```
npx wrangler d1 create viscometer-web
npx wrangler kv namespace create viscometer-web-kv
npx wrangler r2 bucket create viscometer-videos
```

Paste the printed D1 `database_id` and KV `id` into `wrangler.toml`, replacing the two `"local"` placeholders. Commit that change. Then apply migrations to the remote D1:

```
npx wrangler d1 migrations apply viscometer-web --remote
```

## 2. Create R2 S3 API credentials

In the Cloudflare dashboard, R2 > Manage R2 API Tokens > Create API token (Object Read & Write, scoped to `viscometer-videos`). Note the Access Key ID, Secret Access Key, and your R2 Account ID (the `<account>.r2.cloudflarestorage.com` host).

## 3. Create the Pages project and deploy

```
npm --prefix web install && npm --prefix web run build
npx wrangler pages project create viscometer-web --production-branch=main
npx wrangler pages deploy web/dist --project-name=viscometer-web
```

`wrangler.toml` already declares the D1, KV, and R2 bindings, so the deploy picks them up with no dashboard binding step.

## 4. Set secrets and vars

Generate the session secret and API token, and hash the login password (never commit any of these):

```
openssl rand -base64 32                                   # SESSION_SECRET
openssl rand -hex 32                                      # API_TOKEN (give this to the local app in Phase 1.5)
node functions/scripts/hash-password.mjs 'YOUR-PASSWORD'  # APP_PASSWORD_HASH
```

Set them:

```
npx wrangler pages secret put SESSION_SECRET --project-name=viscometer-web
npx wrangler pages secret put API_TOKEN --project-name=viscometer-web
npx wrangler pages secret put APP_PASSWORD_HASH --project-name=viscometer-web
npx wrangler pages secret put R2_ACCESS_KEY_ID --project-name=viscometer-web
npx wrangler pages secret put R2_SECRET_ACCESS_KEY --project-name=viscometer-web
```

Set `R2_ACCOUNT_ID` (not secret) in the Pages project Environment variables, or add it to `[vars]` in `wrangler.toml` and redeploy.

## 5. DNS + custom domain

At Squarespace DNS for `acb-apps.com`, add a CNAME: host `viscometer`, pointing to `<project>.pages.dev`. Then in the Pages project (Settings > Custom domains), add `viscometer.acb-apps.com`; Cloudflare validates and issues TLS automatically.

## 6. Smoke test

Open `https://viscometer.acb-apps.com`, sign in as `SDR`, upload a small video, upload the SAME file again (should say "already uploaded"), confirm it appears in Manage with the right size, download it, delete it, and confirm the usage meter drops.

## 7. Local development

```
npm install && npm --prefix web install
npx wrangler d1 migrations apply viscometer-web --local
cp .dev.vars.example .dev.vars   # fill with dev values; APP_PASSWORD_HASH from the hash script
rm -rf functions/node_modules    # if present; it breaks the Pages dev bundler
npm --prefix web run build
npx wrangler pages dev web/dist
```

Then run the client with the dev proxy in a second terminal: `npm --prefix web run dev` and open the Vite URL.
````

- [ ] **Step 3: Write `README.md`** (short: what it is, structure, local dev, link to DEPLOY.md and the spec).

- [ ] **Step 4: Commit** - `git add -A && git commit -m "docs: DEPLOY runbook, README, in-repo spec + plan"`

---

## Self-Review

**Spec coverage:**
- Auth (shared account, hashed secret, session, middleware gate, login rate-limit): Tasks 3-5. ✓
- Bearer API-token path: Task 5 (`apiToken.ts`, `authenticate`). ✓
- `/upload` one-way, optional label, per-device `viscosity_{n}` default: Tasks 7, 9, 14. ✓
- Browser-direct R2 multipart + streaming SHA-256 dedup: Tasks 6, 7, 8, 14. ✓
- `/manage` list + usage meter + download + delete: Tasks 10, 11, 12, 15. ✓
- Integration API `GET /api/videos` + `GET /api/videos/:id/download`: Tasks 10, 11. ✓
- D1 schema (`videos`, `devices`), R2 content-addressed keys: Tasks 1, 2, 8. ✓
- DEPLOY.md runbook + secrets list: Task 16. ✓
- Testing against Workers runtime + local D1/R2/KV: every backend task; client via jsdom. ✓

**Placeholder scan:** `vitest.config.ts` intentionally carries `APP_PASSWORD_HASH: "REPLACE_IN_TASK_4"`, resolved in Task 4 Step 6 (an explicit, sequenced action, not a dangling TODO). No other placeholders.

**Type consistency:** `VideoRow` (data layer) vs `VideoDTO` (client, omits `r2_key`) are deliberately distinct and named so. `Presigner` interface is defined in Task 6 and consumed by Tasks 7, 8, 11 with matching signatures. `authenticate` returns `"SDR" | null` consistently. Handler `nowMs` parameter threading is uniform.

**Deferred (correctly out of scope):** the local-app "pick from server" changes (Phase 1.5), any Python, hosting the measurement UI (Phase 2).
