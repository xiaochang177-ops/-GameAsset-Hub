// CollectorRunner：把采集管线接入任务队列执行路径（t12/D1）。
// POST /tasks 创建行（CollectorService，整数 id）后由本类驱动 CollectorPipeline 走到终态；
// sink 把候选清单交接给 DownloadsService 入队，item-done 回调经 IngestPipeline 入库（D4 事件链）。

import path from 'node:path';
import type Database from 'better-sqlite3';
import { CollectorPipeline } from './pipeline.js';
import { SqliteTaskRepo } from '../../../adapters/sqlite/task-repo.js';
import { HttpGithubGateway } from '../../../adapters/github/github-gateway.js';
import type { GithubGateway } from '../../core/ports/github-gateway.js';
import type { RateGate } from './rate-limiter.js';
import type { EventBus } from '../../core/events.js';
import type { CandidateAnalysis } from '../../core/types.js';
import type { IngestSink } from '../../core/ports/ingest-sink.js';
import type { DownloadsService } from '../downloads/service.js';
import type { IngestPipeline } from '../library/ingest.js';

export interface RunnerDeps {
  db: Database.Database;
  bus?: EventBus;
  gateway?: GithubGateway;      // 缺省 HttpGithubGateway（token 由调用方注入）
  gate?: RateGate;
  downloads: DownloadsService;
  ingest: IngestPipeline;
  cacheDir: string;
}

interface ItemMeta { repo: string; pathInRepo: string; url: string; sha: string }

export class CollectorRunner {
  readonly repo: SqliteTaskRepo;
  private pipeline: CollectorPipeline;
  private runInt = new Map<string, number>();   // run_id(uuid) → 整数任务 id
  private metas = new Map<number, ItemMeta>();  // 下载项 id → 来源元数据

  constructor(private deps: RunnerDeps) {
    this.repo = new SqliteTaskRepo(deps.db);
    const gateway = deps.gateway ?? new HttpGithubGateway();
    this.pipeline = new CollectorPipeline({
      gateway,
      taskRepo: this.repo,
      ...(deps.gate ? { gate: deps.gate } : {}),
      sink: this.makeSink(),
      ...(deps.bus ? { events: deps.bus } : {}),
    });
    deps.downloads.queue.on('item-done', (it: { id: number; destRelPath: string }) => {
      void this.ingestDone(it.destRelPath, this.metas.get(it.id));
    });
  }

  /** 启动一个已创建任务的执行（幂等：非 queued 状态由管线状态机拒绝）。 */
  start(intId: number): void {
    const rid = this.repo.ensureRunId(intId);
    this.runInt.set(rid, intId);
    void this.pipeline.runTask(rid).catch(() => { /* 终态与 error 已由管线写入 */ });
  }

  retry(intId: number, stage?: 'scanning' | 'downloading' | 'unpacking' | 'classifying' | 'ingesting'): void {
    const rid = this.repo.ensureRunId(intId);
    this.runInt.set(rid, intId);
    // collector.retry 已把行置回 queued；仅当记录仍处失败/取消态才需状态机重试边，避免同步抛错阻断重执行
    const rec = this.repo.get(rid);
    if (rec && (rec.status === 'failed' || rec.status === 'cancelled')) {
      try { this.pipeline.retry(rid, stage); } catch { /* 状态机拒绝时仍尝试重跑 */ }
    }
    void this.pipeline.runTask(rid).catch(() => undefined);
  }

  private makeSink(): IngestSink {
    const runInt = this.runInt;
    const metas = this.metas;
    const downloads = this.deps.downloads;
    return {
      async ingest(batch: CandidateAnalysis[], ctx: { taskId: string }): Promise<void> {
        const intId = runInt.get(ctx.taskId) ?? 0;
        for (const a of batch) {
          const entries = a.manifest.filter(m => !m.bigFilePending).map(m => ({
            url: `https://raw.githubusercontent.com/${a.candidate.fullName}/${a.candidate.defaultBranch}/${encodeURI(m.path)}`,
            relPath: `${intId}/${m.path}`,
            bytes: m.sizeBytes,
          }));
          if (entries.length === 0) continue;
          const items = downloads.enqueueMany(intId, entries);
          const small = a.manifest.filter(x => !x.bigFilePending);
          for (let i = 0; i < items.length; i++) {
            metas.set(items[i].id, { repo: a.candidate.fullName, pathInRepo: small[i].path, url: entries[i].url, sha: '' });
          }
        }
      },
    };
  }

  private async ingestDone(destRelPath: string, meta: ItemMeta | undefined): Promise<void> {
    try {
      await this.deps.ingest.ingest({
        filePath: path.join(this.deps.cacheDir, destRelPath),
        name: path.basename(destRelPath),
        relPath: destRelPath,
        source: meta
          ? { repoFullName: meta.repo, repoSha: meta.sha, sourceUrl: meta.url, pathInRepo: meta.pathInRepo }
          : { repoFullName: 'unknown', repoSha: '', sourceUrl: '', pathInRepo: '' },
      });
    } catch { /* 入库失败不反转下载终态；审核队列兜底 */ }
  }
}
