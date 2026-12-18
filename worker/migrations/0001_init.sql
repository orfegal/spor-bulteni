-- Üyeler: davet kodunun yalnızca SHA-256 özeti ve "Üye 03" gibi bir etiket (kişisel veri yok)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  code_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
-- Tercihler: üye başına tek kayıt (JSON), son yazan kazanır
CREATE TABLE IF NOT EXISTS prefs (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
