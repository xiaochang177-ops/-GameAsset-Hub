// 管线集成测试：内存 Gateway/TaskRepo/Sink + 虚拟时钟闸门。覆盖 AC-6.1.1/6.1.2/6.1.3/6.2.1/6.2.2、
// 增量采集、崩溃恢复、许可证联动、README 降级。

import t from 'node:test';
import a from 'node:assert/strict';
import { CollectorPipeline } from '../../server/src/modules/collector/pipeline.ts';
import type { PipelineDeps } from '../../server/src/modules/collector/pipeline.ts';
import { RateGate } from '../../server/src/modules/collector/rate-limiter.ts';
import { EventBus } from '../../server/src/core/events.ts';
import type { CandidateAnalysis, RepoSummary, TaskRecord, TaskStatus, TreeEntry } from '../../server/src/core/types.ts';
import type { GithubGateway, SearchPage, ReadmeFile } from '../../server/src/core/ports/github-gateway.ts';
import type { TaskRepo } from '../../server/src/core/ports/task-repo.ts';

// ── 内存实现 ──────────────────────────────────────────────────────────────
function repo(fullName: string, over: Partial<RepoSummary> = {}): RepoSummary {
  return {
    fullName, description: null, stars: 10, forks: 1, topics: [], language: null,
    pushedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    htmlUrl: `https://github.com/${fullName}`, sizeKb: 100, licenseSpdx: null,
    isFork: false, defaultBranch: 'main', archived: false, ...over,
  };
}
const blob = (path: string, size: number): TreeEntry => ({ path, mode: '100644', type: 'blob', size, sha: 's' });

class InMemoryTaskRepo implements TaskRepo {
  tasks = new Map<string, TaskRecord>();
  logs: Array<Record<string, unknown>> = [];
  cursors = new Map<string, unknown>();
  create(r: TaskRecord) { this.tasks.set(r.id, structuredClone(r)); }
  get(id: string) { const r = this.tasks.get(id); return r ? structuredClone(r) : null; }
  update(id: string, patch: Partial<Omit<TaskRecord, 'id' | 'createdAt'>>) {
    const r = this.tasks.get(id)!; Object.assign(r, patch); r.updatedAt = 'now';
  }
  list() { return [...this.tasks.values()].map((r) => structuredClone(r)); }
  appendLog(_taskId: string, line: Record<string, unknown>) { this.logs.push(line); }
  saveCursor(key: string, value: unknown) { this.cursors.set(key, value); }
  loadCursor<T>(key: string) { return (this.cursors.get(key) as T) ?? null; }
  listNonTerminal() {
    return [...this.tasks.values()].filter((r) => !['done', 'failed', 'cancelled'].includes(r.status)).map((r) => structuredClone(r));
  }
}

interface FakeOpts {
  searchPages?: Map<string, RepoSummary[][]>;
  trees?: Map<string, TreeEntry[]>;
  readmes?: Map<string, string>;
  licenses?: Map<string, string>;       // fullName → 根 LICENSE 文本；缺失=无
  subdirLicenses?: Map<string, Array<{ path: string; text: string }>>;
  codeSearchNames?: string[] | null;    // null=不支持（未认证）
  onTree?: (fullName: string) => void;
  repos?: Map<string, RepoSummary>;
  gate?: RateGate;                      // 模拟适配器经限流门执行请求
  headers?: Record<string, string>;     // noteHeaders 喂入的响应头
}

class FakeGateway implements GithubGateway {
  calls = { search: 0, tree: 0, readme: 0, license: 0, code: 0 };
  private o: FakeOpts;
  constructor(o: FakeOpts = {}) { this.o = o; }
  get supportsCodeSearch() { return this.o.codeSearchNames !== null && this.o.codeSearchNames !== undefined; }
  async searchRepositories(q: string, opts: { page?: number } = {}): Promise<SearchPage> {
    this.calls.search++;
    const body = async (): Promise<SearchPage> => {
      const pages = this.o.searchPages?.get(q) ?? [[]];
      const items = pages[(opts.page ?? 1) - 1] ?? [];
      return { items, totalCount: items.length, incompleteResults: false };
    };
    if (this.o.gate) {
      if (this.o.headers) this.o.gate.noteHeaders('search', this.o.headers);
      return this.o.gate.run('search', body);
    }
    return body();
  }
  async searchReadmeMentions(): Promise<string[]> { this.calls.code++; return this.o.codeSearchNames ?? []; }
  async getRepository(fn: string) { return this.o.repos?.get(fn) ?? null; }
  async getReadme(fn: string): Promise<ReadmeFile | null> {
    this.calls.readme++;
    const c = this.o.readmes?.get(fn);
    return c === undefined ? null : { path: 'README.md', content: c };
  }
  async getLicenseFile(fn: string, path?: string): Promise<ReadmeFile | null> {
    this.calls.license++;
    if (path) {
      const list = this.o.subdirLicenses?.get(fn) ?? [];
      const hit = list.find((x) => x.path === path);
      return hit ? { path: hit.path, content: hit.text } : null;
    }
    const c = this.o.licenses?.get(fn);
    return c === undefined ? null : { path: 'LICENSE', content: c };
  }
  async getTreeRecursive(fn: string) {
    this.calls.tree++;
    this.o.onTree?.(fn);
    const entries = this.o.trees?.get(fn);
    return entries === undefined ? null : { entries, truncated: false };
  }
}

