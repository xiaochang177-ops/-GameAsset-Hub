// t12 集成测试：任务从 queued 驱动到终态（D1）+ events 落库（D4）。
// 假 Gateway/假 fetcher，零网络。覆盖：执行链、取消语义、事件表写入、崩溃恢复不回归。

import t from 'node:test';
import a from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../server/adapters/sqlite/db.js';
import { EventBus } from '../../server/src/core/events.js';
import { CollectorService } from '../../server/src/modules/collector/service.js';
import { CollectorRunner } from '../../server/src/modules/collector/runner.js';
import { DownloadsService } from '../../server/src/modules/downloads/service.js';
import { IngestPipeline } from '../../server/src/modules/library/ingest.js';
import { FsLibraryStore } from '../../server/src/modules/library/store.js';
import type { GithubGateway, SearchPage, ReadmeFile } from '../../server/src/core/ports/github-gateway.js';
import type { RepoSummary, TreeEntry } from '../../server/src/core/types.js';

function repo(fullName: string): RepoSummary {
  return {
    fullName, description: null, stars: 10, forks: 1, topics: [], language: null,
    pushedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    htmlUrl: `https://github.com/${fullName}`, sizeKb: 100, licenseSpdx: 'MIT',
    isFork: false, defaultBranch: 'main', archived: false,
  };
}
const blob = (p: string, size: number): TreeEntry => ({ path: p, mode: '100644', type: 'blob', size, sha: 's' });

class FakeGateway implements GithubGateway {
  get supportsCodeSearch() { return false; }
  async searchRepositories(_q: string, _o: { page?: number } = {}): Promise<SearchPage> {
    return { items: [repo('o/art')], totalCount: 1, incompleteResults: false };
  }
  async searchReadmeMentions(): Promise<string[]> { return []; }
  async getRepository(fn: string) { return fn === 'o/art' ? repo(fn) : null; }
  async getReadme(): Promise<ReadmeFile | null> { return null; }
  async getLicenseFile(fn: string): Promise<ReadmeFile | null> {
    return fn === 'o/art' ? { path: 'LICENSE', content: 'MIT License\nPermission is hereby granted...' } : null;
  }
  async getTreeRecursive(fn: string) {
    return fn === 'o/art' ? { entries: [blob('assets/sprite.png', 2048)], truncated: false } : null;
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-t12-'));
const db = openDatabase(path.join(tmp, 'hub.db'));
const bus = new EventBus();
bus.on(e => { try { db.prepare('INSERT INTO events (kind, payload) VALUES (?,?)').run(e.kind, JSON.stringify(e.payload ?? {})); } catch { /* CHECK 外主题不阻断 */ } });
const store = new FsLibraryStore(path.join(tmp, 'library'));
const ingest = new IngestPipeline(db, store, bus);
const downloads = new DownloadsService(path.join(tmp, 'cache'), bus, 2, async (_url, destTmp) => {
  fs.writeFileSync(destTmp, Buffer.from('89504e470d0a1a0a'.repeat(256), 'hex')); // 伪 PNG 字节（2048B，与 manifest size 一致）
});
const collector = new CollectorService(db, bus);
const runner = new CollectorRunner({ db, bus, gateway: new FakeGateway(), downloads, ingest, cacheDir: path.join(tmp, 'cache') });

async function waitStatus(id: number, want: string, ms = 5000): Promise<string> {
  const t0 = Date.now();
  for (;;) {
    const row = db.prepare('SELECT status FROM tasks WHERE id=?').get(id) as { status: string } | undefined;
    if (!row) throw new Error('任务行丢失');
    if (row.status === want) return row.status;
    if (Date.now() - t0 > ms) throw new Error(`超时：期望 ${want} 实得 ${row.status}`);
    await new Promise(r => setTimeout(r, 25));
  }
}

t('D1：POST /tasks 等价路径 queued→done，下载与入库被驱动', { timeout: 10000 }, async () => {
  const id = collector.create({ keywords: 'pixel art' });
  a.equal((db.prepare('SELECT status FROM tasks WHERE id=?').get(id) as { status: string }).status, 'queued');
  runner.start(id);
  a.equal(await waitStatus(id, 'done'), 'done');
  a.ok(downloads.list().length >= 1, '候选清单应交接给下载队列');
});

t('D4：events 表收到管线/下载主题事件', { timeout: 12000 }, async () => {
  const t0 = Date.now();
  let kinds: string[] = [];
  for (;;) {
    kinds = (db.prepare('SELECT DISTINCT kind FROM events').all() as Array<{ kind: string }>).map(r => r.kind);
    if (kinds.includes('download.done')) break;
    if (Date.now() - t0 > 8000) break;
    await new Promise(r => setTimeout(r, 50));
  }
  a.ok(kinds.includes('task.state'), `缺 task.state：${kinds.join(',')}`);
  a.ok(kinds.includes('download.done'), `缺 download.done：${kinds.join(',')}`);
});

t('取消语义：cancel 后管线检查点收敛 cancelled', { timeout: 10000 }, async () => {
  const id = collector.create({ keywords: 'tileset' });
  runner.start(id);
  collector.cancel(id);
  await waitStatus(id, 'cancelled');
});

t('崩溃恢复：非终态残留不阻断新任务', { timeout: 10000 }, async () => {
  const id = collector.create({ keywords: 'crash' });
  db.prepare("UPDATE tasks SET status='scanning' WHERE id=?").run(id); // 模拟崩溃残留
  const recovered = collector.crashRecover();
  a.ok(recovered >= 1);
  const id2 = collector.create({ keywords: 'after-crash' });
  runner.start(id2);
  a.equal(await waitStatus(id2, 'done'), 'done');
});
