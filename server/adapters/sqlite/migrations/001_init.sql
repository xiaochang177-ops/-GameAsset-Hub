-- GameAsset Hub 初始 Schema（架构 §4）
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK(kind IN ('collect')),
  status TEXT NOT NULL CHECK(status IN ('queued','scanning','downloading','unpacking','classifying','ingesting','done','failed','cancelled')),
  stage TEXT,
  params JSON NOT NULL,
  progress JSON,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT, finished_at TEXT
);

CREATE TABLE IF NOT EXISTS licenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  spdx TEXT,
  text_path TEXT,
  scope TEXT NOT NULL CHECK(scope IN ('repo','subdir','attribution')),
  attribution_note TEXT,
  human_reviewed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sha256 TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL, ext TEXT NOT NULL, mime TEXT,
  type TEXT NOT NULL CHECK(type IN ('image','audio','video','model3d','font','data')),
  bytes INTEGER NOT NULL,
  width INT, height INT, duration_ms INT, fps REAL,
  peaks_path TEXT,
  atlas_path TEXT, sprite_rows INT, sprite_cols INT,
  tags TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  rel_path TEXT NOT NULL DEFAULT '',          -- 入库时保留的原始相对目录结构
  big_file_pending INTEGER NOT NULL DEFAULT 0,
  last_accessed_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_assets_type ON assets(type);
CREATE INDEX IF NOT EXISTS idx_assets_lru ON assets(last_accessed_at);

CREATE TABLE IF NOT EXISTS asset_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  license_id INTEGER REFERENCES licenses(id),
  repo_full_name TEXT NOT NULL, repo_sha TEXT NOT NULL,
  source_url TEXT NOT NULL, path_in_repo TEXT NOT NULL,
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(asset_id, repo_full_name, path_in_repo)
);
CREATE INDEX IF NOT EXISTS idx_sources_repo ON asset_sources(repo_full_name);

CREATE TABLE IF NOT EXISTS dedup_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sha256 TEXT NOT NULL UNIQUE,
  canonical_asset_id INTEGER NOT NULL REFERENCES assets(id),
  merge_history JSON NOT NULL DEFAULT '[]',
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS packs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, description TEXT, cover_asset_id INTEGER REFERENCES assets(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS pack_items (pack_id INTEGER REFERENCES packs(id), asset_id INTEGER REFERENCES assets(id), position INT, PRIMARY KEY(pack_id, asset_id));

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, description TEXT, engine TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS project_items (project_id INTEGER REFERENCES projects(id), asset_id INTEGER REFERENCES assets(id), added_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY(project_id, asset_id));

CREATE TABLE IF NOT EXISTS collections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS collection_items (collection_id INTEGER REFERENCES collections(id), asset_id INTEGER REFERENCES assets(id), PRIMARY KEY(collection_id, asset_id));

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK(kind IN ('task_state','license_change','cleanup','dedup_merge','export','setting_change','integrity')),
  payload JSON NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_events_kind_time ON events(kind, created_at);

-- FTS5 trigram（R6：中文子串匹配）。contentless 外部内容表指向 assets。
CREATE VIRTUAL TABLE IF NOT EXISTS asset_fts USING fts5(
  name, tags, description, repo_full_name,
  content='assets', content_rowid='id', tokenize='trigram'
);
CREATE TRIGGER IF NOT EXISTS assets_ai AFTER INSERT ON assets BEGIN
  INSERT INTO asset_fts(rowid, name, tags, description, repo_full_name)
  VALUES (new.id, new.name, new.tags, new.description,
    coalesce((SELECT group_concat(distinct s.repo_full_name) FROM asset_sources s WHERE s.asset_id=new.id),''));
END;
CREATE TRIGGER IF NOT EXISTS assets_ad AFTER DELETE ON assets BEGIN
  INSERT INTO asset_fts(asset_fts, rowid, name, tags, description, repo_full_name)
  VALUES ('delete', old.id, old.name, old.tags, old.description, '');
END;
CREATE TRIGGER IF NOT EXISTS assets_au AFTER UPDATE OF name, tags, description ON assets BEGIN
  INSERT INTO asset_fts(asset_fts, rowid, name, tags, description, repo_full_name)
  VALUES ('delete', old.id, old.name, old.tags, old.description, '');
  INSERT INTO asset_fts(rowid, name, tags, description, repo_full_name)
  VALUES (new.id, new.name, new.tags, new.description,
    coalesce((SELECT group_concat(distinct s.repo_full_name) FROM asset_sources s WHERE s.asset_id=new.id),''));
END;
