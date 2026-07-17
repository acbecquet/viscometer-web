import type { Env } from "../../env";
import { json } from "../../http";
import { listVideos } from "../../data/videos";

export async function handleList(_req: Request, env: Env): Promise<Response> {
  const rows = await listVideos(env.DB);
  const videos = rows.map((v) => ({
    id: v.id,
    label: v.label,
    original_filename: v.original_filename,
    size_bytes: v.size_bytes,
    content_type: v.content_type,
    uploaded_at: v.uploaded_at,
    sha256: v.sha256,
  }));
  return json({ videos });
}
