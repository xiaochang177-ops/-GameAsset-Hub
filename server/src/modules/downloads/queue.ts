import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { safeJoin, normalizeEntryName, isExecutable } from '../../core/safe-path.js';
import { sha256File } from '../library/store.js';

export interface DownloadItem {
  id: number; taskId: number; url: string; destRelPath: string;
  expectedSha256?: string; expectedBytes?: number;
  status: 'pending' | 'downloading' | 'done' | 'failed' | 'skipped';
  bytesDone: number; attempts: number; error?: string;
}

export interface QueueOpts {
  cacheDir: string;            // data/cache/downloads/<taskId>/
  concurrency?: number;        // 默认 2
  fetcher?: (url: string, destTmp: string, onProgress?: (bytes: number) => void) => Promise<void>;
  maxRetries?: number;         // 默认 3，指数退避
}

/**
 * 下载任务队列（FR-6.4）：并发受控、进度回调、暂停/恢复、重试(退避)、
 * sha256 完整性校验、路径穿越防护、禁执行代码过滤、临时文件+rename 原子落盘。
 */
export class DownloadQueue extends EventEmitter {
  private items = new Map<number, DownloadItem>();
  private paused = new Set<number>();       // taskId 级暂停
  private running = 0;
  private opts: Required<Pick<QueueOpts, 'concurrency' | 'maxRetries'>> & QueueOpts;

  constructor(opts: QueueOpts) {
    super();
    this.opts = { concurrency: opts.concurrency ?? 2, maxRetries: opts.maxRetries ?? 3, ...opts };
    fs.mkdirSync(this.opts.cacheDir, { recursive: true });
  }

  enqueue(taskId: number, url: string, destRelPath: string, expect?: { sha256?: string; bytes?: number }): DownloadItem {
    const rel = normalizeEntryName(destRelPath);
    if (rel === null) throw new Error(`非法目标路径: ${destRelPath}`);
    if (isExecutable(rel)) throw new Error(`禁止执行代码文件: ${rel}`);
    const item: DownloadItem = {
      id: this.items.size + 1, taskId, url, destRelPath: rel,
      expectedSha256: expect?.sha256, expectedBytes: expect?.bytes,
      status: 'pending', bytesDone: 0, attempts: 0,
    };
    this.items.set(item.id, item);
    this.pump();
    return item;
  }

  pauseTask(taskId: number): void { this.paused.add(taskId); this.emit('progress', { taskId, paused: true }); }
  resumeTask(taskId: number): void { this.paused.delete(taskId); this.pump(); }
  isPaused(taskId: number): boolean { return this.paused.has(taskId); }

  taskItems(taskId: number): DownloadItem[] { return [...this.items.values()].filter(i => i.taskId === taskId); }

  /** 全量条目快照（供 /api/v1/downloads 投影）。 */
  list(): DownloadItem[] { return [...this.items.values()]; }

  find(id: number): DownloadItem | undefined { return this.items.get(id); }

  /** 检查点取消：仅丢弃 pending；进行中的在下一个块边界停止（此处以标志模拟）。 */
  cancelTask(taskId: number): void {
    for (const it of this.taskItems(taskId)) if (it.status === 'pending') it.status = 'skipped';
    this.paused.add(taskId);
  }

  retryFailed(taskId: number): number {
    let n = 0;
    for (const it of this.taskItems(taskId)) if (it.status === 'failed') { it.status = 'pending'; it.attempts = 0; n++; }
    this.pump();
    return n;
  }

  private pump(): void {
    while (this.running < this.opts.concurrency) {
      const next = [...this.items.values()].find(i => i.status === 'pending' && !this.paused.has(i.taskId));
      if (!next) break;
      this.running++;
      void this.run(next).finally(() => { this.running--; this.pump(); });
    }
  }

  private async run(it: DownloadItem): Promise<void> {
    it.attempts++;
    it.status = 'downloading';
    const dir = safeJoin(this.opts.cacheDir, String(it.taskId));
    fs.mkdirSync(dir, { recursive: true });
    const dest = safeJoin(dir, it.destRelPath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const tmp = `${dest}.part`;
    try {
      await (this.opts.fetcher ?? defaultFetcher)(it.url, tmp, (b) => { it.bytesDone += b; this.emit('progress', { itemId: it.id, taskId: it.taskId, bytesDone: it.bytesDone }); });
      // 完整性校验
      const st = fs.statSync(tmp);
      if (it.expectedBytes !== undefined && st.size !== it.expectedBytes) throw new Error(`大小不符: ${st.size} != ${it.expectedBytes}`);
      if (it.expectedSha256 !== undefined) {
        const sum = sha256File(tmp);
        if (sum !== it.expectedSha256) throw new Error(`sha256 不符: ${sum}`);
      }
      fs.renameSync(tmp, dest); // 原子提交，不留半写文件
      it.status = 'done';
      this.emit('item-done', it);
    } catch (e) {
      if (fs.existsSync(tmp)) fs.rmSync(tmp, { force: true });
      it.error = e instanceof Error ? e.message : String(e);
      if (it.attempts <= this.opts.maxRetries) {
        it.status = 'pending'; // 退避后重试
        await sleep(Math.min(30_000, 500 * 2 ** it.attempts));
      } else { it.status = 'failed'; this.emit('item-failed', it); }
    }
  }

  /** 解包过滤：对 zip/tar 条目应用穿越防护与禁执行过滤，返回保留的相对名列表。 */
  static filterEntries(names: string[]): string[] {
    return names.map(normalizeEntryName).filter((n): n is string => n !== null && !isExecutable(n));
  }
}

function sleep(ms: number): Promise<void> { return new Promise(r => setTimeout(r, ms)); }

async function defaultFetcher(url: string, destTmp: string, onProgress?: (b: number) => void): Promise<void> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`下载失败 HTTP ${res.status}: ${url}`);
  const fd = fs.openSync(destTmp, 'w');
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      fs.writeSync(fd, chunk);
      onProgress?.(chunk.byteLength);
    }
  } finally { fs.closeSync(fd); }
}
