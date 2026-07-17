import { env } from "cloudflare:test";
import { handlePresign } from "./presign";
import { insertVideo } from "../../data/videos";
import type { Presigner, PresignedPart } from "../../storage/presigner";

const fakePresigner: Presigner = {
  async createMultipart(key, _ct, partCount) {
    return { uploadId: "u1", key, parts: Array.from({ length: partCount }, (_, i) => ({ partNumber: i + 1, url: `https://r2/${key}?part=${i + 1}` })) };
  },
  async completeMultipart() {},
  async presignGet(key) { return `https://r2/${key}`; },
};

function req(body: unknown) {
  return new Request("http://x/api/uploads/presign", { method: "POST", headers: { "content-type": "application/json", Authorization: "Bearer test-api-token" }, body: JSON.stringify(body) });
}

test("miss returns presigned parts and the per-device default label", async () => {
  const res = await handlePresign(req({ sha256: "1".repeat(64), filename: "IMG.mov", size: 20 * 1024 * 1024, contentType: "video/quicktime", deviceTag: "phoneZ" }), env as any, 1000, fakePresigner);
  const body = await res.json<{ duplicate: boolean; uploadId: string; key: string; parts: PresignedPart[]; label: string; partSize: number }>();
  expect(body.duplicate).toBe(false);
  expect(body.label).toBe("viscosity_1"); // new device -> seq 0 -> default 1
  expect(body.parts.length).toBe(3); // ceil(20MiB / 8MiB) = 3
  expect(body.uploadId).toBe("u1");
});

test("dedup hit returns the existing label and no parts", async () => {
  await insertVideo(env.DB, { id: "vX", sha256: "2".repeat(64), r2_key: "2".repeat(64), original_filename: "a.mov", label: "viscosity_9", size_bytes: 1, content_type: "video/quicktime", device_id: "d", uploaded_at: "2026-07-16T00:00:00.000Z" });
  const res = await handlePresign(req({ sha256: "2".repeat(64), filename: "b.mov", size: 10, contentType: "video/quicktime", deviceTag: "phoneZ" }), env as any, 2000, fakePresigner);
  const body = await res.json();
  expect(body).toEqual({ duplicate: true, label: "viscosity_9" });
});

test("rejects non-video content type", async () => {
  const res = await handlePresign(req({ sha256: "3".repeat(64), filename: "x.txt", size: 10, contentType: "text/plain", deviceTag: "d" }), env as any, 3000, fakePresigner);
  expect(res.status).toBe(400);
});
