import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { FsLibraryStore } from '../library/store.js';
import { EventBus } from '../../core/events.js';

export interface ExportOpts { assetIds: number[]; format: 'csv' | 'json'; copyFiles?: boolean; targetDir?: string }

/** 批量导出（FR-6.11 / AC-6.11.1）：版权证据包 = 清单(csv/json) + 可选实体文件；未声明许可资产标记 UNDECLARED 且不计入可商用。 */
export class ExportService {
  constructor(private db: Database.Database, private store: FsLibraryStore, private bus: EventBus) {}

  export(opts: ExportOpts): { manifestPath: string; rowCount: number; commercialCount: number } {
    const ids = opts.assetIds.length ? opts.assetIds : this.db.prepare('SELECT id FROM assets').all().map(r => (r as { id: number }).id);
    const placeholders = ids.map(() => '?').join(',');
    const rows = this.db.prepare(
      `SELECT a.*, group_concat(distinct s.repo_full_name) repos,
              group_concat(distinct coalesce(l.spdx,'UNDECLARED')) spdxs,
              max(CASE WHEN l.attribution_note IS NOT NULL THEN 1 ELSE 0 END) needsAttribution
       FROM assets a LEFT JOIN asset_sources s ON s.asset_id=a.id LEFT JOIN licenses l ON l.id=s.license_id
       WHERE a.id IN (${placeholders}) GROUP BY a.id`).all(...ids) as Array<Record<string, any>>;

    const dir = opts.targetDir ?? path.join(process.cwd(), 'data', 'exports');
    fs.mkdirSync(dir, { recursive: true });
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const manifestPath = path.join(dir, `export-${ts}.${opts.format}`);

    if (opts.format === 'json') {
      fs.writeFileSync(manifestPath, JSON.stringify(rows, null, 2));
    } else {
      const cols = ['id', 'sha256', 'name', 'ext', 'type', 'bytes', 'tags', 'rel_path', 'repos', 'spdxs', 'needsAttribution'];
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const lines = [cols.join(',')];
      for (const r of rows) lines.push(cols.map(c => esc(r[c])).join(','));
      fs.writeFileSync(manifestPath, lines.join('\r\n'));
    }

    if (opts.copyFiles) {
      const filesDir = path.join(dir, `files-${ts}`);
      fs.mkdirSync(filesDir, { recursive: true });
      for (const r of rows) {
        const src = this.store.objectPath(r.sha256 as string, r.ext as string);
        if (fs.existsSync(src)) fs.copyFileSync(src, path.join(filesDir, `${r.sha256}.${r.ext}`));
      }
    }

    const commercialCount = rows.filter(r => String(r.spdxs ?? '').split(',').some(s => s && s !== 'UNDECLARED')).length;
    this.bus.emit({ kind: 'export', payload: { count: rows.length, format: opts.format, manifestPath } });
    return { manifestPath, rowCount: rows.length, commercialCount };
  }
}
