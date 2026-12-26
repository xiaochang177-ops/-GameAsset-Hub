// SqliteTaskRepo：TaskRepo port 的 SQLite 实现（architecture §3 collector 拥有 tasks）。
// 行键为 run_id(uuid)；CollectorService 创建的整数 id 行经 ensureRunId 绑定。
// quotaRemaining/backoffUntil 为瞬态观测值，存内存 Map（任务台投影用），不落库。

import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type { TaskFilter, TaskRepo } from '../../src/core/ports/task-repo.js';
import type { TaskRecord, TaskStatus } from '../../src/core/types.js';

interface Row {
  id: number; status: TaskStatus; stage: string | null; params: string; progress: string | null;
  error: string | null; created_at: string; cancel_requested: number; run_id: string | null;
}

const TERMINAL = new Set<TaskStatus>(['done', 'failed', 'cancelled']);

export class SqliteTaskRepo implements TaskRepo {
  private transient = new Map<string, { quota: number | null; backoff: string | null; updated: string }>();

  constructor(private db: Database.Database) {}

  /** 整数任务行绑定 run_id（首次执行时调用）。 */
  ensureRunId(intId: number): string {
    const row = this.db.prepare('SELECT run_id FROM tasks WHERE id=?').get(intId) as { run_id: string | null } | undefined;
    if (!row) throw new Error(`任务不存在: ${intId}`);
    if (row.run_id) return row.run_id;
    const rid = randomUUID();
    this.db.prepare('UPDATE tasks SET run_id=? WHERE id=?').run(rid, intId);
    return rid;
  }

  private map(row: Row): TaskRecord {
    const tr = this.transient.get(row.run_id ?? String(row.id));
    let progress: TaskRecord['progress'] = { discovered: 0, analyzed: 0, handedOff: 0 };
    try { if (row.progress) progress = JSON.parse(row.progress) as TaskRecord['progress']; } catch { /* 损坏回落默认 */ }
    let params: { keyword?: string; keywords?: string | string[]; strategies?: string[] } = {};
    try { params = JSON.parse(row.params) as typeof params; } catch { /* 忽略 */ }
    // OC-1 根因：CollectorService 存 params.keywords（可数组），此处必须同键读取，否则关键词恒为空 → q="" in:name,description → GitHub 422
    const kwRaw = params.keyword ?? params.keywords;
    const kw = Array.isArray(kwRaw) ? kwRaw.join(' ').trim() : (kwRaw ?? '').trim();
    return {
      id: row.run_id ?? String(row.id),
      keyword: kw,
      strategies: (params.strategies as TaskRecord['strategies']) ?? ['keyword'],
      status: row.status,
      stage: row.stage as TaskRecord['stage'],
      progress,
      quotaRemaining: tr?.quota ?? null,
      backoffUntil: tr?.backoff ?? null,
      error: row.error,
      cancelRequested: row.cancel_requested === 1,
      createdAt: row.created_at,
      updatedAt: tr?.updated ?? new Date().toISOString(),
    };
  }

  create(record: TaskRecord): void {
    this.db.prepare(
      `INSERT INTO tasks (kind, status, run_id, params, progress, error, cancel_requested)
       VALUES ('collect', ?, ?, ?, ?, ?, ?)`,
    ).run(record.status, record.id, JSON.stringify({ keyword: record.keyword, strategies: record.strategies }),
      JSON.stringify(record.progress), record.error, record.cancelRequested ? 1 : 0);
  }

  get(id: string): TaskRecord | null {
    const row = this.db.prepare('SELECT * FROM tasks WHERE run_id=? OR id=?').get(id, Number.isNaN(Number(id)) ? -1 : Number(id)) as Row | undefined;
    return row ? this.map(row) : null;
  }

  update(id: string, patch: Partial<Omit<TaskRecord, 'id' | 'createdAt'>>): void {
    const sets: string[] = []; const vals: unknown[] = [];
    if (patch.status !== undefined) { sets.push('status=?'); vals.push(patch.status); if (TERMINAL.has(patch.status)) sets.push("finished_at=datetime('now')"); }
    if (patch.stage !== undefined) { sets.push('stage=?'); vals.push(patch.stage); }
    if (patch.error !== undefined) { sets.push('error=?'); vals.push(patch.error); }
    if (patch.progress !== undefined) { sets.push('progress=?'); vals.push(JSON.stringify(patch.progress)); }
    if (patch.cancelRequested !== undefined) { sets.push('cancel_requested=?'); vals.push(patch.cancelRequested ? 1 : 0); }
    if (sets.length === 0 && patch.quotaRemaining === undefined && patch.backoffUntil === undefined) return;
    const key = id;
    const cur = this.transient.get(key) ?? { quota: null, backoff: null, updated: new Date().toISOString() };
    if (patch.quotaRemaining !== undefined) cur.quota = patch.quotaRemaining;
    if (patch.backoffUntil !== undefined) cur.backoff = patch.backoffUntil;
    cur.updated = new Date().toISOString();
    this.transient.set(key, cur);
    if (sets.length > 0) { vals.push(id); this.db.prepare(`UPDATE tasks SET ${sets.join(',')} WHERE run_id=? OR id=?`).run(...vals, Number.isNaN(Number(id)) ? -1 : Number(id)); }
  }

  list(filter?: TaskFilter): TaskRecord[] {
    const rows = filter?.status
      ? this.db.prepare('SELECT * FROM tasks WHERE status=? ORDER BY id DESC').all(filter.status) as Row[]
      : this.db.prepare('SELECT * FROM tasks ORDER BY id DESC').all() as Row[];
    return rows.map(r => this.map(r));
  }

  appendLog(taskId: string, line: Record<string, unknown>): void {
    this.db.prepare('INSERT INTO events (kind, payload) VALUES (?,?)').run('task.log', JSON.stringify({ taskId, ...line }));
  }

  saveCursor(key: string, value: unknown): void {
    this.db.prepare('INSERT INTO task_cursors (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(value));
  }

  loadCursor<T>(key: string): T | null {
    const row = this.db.prepare('SELECT value FROM task_cursors WHERE key=?').get(key) as { value: string } | undefined;
    if (!row) return null;
    try { return JSON.parse(row.value) as T; } catch { return null; }
  }

  listNonTerminal(): TaskRecord[] {
    const rows = this.db.prepare("SELECT * FROM tasks WHERE status NOT IN ('done','failed','cancelled')").all() as Row[];
    return rows.map(r => this.map(r));
  }
}
