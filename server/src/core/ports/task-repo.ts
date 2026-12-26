// Port：TaskRepo —— collector 拥有 tasks 数据（architecture.md §3）。实现在 adapters/sqlite（后续任务）。

import type { TaskRecord, TaskStatus } from '../types.ts';

export interface TaskFilter { status?: TaskStatus; limit?: number }

export interface TaskRepo {
  create(record: TaskRecord): void;
  get(id: string): TaskRecord | null;
  update(id: string, patch: Partial<Omit<TaskRecord, 'id' | 'createdAt'>>): void;
  list(filter?: TaskFilter): TaskRecord[];
  /** 结构化任务日志行（任务台事件流读 events 表；此处为采集器侧 append-only 日志） */
  appendLog(taskId: string, line: Record<string, unknown>): void;
  /** 增量采集游标：key 如 "seen:<keyword>" / "lastrun:<keyword>"，value JSON 标量或数组 */
  saveCursor(key: string, value: unknown): void;
  loadCursor<T>(key: string): T | null;
  /** 崩溃恢复：列出全部非终态任务 id（启动时标 failed(reason=crash)，architecture L61） */
  listNonTerminal(): TaskRecord[];
}
