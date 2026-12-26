import type Database from 'better-sqlite3';

export interface SearchOpts {
  q?: string; type?: string; tag?: string; license?: string; repo?: string;
  sort?: 'newest' | 'oldest' | 'size' | 'name';
  cursor?: number; limit?: number; facets?: string[];
}

/** FTS5 trigram 查询构建 + 多条件筛选 + facet 计数（FR-6.9）。q 中的引号/特殊字符安全转义。 */
export class SearchService {
  constructor(private db: Database.Database) {}

  private ftsMatch(q: string): string {
    // trigram 分词下用双引号短语匹配，内部双引号翻倍转义
    return `"${q.replace(/"/g, '""')}"`;
  }

  query(opts: SearchOpts): { items: unknown[]; nextCursor: number | null; facets: Record<string, Record<string, number>> } {
    const limit = Math.min(opts.limit ?? 20, 100);
    const where: string[] = []; const params: unknown[] = [];
    if (opts.q) {
      const t = opts.q.trim();
      if ([...t].length >= 3) {
        // trigram 分词：≥3 字符走 FTS MATCH（支持中文子串）
        where.push('a.id IN (SELECT rowid FROM asset_fts WHERE asset_fts MATCH ?)'); params.push(this.ftsMatch(t));
      } else {
        // <3 字符 trigram 无法成组，降级 LIKE 子串匹配
        const like = `%${t}%`;
        where.push('(a.name LIKE ? OR a.tags LIKE ? OR a.description LIKE ?)'); params.push(like, like, like);
      }
    }
    if (opts.type) { where.push('a.type=?'); params.push(opts.type); }
    if (opts.tag) { where.push("instr(a.tags, ?)>0"); params.push(opts.tag); }
    if (opts.repo) { where.push('EXISTS (SELECT 1 FROM asset_sources s WHERE s.asset_id=a.id AND s.repo_full_name=?)'); params.push(opts.repo); }
    if (opts.license) { where.push('EXISTS (SELECT 1 FROM asset_sources s2 JOIN licenses l ON l.id=s2.license_id WHERE s2.asset_id=a.id AND l.spdx=?)'); params.push(opts.license); }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const order = opts.sort === 'size' ? 'ORDER BY a.bytes DESC' : opts.sort === 'name' ? 'ORDER BY a.name' : opts.sort === 'oldest' ? 'ORDER BY a.created_at ASC' : 'ORDER BY a.created_at DESC';
    const rows = this.db.prepare(
      `SELECT a.* FROM assets a ${w} ${order} LIMIT ?`).all(...params, limit + 1) as Array<Record<string, unknown>>;
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1] as { id: number } | undefined;
    const facets: Record<string, Record<string, number>> = {};
    for (const f of opts.facets ?? []) {
      if (f === 'type') facets.type = this.countGroup(`SELECT a.type k, count(*) n FROM assets a ${w} GROUP BY a.type`, params);
      if (f === 'license') facets.license = this.countGroup(`SELECT coalesce(l.spdx,'UNDECLARED') k, count(*) n FROM assets a LEFT JOIN asset_sources s ON s.asset_id=a.id LEFT JOIN licenses l ON l.id=s.license_id ${w} GROUP BY k`, params);
    }
    return { items, nextCursor: hasMore && last ? last.id : null, facets };
  }

  private countGroup(sql: string, params: unknown[]): Record<string, number> {
    const out: Record<string, number> = {};
    for (const r of this.db.prepare(sql).all(...params) as Array<{ k: string; n: number }>) out[r.k] = r.n;
    return out;
  }
}
