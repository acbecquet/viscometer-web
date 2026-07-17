import { useEffect, useState } from "react";
import { api, type VideoDTO } from "../api";
import { formatBytes } from "../lib/format";

export function Manage() {
  const [videos, setVideos] = useState<VideoDTO[]>([]);
  const [usage, setUsage] = useState<{ total_bytes: number; count: number }>({ total_bytes: 0, count: 0 });
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    try {
      const [list, u] = await Promise.all([api.listVideos(), api.usage()]);
      setVideos(list.videos);
      setUsage(u);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load.");
    }
  }
  useEffect(() => { refresh(); }, []);

  async function onDownload(id: string) {
    try {
      const { url } = await api.downloadUrl(id);
      window.location.href = url;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to download.");
    }
  }
  async function onDelete(id: string) {
    if (!window.confirm("Delete this video permanently?")) return;
    try {
      await api.deleteVideo(id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete.");
    }
  }

  return (
    <main style={{ maxWidth: 900, margin: "5vh auto" }}>
      <h1>Manage videos</h1>
      <p><strong>{formatBytes(usage.total_bytes)}</strong> across {usage.count} video{usage.count === 1 ? "" : "s"}</p>
      {error && <p role="alert" style={{ color: "crimson" }}>{error}</p>}
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr><th>Label</th><th>File</th><th>Size</th><th>Uploaded</th><th></th></tr></thead>
        <tbody>
          {videos.map((v) => (
            <tr key={v.id}>
              <td>{v.label}</td>
              <td>{v.original_filename}</td>
              <td>{formatBytes(v.size_bytes)}</td>
              <td>{new Date(v.uploaded_at).toLocaleString()}</td>
              <td>
                <button onClick={() => onDownload(v.id)}>Download</button>{" "}
                <button onClick={() => onDelete(v.id)}>Delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {videos.length === 0 && <p>No videos yet.</p>}
    </main>
  );
}
