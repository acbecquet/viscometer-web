import { env } from "cloudflare:test";
import { handleList } from "./list";
import { handleUsage } from "./usage";
import { insertVideo } from "../../data/videos";

const auth = { headers: { Authorization: "Bearer test-api-token" } };

test("list returns public fields (no r2_key) and usage sums", async () => {
  await insertVideo(env.DB, { id: "L1", sha256: "s1", r2_key: "should-not-leak", original_filename: "a.mov", label: "viscosity_1", size_bytes: 100, content_type: "video/quicktime", device_id: "d", uploaded_at: "2026-07-16T00:00:00.000Z" });
  const listRes = await handleList(new Request("http://x/api/videos", auth), env as any);
  const body = await listRes.json<{
    videos: Array<{ id: string; label: string; original_filename: string; size_bytes: number; content_type: string; uploaded_at: string; sha256: string; r2_key?: string }>;
  }>();
  expect(body.videos[0]).toEqual({ id: "L1", label: "viscosity_1", original_filename: "a.mov", size_bytes: 100, content_type: "video/quicktime", uploaded_at: "2026-07-16T00:00:00.000Z", sha256: "s1" });
  expect(body.videos[0].r2_key).toBeUndefined();
  const usageRes = await handleUsage(new Request("http://x/api/videos/usage", auth), env as any);
  expect(await usageRes.json()).toEqual({ total_bytes: 100, count: 1 });
});
