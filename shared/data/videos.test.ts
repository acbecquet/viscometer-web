import { env } from "cloudflare:test";
import { findVideoBySha, insertVideo, listVideos, getVideo, deleteVideo, usage } from "./videos";

const base = {
  id: "v1", sha256: "abc", r2_key: "abc", original_filename: "IMG_1.mov",
  label: "viscosity_1", size_bytes: 100, content_type: "video/quicktime",
  device_id: "d1", uploaded_at: "2026-07-16T00:00:00.000Z",
};

test("insert then find by sha and id", async () => {
  await insertVideo(env.DB, base);
  expect((await findVideoBySha(env.DB, "abc"))?.id).toBe("v1");
  expect((await getVideo(env.DB, "v1"))?.sha256).toBe("abc");
  expect(await findVideoBySha(env.DB, "missing")).toBeNull();
});

test("list newest first, usage sums, delete removes", async () => {
  await insertVideo(env.DB, { ...base, id: "v2", sha256: "def", r2_key: "def", size_bytes: 50, uploaded_at: "2026-07-16T01:00:00.000Z" });
  const list = await listVideos(env.DB);
  expect(list.map((v) => v.id)).toEqual(["v2", "v1"]);
  expect(await usage(env.DB)).toEqual({ total_bytes: 150, count: 2 });
  const del = await deleteVideo(env.DB, "v2");
  expect(del?.r2_key).toBe("def");
  expect(await getVideo(env.DB, "v2")).toBeNull();
});
