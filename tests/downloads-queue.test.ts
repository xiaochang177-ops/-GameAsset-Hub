import { describe, it, expect, vi } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DownloadQueue } from '../server/src/modules/downloads/queue.js';

function tmp(): string { return fs.mkdtempSync(path.join(os.tmpdir(), 'hub-q-')); }

describe('下载队列', () => {
  it('下载完成并做 sha256 完整性校验', async () => {
    const dir = tmp();
    const content = Buffer.from('hello asset');
    const q = new DownloadQueue({
      cacheDir: dir, concurrency: 1,
      fetcher: async (_url, dest) => { fs.writeFileSync(dest, content); },
    });
    const it1 = q.enqueue(1, 'http://x/a.png', 'a.png', { sha256: crypto.createHash('sha256').update(content).digest('hex') });
    await vi.waitFor(() => expect(it1.status).toBe('done'));
    expect(fs.existsSync(path.join(dir, '1', 'a.png'))).toBe(true);
  });
  it('哈希不符 → 重试后失败', async () => {
    const q = new DownloadQueue({
      cacheDir: tmp(), concurrency: 1, maxRetries: 1,
      fetcher: async (_u, dest) => { fs.writeFileSync(dest, 'bad'); },
    });
    const it1 = q.enqueue(2, 'http://x/b.png', 'b.png', { sha256: 'deadbeef' });
    await vi.waitFor(() => expect(it1.status).toBe('failed'), { timeout: 5000 });
    expect(it1.error).toContain('sha256');
  });
  it('暂停后不消费，恢复后继续', async () => {
    const q = new DownloadQueue({ cacheDir: tmp(), concurrency: 1, fetcher: async (_u, d) => { fs.writeFileSync(d, 'x'); } });
    q.pauseTask(3);
    const i1 = q.enqueue(3, 'u', 'f.png');
    await new Promise(r => setTimeout(r, 50));
    expect(i1.status).toBe('pending');
    q.resumeTask(3);
    await vi.waitFor(() => expect(i1.status).toBe('done'));
  });
  it('入队拒绝可执行文件与非法路径', () => {
    const q = new DownloadQueue({ cacheDir: tmp() });
    expect(() => q.enqueue(4, 'u', 'a.exe')).toThrow('禁止执行');
    expect(() => q.enqueue(4, 'u', '../evil.png')).toThrow('非法目标路径');
  });
});
