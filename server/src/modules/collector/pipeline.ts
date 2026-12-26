// 采集管线编排（collector 模块主体）：createTask / discover / retry / cancel（architecture §3 对外 Port）。
// 阶段：scanning(发现+分页+去重) → classifying(仓库分析+许可证识别) → ingesting(批次交接 sink)。
// 取消检查点：每候选、每批次（AC-6.1.3，不留半写——写入语义归 downloads，此处只保证批次完整）。
// 配额：RateGate 内部等待，任务台经 taskRepo 暴露 quotaRemaining/backoffUntil（AC-6.1.2，不报错终止）。

import { randomUUID } from 'node:crypto';
import type { EventBus } from '../../core/events.js';
import type { GithubGateway } from '../../core/ports/github-gateway.js';
import type { IngestSink } from '../../core/ports/ingest-sink.js';
import type { Logger } from '../../core/ports/logger.js';
import type { TaskRepo } from '../../core/ports/task-repo.js';
import { assertTransition, recoverCrashed } from '../../core/state-machine.js';
import type { CandidateAnalysis, QueryPlan, RepoSummary, SearchStrategy, TaskRecord, TaskStage } from '../../core/types.js';
import { activityOf, buildManifest, extractPreviewImage, hintKinds } from './analyzer.js';
import { detectLicense } from './license-detector.js';
import { KEYWORD_CATEGORIES, buildQueriesForTerm, buildTopicQuery, sortSuffix } from './keywords.js';
import type { RateGate } from './rate-limiter.js';

export const CANCELLED = Symbol('cancelled');
const SEEN_CAP = 5000;          // 增量去重游标上限
const HANDOFF_BATCH = 25;       // 交接批大小（检查点粒度）
const SUBDIR_LICENSE_CAP = 8;   // 单仓子目录授权文件抓取上限（控调用量）
const MAX_PAGES = 10;           // 单查询最大页数（搜索 API 每页≤100）
const SUBLICENSE_RE = /(^|\/)(LICENSE|LICEN[CS]E|COPYING|UNLICEN[CS]E)(\.[A-Za-z]+)?$/i;

export interface PipelineDeps {
  gateway: GithubGateway;
  taskRepo: TaskRepo;
  gate?: RateGate | null;
  sink?: IngestSink;
  logger?: Logger;
  events?: EventBus;
  now?: () => number;
  minStars?: number;            // 可选过滤（默认不限）
}

interface RunState { cancelled: boolean }

export class CollectorPipeline {
  private readonly deps: PipelineDeps;
  private readonly runs = new Map<string, RunState>();

  constructor(deps: PipelineDeps) { this.deps = deps; }

  private get nowIso(): string { return new Date(this.deps.now?.() ?? Date.now()).toISOString(); }
  private log(scope: string, msg: string, meta?: Record<string, unknown>): void {
    this.deps.logger?.info(scope, msg, meta);
    this.deps.taskRepo.appendLog('', { scope, msg, ...meta }); // taskId 空=管线级
  }

  /** 创建任务（queued）。start=true 时立即异步执行。 */
  createTask(keyword: string, strategies: readonly SearchStrategy[] = ['keyword', 'topic'], start = true): TaskRecord {
    const rec: TaskRecord = {
      id: randomUUID(), keyword, strategies: [...strategies], status: 'queued', stage: null,
      progress: { discovered: 0, analyzed: 0, handedOff: 0 },
      quotaRemaining: null, backoffUntil: null, error: null, cancelRequested: false,
      createdAt: this.nowIso, updatedAt: this.nowIso,
    };
    this.deps.taskRepo.create(rec);
    if (start) void this.runTask(rec.id).catch(() => { /* runTask 自捕获落库 */ });
    return rec;
  }

  cancel(taskId: string): void {
    const rec = this.deps.taskRepo.get(taskId);
    if (!rec || rec.status === 'done' || rec.status === 'failed' || rec.status === 'cancelled') return;
    this.deps.taskRepo.update(taskId, { cancelRequested: true });
    const st = this.runs.get(taskId);
    if (st) st.cancelled = true;
  }

  retry(taskId: string, stage: TaskStage = 'scanning'): TaskRecord {
    const rec = this.deps.taskRepo.get(taskId);
    if (!rec) throw new Error(`task ${taskId} not found`);
    if (rec.status !== 'failed' && rec.status !== 'cancelled') throw new Error(`task ${taskId} not retryable from ${rec.status}`);
    this.deps.taskRepo.update(taskId, { status: 'queued', stage: null, error: null, cancelRequested: false });
    void this.runTask(taskId).catch(() => undefined);
    return this.deps.taskRepo.get(taskId)!;
  }

