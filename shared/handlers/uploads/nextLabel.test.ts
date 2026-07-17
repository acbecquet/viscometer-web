import { env } from "cloudflare:test";
import { handleNextLabel } from "./nextLabel";
import { bumpDeviceSeq } from "../../data/devices";

test("returns viscosity_1 for a new device, seq+1 otherwise", async () => {
  const r1 = await handleNextLabel(new Request("http://x/api/uploads/next-label?deviceTag=fresh", { headers: { Authorization: "Bearer test-api-token" } }), env as any);
  expect((await r1.json<{ label: string }>()).label).toBe("viscosity_1");
  await bumpDeviceSeq(env.DB, "used", "2026-07-16T00:00:00.000Z");
  await bumpDeviceSeq(env.DB, "used", "2026-07-16T00:01:00.000Z");
  const r2 = await handleNextLabel(new Request("http://x/api/uploads/next-label?deviceTag=used", { headers: { Authorization: "Bearer test-api-token" } }), env as any);
  expect((await r2.json<{ label: string }>()).label).toBe("viscosity_3");
});

test("400 without deviceTag", async () => {
  const res = await handleNextLabel(new Request("http://x/api/uploads/next-label", { headers: { Authorization: "Bearer test-api-token" } }), env as any);
  expect(res.status).toBe(400);
});
