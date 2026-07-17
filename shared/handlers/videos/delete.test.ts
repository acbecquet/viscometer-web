import { env } from "cloudflare:test";
import { handleDelete } from "./delete";
import { insertVideo, getVideo } from "../../data/videos";

test("delete removes the R2 object and the D1 row", async () => {
  await env.BUCKET.put("shaDEL", new Uint8Array([1, 2, 3]));
  await insertVideo(env.DB, { id: "DEL1", sha256: "shaDEL", r2_key: "shaDEL", original_filename: "a.mov", label: "viscosity_1", size_bytes: 3, content_type: "video/quicktime", device_id: "d", uploaded_at: "2026-07-16T00:00:00.000Z" });
  const res = await handleDelete(env as any, "DEL1");
  expect(res.status).toBe(200);
  expect(await getVideo(env.DB, "DEL1")).toBeNull();
  expect(await env.BUCKET.get("shaDEL")).toBeNull();
});

test("404 for unknown id", async () => {
  expect((await handleDelete(env as any, "nope")).status).toBe(404);
});
