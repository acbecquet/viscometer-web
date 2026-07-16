/// <reference types="@cloudflare/vitest-pool-workers/types" />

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

// `@cloudflare/workers-types` declares `Cloudflare.Env` as an empty interface
// meant to be augmented per-project (see its index.d.ts). `test/apply-migrations.ts`
// imports `env` from "cloudflare:workers", which is typed against this ambient
// interface, so it needs the same bindings as `shared/env.ts` plus the
// miniflare-only `TEST_MIGRATIONS` synthetic binding declared in vitest.config.ts.
declare namespace Cloudflare {
  interface Env {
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
