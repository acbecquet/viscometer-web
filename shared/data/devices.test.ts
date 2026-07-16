import { env } from "cloudflare:test";
import { nextDeviceSeq, bumpDeviceSeq } from "./devices";

test("unknown device seq is 0; bump creates then increments", async () => {
  expect(await nextDeviceSeq(env.DB, "phoneA")).toBe(0);
  expect(await bumpDeviceSeq(env.DB, "phoneA", "2026-07-16T00:00:00.000Z")).toBe(1);
  expect(await bumpDeviceSeq(env.DB, "phoneA", "2026-07-16T00:01:00.000Z")).toBe(2);
  expect(await nextDeviceSeq(env.DB, "phoneA")).toBe(2);
  // isolation between devices
  expect(await bumpDeviceSeq(env.DB, "phoneB", "2026-07-16T00:00:00.000Z")).toBe(1);
});
