import type { Env } from "../../env";
import { errorResponse, json } from "../../http";
import { getVideo } from "../../data/videos";
import type { Presigner } from "../../storage/presigner";

const EXPIRES = 3600;

export async function handleDownload(env: Env, id: string, nowMs: number, presigner: Presigner): Promise<Response> {
  const video = await getVideo(env.DB, id);
  if (!video) return errorResponse("not_found", "No such video.", 404);
  const url = await presigner.presignGet(video.r2_key, EXPIRES, video.original_filename);
  return json({ url, expires_at: new Date(nowMs + EXPIRES * 1000).toISOString() });
}
