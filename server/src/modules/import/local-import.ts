import fs from 'node:fs';
import path from 'node:path';
import { IngestPipeline } from '../library/ingest.js';
import { isExecutable } from '../../core/safe-path.js';

/** 本地导入：遍历目录，保留原始相对目录结构（rel_path），逐文件入库；跳过可执行文件与隐藏项。 */
export function localImport(pipe: IngestPipeline, dir: string, label = 'local'): { imported: number; deduped: number; skipped: number } {
  let imported = 0, deduped = 0, skipped = 0;
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (e.name.startsWith('.')) { skipped++; continue; }
      if (isExecutable(e.name)) { skipped++; continue; }
      const rel = path.relative(dir, p).replace(/\\/g, '/');
      const res = pipe.ingest({
        filePath: p, name: e.name, relPath: rel,
        source: { repoFullName: label, repoSha: 'local', sourceUrl: `file://${p}`, pathInRepo: rel },
      });
      res.deduped ? deduped++ : imported++;
    }
  };
  walk(dir);
  return { imported, deduped, skipped };
}
