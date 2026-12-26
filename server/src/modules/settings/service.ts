import type Database from 'better-sqlite3';
import { EventBus } from '../../core/events.js';

export const SETTINGS_DEFAULTS: Record<string, unknown> = {
  maxBytes: 40 * 1024 * 1024 * 1024,   // 40GB（OQ-2 / R3）
  concurrency: 2,
  port: 3210,
  lanEnabled: false,          // 默认仅本机监听；开启后绑 0.0.0.0（局域网访问）
  webDist: '',                // 前端静态目录，空则自动探测 web/dist
  cleanupEnabled: true,
  githubToken: '',
  proxy: '',
  libraryRoot: '',
};

/** 系统设置（FR-6.11）：settings 表 KV，JSON 标量；写时发 setting_change 事件。 */
export class SettingsService {
  constructor(private db: Database.Database, private bus: EventBus) {}

  get<T>(key: keyof typeof SETTINGS_DEFAULTS): T {
    const row = this.db.prepare('SELECT value FROM settings WHERE key=?').get(key) as { value: string } | undefined;
    return (row ? JSON.parse(row.value) : SETTINGS_DEFAULTS[key]) as T;
  }
  all(): Record<string, unknown> {
    const out: Record<string, unknown> = { ...SETTINGS_DEFAULTS };
    for (const r of this.db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>) {
      try { out[r.key] = JSON.parse(r.value); } catch { out[r.key] = r.value; }
    }
    return out;
  }
  set(patch: Partial<Record<string, unknown>>): Record<string, unknown> {
    const stmt = this.db.prepare(
      `INSERT INTO settings (key,value) VALUES (?,?)
       ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=datetime('now')`);
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) continue;
      stmt.run(k, JSON.stringify(v));
      this.bus.emit({ kind: 'setting_change', payload: { key: k } });
    }
    return this.all();
  }
}