  private setStatus(id: string, to: TaskRecord['status'], patch: Partial<TaskRecord> = {}): void {
    const rec = this.deps.taskRepo.get(id)!;
    assertTransition(rec.status, to);
    this.deps.taskRepo.update(id, { status: to, updatedAt: this.nowIso, ...patch });
    this.deps.events?.emit('task.state', { taskId: id, from: rec.status, to, ...(patch.error ? { reason: patch.error } : {}) });
  }

  private checkCancel(id: string): void {
    const rec = this.deps.taskRepo.get(id)!;
    if (rec.cancelRequested || this.runs.get(id)?.cancelled) throw CANCELLED;
  }

  private syncQuota(id: string): void {
    if (!this.deps.gate) return;
    const snap = this.deps.gate.snapshot();
    this.deps.taskRepo.update(id, {
      quotaRemaining: snap.remaining,
      backoffUntil: snap.backoffUntil !== null ? new Date(snap.backoffUntil).toISOString() : null,
    });
  }

  /** 主执行：扫描→分析→交接；异常落 failed，取消落 cancelled。 */
  async runTask(taskId: string): Promise<void> {
    const rec = this.deps.taskRepo.get(taskId);
    if (!rec) return;
    this.runs.set(taskId, { cancelled: false });
    try {
      this.setStatus(taskId, 'scanning', { stage: 'scanning' });
      const candidates = await this.discover(taskId, rec);
      this.setStatus(taskId, 'classifying', { stage: 'classifying' });
      const analyses = await this.analyzeAll(taskId, candidates);
      this.setStatus(taskId, 'ingesting', { stage: 'ingesting' });
      await this.handoff(taskId, analyses);
      this.setStatus(taskId, 'done', { stage: null });
    } catch (err) {
      if (err === CANCELLED) {
        const cur = this.deps.taskRepo.get(taskId)!;
        this.deps.taskRepo.update(taskId, { status: 'cancelled', updatedAt: this.nowIso });
        this.deps.events?.emit('task.state', { taskId, from: cur.status, to: 'cancelled', reason: 'user' });
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      this.deps.logger?.error('collector', `task ${taskId} failed: ${msg}`);
      this.deps.taskRepo.update(taskId, { status: 'failed', error: msg, updatedAt: this.nowIso });
      this.deps.events?.emit('task.state', { taskId, from: 'scanning', to: 'failed', reason: msg });
    } finally {
      this.runs.delete(taskId);
    }
  }

  // ── scanning：查询计划 → 分页搜索 → 增量去重 ─────────────────────────────
  private async discover(taskId: string, rec: TaskRecord): Promise<RepoSummary[]> {
    const plans = this.buildPlans(rec);
    const seenKey = `seen:${rec.keyword}`;
    const seen = new Set<string>(this.deps.taskRepo.loadCursor<string[]>(seenKey) ?? []);
    const lastRun = this.deps.taskRepo.loadCursor<string>(`lastrun:${rec.keyword}`);
    const pushedAfter = lastRun ? lastRun.slice(0, 10) : undefined; // YYYY-MM-DD
    const out: RepoSummary[] = [];
    let failedPlans = 0;
    let lastPlanError: string | undefined;
    const pushUnique = (r: RepoSummary) => {
      if (seen.has(r.fullName)) return;
      seen.add(r.fullName);
      out.push(r);
    };

    for (const plan of plans) {
      this.checkCancel(taskId);
      if (plan.strategy === 'readme') {
        const gw = this.deps.gateway as GithubGateway & { supportsCodeSearch?: boolean };
        if (!gw.supportsCodeSearch) {
          this.deps.events?.emit('collect.degraded', { taskId, what: 'README 策略需 Token（code search），已降级跳过' });
          continue;
        }
        const names = await this.deps.gateway.searchReadmeMentions(plan.term);
        for (const fn of names) {
          this.checkCancel(taskId);
          const detail = await this.deps.gateway.getRepository(fn);
          if (detail) pushUnique(detail);
        }
        this.syncQuota(taskId);
        continue;
      }
      const q = `${plan.q}${sortSuffix({ minStars: this.deps.minStars, pushedAfter })}`;
      let page = 1;
      try {
        for (;;) {
          this.checkCancel(taskId);
          const res = await this.deps.gateway.searchRepositories(q, { page, perPage: 30 });
          for (const item of res.items) pushUnique(item);
          this.deps.taskRepo.update(taskId, { progress: { ...this.deps.taskRepo.get(taskId)!.progress, discovered: out.length } });
          this.syncQuota(taskId);
          if (res.items.length < 30 || page >= MAX_PAGES) break;
          page++;
        }
      } catch (err) {
        // OC-1 韧性：单个查询计划失败不拖垮整个任务，降级为事件并继续其余计划；
        // 若所有计划都失败则抛出首个错误保留真实故障。
        const msg = err instanceof Error ? err.message : String(err);
        failedPlans += 1;
        lastPlanError ??= msg;
        this.deps.events?.emit('collect.degraded', { taskId, what: `查询计划「${plan.strategy}」失败（q=${q.slice(0, 80)}）：${msg}，已跳过该计划` });
      }
    }
    if (out.length === 0 && failedPlans > 0 && failedPlans === plans.length) throw new Error(lastPlanError!);
    // 游标持久化：seen 截断上限 + lastrun=now（增量采集依据）
    this.deps.taskRepo.saveCursor(seenKey, [...seen].slice(-SEEN_CAP));
    this.deps.taskRepo.saveCursor(`lastrun:${rec.keyword}`, this.nowIso);
    this.deps.events?.emit('collect.candidates', { taskId, count: out.length });
    this.log('collector', `discover done`, { taskId, found: out.length });
    return out;
  }

  private buildPlans(rec: TaskRecord): QueryPlan[] {
    const plans = buildQueriesForTerm(rec.keyword, rec.strategies);
    for (const cat of KEYWORD_CATEGORIES) {
      if (cat.termsZh.includes(rec.keyword) || cat.termsEn.includes(rec.keyword) || cat.topics.includes(rec.keyword.toLowerCase())) {
        if (rec.strategies.includes('topic')) plans.push(buildTopicQuery(cat));
        break;
      }
    }
    return plans;
  }

  // ── classifying：逐候选分析（树清单/README/许可证），检查点取消 ────────────
  private async analyzeAll(taskId: string, candidates: RepoSummary[]): Promise<CandidateAnalysis[]> {
    const out: CandidateAnalysis[] = [];
    for (const cand of candidates) {
      this.checkCancel(taskId);
      out.push(await this.analyzeOne(taskId, cand));
      this.deps.taskRepo.update(taskId, { progress: { ...this.deps.taskRepo.get(taskId)!.progress, analyzed: out.length } });
    }
    return out;
  }

  private async analyzeOne(taskId: string, cand: RepoSummary): Promise<CandidateAnalysis> {
    const gw = this.deps.gateway;
    const tree = await gw.getTreeRecursive(cand.fullName, cand.defaultBranch);
    const entries = tree?.entries ?? [];
    const { manifest } = buildManifest(entries);
    const readme = await gw.getReadme(cand.fullName);
    const rootLic = await gw.getLicenseFile(cand.fullName);
    const subdirPaths = entries
      .filter((e) => e.type === 'blob' && SUBLICENSE_RE.test(e.path))
      .map((e) => e.path)
      .filter((p) => p !== (rootLic?.path ?? ''))
      .slice(0, SUBDIR_LICENSE_CAP);
    const subdirLicenses: Array<{ path: string; text: string }> = [];
    for (const p of subdirPaths) {
      const f = await gw.getLicenseFile(cand.fullName, p);
      if (f) subdirLicenses.push({ path: f.path, text: f.content });
    }
    const license = detectLicense({
      rootLicenseText: rootLic?.content ?? null,
      subdirLicenses,
      readmeText: readme?.content ?? null,
      apiLicenseSpdx: cand.licenseSpdx,
      hasMediaAssets: manifest.length > 0,
      nowIso: this.nowIso,
    });
    void taskId;
    return {
      candidate: cand,
      kinds: hintKinds(cand),
      manifest,
      manifestTruncated: tree?.truncated ?? false,
      previewImage: extractPreviewImage(readme?.content ?? null, cand.fullName, cand.defaultBranch),
      activity: activityOf(cand.pushedAt, this.deps.now?.() ?? Date.now()),
      license,
      analyzedAt: this.nowIso,
    };
  }

  // ── ingesting：分批交接 sink（批次=检查点，AC-6.1.3） ─────────────────────
  private async handoff(taskId: string, analyses: CandidateAnalysis[]): Promise<void> {
    const sink = this.deps.sink;
    if (!sink) { this.deps.events?.emit('collect.degraded', { taskId, what: '无 IngestSink，候选仅登记未入库' }); return; }
    for (let i = 0; i < analyses.length; i += HANDOFF_BATCH) {
      this.checkCancel(taskId);
      const batch = analyses.slice(i, i + HANDOFF_BATCH);
      await sink.ingest(batch, { taskId });
      const prog = this.deps.taskRepo.get(taskId)!.progress;
      this.deps.taskRepo.update(taskId, { progress: { ...prog, handedOff: prog.handedOff + batch.length } });
      this.deps.events?.emit('collect.handoff', { taskId, count: batch.length });
    }
  }

  /** 启动恢复：非终态任务标 failed(reason=crash)（architecture L61），可 retry(stage)。 */
  recoverOnStartup(): number {
    let n = 0;
    for (const rec of this.deps.taskRepo.listNonTerminal()) {
      this.deps.taskRepo.update(rec.id, { status: recoverCrashed(rec.status), error: 'crash', updatedAt: this.nowIso });
      this.deps.events?.emit('task.state', { taskId: rec.id, from: rec.status, to: 'failed', reason: 'crash' });
      n++;
    }
    return n;
  }
}
