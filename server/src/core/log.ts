/** 结构化 JSON 行日志，按日轮转（架构 §2.1）。 */
import fs from 'node:fs';
import path from 'node:path';

export class Logger {
  constructor(private dir: string, private scope = 'app') {}
  private file(): string {
    const d = new Date().toISOString().slice(0, 10);
    return path.join(this.dir, `${this.scope}-${d}.log`);
  }
  log(level: 'info' | 'warn' | 'error', msg: string, extra?: Record<string, unknown>): void {
    fs.mkdirSync(this.dir, { recursive: true });
    const line = JSON.stringify({ ts: new Date().toISOString(), level, scope: this.scope, msg, ...extra }) + '\n';
    fs.appendFileSync(this.file(), line);
  }
  info(msg: string, extra?: Record<string, unknown>) { this.log('info', msg, extra); }
  warn(msg: string, extra?: Record<string, unknown>) { this.log('warn', msg, extra); }
  error(msg: string, extra?: Record<string, unknown>) { this.log('error', msg, extra); }
}
