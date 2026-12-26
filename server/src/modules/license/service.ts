import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { EventBus } from '../../core/events.js';

const SPDX_PATTERNS: Array<[RegExp, string]> = [
  [/MIT License/i, 'MIT'],
  [/Apache License\s+Version\s+2\.0/i, 'Apache-2.0'],
  [/GNU GENERAL PUBLIC LICENSE\s+Version\s+3/i, 'GPL-3.0'],
  [/GNU GENERAL PUBLIC LICENSE\s+Version\s+2/i, 'GPL-2.0'],
  [/BSD 3-Clause/i, 'BSD-3-Clause'],
  [/BSD 2-Clause|"Simplified" BSD/i, 'BSD-2-Clause'],
  [/Mozilla Public License Version 2\.0/i, 'MPL-2.0'],
  [/CC0 1\.0/i, 'CC0-1.0'],
  [/Creative Commons Attribution 4\.0/i, 'CC-BY-4.0'],
  [/Creative Commons Attribution-ShareAlike 4\.0/i, 'CC-BY-SA-4.0'],
  [/ISC License/i, 'ISC'],
  [/Unlicense/i, 'Unlicense'],
];

/** SPDX 识别：从 LICENSE 文本猜测标识符；无匹配 → NULL（未声明 UNDECLARED）。 */
export function detectSpdx(text: string): string | null {
  for (const [re, id] of SPDX_PATTERNS) if (re.test(text)) return id;
  return null;
}

/** 许可模块（FR-6.3）：抓取登记、审核队列、署名改判。最严合并由调用方按优先级执行。 */
export class LicenseService {
  constructor(private db: Database.Database, private licenseDir: string, private bus: EventBus) {
    fs.mkdirSync(licenseDir, { recursive: true });
  }

  register(text: string, scope: 'repo' | 'subdir' | 'attribution'): number {
    const spdx = detectSpdx(text);
    const info = this.db.prepare('INSERT INTO licenses (spdx, scope) VALUES (?,?)').run(spdx, scope);
    const id = Number(info.lastInsertRowid);
    const p = path.join(this.licenseDir, `${id}.txt`);
    fs.writeFileSync(p, text);
    this.db.prepare('UPDATE licenses SET text_path=? WHERE id=?').run(p, id);
    return id;
  }

  reviewQueue(): unknown[] {
    return this.db.prepare('SELECT * FROM licenses WHERE human_reviewed=0 ORDER BY id').all();
  }

  setAttribution(id: number, note: string): void {
    const before = this.db.prepare('SELECT spdx FROM licenses WHERE id=?').get(id) as { spdx: string | null };
    this.db.prepare('UPDATE licenses SET attribution_note=?, human_reviewed=1 WHERE id=?').run(note, id);
    this.bus.emit({ kind: 'license_change', payload: { licenseId: id, from: before.spdx, to: before.spdx, note } });
  }
}
