import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

// Applies migrations/*.sql to the local D1 before the suite runs.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
