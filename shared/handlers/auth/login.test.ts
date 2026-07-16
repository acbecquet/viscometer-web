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
