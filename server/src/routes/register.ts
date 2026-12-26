import type { FastifyInstance } from 'fastify';
import type Database from 'better-sqlite3';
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

export interface RouteDeps {
  db: Database.Database; store: FsLibraryStore; collector: CollectorService; search: SearchService;
  license: LicenseService; projects: ProjectService; collections: CollectionService; exporter: ExportService;
  settings: SettingsService; backup: BackupService; ingest: IngestPipeline;
}

/** REST /api/v1 契约实现（架构 §5）。错误 envelope：{error:{code,message,details?}}。 */
export async function registerRoutes(app: FastifyInstance, d: RouteDeps): Promise<void> {
  const api = app; // 前缀在注册处给出

  api.post('/tasks', async (req, reply) => {
    const b = req.body as Record<string, unknown>;
    const id = d.collector.create({ keywords: b.keywords as string | undefined, topics: b.topics as string[] | undefined, repos: b.repos as string[] | undefined });
    reply.code(201).send(d.collector.get(id));
  });
  api.get('/tasks', async (req) => d.collector.list((req.query as { status?: string }).status));
  api.get('/tasks/:id', async (req, reply) => {
    const t = d.collector.get(num(req, 'id'));
    return t ? t : (reply.code(404).send({ error: { code: 'NOT_FOUND', message: '任务不存在' } }), reply);
  });
  api.post('/tasks/:id/cancel', async (req) => { d.collector.cancel(num(req, 'id')); return { ok: true }; });
  api.post('/tasks/:id/retry', async (req) => { d.collector.retry(num(req, 'id'), (req.body as { stage?: string })?.stage); return { ok: true }; });

  api.get('/assets', async (req) => {
    const q = req.query as Record<string, string>;
    return d.search.query({ q: q.q, type: q.type, tag: q.tag, license: q.license, repo: q.repo, sort: q.sort as never, limit: q.limit ? Number(q.limit) : undefined });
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
    const q = req.query as Record<string, string>;
    return d.search.query({ q: q.q, type: q.type, tag: q.tag, facets: q.facets ? q.facets.split(',') : undefined, limit: q.limit ? Number(q.limit) : undefined });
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
    reply.code(201).send(r);
  });

  api.get('/settings', () => d.settings.all());
  api.put('/settings', async (req) => d.settings.set(req.body as Record<string, unknown>));

  api.get('/stats', () => {
    const n = (sql: string) => (d.db.prepare(sql).get() as { n: number }).n;
    return {
      assets: n('SELECT count(*) n FROM assets'), tasks: n('SELECT count(*) n FROM tasks'),
      projects: n('SELECT count(*) n FROM projects'), packs: n('SELECT count(*) n FROM packs'),
      licenses: n('SELECT count(*) n FROM licenses'), bytes: n('SELECT coalesce(sum(bytes),0) n FROM assets'),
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
