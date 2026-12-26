import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/** 内容寻址库存储：data/library/<sha前2>/<sha>.<ext>；派生物 _deriv；许可 _licenses。写入一律临时文件+rename（无半写文件）。 */
export class FsLibraryStore {
  constructor(public root: string) { fs.mkdirSync(root, { recursive: true }); }

  objectPath(sha256: string, ext: string): string {
    return path.join(this.root, sha256.slice(0, 2), `${sha256}.${ext}`);
  }
  derivPath(sha256: string, name: string): string {
    return path.join(this.root, '_deriv', sha256.slice(0, 2), sha256, name);
  }
  licensePath(id: number): string { return path.join(this.root, '_licenses', `${id}.txt`); }

  /** 原子写入原文件；已存在同 sha 对象则跳过（幂等）。返回是否新写入。 */
  putObject(srcPath: string, sha256: string, ext: string): boolean {
    const dest = this.objectPath(sha256, ext);
    if (fs.existsSync(dest)) return false;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const tmp = `${dest}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.copyFileSync(srcPath, tmp);
    fs.renameSync(tmp, dest);
    return true;
  }

  exists(sha256: string, ext: string): boolean { return fs.existsSync(this.objectPath(sha256, ext)); }

  removeObject(sha256: string, ext: string): void {
    const p = this.objectPath(sha256, ext);
    if (fs.existsSync(p)) fs.rmSync(p);
  }
  removeDerivs(sha256: string): void {
    const d = path.join(this.root, '_deriv', sha256.slice(0, 2), sha256);
    if (fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
  }

  /** 目录总字节数（库根下所有文件）。 */
  totalBytes(): number {
    let sum = 0;
    const walk = (dir: string): void => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p); else sum += fs.statSync(p).size;
      }
    };
    if (fs.existsSync(this.root)) walk(this.root);
    return sum;
  }
}

export function sha256File(filePath: string): string {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(1024 * 256);
    let n: number;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  } finally { fs.closeSync(fd); }
  return h.digest('hex');
}
