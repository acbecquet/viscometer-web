import { api } from "../api";
import { hashFile } from "./hashFile";

export async function uploadFile(
  file: File,
  label: string,
  deviceTag: string,
  onProgress: (fraction: number) => void,
): Promise<{ duplicate: boolean; label: string }> {
  onProgress(0);
  const sha256 = await hashFile(file);
  const presign = await api.presign({ sha256, filename: file.name, size: file.size, contentType: file.type || "video/mp4", label, deviceTag });
  if (presign.duplicate) {
    onProgress(1);
    return { duplicate: true, label: presign.label };
  }
  if (!presign.uploadId || !presign.parts || presign.partSize === undefined) {
    throw new Error("Presign response is missing multipart upload details.");
  }
  const { uploadId, partSize, parts } = presign;

  const etags: { partNumber: number; etag: string }[] = [];
  for (let i = 0; i < parts.length; i++) {
    const start = i * partSize;
    const blob = file.slice(start, Math.min(start + partSize, file.size));
    const res = await fetch(parts[i].url, { method: "PUT", body: blob });
    if (!res.ok) throw new Error(`Upload failed on part ${parts[i].partNumber} (${res.status})`);
    const etag = res.headers.get("ETag") ?? res.headers.get("etag");
    if (!etag) {
      throw new Error(`Upload part ${parts[i].partNumber}: no ETag in the response. The R2 bucket's CORS policy must expose the ETag header (Access-Control-Expose-Headers: ETag).`);
    }
    etags.push({ partNumber: parts[i].partNumber, etag });
    onProgress((i + 1) / parts.length);
  }

  const done = await api.complete({ uploadId, sha256, filename: file.name, size: file.size, contentType: file.type || "video/mp4", label: presign.label, deviceTag, parts: etags });
  onProgress(1);
  return { duplicate: false, label: done.label };
}
