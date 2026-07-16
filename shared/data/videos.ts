export interface VideoRow {
  id: string;
  sha256: string;
  r2_key: string;
  original_filename: string;
  label: string;
  size_bytes: number;
  content_type: string;
  device_id: string | null;
  uploaded_at: string;
}

const COLS = "id, sha256, r2_key, original_filename, label, size_bytes, content_type, device_id, uploaded_at";

export async function findVideoBySha(db: D1Database, sha256: string): Promise<VideoRow | null> {
  return db.prepare(`SELECT ${COLS} FROM videos WHERE sha256 = ?`).bind(sha256).first<VideoRow>();
}

export async function getVideo(db: D1Database, id: string): Promise<VideoRow | null> {
  return db.prepare(`SELECT ${COLS} FROM videos WHERE id = ?`).bind(id).first<VideoRow>();
}

export async function insertVideo(db: D1Database, v: VideoRow): Promise<void> {
  await db
    .prepare(
      `INSERT INTO videos (${COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(v.id, v.sha256, v.r2_key, v.original_filename, v.label, v.size_bytes, v.content_type, v.device_id, v.uploaded_at)
    .run();
}

export async function listVideos(db: D1Database): Promise<VideoRow[]> {
  const rows = await db.prepare(`SELECT ${COLS} FROM videos ORDER BY uploaded_at DESC, id DESC`).all<VideoRow>();
  return rows.results;
}

export async function deleteVideo(db: D1Database, id: string): Promise<VideoRow | null> {
  const existing = await getVideo(db, id);
  if (!existing) return null;
  await db.prepare("DELETE FROM videos WHERE id = ?").bind(id).run();
  return existing;
}

export async function usage(db: D1Database): Promise<{ total_bytes: number; count: number }> {
  const row = await db
    .prepare("SELECT COALESCE(SUM(size_bytes),0) AS total_bytes, COUNT(*) AS count FROM videos")
    .first<{ total_bytes: number; count: number }>();
  return { total_bytes: row?.total_bytes ?? 0, count: row?.count ?? 0 };
}
