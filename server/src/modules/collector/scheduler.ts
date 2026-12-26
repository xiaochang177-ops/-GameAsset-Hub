// 增量采集与定时任务（FR-6.1 延伸）：周期 tick 按类别建任务；增量语义由 pipeline 的
// seen/lastrun 游标承担（pushed:>lastRun 过滤 + 已见仓库跳过）。启动时崩溃恢复委托 pipeline。

import { KEYWORD_CATEGORIES } from './keywords.js';
import type { CollectorPipeline } from './pipeline.js';
import type { TaskRepo } from '../../core/ports/task-repo.js';
import type { SearchStrategy } from '../../core/types.js';

export interface SchedulerDeps {
  pipeline: CollectorPipeline;
  taskRepo: TaskRepo;
  intervalMs?: number;          // 默认 6h
  strategies?: readonly SearchStrategy[];
  now?: () => number;
}

export class CollectorScheduler {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly deps: Required<Pick<SchedulerDeps, 'intervalMs'>> & SchedulerDeps;
  private running = false;

  constructor(deps: SchedulerDeps) {
    this.deps = { intervalMs: deps.intervalMs ?? 6 * 3_600_000, ...deps };
  }

  start(): void {
    if (this.timer !== null) return;
    const loop = () => {
      this.timer = setTimeout(() => { void this.tick().then(loop, loop); }, this.deps.intervalMs);
    };
    loop();
  }

  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  /** 一轮：每类别一个关键词任务（去重/增量在管线内）。返回创建的任务数。 */
  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      let n = 0;
      for (const cat of KEYWORD_CATEGORIES) {
        const term = cat.termsEn[0] ?? cat.id;
        this.deps.pipeline.createTask(term, this.deps.strategies ?? ['keyword', 'topic']);
        n++;
      }
      return n;
    } finally {
      this.running = false;
    }
  }

  /** 启动恢复入口（index.ts 引导调用） */
  recoverOnStartup(): number { return this.deps.pipeline.recoverOnStartup(); }
}
