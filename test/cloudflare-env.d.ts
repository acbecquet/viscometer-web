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
