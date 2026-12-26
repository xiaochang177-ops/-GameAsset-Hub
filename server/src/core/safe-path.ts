import path from 'node:path';

/** 路径穿越防护：join 后必须仍在 base 内；拒绝绝对路径与 .. 逃逸。 */
export function safeJoin(base: string, ...parts: string[]): string {
  const resolved = path.resolve(base, ...parts);
  const root = path.resolve(base);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error(`路径穿越被拒: ${parts.join('/')}`);
  }
  return resolved;
}

/** zip/tar 条目名规范化：拒绝绝对路径、盘符、..、反斜杠逃逸。 */
export function normalizeEntryName(name: string): string | null {
  if (!name || name.includes('\0')) return null;
  const norm = name.replace(/\\/g, '/');
  if (path.isAbsolute(norm) || /^[a-zA-Z]:/.test(norm)) return null;
  const segs = norm.split('/').filter(s => s !== '' && s !== '.');
  if (segs.some(s => s === '..')) return null;
  return segs.join('/');
}

/** 禁执行代码：解包/入库时拒绝的可执行扩展名（FR-6.4 安全过滤）。 */
const EXEC_EXTS = new Set(['.exe', '.bat', '.cmd', '.com', '.ps1', '.msi', '.scr', '.js', '.jse', '.vbs', '.wsf', '.sh', '.dll', '.so']);
export function isExecutable(name: string): boolean {
  return EXEC_EXTS.has(path.extname(name).toLowerCase());
}
