import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { openDatabase } from '../server/adapters/sqlite/db.js';
import { FsLibraryStore } from '../server/src/modules/library/store.js';
import { IngestPipeline } from '../server/src/modules/library/ingest.js';
import { SearchService } from '../server/src/modules/search/service.js';
import { ExportService } from '../server/src/modules/export/service.js';
import { LicenseService } from '../server/src/modules/license/service.js';
import { detectSpdx } from '../server/src/modules/license/service.js';
import { EventBus } from '../server/src/core/events.js';

let db: Database.Database; let dir: string; let store: FsLibraryStore;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-se-'));
  db = openDatabase(path.join(dir, 'hub.db'));
  store = new FsLibraryStore(path.join(dir, 'library'));
});
function seed(name: string, data: string, tags = ''): number {
  const p = path.join(dir, name); fs.writeFileSync(p, data);
  const pipe = new IngestPipeline(db, store, new EventBus());
  return pipe.ingest({ filePath: p, name, relPath: name, tags, source: { repoFullName: 'o/r', repoSha: 's', sourceUrl: 'u', pathInRepo: name } }).assetId;
}

describe('检索', () => {
  it('FTS trigram 中文子串命中 + facet 计数', () => {
    seed('古风UI.png', 'x'); seed('现代UI.png', 'y');
    const s = new SearchService(db);
    const r = s.query({ q: '古风', facets: ['type'] });
    expect(r.items.length).toBe(1);
    expect(r.facets.type.image).toBeGreaterThanOrEqual(1);
  });
  it('多条件筛选：type+tag', () => {
    seed('a.png', '1', 'pixel'); seed('b.mp3', '2', 'music');
    const s = new SearchService(db);
    const r = s.query({ type: 'image', tag: 'pixel' });
    expect(r.items.length).toBe(1);
  });
});

describe('许可识别与导出', () => {
  it('SPDX 识别', () => {
    expect(detectSpdx('MIT License\n\nPermission is hereby granted')).toBe('MIT');
    expect(detectSpdx('random text')).toBeNull();
  });
  it('导出 csv 清单含许可列；未声明不计入可商用', () => {
    const id1 = seed('a.png', '1');
    const lic = new LicenseService(db, path.join(dir, 'lic'), new EventBus());
    const lid = lic.register('MIT License', 'repo');
    db.prepare('UPDATE asset_sources SET license_id=? WHERE asset_id=?').run(lid, id1);
    const ex = new ExportService(db, store, new EventBus());
    const r = ex.export({ assetIds: [id1], format: 'csv', targetDir: path.join(dir, 'out') });
    expect(r.rowCount).toBe(1); expect(r.commercialCount).toBe(1);
    const csv = fs.readFileSync(r.manifestPath, 'utf8');
    expect(csv).toContain('spdxs'); expect(csv).toContain('MIT');
  });
});
