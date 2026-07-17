import type { Env } from "../../env";
import { errorResponse, json } from "../../http";
import { findVideoBySha, insertVideo } from "../../data/videos";
import { bumpDeviceSeq } from "../../data/devices";
import type { Presigner } from "../../storage/presigner";

const SHA_RE = /^[0-9a-f]{64}$/;

export async function handleComplete(req: Request, env: Env, nowMs: number, presigner: Presigner): Promise<Response> {
  let b: any;
  try {
    b = await req.json();
  } catch {
    return errorResponse("bad_input", "Invalid JSON body.", 400);
  }
  if (!b.sha256 || !SHA_RE.test(b.sha256)) return errorResponse("bad_input", "sha256 must be 64 lowercase hex chars.", 400);
  if (!b.uploadId || !Array.isArray(b.parts) || b.parts.length === 0) return errorResponse("bad_input", "uploadId and parts are required.", 400);
  const partsValid = b.parts.every(
    (p: any) => p && typeof p.partNumber === "number" && typeof p.etag === "string" && p.etag.length > 0,
  );
  if (!partsValid) return errorResponse("bad_input", "Each part must have a numeric partNumber and a non-empty etag.", 400);
  if (!b.filename || typeof b.size !== "number" || !b.contentType || !b.label || !b.deviceTag) {
    return errorResponse("bad_input", "Missing required fields.", 400);
  }

  // Idempotency: if the content is already stored, do not complete again.
  const existing = await findVideoBySha(env.DB, b.sha256);
  if (existing) return json({ id: existing.id, label: existing.label });

  await presigner.completeMultipart(b.sha256, b.uploadId, b.parts);

  const id = crypto.randomUUID();
  const nowIso = new Date(nowMs).toISOString();
  await insertVideo(env.DB, {
    id,
    sha256: b.sha256,
    r2_key: b.sha256,
    original_filename: b.filename,
    label: b.label,
    size_bytes: b.size,
    content_type: b.contentType,
    device_id: b.deviceTag,
    uploaded_at: nowIso,
  });
  await bumpDeviceSeq(env.DB, b.deviceTag, nowIso);
  return json({ id, label: b.label });
}
