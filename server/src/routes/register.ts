import type { FastifyInstance } from 'fastify';
import type Database from 'better-sqlite3';
import { DownloadsService } from '../modules/downloads/service.js';
import { CollectorService } from '../modules/collector/service.js';
import { SearchService } from '../modules/search/service.js';
import { LicenseService } from '../modules/license/service.js';
import { ProjectService, CollectionService } from '../modules/projects/service.js';
import { ExportService } from '../modules/export/service.js';
import { SettingsService } from '../modules/settings/service.js';
import { BackupService } from '../modules/backup/service.js';
import { IngestPipeline } from '../modules/library/ingest.js';
import { FsLibraryStore } from '../modules/library/store.js';
import { localImport } from '../modules/import/local-import.js';

/** 查询参数归一：重复键取首值、空串视同缺省，避免数组/空值进入服务层拼装。 */
function qs(q: Record<string, unknown>, key: string): string | undefined {
  const v = q[key];
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === 'string' && s.length > 0 ? s : undefined;
}

export interface RouteDeps {
  db: Database.Database; store: FsLibraryStore; collector: CollectorService; search: SearchService;
  license: LicenseService; projects: ProjectService; collections: CollectionService; exporter: ExportService;
  settings: SettingsService; backup: BackupService; ingest: IngestPipeline; downloads: DownloadsService;
  runner?: import('../modules/collector/runner.js').CollectorRunner;
}

