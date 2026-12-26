-- 002：扩展 events.kind 允许下载事件（t8 集成联调）
-- SQLite 无法 ALTER CHECK，故重建表并迁移数据。
CREATE TABLE IF NOT EXISTS events_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK(kind IN ('task_state','license_change','cleanup','dedup_merge','export','setting_change','integrity','download.done','download.failed')),
  payload JSON NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO events_new (id, kind, payload, created_at) SELECT id, kind, payload, created_at FROM events;
DROP TABLE events;
ALTER TABLE events_new RENAME TO events;
CREATE INDEX IF NOT EXISTS idx_events_kind ON events(kind);