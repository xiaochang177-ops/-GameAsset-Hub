import t from 'node:test';
import a from 'node:assert/strict';
import { RateGate, computeBackoff, RATE_TIERS, gatedCall } from '../../server/src/modules/collector/rate-limiter.ts';

/** 可控时钟+睡眠队列：sleep 立即推进虚拟时间并记录请求 */
function fakeClock() {
  let now = 1_000_000;
  const sleeps: number[] = [];
  return {
    now: () => now,
    sleep: async (ms: number) => { sleeps.push(ms); now += ms; },
    sleeps,
    advance: (ms: number) => { now += ms; },
  };
}

t('RATE_TIERS 两档速率符合 github-api 口径', () => {
  a.equal(RATE_TIERS.anonymous.corePerHour, 60);
  a.equal(RATE_TIERS.anonymous.searchPerMinute, 10);
  a.equal(RATE_TIERS.token.corePerHour, 5000);
  a.equal(RATE_TIERS.token.searchPerMinute, 30);
});

t('computeBackoff 指数增长且有界、带抖动', () => {
  const b1 = computeBackoff(1, 2000, 60_000);
  const b3 = computeBackoff(3, 2000, 60_000);
  a.ok(b1 >= 1500 && b1 <= 2500, `b1=${b1}`);
  a.ok(b3 >= 6000 && b3 <= 10000, `b3=${b3}`); // 8000±25% 抖动
  a.ok(computeBackoff(20, 2000, 60_000) <= 60_000 + 1); // cap
});

t('noteHeaders 跟踪 remaining/reset；耗尽时 acquire 等待至 reset+1s', async () => {
  const c = fakeClock();
  const gate = new RateGate({ now: c.now, sleep: c.sleep });
  gate.noteHeaders('search', { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(c.now() / 1000 + 30) });
  const snap0 = gate.snapshot();
  a.equal(snap0.remaining, 0);
  a.equal(snap0.tier, 'anonymous');
  let entered = false;
  const p = gate.run('search', async () => { entered = true; return 7; });
  await Promise.resolve();
  a.equal(entered, false, '配额耗尽不应立即执行');
  const v = await p;
  a.equal(v, 7);
  a.ok(c.sleeps.some((ms) => ms >= 30_000), `应等待≥30s，实际 ${c.sleeps}`);
});

t('并发闸：concurrency=2 时第 3 个请求排队', async () => {
  const c = fakeClock();
  const gate = new RateGate({ concurrency: 2, now: c.now, sleep: c.sleep });
  let active = 0, maxActive = 0;
  const task = () => gate.run('core', async () => {
    active++; maxActive = Math.max(maxActive, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
  });
  await Promise.all([task(), task(), task()]);
  a.equal(maxActive, 2);
});

t('gatedCall：429+Retry-After 退避后重试成功；持续限流达上限抛错', async () => {
  const c = fakeClock();
  const gate = new RateGate({ now: c.now, sleep: c.sleep });
  let calls = 0;
  const v = await gatedCall(gate, 'search', async () => {
    calls++;
    if (calls === 1) return { value: 'ok', headers: {}, status: 429, retryAfterSec: 3 };
    return { value: 'ok', headers: {}, status: 200 };
  });
  a.equal(v, 'ok');
  a.equal(calls, 2);
  // Retry-After 直接观测（退避等待已在 run 内消费并清空截止）
  const g2 = new RateGate({ now: c.now, sleep: c.sleep });
  g2.noteRetryAfter(5);
  a.ok(g2.snapshot().backoffUntil !== null);

  let n = 0;
  await a.rejects(
    gatedCall(gate, 'search', async () => { n++; return { value: 1, headers: {}, status: 403, retryAfterSec: 1 }; }, { maxAttempts: 3 }),
    /rate limited after 3 attempts/,
  );
  a.equal(n, 3);
});

t('token 档位切换：构造带 token → tier=token', () => {
  const gate = new RateGate({ token: 'ghp_x' });
  a.equal(gate.tier, 'token');
});
