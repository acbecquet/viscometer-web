import type { Env } from "../../env";
import { errorResponse, json } from "../../http";
import { getVideo, deleteVideo } from "../../data/videos";

export async function handleDelete(env: Env, id: string): Promise<Response> {
  const video = await getVideo(env.DB, id);
  if (!video) return errorResponse("not_found", "No such video.", 404);
  await env.BUCKET.delete(video.r2_key);
  await deleteVideo(env.DB, id);
  return json({ ok: true });
}
