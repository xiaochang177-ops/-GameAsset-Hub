// 限流闸门（R2：Token 两档速率自动切换；AC-6.1.2：配额耗尽退避等待而非报错终止）。
// 规则来源 github-api skill §2：x-ratelimit-* 头跟踪、Retry-After 优先、二次限流指数退避+抖动、搜索 API 独立控频。

export type RateResource = 'core' | 'search';

/** 两档速率（github-api skill §2：匿名 core 60/h、search 10/min；认证 core 5000/h、search 30/min） */
export const RATE_TIERS = {
  anonymous: { corePerHour: 60, searchPerMinute: 10 },
  token: { corePerHour: 5000, searchPerMinute: 30 },
} as const;

export interface GateSnapshot {
  tier: 'anonymous' | 'token';
  remaining: number | null;     // 当前资源剩余（未观测为 null）
  resetAt: number | null;       // ms epoch
  backoffUntil: number | null;  // Retry-After/二次限退避截止
  waiting: number;              // 排队中的请求数
}

export interface RateGateOptions {
  token?: string | null;
  concurrency?: number;         // 默认 2（architecture §2.1 队列并发可配）
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  maxBackoffMs?: number;        // 单次退避上限，默认 15min
}

const DEFAULT_BASE_MS = 2_000;

/** 纯函数：第 attempt 次（从 1 计）重试的退避时长，含 ±25% 抖动 */
export function computeBackoff(attempt: number, baseMs = DEFAULT_BASE_MS, capMs = 15 * 60_000): number {
  const exp = baseMs * 2 ** (attempt - 1);
  const jitter = exp * 0.25 * (Math.random() * 2 - 1);
  return Math.max(0, Math.min(capMs, Math.round(exp + jitter))); // cap 在抖动后生效，保证硬上界
}

interface ResourceState { remaining: number | null; resetAt: number | null }

export class RateGate {
  private state: Record<RateResource, ResourceState> = {
    core: { remaining: null, resetAt: null },
    search: { remaining: null, resetAt: null },
  };
  private backoffUntil: number | null = null;
  private active = 0;
  private waiters: Array<() => void> = [];
  private readonly opts: Required<Pick<RateGateOptions, 'concurrency' | 'now' | 'sleep' | 'maxBackoffMs'>> & RateGateOptions;

  constructor(opts: RateGateOptions = {}) {
    this.opts = {
      concurrency: opts.concurrency ?? 2,
      now: opts.now ?? (() => Date.now()),
      sleep: opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
      maxBackoffMs: opts.maxBackoffMs ?? 15 * 60_000,
      ...('token' in opts ? { token: opts.token } : {}),
    };
  }

  get tier(): 'anonymous' | 'token' { return this.opts.token ? 'token' : 'anonymous'; }

  /** 记录响应头（大小写不敏感键）。remaining≤0 → 记 resetAt。 */
  noteHeaders(resource: RateResource, headers: Record<string, string | undefined>): void {
    const pick = (k: string) => {
      const v = headers[k] ?? headers[k.toLowerCase()];
      return v === undefined ? NaN : Number(v);
    };
    const remaining = pick('x-ratelimit-remaining');
    const reset = pick('x-ratelimit-reset'); // GitHub 口径：秒级 epoch
    if (!Number.isNaN(remaining)) this.state[resource].remaining = remaining;
    if (!Number.isNaN(reset)) this.state[resource].resetAt = reset * 1000;
  }

  /** 403/429 + Retry-After（秒）：设置全局退避截止 */
  noteRetryAfter(seconds: number): void {
    const until = this.opts.now() + Math.max(0, seconds) * 1000;
    if (this.backoffUntil === null || until > this.backoffUntil) this.backoffUntil = until;
  }

  snapshot(): GateSnapshot {
    // 展示以 search/core 中更紧者为准？任务台语义=最近触达资源的配额（AC-6.1.2）
    const r = this.state.search.remaining !== null ? this.state.search : this.state.core;
    return {
      tier: this.tier,
      remaining: r.remaining,
      resetAt: r.resetAt,
      backoffUntil: this.backoffUntil,
      waiting: this.waiters.length,
    };
  }

  private async waitForCapacity(resource: RateResource): Promise<void> {
    for (;;) {
      const now = this.opts.now();
      if (this.backoffUntil !== null && now < this.backoffUntil) {
        await this.opts.sleep(this.backoffUntil - now);
        continue;
      }
      this.backoffUntil = null; // 过期即清
      const st = this.state[resource];
      if (st.remaining !== null && st.remaining <= 0 && st.resetAt !== null) {
        const waitMs = Math.max(0, st.resetAt - this.opts.now()) + 1_000;
        await this.opts.sleep(waitMs);
        st.remaining = null; st.resetAt = null; // 窗口已翻转，重新观测
        continue;
      }
      if (this.active < this.opts.concurrency) { this.active++; return; }
      await new Promise<void>((resolve) => this.waiters.push(resolve));
      this.active++;
      return;
    }
  }

  private release(): void {
    this.active--;
    this.waiters.shift()?.();
  }

  /** 单次睡眠（不经容量闸，供重试退避使用，避免死锁） */
  async pause(ms: number): Promise<void> {
    await this.opts.sleep!(ms);
  }


  /** 并发闸 + 配额等待；fn 内抛错不释放泄漏（finally 释放）。 */
  async run<T>(resource: RateResource, fn: () => Promise<T>): Promise<T> {
    await this.waitForCapacity(resource);
    try { return await fn(); } finally { this.release(); }
  }
}

/** 包装一次网关调用：注入闸门、解析限流头、处理 403/429 重试（有限次，指数+抖动）。 */
export async function gatedCall<T>(
  gate: RateGate,
  resource: RateResource,
  call: () => Promise<{ value: T; headers: Record<string, string | undefined>; retryAfterSec?: number; status: number }>,
  opts: { maxAttempts?: number } = {},
): Promise<T> {
  const maxAttempts = opts.maxAttempts ?? 5;
  let attempt = 0;
  for (;;) {
    attempt++;
    const res = await gate.run(resource, call);
    gate.noteHeaders(resource, res.headers);
    if (res.status === 403 || res.status === 429) {
      if (res.retryAfterSec !== undefined) gate.noteRetryAfter(res.retryAfterSec);
      if (attempt >= maxAttempts) throw new Error(`rate limited after ${attempt} attempts`);
      await gate.pause(computeBackoff(attempt));
      continue;
    }
    return res.value;
  }
}
