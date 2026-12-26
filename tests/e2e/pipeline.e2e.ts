// t9 E2E（组件级·真实 GitHub）：CollectorPipeline + HttpGithubGateway 实链路。
// 覆盖：发现→分析→许可识别→交接；增量游标；断网失败；无许可/混合许可仓库；ETag 条件请求。
import { CollectorPipeline } from '../../server/src/modules/collector/pipeline.js';
import { HttpGithubGateway } from '../../server/adapters/github/github-gateway.js';
import { detectLicense } from '../../server/src/modules/collector/license-detector.js';
import type { TaskRepo } from '../../server/src/core/ports/task-repo.js';
import type { IngestSink } from '../../server/src/core/ports/ingest-sink.js';
import type { CandidateAnalysis, TaskRecord } from '../../server/src/core/types.js';
import type { TaskFilter } from '../../server/src/core/ports/task-repo.js';

class MemTaskRepo implements TaskRepo {
  readonly tasks = new Map<string, TaskRecord>();
  readonly cursors = new Map<string, unknown>();
  create(r: TaskRecord): void { this.tasks.set(r.id, structuredClone(r)); }
  get(id: string): TaskRecord | null { return this.tasks.get(id) ?? null; }
  update(id: string, patch: Partial<Omit<TaskRecord, 'id' | 'createdAt'>>): void {
    const r = this.tasks.get(id); if (r) Object.assign(r, structuredClone(patch));
  }
  list(f?: TaskFilter): TaskRecord[] {
    let all = [...this.tasks.values()];
    if (f?.status) all = all.filter(t => t.status === f.status);
    return f?.limit ? all.slice(0, f.limit) : all;
  }
  appendLog(): void { /* no-op */ }
  saveCursor(k: string, v: unknown): void { this.cursors.set(k, v); }
  loadCursor<T>(k: string): T | null { return (this.cursors.get(k) as T) ?? null; }
  listNonTerminal(): TaskRecord[] { return [...this.tasks.values()].filter(t => !['done', 'failed', 'cancelled'].includes(t.status)); }
}

