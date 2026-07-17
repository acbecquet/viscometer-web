import { env } from "cloudflare:test";
import { handleComplete } from "./complete";
import { findVideoBySha } from "../../data/videos";
import { nextDeviceSeq } from "../../data/devices";
import type { Presigner } from "../../storage/presigner";

const fake: Presigner = { async createMultipart(k){return {uploadId:"u",key:k,parts:[]};}, async completeMultipart(){}, async presignGet(k){return k;} };

function req(body: unknown) {
  return new Request("http://x/api/uploads/complete", { method: "POST", headers: { "content-type": "application/json", Authorization: "Bearer test-api-token" }, body: JSON.stringify(body) });
}

const good = { uploadId: "u1", sha256: "a".repeat(64), filename: "IMG.mov", size: 123, contentType: "video/quicktime", label: "viscosity_1", deviceTag: "phoneC", parts: [{ partNumber: 1, etag: "e1" }] };

test("complete writes the row and bumps the device counter", async () => {
  const res = await handleComplete(req(good), env as any, 1000, fake);
  const body = await res.json<{ id: string; label: string }>();
  expect(body.label).toBe("viscosity_1");
  const row = await findVideoBySha(env.DB, good.sha256);
  expect(row?.original_filename).toBe("IMG.mov");
  expect(await nextDeviceSeq(env.DB, "phoneC")).toBe(1);
});

test("completing an already-stored sha is idempotent (no double insert or double bump)", async () => {
  const res = await handleComplete(req(good), env as any, 2000, fake);
  const body = await res.json<{ id: string; label: string }>();
  expect(body.label).toBe("viscosity_1"); // existing label
  expect(await nextDeviceSeq(env.DB, "phoneC")).toBe(1); // unchanged
});

test("rejects a malformed parts element (non-numeric partNumber, missing etag)", async () => {
  const res = await handleComplete(req({ ...good, sha256: "b".repeat(64), parts: [{ partNumber: "x" }] }), env as any, 3000, fake);
  expect(res.status).toBe(400);
});
