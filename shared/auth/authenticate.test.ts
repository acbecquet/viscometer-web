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
