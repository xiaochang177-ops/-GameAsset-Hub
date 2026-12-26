-- 003：t12 任务执行链接线（D1/D4）
-- 1) tasks 增取消标志列（管线检查点读）与 run_id（uuid，管线侧键）
ALTER TABLE tasks ADD COLUMN cancel_requested INTEGER NOT NULL DEFAULT 0;
-- SQLite 不允许 ALTER TABLE ADD COLUMN 带 UNIQUE，改为唯一索引（语义等价）
ALTER TABLE tasks ADD COLUMN run_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS ux_tasks_run_id ON tasks(run_id);
-- 2) 增量采集游标表（seen:/lastrun:）
CREATE TABLE IF NOT EXISTS task_cursors (key TEXT PRIMARY KEY, value JSON NOT NULL);
-- 3) events.kind 扩展 collector 主题与任务日志（SQLite 无法 ALTER CHECK，重建迁移）
CREATE TABLE IF NOT EXISTS events_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK(kind IN ('task_state','license_change','cleanup','dedup_merge','export','setting_change','integrity','download.done','download.failed','collect.candidates','collect.degraded','collect.handoff','task.state','task.log')),
  payload JSON NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO events_new (id, kind, payload, created_at) SELECT id, kind, payload, created_at FROM events;
DROP TABLE events;
ALTER TABLE events_new RENAME TO events;
CREATE INDEX IF NOT EXISTS idx_events_kind ON events(kind);
