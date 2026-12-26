import type Database from 'better-sqlite3';
import { FsLibraryStore } from './store.js';
import { EventBus } from '../../core/events.js';

/**
 * 容量治理 LRU（架构 §9 / AC-6.5）：超限先清派生物，再清最久未访问原资产；
 * 被项目引用者豁免（project_items EXISTS 跳过）；cleanupEnabled=false 时只告警不清理。
 */
export class CapacityGovernor {
  constructor(private db: Database.Database, private store: FsLibraryStore, private bus: EventBus) {}

  /** 返回清理摘要；未超限或关闭开关时 freedBytes=0。 */
  enforce(maxBytes: number, cleanupEnabled: boolean): { freedBytes: number; objects: number; skipped: boolean } {
    let total = this.store.totalBytes();
    if (total <= maxBytes) return { freedBytes: 0, objects: 0, skipped: false };
    if (!cleanupEnabled) {
      this.bus.emit({ kind: 'cleanup', payload: { freedBytes: 0, objects: 0, reason: 'over-limit-but-disabled' } });
      return { freedBytes: 0, objects: 0, skipped: true };
    }
    let freed = 0; let objects = 0;

    // ① 派生物全清（可重建）
    for (const row of this.db.prepare('SELECT sha256 FROM dedup_groups').all() as Array<{ sha256: string }>) {
      this.store.removeDerivs(row.sha256);
    }

    // ② 最久未访问原资产，项目引用豁免
    const candidates = this.db.prepare(
      `SELECT a.id, a.sha256, a.ext, a.bytes FROM assets a
       WHERE NOT EXISTS (SELECT 1 FROM project_items pi WHERE pi.asset_id=a.id)
       ORDER BY a.last_accessed_at ASC`).all() as Array<{ id: number; sha256: string; ext: string; bytes: number }>;
    for (const c of candidates) {
      if (total - freed <= maxBytes) break;
      this.store.removeObject(c.sha256, c.ext);
      // 先清关联行满足外键
      this.db.prepare('DELETE FROM asset_sources WHERE asset_id=?').run(c.id);
      this.db.prepare('DELETE FROM dedup_groups WHERE sha256=?').run(c.sha256);
      this.db.prepare('DELETE FROM pack_items WHERE asset_id=?').run(c.id);
      this.db.prepare('DELETE FROM collection_items WHERE asset_id=?').run(c.id);
      this.db.prepare('DELETE FROM assets WHERE id=?').run(c.id);
      freed += c.bytes; objects++;
    }
    this.bus.emit({ kind: 'cleanup', payload: { freedBytes: freed, objects, reason: 'lru' } });
    return { freedBytes: freed, objects, skipped: false };
  }
}