function mkDeps(gw: GithubGateway, repo_: InMemoryTaskRepo, extra: Partial<PipelineDeps> = {}): PipelineDeps {
  return { gateway: gw, taskRepo: repo_, ...(extra as object) };
}

const Q_KW = '"pixel art rpg" in:name,description';

// ── AC-6.1.1：候选含 star/license/更新时间 + 分页可见 ─────────────────────
t('AC-6.1.1 发现→分析→交接全链，分页聚合，候选字段完整', async () => {
  const page1 = Array.from({ length: 30 }, (_, i) => repo(`o/p${i}`, { stars: i, licenseSpdx: i % 2 ? 'MIT' : null }));
  const page2 = Array.from({ length: 5 }, (_, i) => repo(`o/l${i}`, { pushedAt: '2026-12-20T00:00:00Z' }));
  const gw = new FakeGateway({ searchPages: new Map([[Q_KW, [page1, page2]]]) });
  const tr = new InMemoryTaskRepo();
  const batches: CandidateAnalysis[][] = [];
  const p = new CollectorPipeline(mkDeps(gw, tr, { sink: { ingest: async (b) => { batches.push(b); } } }));
  const rec = p.createTask('pixel art rpg', ['keyword'], false);
  await p.runTask(rec.id);
  const done = tr.get(rec.id)!;
  a.equal(done.status, 'done');
  a.equal(done.progress.discovered, 35);
  a.equal(done.progress.analyzed, 35);
  a.equal(done.progress.handedOff, 35);
  a.equal(batches.length, 2); // 25+10
  const first = batches[0]![0]!;
  a.ok(typeof first.candidate.stars === 'number');
  a.ok('licenseSpdx' in first.candidate);
  a.ok(first.candidate.pushedAt.length > 0);
});

// ── 增量采集：第二轮跳过已见仓库 ───────────────────────────────────────────
t('增量采集：seen/lastrun 游标生效，二轮零新候选', async () => {
  const pages = new Map([[Q_KW, [[repo('o/a'), repo('o/b')]]]]);
  const gw = new FakeGateway({ searchPages: pages });
  const tr = new InMemoryTaskRepo();
  const p = new CollectorPipeline(mkDeps(gw, tr));
  const r1 = p.createTask('pixel art rpg', ['keyword'], false);
  await p.runTask(r1.id);
  a.equal(tr.get(r1.id)!.progress.discovered, 2);
  a.ok(tr.loadCursor<string>(`lastrun:pixel art rpg`));
  const seen = tr.loadCursor<string[]>('seen:pixel art rpg')!;
  a.deepEqual(seen.sort(), ['o/a', 'o/b']);
  const r2 = p.createTask('pixel art rpg', ['keyword'], false);
  await p.runTask(r2.id);
  a.equal(tr.get(r2.id)!.progress.discovered, 0);
});

// ── AC-6.1.3：取消在检查点生效，不留半批 ──────────────────────────────────
t('AC-6.1.3 运行中取消 → cancelled，批次不完整交付', async () => {
  const repos3 = [repo('o/a'), repo('o/b'), repo('o/c')];
  const tr = new InMemoryTaskRepo();
  const batches: CandidateAnalysis[][] = [];
  const h: { id: string } = { id: '' };
  const gw = new FakeGateway({
    searchPages: new Map([[Q_KW, [repos3]]]),
    onTree: (fn) => { if (fn === 'o/b') p.cancel(h.id); },
  });
  const p = new CollectorPipeline(mkDeps(gw, tr, { sink: { ingest: async (b) => { batches.push(b); } } }));
  const rec = p.createTask('pixel art rpg', ['keyword'], false);
  h.id = rec.id;
  await p.runTask(rec.id);
  const fin = tr.get(rec.id)!;
  a.equal(fin.status, 'cancelled');
  a.equal(fin.progress.analyzed, 2); // o/a、o/b 完成，o/c 未及
  a.equal(batches.length, 0);       // 未到交接阶段，无半批
});

