import path from 'node:path';
import fs from 'node:fs';
import { DownloadQueue, type DownloadItem } from './queue.js';
import type { EventBus } from '../../core/events.js';

/** 前端契约载荷（web/src/api/types.ts DownloadJob）。 */
export interface DownloadJobView {
  id: number; taskId: number; fileName: string; bytes: number; receivedBytes: number;
  speedBps: number; phase: 'cache' | 'verify' | 'unpack';
  status: 'active' | 'paused' | 'done' | 'cancelled' | 'failed';
  degraded: boolean; bigFilePending: boolean; resumed: boolean; finishedAt: string | null;
}

const BIG_FILE_BYTES = 50 * 1024 * 1024; // AC-6.2.2：>50MB 待审
const ARCHIVE_EXT = new Set(['zip', 'rar', '7z', 'tar', 'gz']);

/**
 * 下载服务（FR-6.4 / architecture §5 /downloads 组）：
 * 把内存队列条目投影为前端契约视图，并提供 pause/resume/cancel/retry 动作。
 * 队列本身负责并发、退避重试、sha256 校验与原子落盘；此处只做状态映射与编排。
 */
export class DownloadsService {
  readonly queue: DownloadQueue;
  private startedAt = new Map<number, number>();
  private lastBytes = new Map<number, { bytes: number; at: number }>();
  private finishedAt = new Map<number, string>();

  constructor(cacheDir: string, bus?: EventBus, concurrency?: number, fetcher?: (url: string, destTmp: string, onProgress?: (bytes: number) => void) => Promise<void>) {
    this.queue = new DownloadQueue({ cacheDir, concurrency, ...(fetcher ? { fetcher } : {}) });
    this.queue.on('progress', (e: { itemId?: number; bytesDone?: number }) => {
      if (e.itemId !== undefined && e.bytesDone !== undefined) this.lastBytes.set(e.itemId, { bytes: e.bytesDone, at: Date.now() });
    });
    this.queue.on('item-done', (it: DownloadItem) => { this.finishedAt.set(it.id, new Date().toISOString()); bus?.emit({ kind: 'download.done', payload: { itemId: it.id, taskId: it.taskId } }); });
    this.queue.on('item-failed', (it: DownloadItem) => { this.finishedAt.set(it.id, new Date().toISOString()); bus?.emit({ kind: 'download.failed', payload: { itemId: it.id, taskId: it.taskId, error: it.error } }); });
  }

  /** 入队一批下载项（采集管线交接或手动下载共用）。 */
  enqueueMany(taskId: number, entries: Array<{ url: string; relPath: string; sha256?: string; bytes?: number }>): DownloadItem[] {
    return entries.map(e => {
      const it = this.queue.enqueue(taskId, e.url, e.relPath, { sha256: e.sha256, bytes: e.bytes });
      this.startedAt.set(it.id, Date.now());
      return it;
    });
  }

  list(): DownloadJobView[] {
    const all: DownloadJobView[] = [];
    for (const it of this.queue.list()) {
      const paused = this.queue.isPaused(it.taskId);
      const status: DownloadJobView['status'] =
        it.status === 'done' ? 'done'
          : it.status === 'failed' ? 'failed'
            : it.status === 'skipped' ? 'cancelled'
              : paused ? 'paused' : 'active';
      const ext = it.destRelPath.split('.').pop()?.toLowerCase() ?? '';
      all.push({
        id: it.id, taskId: it.taskId, fileName: path.basename(it.destRelPath),
        bytes: it.expectedBytes ?? 0, receivedBytes: it.bytesDone,
        speedBps: this.speedOf(it),
        phase: it.status === 'downloading' && it.bytesDone > 0 ? 'cache' : it.status === 'done' ? 'unpack' : 'cache',
        status,
        degraded: ARCHIVE_EXT.has(ext) && !hasSevenZip(),
        bigFilePending: (it.expectedBytes ?? 0) > BIG_FILE_BYTES,
        resumed: it.attempts > 1,
        finishedAt: this.finishedAt.get(it.id) ?? null,
      });
    }
    // 进行中优先，已结束置后（与前端 mock 排序一致）
    return all.sort((a, b) => (a.finishedAt ? 1 : 0) - (b.finishedAt ? 1 : 0));
  }

  action(id: number, act: 'pause' | 'resume' | 'cancel' | 'retry'): DownloadJobView | null {
    const item = this.queue.find(id);
    if (!item) return null;
    if (act === 'pause') this.queue.pauseTask(item.taskId);
    else if (act === 'resume') this.queue.resumeTask(item.taskId);
    else if (act === 'cancel') this.queue.cancelTask(item.taskId);
    else this.queue.retryFailed(item.taskId);
    return this.list().find(v => v.id === id) ?? null;
  }

  private speedOf(it: DownloadItem): number {
    const last = this.lastBytes.get(it.id);
    if (!last) return 0;
    const dt = (Date.now() - last.at) / 1000;
    return dt > 0 ? Math.round(it.bytesDone / Math.max(dt, 0.001)) : 0;
  }
}

function hasSevenZip(): boolean {
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!dir) continue;
    try { if (fs.existsSync(path.join(dir, '7z.exe'))) return true; } catch { /* 忽略探测失败 */ }
  }
  return false;
}