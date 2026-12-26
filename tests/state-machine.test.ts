import { describe, it, expect } from 'vitest';
import { canTransition, assertTransition, crashRecover } from '../server/src/core/state-machine.js';

describe('任务状态机', () => {
  it('合法转移通过', () => {
    expect(canTransition('queued', 'scanning')).toBe(true);
    expect(canTransition('downloading', 'unpacking')).toBe(true);
    expect(canTransition('failed', 'queued')).toBe(true); // retry
  });
  it('非法转移抛错', () => {
    expect(() => assertTransition('done', 'queued')).toThrow();
    expect(() => assertTransition('queued', 'done')).toThrow();
  });
  it('崩溃恢复把非终态标为 failed', () => {
    expect(crashRecover(['queued', 'downloading', 'done', 'cancelled'])).toEqual(['failed', 'failed', 'done', 'cancelled']);
  });
});