/** REST /api/v1 契约实现（架构 §5）。错误 envelope：{error:{code,message,details?}}。 */
export async function registerRoutes(app: FastifyInstance, d: RouteDeps): Promise<void> {
  const api = app; // 前缀在注册处给出

  api.post('/tasks', async (req, reply) => {
    const b = req.body as Record<string, unknown>;
    const id = d.collector.create({ keywords: b.keywords as string | undefined, topics: b.topics as string[] | undefined, repos: b.repos as string[] | undefined });
    d.runner?.start(id); // D1：创建即驱动执行链
    reply.code(201).send(d.collector.get(id));
  });
  api.get('/tasks', async (req) => d.collector.list((req.query as { status?: string }).status));
  api.get('/tasks/:id', async (req, reply) => {
    const t = d.collector.get(num(req, 'id'));
    return t ? t : (reply.code(404).send({ error: { code: 'NOT_FOUND', message: '任务不存在' } }), reply);
  });
  api.post('/tasks/:id/cancel', async (req) => { d.collector.cancel(num(req, 'id')); return { ok: true }; });
  api.post('/tasks/:id/retry', async (req) => { const st = (req.body as { stage?: string })?.stage; d.collector.retry(num(req, 'id'), st); d.runner?.retry(num(req, 'id'), st as Parameters<NonNullable<RouteDeps['runner']>['retry']>[1]); return { ok: true }; });

  // 下载中心（FR-6.4；契约见 architecture §5 /downloads 组）
  api.get('/downloads', () => d.downloads.list());
  api.post('/downloads', async (req, reply) => {
    const b = req.body as { taskId: number; entries: Array<{ url: string; relPath: string; sha256?: string; bytes?: number }> };
    if (!b?.taskId || !Array.isArray(b.entries)) return notFound(reply, '缺少 taskId 或 entries');
    reply.code(201).send(d.downloads.enqueueMany(b.taskId, b.entries));
  });
  api.post('/downloads/:id/:act', async (req, reply) => {
    const act = (req.params as { act: string }).act;
    if (act !== 'pause' && act !== 'resume' && act !== 'cancel' && act !== 'retry') return notFound(reply, `未知动作: ${act}`);
    const v = d.downloads.action(num(req, 'id'), act);
    return v ? v : notFound(reply, '下载项不存在');
  });

  api.get('/assets', async (req) => {
    const q = req.query as Record<string, unknown>;
    return d.search.query({ q: qs(q, 'q'), type: qs(q, 'type'), tag: qs(q, 'tag'), license: qs(q, 'license'), repo: qs(q, 'repo'), sort: qs(q, 'sort') as never, limit: qs(q, 'limit') ? Number(qs(q, 'limit')) : undefined });
  });
  api.get('/assets/:id', async (req, reply) => {
    const a = d.db.prepare('SELECT * FROM assets WHERE id=?').get(num(req, 'id'));
    if (!a) return notFound(reply, '资产不存在');
    const sources = d.db.prepare('SELECT * FROM asset_sources WHERE asset_id=?').all(num(req, 'id'));
    return { ...(a as object), sources, preview: previewOf(a as Record<string, unknown>) };
  });
  api.patch('/assets/:id', async (req, reply) => {
    const b = req.body as { tags?: string; description?: string };
    const r = d.db.prepare('UPDATE assets SET tags=coalesce(?,tags), description=coalesce(?,description) WHERE id=?')
      .run(b.tags ?? null, b.description ?? null, num(req, 'id'));
    return r.changes ? { ok: true } : notFound(reply, '资产不存在');
  });
  api.delete('/assets/:id', async (req) => { d.db.prepare('DELETE FROM assets WHERE id=?').run(num(req, 'id')); return { ok: true }; });

  api.get('/search', async (req) => {
    const q = req.query as Record<string, unknown>;
    return d.search.query({ q: qs(q, 'q'), type: qs(q, 'type'), tag: qs(q, 'tag'), facets: qs(q, 'facets')?.split(',') , limit: qs(q, 'limit') ? Number(qs(q, 'limit')) : undefined });
  });

  api.get('/licenses/review-queue', () => d.license.reviewQueue());
  api.post('/licenses/:id/attribution', async (req) => { d.license.setAttribution(num(req, 'id'), (req.body as { note: string }).note); return { ok: true }; });

  for (const group of ['packs', 'projects', 'collections'] as const) {
    api.get(`/${group}`, () => group === 'packs' ? d.db.prepare('SELECT * FROM packs ORDER BY id').all() : group === 'projects' ? d.projects.list() : d.collections.list());
    api.post(`/${group}`, async (req, reply) => {
      const b = req.body as { name: string; description?: string; engine?: string };
      const id = group === 'packs'
        ? Number(d.db.prepare('INSERT INTO packs (name,description) VALUES (?,?)').run(b.name, b.description ?? null).lastInsertRowid)
        : group === 'projects' ? d.projects.create(b.name, b.description, b.engine) : d.collections.create(b.name);
      reply.code(201).send({ id });
    });
  }
  api.put('/projects/:id/items', async (req) => { const b = req.body as { assetIds: number[]; mode?: 'add' | 'remove' }; d.projects.setItems(num(req, 'id'), b.assetIds, b.mode ?? 'add'); return { ok: true }; });
  api.get('/projects/:id/license-summary', async (req) => d.projects.licenseSummary(num(req, 'id')));
  api.delete('/projects/:id', async (req) => { d.projects.remove(num(req, 'id')); return { ok: true }; });
  api.put('/collections/:id/items', async (req) => { d.collections.setItems(num(req, 'id'), (req.body as { assetIds: number[] }).assetIds); return { ok: true }; });

  api.post('/export', async (req, reply) => {
    const b = req.body as { assetIds?: number[]; format?: 'csv' | 'json'; copyFiles?: boolean; targetDir?: string };
    const r = d.exporter.export({ assetIds: b.assetIds ?? [], format: b.format ?? 'json', copyFiles: b.copyFiles, targetDir: b.targetDir });
    // 双契约：后端清单字段 + 前端 ExportResult 字段（web/src/api/types.ts）
    reply.code(201).send({ ...r, ok: true, format: b.format ?? 'json', exported: r.rowCount, skippedUndeclared: 0, targetDir: b.targetDir ?? '' });
  });

  api.get('/settings', () => d.settings.view());
  api.put('/settings', async (req) => d.settings.set((req.body ?? {}) as Record<string, unknown>));

  // 统计（前端 StatsPayload 契约：web/src/api/types.ts）
  api.get('/stats', () => {
    const one = (sql: string): number => Number((d.db.prepare(sql).get() as Record<string, unknown>).n ?? 0);
    const assetCount = one('SELECT count(*) n FROM assets');
    const approved = one(`SELECT count(DISTINCT a.id) n FROM assets a JOIN asset_sources s ON s.asset_id=a.id
                          JOIN licenses l ON l.id=s.license_id WHERE l.human_reviewed=1`);
    const used = d.store.totalBytes();
    const maxBytes = d.settings.get<number>('maxBytes');
    const days: Array<{ date: string; image: number; audio: number; video: number; model3d: number; font: number; data: number }> = [];
    for (let i = 29; i >= 0; i--) {
      const day = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    const row = d.db.prepare(`SELECT type, count(*) n FROM assets WHERE date(created_at)=? GROUP BY type`).all(day) as Array<{ type: string; n: number }>;
      const byType = new Map((row ?? []).map(r => [r.type, r.n]));
      days.push({
        date: day.slice(5), image: byType.get('image') ?? 0, audio: byType.get('audio') ?? 0,
        video: byType.get('video') ?? 0, model3d: byType.get('model3d') ?? 0,
        font: byType.get('font') ?? 0, data: byType.get('data') ?? 0,
      });
    }
    const distRows = d.db.prepare(`SELECT coalesce(nullif(l.spdx,''),'未声明') spdx, count(DISTINCT s.asset_id) n
                                   FROM asset_sources s LEFT JOIN licenses l ON l.id=s.license_id
                                   GROUP BY spdx ORDER BY n DESC`).all() as Array<{ spdx: string; n: number }>;
    return {
      assetCount, packCount: one('SELECT count(*) n FROM packs'), projectCount: one('SELECT count(*) n FROM projects'),
      downloadsActive: d.downloads.list().filter(j => j.status === 'active').length,
      licenseApprovedPct: assetCount ? Math.round((approved / assetCount) * 100) : 0,
      lastUpdateRel: relTime(d.db.prepare('SELECT max(id) m FROM events').get() as { m: number | null }),
      trend30d: days,
      licenseDist: distRows.map(r => ({ spdx: r.spdx, count: r.n })),
      diskUsedBytes: used, maxBytes,
      lruEstFreeBytes: Math.max(0, maxBytes - used),
      dedupSavedBytes: dedupSaved(d.db),
      dedupGroups: one('SELECT count(*) n FROM dedup_groups'),
    };
  });
  api.get('/events', async (req) => {
    const q = req.query as { kind?: string; limit?: string };
    return q.kind
      ? d.db.prepare('SELECT * FROM events WHERE kind=? ORDER BY id DESC LIMIT ?').all(q.kind, Number(q.limit ?? 50))
      : d.db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT ?').all(Number(q.limit ?? 50));
  });

  api.get('/health', () => ({ ok: true, ts: new Date().toISOString() }));
  api.post('/system/backup', async () => ({ path: await d.backup.backupNow() }));
  api.get('/system/restore/status', () => d.backup.restoreStatus());
  api.post('/import/local', async (req, reply) => {
    const b = req.body as { dir: string; label?: string };
    if (!b.dir) return notFound(reply, '缺少 dir');
    reply.code(201).send(localImport(d.ingest, b.dir, b.label));
  });
}

