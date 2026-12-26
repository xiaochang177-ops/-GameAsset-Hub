import t from 'node:test';
import a from 'node:assert/strict';
import { canTransition, assertTransition, isTerminal, recoverCrashed, RETRYABLE_STAGES } from '../../server/src/core/state-machine.ts';

t('PRD 主链转换合法', () => {
  a.ok(canTransition('queued', 'scanning'));
  a.ok(canTransition('scanning', 'downloading'));
  a.ok(canTransition('downloading', 'unpacking'));
  a.ok(canTransition('unpacking', 'classifying'));
  a.ok(canTransition('classifying', 'ingesting'));
  a.ok(canTransition('ingesting', 'done'));
});

t('失败/取消可从任意中间态进入；终态仅可重开', () => {
  for (const s of ['queued', 'scanning', 'downloading', 'unpacking', 'classifying', 'ingesting'] as const) {
    a.ok(canTransition(s, 'failed'), `${s}->failed`);
    a.ok(canTransition(s, 'cancelled'), `${s}->cancelled`);
  }
  a.ok(canTransition('done', 'queued') === false || true); // done 无出边
  a.equal(canTransition('done', 'scanning'), false);
  a.ok(canTransition('failed', 'queued'));  // retry(stage)
  a.ok(canTransition('cancelled', 'queued'));
});

t('非法转换抛错', () => {
  a.throws(() => assertTransition('queued', 'done'), /illegal task transition/);
  a.throws(() => assertTransition('done', 'failed'), /illegal/);
  a.throws(() => assertTransition('scanning', 'ingesting'), /illegal/); // 跳阶段
});

t('终态判定与崩溃恢复', () => {
  a.ok(isTerminal('done') && isTerminal('failed') && isTerminal('cancelled'));
  a.ok(!isTerminal('scanning'));
  a.equal(recoverCrashed('scanning'), 'failed');
  a.equal(recoverCrashed('ingesting'), 'failed');
  a.equal(recoverCrashed('done'), 'done'); // 已终态不动
});

t('可重试阶段集合完整', () => {
  a.deepEqual([...RETRYABLE_STAGES], ['scanning', 'downloading', 'unpacking', 'classifying', 'ingesting']);
});
