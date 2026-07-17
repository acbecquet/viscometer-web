import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { getDeviceTag } from "../lib/deviceTag";
import { uploadFile } from "../lib/upload";

export function Upload() {
  const [label, setLabel] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const deviceTag = getDeviceTag();

  async function loadDefaultLabel() {
    try {
      const { label } = await api.nextLabel(deviceTag);
      setLabel(label);
    } catch { /* leave blank */ }
  }
  useEffect(() => { loadDefaultLabel(); }, []);

  async function onUpload() {
    const file = fileRef.current?.files?.[0];
    if (!file) { setStatus("Choose a video first."); return; }
    setBusy(true); setStatus(null); setProgress(0);
    try {
      const out = await uploadFile(file, label, deviceTag, setProgress);
      setStatus(out.duplicate ? `Already uploaded as "${out.label}".` : `Uploaded as "${out.label}".`);
      if (fileRef.current) fileRef.current.value = "";
      await loadDefaultLabel();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 480, margin: "5vh auto", display: "grid", gap: 16 }}>
      <h1>Upload a video</h1>
      <input ref={fileRef} type="file" accept="video/*" disabled={busy} />
      <label>Label<input value={label} onChange={(e) => setLabel(e.target.value)} disabled={busy} /></label>
      <button onClick={onUpload} disabled={busy}>{busy ? (progress === 0 ? "Preparing..." : `Uploading ${Math.round(progress * 100)}%`) : "Upload"}</button>
      {busy && <progress value={progress} max={1} style={{ width: "100%" }} />}
      {status && <p role="status">{status}</p>}
    </main>
  );
}
