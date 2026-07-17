import { env } from "cloudflare:test";
import { handleDownload } from "./download";
import { insertVideo } from "../../data/videos";
import type { Presigner } from "../../storage/presigner";

let presignedFilename: string | undefined;
const fake: Presigner = { async createMultipart(k){return {uploadId:"u",key:k,parts:[]};}, async completeMultipart(){}, async presignGet(key, _expiresSeconds, filename){ presignedFilename = filename; return `https://r2/${key}?sig=x`; } };

test("presigns a GET for an existing id; 404 otherwise", async () => {
  await insertVideo(env.DB, { id: "D1", sha256: "shaD", r2_key: "shaD", original_filename: "a.mov", label: "viscosity_1", size_bytes: 1, content_type: "video/quicktime", device_id: "d", uploaded_at: "2026-07-16T00:00:00.000Z" });
  const ok = await handleDownload(env as any, "D1", 1_000_000, fake);
  const body = await ok.json<{ url: string; expires_at: string }>();
  expect(body.url).toBe("https://r2/shaD?sig=x");
  expect(body.expires_at).toBe(new Date(1_000_000 + 3600_000).toISOString());
  expect(presignedFilename).toBe("a.mov");
  expect((await handleDownload(env as any, "missing", 1_000_000, fake)).status).toBe(404);
});
