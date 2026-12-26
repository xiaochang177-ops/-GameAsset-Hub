import { describe, it, expect } from 'vitest';
import { safeJoin, normalizeEntryName, isExecutable } from '../server/src/core/safe-path.js';

describe('路径穿越防护', () => {
  it('正常拼接通过', () => {
    expect(safeJoin('/base', 'a/b.txt')).toContain('a');
  });
  it('.. 逃逸被拒', () => {
    expect(() => safeJoin('/base', '../etc/passwd')).toThrow('路径穿越');
  });
  it('条目名规范化拒绝绝对路径/盘符/../NUL', () => {
    expect(normalizeEntryName('/etc/passwd')).toBeNull();
    expect(normalizeEntryName('C:\\x.exe')).toBeNull();
    expect(normalizeEntryName('a/../../b')).toBeNull();
    expect(normalizeEntryName('ok/dir/f.png')).toBe('ok/dir/f.png');
  });
  it('禁执行代码过滤', () => {
    expect(isExecutable('run.exe')).toBe(true);
    expect(isExecutable('script.ps1')).toBe(true);
    expect(isExecutable('pic.png')).toBe(false);
  });
});
