async function jsonOrThrow(res: Response) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error?.message ?? `Request failed (${res.status})`);
  return body;
}

export interface VideoDTO {
  id: string; label: string; original_filename: string; size_bytes: number; content_type: string; uploaded_at: string; sha256: string;
}

export interface PresignResult {
  duplicate: boolean;
  uploadId?: string;
  key?: string;
  parts?: { partNumber: number; url: string }[];
  label: string;
  partSize?: number;
}

export interface CompleteResult {
  id: string;
  label: string;
}

export const api = {
  async me(): Promise<boolean> {
    const res = await fetch("/api/me");
    return res.ok;
  },
  async login(username: string, password: string) {
    return jsonOrThrow(await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password }) }));
  },
  async logout() {
    return jsonOrThrow(await fetch("/api/auth/logout", { method: "POST" }));
  },
  async listVideos(): Promise<{ videos: VideoDTO[] }> {
    return jsonOrThrow(await fetch("/api/videos"));
  },
  async usage(): Promise<{ total_bytes: number; count: number }> {
    return jsonOrThrow(await fetch("/api/videos/usage"));
  },
  async nextLabel(deviceTag: string): Promise<{ label: string }> {
    return jsonOrThrow(await fetch(`/api/uploads/next-label?deviceTag=${encodeURIComponent(deviceTag)}`));
  },
  async presign(body: unknown): Promise<PresignResult> {
    return jsonOrThrow(await fetch("/api/uploads/presign", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  },
  async complete(body: unknown): Promise<CompleteResult> {
    return jsonOrThrow(await fetch("/api/uploads/complete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  },
  async deleteVideo(id: string) {
    return jsonOrThrow(await fetch(`/api/videos/${id}`, { method: "DELETE" }));
  },
  async downloadUrl(id: string): Promise<{ url: string }> {
    return jsonOrThrow(await fetch(`/api/videos/${id}/download`));
  },
};
