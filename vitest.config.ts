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
            APP_PASSWORD_HASH: "pbkdf2$210000$a5PyTAzDzJEIrFogDh6F5Q==$JZ87YpM+nuMBzy1KQb5Yhmnxdq/dRI9rn4PKOWT3rPM=",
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
