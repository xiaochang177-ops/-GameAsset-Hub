// t15 回归缺陷修复证明：RA 终态取消语义、RB 失败重试重执行、OC-1 HTTP 搜索关键词。
// 真 HTTP 层（fastify.inject）+ 真服务装配，假 Gateway 零网络。

import t from 'node:test';
import a from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { openDatabase } from '../../server/adapters/sqlite/db.js';
import { EventBus } from '../../server/src/core/events.js';
import { installErrorEnvelope } from '../../server/src/core/errors.js';
import { registerRoutes } from '../../server/src/routes/register.js';
import { CollectorService } from '../../server/src/modules/collector/service.js';
import { CollectorRunner } from '../../server/src/modules/collector/runner.js';
import { SearchService } from '../../server/src/modules/search/service.js';
import { LicenseService } from '../../server/src/modules/license/service.js';
import { ProjectService, CollectionService } from '../../server/src/modules/projects/service.js';
import { ExportService } from '../../server/src/modules/export/service.js';
import { SettingsService } from '../../server/src/modules/settings/service.js';
import { BackupService } from '../../server/src/modules/backup/service.js';
import { IngestPipeline } from '../../server/src/modules/library/ingest.js';
import { FsLibraryStore } from '../../server/src/modules/library/store.js';
import { DownloadsService } from '../../server/src/modules/downloads/service.js';
import type { GithubGateway, SearchPage, ReadmeFile } from '../../server/src/core/ports/github-gateway.js';
import type { RepoSummary } from '../../server/src/core/types.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-t15-'));
const dbPath = path.join(tmp, 'hub.db');
const db = openDatabase(dbPath);
const bus = new EventBus();
const store = new FsLibraryStore(path.join(tmp, 'library'));
const collector = new CollectorService(db, bus);

class FakeGateway implements GithubGateway {
  get supportsCodeSearch() { return false; }
  async searchRepositories(): Promise<SearchPage> {
    return { items: [{ fullName: 'o/x', description: null, stars: 1, forks: 0, topics: [], language: null, pushedAt: '2026-12-01T00:00:00Z', updatedAt: '', htmlUrl: '', sizeKb: 1, licenseSpdx: 'MIT', isFork: false, defaultBranch: 'main', archived: false } as RepoSummary], totalCount: 1, incompleteResults: false };
  }
  async searchReadmeMentions(): Promise<string[]> { return []; }
  async getRepository() { return null; }
  async getReadme(): Promise<ReadmeFile | null> { return null; }
  async getLicenseFile() { return null; }
  async getTreeRecursive() { return null; }
}

const downloads = new DownloadsService(path.join(tmp, 'cache'), bus);
const runner = new CollectorRunner({ db, bus, gateway: new FakeGateway(), downloads, ingest: new IngestPipeline(db, store, bus), cacheDir: path.join(tmp, 'cache') });

const app = Fastify();
installErrorEnvelope(app);
await app.register(registerRoutes, {
  prefix: '/api/v1', db, store, collector,
  search: new SearchService(db),
  license: new LicenseService(db, path.join(tmp, 'lic'), bus),
  projects: new ProjectService(db),
  collections: new CollectionService(db),
  exporter: new ExportService(db, store, bus),
  settings: new SettingsService(db, bus),
  backup: new BackupService(db, dbPath, path.join(tmp, 'backups')),
  ingest: new IngestPipeline(db, store, bus),
  downloads, runner,
});
await app.ready();

t('RA：重复 cancel 幂等成功；终态(done) cancel 返 409 CONFLICT', async () => {
  const id = collector.create({ keywords: 'ra' });
  const r1 = await app.inject({ method: 'POST', url: `/api/v1/tasks/${id}/cancel` });
  a.equal(r1.statusCode, 200);
  const r2 = await app.inject({ method: 'POST', url: `/api/v1/tasks/${id}/cancel` });
  a.equal(r2.statusCode, 200, '重复取消应幂等成功');
  db.prepare("UPDATE tasks SET status='done' WHERE id=?").run(id);
  const r3 = await app.inject({ method: 'POST', url: `/api/v1/tasks/${id}/cancel` });
  a.equal(r3.statusCode, 409);
  a.equal((r3.json() as { error: { code: string } }).error.code, 'CONFLICT');
});

t('RB：failed 任务 retry 不 500 且重新执行到终态', async () => {
  const id = collector.create({ keywords: 'rb' });
  db.prepare("UPDATE tasks SET status='failed', error='boom' WHERE id=?").run(id);
  const r = await app.inject({ method: 'POST', url: `/api/v1/tasks/${id}/retry`, payload: {} });
  a.equal(r.statusCode, 200);
  const t0 = Date.now();
  let st = '';
  for (;;) {
    st = (db.prepare('SELECT status FROM tasks WHERE id=?').get(id) as { status: string }).status;
    if (st === 'done' || st === 'cancelled' || Date.now() - t0 > 5000) break;
    await new Promise(res => setTimeout(res, 25));
  }
  a.equal(st, 'done', `重试后应重执行到 done，实得 ${st}`);
});

t('OC-1：HTTP /search 中文关键词不再 422', async () => {
  const r = await app.inject({ method: 'GET', url: '/api/v1/search?q=' + encodeURIComponent('像素艺术') });
  a.equal(r.statusCode, 200);
  const r2 = await app.inject({ method: 'GET', url: '/api/v1/assets?q=' + encodeURIComponent('tileset') });
  a.equal(r2.statusCode, 200);
});
