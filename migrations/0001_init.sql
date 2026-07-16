CREATE TABLE videos (
  id                TEXT PRIMARY KEY,
  sha256            TEXT UNIQUE NOT NULL,
  r2_key            TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  label             TEXT NOT NULL,
  size_bytes        INTEGER NOT NULL,
  content_type      TEXT NOT NULL,
  device_id         TEXT,
  uploaded_at       TEXT NOT NULL
);

CREATE TABLE devices (
  device_id  TEXT PRIMARY KEY,
  upload_seq INTEGER NOT NULL DEFAULT 0,
  first_seen TEXT NOT NULL,
  last_seen  TEXT NOT NULL
);
