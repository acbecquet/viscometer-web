# viscometer-web

A hosted, access-controlled video repository for the falling-ball viscometer project, serving `viscometer.acb-apps.com`.
It is Phase 1 of the cloud deployment: a one-way `/upload` page, a `/manage` page (list, usage meter, download, delete), and a small integration API, with no Python and no measurement processing.
Phase 2 hosts the measurement UI and compute; this repo only stores and serves video files.

See the design spec for the full rationale: [`docs/superpowers/specs/2026-07-16-viscometer-web-phase1-video-repo-design.md`](docs/superpowers/specs/2026-07-16-viscometer-web-phase1-video-repo-design.md).

## Stack

Cloudflare Pages (static React build) + Pages Functions (`functions/`, the API), backed by:

- **D1** (`viscometer-web`) - video and device metadata.
- **R2** (`viscometer-videos`) - the video files themselves, uploaded directly from the browser via presigned multipart PUTs.
- **KV** (`viscometer-web-kv`) - login rate-limiting and session lookups.

Access is a single shared account (username `SDR`, hashed password) behind a session-cookie gate, plus a bearer `API_TOKEN` path for headless clients such as the local measurement app.
All resource names and bindings are declared in `wrangler.toml`.

## Project structure

```
functions/           Pages Functions: routes under functions/api/**, plus the auth middleware
shared/              Framework-free handlers, data access, auth, and storage logic (unit tested directly)
web/                 React + TypeScript client (Vite), served as the Pages static build
migrations/          D1 schema migrations
r2-cors.json         CORS policy for the R2 bucket (browser-direct uploads need this; see DEPLOY.md)
docs/superpowers/    Design spec, implementation plan, and this repo's deploy runbook
```

`shared/` is the core: handlers take `(request, env, now, ...)` and are exercised against the real Workers runtime in tests (`@cloudflare/vitest-pool-workers`), not mocks.
`functions/` is a thin adapter that wires Pages' routing conventions to those handlers.

## Local development

```
npm install && npm --prefix web install
npx wrangler d1 migrations apply viscometer-web --local
cp .dev.vars.example .dev.vars   # fill with dev values; APP_PASSWORD_HASH from the hash script
rm -rf functions/node_modules    # if present; it breaks the Pages dev bundler
npm --prefix web run build
npx wrangler pages dev web/dist
```

Then in a second terminal, run the client dev server and open the printed Vite URL: `npm --prefix web run dev`.
Vite proxies `/api` to the wrangler dev server; the actual video bytes still go straight to the real R2 bucket over presigned URLs, so the R2 CORS policy must already be configured (see DEPLOY.md).

## Tests

```
npm test              # backend: shared/ handlers against the Workers runtime
npm --prefix web test # client: React components (jsdom)
```

## Deploying

Full step-by-step provisioning, secrets, DNS, R2 CORS, and smoke-test instructions live in [`docs/superpowers/DEPLOY.md`](docs/superpowers/DEPLOY.md).
