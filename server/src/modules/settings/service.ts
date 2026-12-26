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

/** S1 整改项：不得明文回显的敏感键。 */
export const SECRET_KEYS = ['githubToken'] as const;

/** 掩码规则：空→空；≤8 位全掩；否则前4+…+后4。 */
export function maskSecret(value: unknown): string {
  const s = typeof value === 'string' ? value : '';
  if (!s) return '';
  if (s.length <= 8) return '*'.repeat(s.length);
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}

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
  /** 对外视图：敏感键掩码（GET/PUT 响应均用此，写路径仍收明文）。 */
  view(): Record<string, unknown> {
    const raw = this.all();
    for (const k of SECRET_KEYS) raw[k] = maskSecret(raw[k]);
    return raw;
  }
  set(patch: Partial<Record<string, unknown>>): Record<string, unknown> {
    const stmt = this.db.prepare(
      `INSERT INTO settings (key,value) VALUES (?,?)
       ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=datetime('now')`);
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) continue;
      // 前端整表回填会把掩码值送回：与现值掩码相同视为“未修改”，跳过写入避免污染真值。
      if ((SECRET_KEYS as readonly string[]).includes(k) && maskSecret(this.get(k as keyof typeof SETTINGS_DEFAULTS)) === v) continue;
      stmt.run(k, JSON.stringify(v));
      this.bus.emit({ kind: 'setting_change', payload: { key: k } });
    }
    return this.view();
  }
}
