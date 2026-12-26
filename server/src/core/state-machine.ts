// 任务状态机（PRD §状态机 / FR-6.4 / architecture §2.1 崩溃恢复）。纯函数，无框架依赖。
// 合并口径：保留并发贡献的 TASK_STATUSES/crashRecover/断点续传自环，补 collector 编排所需导出。

export const TASK_STATUSES = [
  'queued', 'scanning', 'downloading', 'unpacking', 'classifying', 'ingesting',
  'done', 'failed', 'cancelled',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

const TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  queued: ['scanning', 'downloading', 'failed', 'cancelled'],
  // collector 编排：发现(scanning)后可直接进分析(classifying)，下载/解包归下游模块推进
  scanning: ['downloading', 'classifying', 'failed', 'cancelled'],
  downloading: ['unpacking', 'downloading', 'failed', 'cancelled'], // downloading→downloading=断点续传
  unpacking: ['classifying', 'failed', 'cancelled'],
  classifying: ['ingesting', 'failed', 'cancelled'],
  ingesting: ['done', 'failed', 'cancelled'],
  done: [],
  failed: ['queued'],    // retry(stage) 重新入队
  cancelled: ['queued'], // 手动重试
};

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: TaskStatus, to: TaskStatus): void {
  if (!canTransition(from, to)) {
    throw new Error(`非法状态转移 illegal task transition: ${from} → ${to}`);
  }
}

export const TERMINAL_STATUSES: readonly TaskStatus[] = ['done', 'failed', 'cancelled'];

export function isTerminal(status: TaskStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

/** 崩溃恢复（单值）：非终态 → failed(reason=crash)，architecture L61 */
export function recoverCrashed(status: TaskStatus): TaskStatus {
  return isTerminal(status) ? status : 'failed';
}

/** 崩溃恢复（批量）：启动时对 tasks 表全部非终态执行 */
export function crashRecover(statuses: TaskStatus[]): TaskStatus[] {
  return statuses.map((s) => (isTerminal(s) ? s : 'failed'));
}

/** 阶段 → 重入起始态（retry(stage) 语义；阶段名即合法入口态） */
export function stageEntryStatus(stage: 'scanning' | 'downloading' | 'unpacking' | 'classifying' | 'ingesting'): TaskStatus {
  return stage;
}

/** 可重试阶段集合（失败卡「重试该阶段」按钮，ui-spec L59） */
export const RETRYABLE_STAGES = [
  'scanning', 'downloading', 'unpacking', 'classifying', 'ingesting',
] as const;
