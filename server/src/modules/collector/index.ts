// collector 模块出口：组合管线+调度器，对外面 = createTask/discover/retry/cancel（architecture §3）。

import { CollectorPipeline } from './pipeline.js';
import type { PipelineDeps } from './pipeline.js';
import { CollectorScheduler } from './scheduler.js';
import type { SchedulerDeps } from './scheduler.js';
import type { SearchStrategy, TaskRecord } from '../../core/types.js';

export interface CollectorHandle {
  createTask(keyword: string, strategies?: readonly SearchStrategy[], start?: boolean): TaskRecord;
  retry(taskId: string, stage?: TaskRecord['stage']): TaskRecord;
  cancel(taskId: string): void;
  scheduler: CollectorScheduler;
  pipeline: CollectorPipeline;
  recoverOnStartup(): number;
}

export function createCollector(deps: PipelineDeps, sched?: Partial<Omit<SchedulerDeps, 'pipeline' | 'taskRepo'>>): CollectorHandle {
  const pipeline = new CollectorPipeline(deps);
  const scheduler = new CollectorScheduler({ pipeline, taskRepo: deps.taskRepo, ...sched });
  return {
    createTask: (kw, strats, start) => pipeline.createTask(kw, strats, start),
    retry: (id, stage) => pipeline.retry(id, stage ?? 'scanning'),
    cancel: (id) => pipeline.cancel(id),
    scheduler,
    pipeline,
    recoverOnStartup: () => {
      const recovered = pipeline.recoverOnStartup();
      return recovered;
    },
  };
}

export { CollectorPipeline } from './pipeline.js';
export { CollectorScheduler } from './scheduler.js';
export * from './keywords.js';
export * from './analyzer.js';
export * from './license-detector.js';
export { RateGate, computeBackoff, RATE_TIERS } from './rate-limiter.js';
export type { RateGateOptions, GateSnapshot, RateResource } from './rate-limiter.js';
