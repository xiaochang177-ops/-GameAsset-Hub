import type Database from 'better-sqlite3';

/** 项目与集合（FR-6.10）：引用计数存储 = project_items/collection_items 关联表；许可聚合摘要。 */
export class ProjectService {
  constructor(private db: Database.Database) {}

  create(name: string, description?: string, engine?: string): number {
    return Number(this.db.prepare('INSERT INTO projects (name,description,engine) VALUES (?,?,?)').run(name, description ?? null, engine ?? null).lastInsertRowid);
  }
  list(): unknown[] { return this.db.prepare('SELECT * FROM projects ORDER BY id').all(); }
  get(id: number): unknown { return this.db.prepare('SELECT * FROM projects WHERE id=?').get(id); }
  remove(id: number): void { this.db.prepare('DELETE FROM project_items WHERE project_id=?').run(id); this.db.prepare('DELETE FROM projects WHERE id=?').run(id); }

  setItems(id: number, assetIds: number[], mode: 'add' | 'remove' = 'add'): void {
    if (mode === 'remove') {
      const stmt = this.db.prepare('DELETE FROM project_items WHERE project_id=? AND asset_id=?');
      for (const a of assetIds) stmt.run(id, a);
    } else {
      const stmt = this.db.prepare('INSERT OR IGNORE INTO project_items (project_id, asset_id) VALUES (?,?)');
      for (const a of assetIds) stmt.run(id, a);
    }
  }
  items(id: number): unknown[] { return this.db.prepare('SELECT a.* FROM project_items pi JOIN assets a ON a.id=pi.asset_id WHERE pi.project_id=?').all(id); }

  /** 引用计数：资产被多少项目引用（LRU 豁免依据）。 */
  refCount(assetId: number): number {
    return (this.db.prepare('SELECT count(*) n FROM project_items WHERE asset_id=?').get(assetId) as { n: number }).n;
  }

  /** 许可摘要（AC-6.10.2）：按 SPDX 聚合 + "需署名"计数。 */
  licenseSummary(id: number): Record<string, unknown> {
    const rows = this.db.prepare(
      `SELECT coalesce(l.spdx,'UNDECLARED') spdx, count(DISTINCT a.id) n,
              sum(CASE WHEN l.attribution_note IS NOT NULL THEN 1 ELSE 0 END) attribution
       FROM project_items pi JOIN assets a ON a.id=pi.asset_id
       LEFT JOIN asset_sources s ON s.asset_id=a.id LEFT JOIN licenses l ON l.id=s.license_id
       WHERE pi.project_id=? GROUP BY spdx`).all(id) as Array<Record<string, unknown>>;
    const bySpdx: Record<string, number> = {}; let needAttribution = 0;
    for (const r of rows) { bySpdx[r.spdx as string] = r.n as number; needAttribution += r.attribution as number; }
    return { bySpdx, needAttribution };
  }
}

export class CollectionService {
  constructor(private db: Database.Database) {}
  create(name: string): number { return Number(this.db.prepare('INSERT INTO collections (name) VALUES (?)').run(name).lastInsertRowid); }
  list(): unknown[] { return this.db.prepare('SELECT * FROM collections ORDER BY id').all(); }
  setItems(id: number, assetIds: number[]): void {
    this.db.prepare('DELETE FROM collection_items WHERE collection_id=?').run(id);
    const stmt = this.db.prepare('INSERT OR IGNORE INTO collection_items (collection_id, asset_id) VALUES (?,?)');
    for (const a of assetIds) stmt.run(id, a);
  }
  items(id: number): unknown[] { return this.db.prepare('SELECT a.* FROM collection_items ci JOIN assets a ON a.id=ci.asset_id WHERE ci.collection_id=?').all(id); }
}
