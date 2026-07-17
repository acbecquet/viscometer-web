import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, Navigate, Link } from "react-router-dom";
import { api } from "./api";
import { Login } from "./pages/Login";
import { Upload } from "./pages/Upload";
import { Manage } from "./pages/Manage";

export function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  useEffect(() => { api.me().then(setAuthed).catch(() => setAuthed(false)); }, []);
  if (authed === null) return <p style={{ padding: 24 }}>Loading...</p>;
  if (!authed) return <Login onSignedIn={() => setAuthed(true)} />;
  return (
    <BrowserRouter>
      <nav style={{ display: "flex", gap: 16, padding: 16, borderBottom: "1px solid #ddd" }}>
        <Link to="/upload">Upload</Link>
        <Link to="/manage">Manage</Link>
        <button onClick={async () => { try { await api.logout(); } finally { setAuthed(false); } }}>Sign out</button>
      </nav>
      <Routes>
        <Route path="/upload" element={<Upload />} />
        <Route path="/manage" element={<Manage />} />
        <Route path="*" element={<Navigate to="/upload" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
