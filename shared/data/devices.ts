export async function nextDeviceSeq(db: D1Database, deviceId: string): Promise<number> {
  const row = await db.prepare("SELECT upload_seq FROM devices WHERE device_id = ?").bind(deviceId).first<{ upload_seq: number }>();
  return row?.upload_seq ?? 0;
}

export async function bumpDeviceSeq(db: D1Database, deviceId: string, nowIso: string): Promise<number> {
  await db
    .prepare(
      `INSERT INTO devices (device_id, upload_seq, first_seen, last_seen)
       VALUES (?, 1, ?, ?)
       ON CONFLICT(device_id) DO UPDATE SET upload_seq = upload_seq + 1, last_seen = excluded.last_seen`,
    )
    .bind(deviceId, nowIso, nowIso)
    .run();
  const row = await db.prepare("SELECT upload_seq FROM devices WHERE device_id = ?").bind(deviceId).first<{ upload_seq: number }>();
  return row!.upload_seq;
}
