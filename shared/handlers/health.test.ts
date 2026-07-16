import { env } from "cloudflare:test";
import { handleHealth } from "./health";

test("health reports the migrated tables", async () => {
  const res = await handleHealth(new Request("http://x/api/health"), env as any);
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body).toEqual({ ok: true, tables: ["devices", "videos"] });
});