// ── AC-6.1.2：配额耗尽退避等待而非失败 ────────────────────────────────────
t('AC-6.1.2 匿名配额耗尽 → 虚拟等待后仍完成，quota 状态可见', async () => {
  let vnow = 1_000_000;
  const sleeps: number[] = [];
  const gate = new RateGate({
    now: () => vnow,
    sleep: async (ms) => { sleeps.push(ms); vnow += ms; },
  });
  gate.noteHeaders('search', { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String((vnow + 45_000) / 1000) });
  const gw = new FakeGateway({ searchPages: new Map([[Q_KW, [[repo('o/z')]]]]), gate, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String((vnow + 45_000) / 1000) } });
  const tr = new InMemoryTaskRepo();
  const p = new CollectorPipeline(mkDeps(gw, tr, { gate }));
  const rec = p.createTask('pixel art rpg', ['keyword'], false);
  await p.runTask(rec.id);
  a.equal(tr.get(rec.id)!.status, 'done'); // 非 failed
  a.ok(sleeps.some((ms) => ms >= 45_000), `应等待配额窗口翻转：${sleeps}`);
});

// ── 崩溃恢复：非终态 → failed(crash) ─────────────────────────────────────
t('启动恢复：scanning/queued 残留标记 failed(reason=crash)', () => {
  const tr = new InMemoryTaskRepo();
  for (const [id, st] of [['t1', 'scanning'], ['t2', 'queued'], ['t3', 'done']] as Array<[string, TaskStatus]>) {
    tr.create({
      id, keyword: 'k', strategies: ['keyword'], status: st, stage: null,
      progress: { discovered: 0, analyzed: 0, handedOff: 0 }, quotaRemaining: null,
      backoffUntil: null, error: null, cancelRequested: false, createdAt: 'c', updatedAt: 'u',
    });
  }
  const p = new CollectorPipeline(mkDeps(new FakeGateway(), tr));
  a.equal(p.recoverOnStartup(), 2);
  a.equal(tr.get('t1')!.status, 'failed');
  a.equal(tr.get('t1')!.error, 'crash');
  a.equal(tr.get('t3')!.status, 'done');
});

// ── 许可证联动：根 MIT + 媒体 → 隔离；大文件标记随批交接 ──────────────────
t('许可证与清单联动：MIT+png 隔离待审；60MB 文件 bigFilePending', async () => {
  const gw = new FakeGateway({
    searchPages: new Map([[Q_KW, [[repo('o/r')]]]]),
    trees: new Map([['o/r', [blob('art/hero.png', 2048), blob('art/big.png', 60 * 1024 * 1024), blob('.git/x.png', 1)]]]),
    licenses: new Map([['o/r', 'MIT License\n\nPermission is hereby granted, free of charge...']]),
  });
  const tr = new InMemoryTaskRepo();
  const batches: CandidateAnalysis[][] = [];
  const p = new CollectorPipeline(mkDeps(gw, tr, { sink: { ingest: async (b) => { batches.push(b); } } }));
  const rec = p.createTask('pixel art rpg', ['keyword'], false);
  await p.runTask(rec.id);
  const an = batches[0]![0]!;
  a.equal(an.license.codeLicense, 'MIT');
  a.equal(an.license.quarantined, true);
  a.equal(an.manifest.length, 2); // .git 排除（AC-6.2.1）
  a.equal(an.manifest.find((m) => m.path === 'art/big.png')?.bigFilePending, true); // AC-6.2.2
  a.equal(an.manifest.find((m) => m.path === 'art/hero.png')?.bigFilePending, false);
});

// ── README 策略降级：无 token → collect.degraded 事件 ─────────────────────
t('README 策略未认证降级：发 collect.degraded 且不报错', async () => {
  const events = new EventBus();
  const degraded: string[] = [];
  events.on('collect.degraded', (e) => { degraded.push(String(e.payload.what)); });
  const gw = new FakeGateway({ codeSearchNames: null });
  const tr = new InMemoryTaskRepo();
  const p = new CollectorPipeline(mkDeps(gw, tr, { events }));
  const rec = p.createTask('tileset', ['readme'], false);
  await p.runTask(rec.id);
  a.equal(tr.get(rec.id)!.status, 'done');
  a.ok(degraded.length >= 1); // 每个不支持的能力各发一次降级事件
  a.match(degraded[0]!, /Token/);
});
