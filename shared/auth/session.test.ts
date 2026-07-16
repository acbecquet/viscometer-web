import { signSession, verifySession, sessionCookie, clearSessionCookie } from "./session";

test("session sign/verify and cookie format", async () => {
  const now = 5_000_000;
  const t = await signSession("SDR", "sec", now);
  expect(await verifySession(t, "sec", now)).toBe("SDR");
  expect(await verifySession(t, "sec", now + 400 * 24 * 3600 * 1000)).toBeNull();
  expect(sessionCookie(t)).toContain("vw_session=");
  expect(sessionCookie(t)).toContain("HttpOnly");
  expect(clearSessionCookie()).toContain("Max-Age=0");
});