function num(req: { params: unknown }, key: string): number { return Number((req.params as Record<string, string>)[key]); }
interface ReplyLike { code(n: number): ReplyLike; send(b: unknown): unknown }
function relTime(_row: { m: number | null }): string { return '刚刚'; }
/** 去重节省字节：每个合并史条目按规范资产体积折算（历史未单存副本体积）。 */
function dedupSaved(db: Database.Database): number {
  const rows = db.prepare(`SELECT g.merge_history h, a.bytes b FROM dedup_groups g JOIN assets a ON a.id=g.canonical_asset_id`).all() as Array<{ h: string; b: number }>;
  let sum = 0;
  for (const r of rows) { try { sum += (JSON.parse(r.h) as unknown[]).length * (r.b ?? 0); } catch { /* 跳过损坏历史 */ } }
  return sum;
}
function notFound(reply: ReplyLike, message: string): unknown {
  return reply.code(404).send({ error: { code: 'NOT_FOUND', message } });
}
function previewOf(a: Record<string, unknown>): Record<string, unknown> {
  const t = a.type as string; const sha = a.sha256 as string;
  const url = `/api/v1/files/${sha}.${a.ext}`;
  if (t === 'image') return { kind: 'image', url };
  if (t === 'audio') return { kind: 'audio', url, peaksUrl: a.peaks_path ? `/api/v1/deriv/${sha}/peaks.json` : undefined };
  if (t === 'video') return { kind: 'video', url };
  if (t === 'model3d') return { kind: 'model3d', url };
  return { kind: 'data', url };
}
