import type Database from 'better-sqlite3';
import { assertTransition, TaskStatus } from '../../core/state-machine.js';
import { EventBus } from '../../core/events.js';

export interface CreateTaskParams { keywords?: string; topics?: string[]; repos?: string[]; tokenMode?: 'anon' | 'token' }

/** 采集任务编排（FR-6.1/6.2）：tasks 表状态机 + 进度 JSON；崩溃恢复标记 failed(crash)。 */
export class CollectorService {
  constructor(private db: Database.Database, private bus: EventBus) {}

  create(params: CreateTaskParams): number {
    // 查询拼装归一：keywords 允许数组入参（HTTP 体），统一为字符串；去空白防 FTS/搜索词污染
    const kw = Array.isArray(params.keywords) ? params.keywords.join(' ') : params.keywords;
    const norm = { ...params, ...(kw !== undefined ? { keywords: kw.trim() } : {}) };
    const info = this.db.prepare("INSERT INTO tasks (kind,status,params) VALUES ('collect','queued',?)").run(JSON.stringify(norm));
    return Number(info.lastInsertRowid);
  }

  get(id: number): Record<string, unknown> | undefined {
    return this.db.prepare('SELECT * FROM tasks WHERE id=?').get(id) as Record<string, unknown> | undefined;
  }
  list(status?: string): unknown[] {
    return status
      ? this.db.prepare('SELECT * FROM tasks WHERE status=? ORDER BY id DESC').all(status)
      : this.db.prepare('SELECT * FROM tasks ORDER BY id DESC').all();
  }

  transition(id: number, to: TaskStatus, extra?: { stage?: string; progress?: object; error?: string }): void {
    const t = this.get(id) as { status: TaskStatus } | undefined;
    if (!t) throw new Error(`任务不存在: ${id}`);
    assertTransition(t.status, to);
    const sets = ['status=?']; const vals: unknown[] = [to];
    if (extra?.stage !== undefined) { sets.push('stage=?'); vals.push(extra.stage); }
    if (extra?.progress !== undefined) { sets.push('progress=?'); vals.push(JSON.stringify(extra.progress)); }
    if (extra?.error !== undefined) { sets.push('error=?'); vals.push(extra.error); }
    if (to === 'done' || to === 'failed' || to === 'cancelled') sets.push("finished_at=datetime('now')");
    if (to === 'scanning' && t.status === 'queued') sets.push("started_at=datetime('now')");
    vals.push(id);
    this.db.prepare(`UPDATE tasks SET ${sets.join(',')} WHERE id=?`).run(...vals);
    this.bus.emit({ kind: 'task_state', payload: { taskId: id, from: t.status, to } });
  }

  cancel(id: number): void {
    const t = this.get(id) as { status: TaskStatus } | undefined;
    if (!t) throw new Error(`任务不存在: ${id}`);
    if (t.status === 'cancelled') return; // 幂等：重复取消直接成功
    if (t.status === 'done' || t.status === 'failed') {
      const e = new Error(`终态任务不可取消（当前 ${t.status}）`);
      (e as Error & { statusCode?: number }).statusCode = 409; // envelope → 409 CONFLICT
      throw e;
    }
    this.db.prepare('UPDATE tasks SET cancel_requested=1 WHERE id=?').run(id);
    this.transition(id, 'cancelled');
  }
  retry(id: number, stage?: string): void { this.transition(id, 'queued', { stage }); }

  /** 启动时崩溃恢复（架构 §2.1）。 */
  crashRecover(): number {
    const rows = this.db.prepare("SELECT id FROM tasks WHERE status NOT IN ('done','failed','cancelled')").all() as Array<{ id: number }>;
    for (const r of rows) this.db.prepare("UPDATE tasks SET status='failed', error='crash' WHERE id=?").run(r.id);
    return rows.length;
  }
}
