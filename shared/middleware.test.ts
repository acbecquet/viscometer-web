import { env } from "cloudflare:test";
import { onRequest } from "../functions/_middleware";

function okNext() {
  return vi.fn(async () => new Response("OK"));
}

function throwingNext() {
  return vi.fn(async () => {
    throw new Error("boom");
  });
}

test("unauthenticated request to a gated path is rejected with 401 and next is not called", async () => {
  const next = okNext();
  const res = await onRequest({ request: new Request("http://x/api/videos"), env: env as any, next });
  expect(res.status).toBe(401);
  expect(await res.json()).toEqual({ error: { code: "unauthorized", message: "Authentication required." } });
  expect(next).not.toHaveBeenCalled();
});

test("public path /api/auth/login bypasses the gate with no auth", async () => {
  const next = okNext();
  const res = await onRequest({ request: new Request("http://x/api/auth/login"), env: env as any, next });
  expect(next).toHaveBeenCalledTimes(1);
  expect(await res.text()).toBe("OK");
});

test("public path /api/health bypasses the gate with no auth", async () => {
  const next = okNext();
  const res = await onRequest({ request: new Request("http://x/api/health"), env: env as any, next });
  expect(next).toHaveBeenCalledTimes(1);
  expect(await res.text()).toBe("OK");
});

test("valid bearer token allows access to a gated path", async () => {
  const next = okNext();
  const req = new Request("http://x/api/videos", { headers: { Authorization: "Bearer test-api-token" } });
  const res = await onRequest({ request: req, env: env as any, next });
  expect(next).toHaveBeenCalledTimes(1);
  expect(await res.text()).toBe("OK");
});

test("a non-/api/ path is not gated", async () => {
  const next = okNext();
  const res = await onRequest({ request: new Request("http://x/upload"), env: env as any, next });
  expect(next).toHaveBeenCalledTimes(1);
  expect(await res.text()).toBe("OK");
});

test("next throwing is caught by the error boundary and returns a 500 envelope", async () => {
  const next = throwingNext();
  const res = await onRequest({ request: new Request("http://x/api/health"), env: env as any, next });
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ error: { code: "internal_error", message: "Error: boom" } });
});
