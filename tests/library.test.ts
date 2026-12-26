import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { openDatabase } from '../server/adapters/sqlite/db.js';
import { FsLibraryStore } from '../server/src/modules/library/store.js';
import { IngestPipeline } from '../server/src/modules/library/ingest.js';
import { CapacityGovernor } from '../server/src/modules/library/lru.js';
import { EventBus } from '../server/src/core/events.js';

let db: Database.Database; let store: FsLibraryStore; let bus: EventBus; let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-lib-'));
  db = openDatabase(path.join(dir, 'hub.db'));
  store = new FsLibraryStore(path.join(dir, 'library'));
  bus = new EventBus();
});

function mkfile(name: string, data: string): string {
  const p = path.join(dir, name); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); return p;
}
const src = (repo = 'o/r') => ({ repoFullName: repo, repoSha: 'abc', sourceUrl: `https://github.com/${repo}`, pathInRepo: 'assets/x.png' });

describe('入库管线', () => {
  it('首次入库写对象+登记来源+dedup组', () => {
    const pipe = new IngestPipeline(db, store, bus);
    const r = pipe.ingest({ filePath: mkfile('f1.png', 'AAA'), name: 'f1.png', relPath: 'assets/f1.png', source: src() });
    expect(r.deduped).toBe(false);
    expect(store.exists(r.sha256, 'png')).toBe(true);
    expect((db.prepare('SELECT count(*) n FROM dedup_groups').get() as { n: number }).n).toBe(1);
  });
  it('同内容二次入库精确去重：不复制、记合并史、发事件', () => {
    const pipe = new IngestPipeline(db, store, bus);
    const a = pipe.ingest({ filePath: mkfile('f1.png', 'AAA'), name: 'f1.png', relPath: 'a', source: src('o/r') });
    const events: string[] = []; bus.on(e => events.push(e.kind));
    const b = pipe.ingest({ filePath: mkfile('f2.png', 'AAA'), name: 'f2.png', relPath: 'b', source: src('o/other') });
    expect(b.deduped).toBe(true); expect(b.assetId).toBe(a.assetId);
    expect(events).toContain('dedup_merge');
    const hist = JSON.parse((db.prepare('SELECT merge_history h FROM dedup_groups').get() as { h: string }).h);
    expect(hist.length).toBe(1);
  });
  it('保留原始相对目录结构(rel_path)', () => {
    const pipe = new IngestPipeline(db, store, bus);
    pipe.ingest({ filePath: mkfile('deep/dir/x.png', 'Z'), name: 'x.png', relPath: 'deep/dir/x.png', source: src() });
    const row = db.prepare('SELECT rel_path r FROM assets').get() as { r: string };
    expect(row.r).toBe('deep/dir/x.png');
  });
});

describe('容量治理 LRU', () => {
  it('超限先清派生物，再清最久未访问；项目引用豁免', () => {
    const pipe = new IngestPipeline(db, store, bus);
    const gov = new CapacityGovernor(db, store, bus);
    const a = pipe.ingest({ filePath: mkfile('a.png', 'A'.repeat(100)), name: 'a.png', relPath: 'a', source: src() });
    const b = pipe.ingest({ filePath: mkfile('b.png', 'B'.repeat(100)), name: 'b.png', relPath: 'b', source: src() });
    db.prepare('UPDATE assets SET last_accessed_at=? WHERE id=?').run('2020-01-01', a.assetId); // a 更旧
    db.prepare("INSERT INTO projects (name) VALUES ('p')").run();
    db.prepare('INSERT INTO project_items (project_id, asset_id) VALUES (1,?)').run(b.assetId); // b 被项目引用
    const r = gov.enforce(50, true); // 上限远小于总量
    expect(r.objects).toBe(1);
    expect((db.prepare('SELECT count(*) n FROM assets').get() as { n: number }).n).toBe(1); // 只剩 b
    expect(store.exists(a.sha256, 'png')).toBe(false);
  });
  it('cleanupEnabled=false 时只告警不清理', () => {
    const pipe = new IngestPipeline(db, store, bus);
    pipe.ingest({ filePath: mkfile('a.png', 'A'.repeat(100)), name: 'a.png', relPath: 'a', source: src() });
    const events: string[] = []; new EventBus(); 
    const gov = new CapacityGovernor(db, store, bus);
    bus.on(e => events.push(JSON.stringify(e.payload)));
    const r = gov.enforce(10, false);
    expect(r.skipped).toBe(true);
    expect((db.prepare('SELECT count(*) n FROM assets').get() as { n: number }).n).toBe(1);
  });
});
