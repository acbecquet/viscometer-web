import type { Env } from "../../env";
import { errorResponse, json } from "../../http";
import { findVideoBySha } from "../../data/videos";
import { nextDeviceSeq } from "../../data/devices";
import type { Presigner } from "../../storage/presigner";

const PART_SIZE = 8 * 1024 * 1024;
const MAX_SIZE = 20 * 1024 * 1024 * 1024; // 20 GB hard ceiling
const SHA_RE = /^[0-9a-f]{64}$/;

export async function handlePresign(req: Request, env: Env, nowMs: number, presigner: Presigner): Promise<Response> {
  let b: { sha256?: string; filename?: string; size?: number; contentType?: string; label?: string; deviceTag?: string };
  try {
    b = await req.json();
  } catch {
    return errorResponse("bad_input", "Invalid JSON body.", 400);
  }
  if (!b.sha256 || !SHA_RE.test(b.sha256)) return errorResponse("bad_input", "sha256 must be 64 lowercase hex chars.", 400);
  if (!b.filename) return errorResponse("bad_input", "filename is required.", 400);
  if (typeof b.size !== "number" || b.size <= 0 || b.size > MAX_SIZE) return errorResponse("bad_input", "size is out of range.", 400);
  if (!b.contentType || !b.contentType.startsWith("video/")) return errorResponse("bad_input", "Only video/* uploads are allowed.", 400);
  if (!b.deviceTag) return errorResponse("bad_input", "deviceTag is required.", 400);

  const existing = await findVideoBySha(env.DB, b.sha256);
  if (existing) return json({ duplicate: true, label: existing.label });

  const seq = await nextDeviceSeq(env.DB, b.deviceTag);
  const label = (b.label && b.label.trim()) || `viscosity_${seq + 1}`;
  const partCount = Math.max(1, Math.ceil(b.size / PART_SIZE));
  const created = await presigner.createMultipart(b.sha256, b.contentType, partCount);
  return json({ duplicate: false, uploadId: created.uploadId, key: created.key, parts: created.parts, label, partSize: PART_SIZE });
}
