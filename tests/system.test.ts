import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { openDatabase } from '../server/adapters/sqlite/db.js';
import { SettingsService } from '../server/src/modules/settings/service.js';
import { BackupService } from '../server/src/modules/backup/service.js';
import { CollectorService } from '../server/src/modules/collector/service.js';
import { EventBus } from '../server/src/core/events.js';
import { localImport } from '../server/src/modules/import/local-import.js';
import { IngestPipeline } from '../server/src/modules/library/ingest.js';
import { FsLibraryStore } from '../server/src/modules/library/store.js';

let db: Database.Database; let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-sys-')); db = openDatabase(path.join(dir, 'hub.db')); });

describe('设置', () => {
  it('默认值 + 写读回显（Token/存储路径/代理/并发）', () => {
    const bus = new EventBus(); const s = new SettingsService(db, bus);
    expect(s.get<number>('maxBytes')).toBe(40 * 1024 ** 3);
    s.set({ githubToken: 'tok', proxy: 'http://p:1', concurrency: 4, libraryRoot: 'D:\\lib' });
    expect(s.get<string>('githubToken')).toBe('tok');
    expect(s.get<string>('proxy')).toBe('http://p:1');
    expect(s.get<number>('concurrency')).toBe(4);
  });
});

describe('备份恢复', () => {
  it('在线备份生成文件、保留策略、integrity ok', async () => {
    const b = new BackupService(db, path.join(dir, 'hub.db'), path.join(dir, 'backups'));
    const p = await b.backupNow();
    expect(fs.existsSync(p)).toBe(true);
    expect(b.integrityCheck()).toBe(true);
    for (let i = 0; i < 9; i++) await b.backupNow();
    expect(b.list().length).toBeLessThanOrEqual(7);
    expect(b.restoreStatus().integrityOk).toBe(true);
  });
});

describe('采集任务编排', () => {
  it('创建→转移→取消→重试；崩溃恢复标 failed', () => {
    const c = new CollectorService(db, new EventBus());
    const id = c.create({ keywords: 'pixel art' });
    c.transition(id, 'scanning'); c.transition(id, 'downloading');
    c.cancel(id);
    expect((c.get(id) as { status: string }).status).toBe('cancelled');
    c.retry(id);
    expect((c.get(id) as { status: string }).status).toBe('queued');
    c.cancel(id); // 回到终态，crashRecover 只应拾起 id2
    const id2 = c.create({ repos: ['a/b'] });
    c.transition(id2, 'scanning'); c.transition(id2, 'downloading'); c.transition(id2, 'unpacking'); c.transition(id2, 'classifying'); c.transition(id2, 'ingesting');
    expect(c.crashRecover()).toBe(1);
    expect((c.get(id2) as { status: string }).status).toBe('failed');
  });
});

describe('本地导入', () => {
  it('遍历目录入库并保留结构，跳过可执行与隐藏文件', () => {
    const srcDir = path.join(dir, 'src');
    fs.mkdirSync(path.join(srcDir, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'top.png'), 'T');
    fs.writeFileSync(path.join(srcDir, 'sub', 'deep.jpg'), 'J');
    fs.writeFileSync(path.join(srcDir, 'run.exe'), 'E');
    fs.writeFileSync(path.join(srcDir, '.hidden'), 'H');
    const pipe = new IngestPipeline(db, new FsLibraryStore(path.join(dir, 'lib')), new EventBus());
    const r = localImport(pipe, srcDir, 'local');
    expect(r.imported).toBe(2); expect(r.skipped).toBe(2);
    const rels = (db.prepare('SELECT rel_path r FROM assets ORDER BY r').all() as Array<{ r: string }>).map(x => x.r);
    expect(rels).toEqual(['sub/deep.jpg', 'top.png']);
  });
});
