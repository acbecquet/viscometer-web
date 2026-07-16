import { signToken, verifyToken, timingSafeEqual } from "./tokens";

test("sign/verify roundtrip, expiry, and tamper", async () => {
  const now = 1_000_000;
  const t = await signToken("s3cret", { sub: "SDR", typ: "session" }, 60, now);
  expect((await verifyToken("s3cret", t, now))?.sub).toBe("SDR");
  expect(await verifyToken("s3cret", t, now + 61_000)).toBeNull(); // expired
  expect(await verifyToken("wrong", t, now)).toBeNull();           // bad secret
  expect(await verifyToken("s3cret", t + "x", now)).toBeNull();    // tampered
});

test("timingSafeEqual", () => {
  expect(timingSafeEqual("abc", "abc")).toBe(true);
  expect(timingSafeEqual("abc", "abd")).toBe(false);
  expect(timingSafeEqual("abc", "ab")).toBe(false);
});