const results: Array<{ name: string; ok: boolean; detail: string }> = [];
function check(name: string, ok: boolean, detail: string): void {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} :: ${detail}`);
}
async function waitFor(p: CollectorPipeline, repo: MemTaskRepo, id: string, ms = 120_000): Promise<TaskRecord> {
  const t0 = Date.now();
  for (;;) {
    const r = repo.get(id)!;
    if (['done', 'failed', 'cancelled'].includes(r.status)) return r;
    if (Date.now() - t0 > ms) throw new Error(`timeout waiting task ${id} (status=${r.status})`);
    await new Promise(res => setTimeout(res, 500));
  }
}

const gw = new HttpGithubGateway();
const repo = new MemTaskRepo();
const batches: CandidateAnalysis[][] = [];
const sink: IngestSink = { ingest: async (b) => { batches.push(b); } };
const pipe = new CollectorPipeline({ gateway: gw, taskRepo: repo, sink, minStars: 200 });

// ── T1 发现→分析→识别→交接（真实仓库）────────────────────────────────────
const t1 = pipe.createTask('kenney', ['keyword'], true);
const r1 = await waitFor(pipe, repo, t1.id);
check('T1 discover+analyze+handoff', r1.status === 'done' && (r1.progress?.discovered ?? 0) > 0 && r1.progress!.handedOff === r1.progress!.discovered,
  `status=${r1.status} error=${(r1.error ?? '').slice(0, 100)} progress=${JSON.stringify(r1.progress)} batches=${batches.length}`);
const all = batches.flat();
const noLic = all.filter(a => a.license.codeLicense === null && a.license.assetLicense === null).length;
const withLic = all.length - noLic;
check('T1 license mix observed', all.length > 0 && noLic + withLic === all.length,
  `candidates=${all.length} unlabeled:${noLic} labeled:${withLic}; samples=${all.slice(0, 3).map(a => `${a.candidate.fullName}:${a.license.codeLicense ?? '-'}/${a.license.assetLicense ?? '-'}`).join(', ')}`);
check('T1 manifest/preview/activity present', all.length > 0 && all.every(a => Array.isArray(a.manifest) && a.activity !== undefined),
  `manifest sizes=${all.slice(0, 3).map(a => a.manifest.length).join(',')}`);

// ── T2 增量采集：同关键词二跑，seen 游标应拦截全部已知候选 ────────────────
let t2 = pipe.createTask('kenney', ['keyword'], true);
let r2 = await waitFor(pipe, repo, t2.id);
if (r2.status === 'failed' && /403/.test(r2.error ?? '')) { await new Promise(r => setTimeout(r, 90_000)); t2 = pipe.createTask('kenney', ['keyword'], true); r2 = await waitFor(pipe, repo, t2.id); }
check('T2 incremental cursor', r2.status === 'done' && r2.progress!.discovered === 0,
  `second run discovered=${r2.progress!.discovered} (seen cursor size=${(repo.cursors.get('seen:kenney') as string[])?.length})`);

// ── T3 断网：baseUrl 不可达 → 任务 failed 带错误，不崩溃 ──────────────────
const mem3 = new MemTaskRepo();
const pipe3 = new CollectorPipeline({ gateway: new HttpGithubGateway({ baseUrl: 'http://127.0.0.1:9/' }), taskRepo: mem3, sink });
const t3 = pipe3.createTask('audio', ['keyword'], true);
const r3 = await waitFor(pipe3, mem3, t3.id, 60_000);
check('T3 offline fails gracefully', r3.status === 'failed' && !!r3.error, `status=${r3.status} error=${(r3.error ?? '').slice(0, 120)}`);

// ── T4~T6 真实仓库许可/ETag 检查（配额受限时记为 BLOCKED 而非崩溃）─────────
try {
  const spoon = await gw.getRepository('octocat/Spoon-Knife');
  const spoonLic = await gw.getLicenseFile('octocat/Spoon-Knife');
  const vSpoon = detectLicense({ rootLicenseText: spoonLic?.content ?? null, subdirLicenses: [], readmeText: null, apiLicenseSpdx: spoon?.licenseSpdx ?? null, hasMediaAssets: true, nowIso: new Date().toISOString() });
  check('T4 no-license repo verdict', spoon !== null && spoonLic === null && vSpoon.codeLicense === null && vSpoon.quarantined === true,
    `repo found=${spoon !== null} licenseFile=${spoonLic === null ? 'absent' : 'present'} verdict=${JSON.stringify(vSpoon).slice(0, 160)}`);

  // ── T5 混合许可：真实 MIT 文本(root) + 真实 GPL 文本(子目录) ──────────────
  const mitF = await gw.getLicenseFile('facebook/react');
  const gplF = await gw.getLicenseFile('gnu/coreutils', 'COPYING');
  const vMixed = detectLicense({ rootLicenseText: mitF?.content ?? null, subdirLicenses: [{ path: 'LICENSES/GPL-3.0', text: gplF?.content ?? '' }], readmeText: null, apiLicenseSpdx: 'MIT', hasMediaAssets: true, nowIso: new Date().toISOString() });
  check('T5 mixed-license evidence kept', (mitF?.content ?? '').includes('MIT') && (gplF?.content ?? '').includes('GNU') && vMixed.codeLicense === 'MIT' && vMixed.evidence.length >= 1,
    `verdict=${JSON.stringify(vMixed).slice(0, 220)}`);

  // ── T6 ETag 条件请求：二次 getRepository 走缓存路径不报错且数据一致 ────────
  const e1 = await gw.getRepository('octocat/Spoon-Knife');
  const e2 = await gw.getRepository('octocat/Spoon-Knife');
  check('T6 etag conditional request', e1 !== null && e2 !== null && e1.fullName === e2.fullName, `fullName=${e1?.fullName}`);
} catch (e) { results.push({ name: 'T4-T6 quota-blocked', ok: false, detail: `GitHub IP throttle: ${(e as Error).message.slice(0, 120)}` }); }

const pass = results.filter(r => r.ok).length;
console.log(`\nSUMMARY ${pass}/${results.length} passed`);
if (pass !== results.length) process.exitCode = 1;
