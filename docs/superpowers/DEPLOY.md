# viscometer-web deploy runbook

Serves `viscometer.acb-apps.com`: a Cloudflare Pages project (static React build + `functions/` Pages Functions) backed by one D1 database, one KV namespace, and one R2 bucket.
All bindings are declared in `wrangler.toml`; provisioning means creating the real resources and pasting their ids in.

Before you start: a Cloudflare account with Workers Paid, `wrangler` installed and logged in (`npx wrangler login`), an R2 subscription enabled, and access to the Squarespace DNS panel for `acb-apps.com`.

## 1. Provision resources

```
npx wrangler d1 create viscometer-web
npx wrangler kv namespace create viscometer-web-kv
npx wrangler r2 bucket create viscometer-videos
```

Paste the printed D1 `database_id` and KV `id` into `wrangler.toml`, replacing the two `"local"` placeholders.
Commit that change.
Then apply migrations to the remote D1:

```
npx wrangler d1 migrations apply viscometer-web --remote
```

## 2. Create R2 S3 API credentials

In the Cloudflare dashboard, R2 > Manage R2 API Tokens > Create API token (Object Read & Write, scoped to `viscometer-videos`).
Note the Access Key ID, Secret Access Key, and your R2 Account ID (the `<account>.r2.cloudflarestorage.com` host).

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

That is 5 secrets total.
Set `R2_ACCOUNT_ID` (not secret) in the Pages project Environment variables, or add it to `[vars]` in `wrangler.toml` and redeploy.

## 5. DNS + custom domain

At Squarespace DNS for `acb-apps.com`, add a CNAME: host `viscometer`, pointing to `<project>.pages.dev`.
Then in the Pages project (Settings > Custom domains), add `viscometer.acb-apps.com`; Cloudflare validates and issues TLS automatically.

## 6. Configure R2 CORS

Video parts upload directly from the browser to R2 via presigned PUT URLs (`shared/storage/r2Presigner.ts`), and the browser must read each part's `ETag` response header to complete the multipart upload (`web/src/lib/upload.ts`).
Cross-origin JavaScript can only read a response header if the server's CORS policy explicitly exposes it, and `ETag` is not one of the handful of headers exposed by default.
Skip this step and every upload past the first part fails with "no ETag in the response" even though the PUT to R2 itself succeeded, because the browser silently hid the header from the client script.

The bucket needs a CORS policy that allows the site origin, plus both local-dev origins, to `PUT`/`GET`/`HEAD` objects, allows the `content-type` request header, and exposes `ETag` on the response.
`GET` and `HEAD` are included for future direct-to-R2 reads (a preview, a resumable-upload existence check); today's download flow opens the presigned URL as a top-level browser navigation, which is not subject to CORS, so only `PUT` is exercised by the current code path.
The local-dev origins are required, not optional: the presigner always targets the real `viscometer-videos` bucket over the S3 API, even when running `wrangler pages dev` locally, since there is no local emulation of R2's S3-compatible API.

This policy is checked into the repo as `r2-cors.json`:

```json
{
  "rules": [
    {
      "allowed": {
        "origins": [
          "https://viscometer.acb-apps.com",
          "http://localhost:5173",
          "http://localhost:8788"
        ],
        "methods": ["PUT", "GET", "HEAD"],
        "headers": ["content-type"]
      },
      "exposeHeaders": ["ETag"],
      "maxAgeSeconds": 3600
    }
  ]
}
```

Apply it:

```
npx wrangler r2 bucket cors set viscometer-videos --file r2-cors.json
```

Verify it stuck:

```
npx wrangler r2 bucket cors list viscometer-videos
```

Alternative: the R2 dashboard's CORS Policy editor (bucket > Settings > CORS Policy) takes the same rule set in the S3-style JSON shape instead, which uses different (capitalized) field names.
Do not paste one form into the other; they are not interchangeable.

```json
[
  {
    "AllowedOrigins": [
      "https://viscometer.acb-apps.com",
      "http://localhost:5173",
      "http://localhost:8788"
    ],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["content-type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

## 7. Smoke test

This exercises the R2 CORS policy from step 6; if the upload hangs or errors partway through, that step was skipped or misapplied.

- Open `https://viscometer.acb-apps.com` and sign in as `SDR`.
- Upload a small video.
- Upload the SAME file again; it should say "already uploaded."
- Confirm it appears in Manage with the right size.
- Download it.
- Delete it.
- Confirm the usage meter drops.

## 8. Local development

```
npm install && npm --prefix web install
npx wrangler d1 migrations apply viscometer-web --local
cp .dev.vars.example .dev.vars   # fill with dev values; APP_PASSWORD_HASH from the hash script
rm -rf functions/node_modules    # if present; it breaks the Pages dev bundler
npm --prefix web run build
npx wrangler pages dev web/dist
```

Then run the client with the dev proxy in a second terminal: `npm --prefix web run dev` and open the Vite URL.
Uploads from either dev server hit the real R2 bucket over presigned URLs, so step 6 must already be done, including the `http://localhost:5173` and `http://localhost:8788` origins.
