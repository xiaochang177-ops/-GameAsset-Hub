import t from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import a from 'node:assert/strict';
import { openDatabase } from '../../server/adapters/sqlite/db.js';
import { EventBus } from '../../server/src/core/events.js';
import { SettingsService, maskSecret, SECRET_KEYS } from '../../server/src/modules/settings/service.js';

/** S1 整改项单测：敏感键掩码回显、写路径仍收明文、掩码回填不污染真值。 */
function svc(): { s: SettingsService; db: ReturnType<typeof openDatabase>; tmp: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-s1-'));
  const db = openDatabase(path.join(dir, 'hub.db'));
  return { s: new SettingsService(db, new EventBus()), db, tmp: dir };
}
/** 统一收尾：先关连接再删目录（否则 WAL 句柄导致 EBUSY）。 */
function done(h: { db: ReturnType<typeof openDatabase>; tmp: string }): void {
  h.db.close();
  fs.rmSync(h.tmp, { recursive: true, force: true });
}

t('maskSecret 规则：空→空，≤8 全掩，长则前4后4', () => {
  a.equal(maskSecret(''), '');
  a.equal(maskSecret(undefined), '');
  a.equal(maskSecret('abcd'), '****');
  a.equal(maskSecret('ghp_1234567890abcdef'), 'ghp_…cdef');
});

t('SECRET_KEYS 覆盖 githubToken', () => {
  a.ok(SECRET_KEYS.includes('githubToken'));
});

t('GET 视图掩码 githubToken，其他键原样', () => {
  const h = svc(); const { s } = h;
  s.set({ githubToken: 'ghp_1234567890abcdef', port: 3300 });
  const v = s.view();
  a.equal(v.githubToken, 'ghp_…cdef');
  a.equal(v.port, 3300);
  // all() 仍是内部明文口径（服务自用以判断变更）
  a.equal(s.all().githubToken, 'ghp_1234567890abcdef');
  done(h);
});

t('短 token 也绝不泄漏原文', () => {
  const h = svc(); const { s } = h;
  s.set({ githubToken: 'abc' });
  a.equal(s.view().githubToken, '***');
  done(h);
});

t('写操作接受明文并落库为明文', () => {
  const h = svc(); const { s } = h;
  const r = s.set({ githubToken: 'ghp_ABCDEFGHIJ' });
  a.equal(r.githubToken, 'ghp_…GHIJ');           // 响应掩码
  a.equal(s.get<string>('githubToken'), 'ghp_ABCDEFGHIJ'); // 存储明文
  done(h);
});

t('前端整表回填掩码值时跳过写入，真值不被污染', () => {
  const h = svc(); const { s } = h;
  s.set({ githubToken: 'ghp_ABCDEFGHIJ', concurrency: 3 });
  const echoed = s.view();
  s.set(echoed);                                   // 模拟前端把掩码原样回传
  a.equal(s.get<string>('githubToken'), 'ghp_ABCDEFGHIJ');
  a.equal(s.get<number>('concurrency'), 3);
  done(h);
});

t('清空 token 仍可写入空串', () => {
  const h = svc(); const { s } = h;
  s.set({ githubToken: 'ghp_ABCDEFGHIJ' });
  s.set({ githubToken: '' });
  a.equal(s.get<string>('githubToken'), '');
  a.equal(s.view().githubToken, '');
  done(h);
});
