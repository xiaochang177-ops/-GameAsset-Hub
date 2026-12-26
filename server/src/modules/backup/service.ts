import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';

/** 备份恢复（架构 §8）：在线 backup API、保留最近 7 份、integrity_check 巡检、恢复状态查询。 */
export class BackupService {
  constructor(private db: Database.Database, private dbPath: string, private backupsDir: string) {
    fs.mkdirSync(backupsDir, { recursive: true });
  }

  async backupNow(): Promise<string> {
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = path.join(this.backupsDir, `hub-${ts}.db`);
    await this.db.backup(dest);           // 在线备份，不停服
    this.prune();
    return dest;
  }

  private prune(keep = 7): void {
    const files = fs.readdirSync(this.backupsDir).filter(f => f.startsWith('hub-') && f.endsWith('.db')).sort();
    while (files.length > keep) fs.rmSync(path.join(this.backupsDir, files.shift()!));
  }

  list(): string[] { return fs.readdirSync(this.backupsDir).filter(f => f.startsWith('hub-')).sort(); }

  integrityCheck(): boolean {
    const r = this.db.pragma('integrity_check') as Array<{ integrity_check: string }>;
    return r[0]?.integrity_check === 'ok';
  }

  restoreStatus(): { backups: number; latest: string | null; integrityOk: boolean } {
    const list = this.list();
    return { backups: list.length, latest: list[list.length - 1] ?? null, integrityOk: this.integrityCheck() };
  }
}
