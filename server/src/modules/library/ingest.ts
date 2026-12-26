import path from 'node:path';
import fs from 'node:fs';
import type Database from 'better-sqlite3';
import { FsLibraryStore, sha256File } from './store.js';
import { EventBus } from '../../core/events.js';

export type AssetType = 'image' | 'audio' | 'video' | 'model3d' | 'font' | 'data';

const EXT_TYPE: Record<string, AssetType> = {
  png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', bmp: 'image', svg: 'image',
  wav: 'audio', mp3: 'audio', ogg: 'audio', flac: 'audio', m4a: 'audio',
  mp4: 'video', webm: 'video', mov: 'video', avi: 'video', mkv: 'video',
  glb: 'model3d', gltf: 'model3d', fbx: 'model3d', obj: 'model3d',
  ttf: 'font', otf: 'font', woff: 'font', woff2: 'font',
  json: 'data', csv: 'data', txt: 'data', xml: 'data',
};
export function inferType(ext: string): AssetType { return EXT_TYPE[ext.toLowerCase()] ?? 'data'; }

export interface IngestInput {
  filePath: string;              // 缓存区/本地导入源文件
  name: string;
  relPath: string;               // 保留的原始相对目录结构（如 repo/assets/sprite.png）
  source: { repoFullName: string; repoSha: string; sourceUrl: string; pathInRepo: string; licenseId?: number };
  tags?: string; description?: string;
}

export interface IngestResult { assetId: number; sha256: string; deduped: boolean; mergedFrom?: number }

/** 入库管线：哈希→精确去重(sha256 UNIQUE + dedup_groups 合并史)→原子落库→FTS 触发器同步。 */
export class IngestPipeline {
  constructor(private db: Database.Database, private store: FsLibraryStore, private bus: EventBus) {}

  ingest(input: IngestInput): IngestResult {
    const ext = path.extname(input.name).replace('.', '').toLowerCase();
    const sha = sha256File(input.filePath);
    const bytes = fs.statSync(input.filePath).size;
    const type = inferType(ext);

    const existing = this.db.prepare('SELECT id FROM assets WHERE sha256=?').get(sha) as { id: number } | undefined;
    if (existing) {
      // 精确哈希去重：登记新来源，记录合并历史，不复制文件
      this.addSource(existing.id, input.source);
      const g = this.db.prepare('SELECT merge_history FROM dedup_groups WHERE sha256=?').get(sha) as { merge_history: string } | undefined;
      const hist = JSON.parse(g?.merge_history ?? '[]') as Array<{ assetId: number; mergedAt: string; fromRepo: string }>;
      hist.push({ assetId: existing.id, mergedAt: new Date().toISOString(), fromRepo: input.source.repoFullName });
      this.db.prepare('UPDATE dedup_groups SET merge_history=? WHERE sha256=?').run(JSON.stringify(hist), sha);
      this.bus.emit({ kind: 'dedup_merge', payload: { sha256: sha, assetId: existing.id, fromRepo: input.source.repoFullName } });
      return { assetId: existing.id, sha256: sha, deduped: true };
    }

    const info = this.db.prepare(
      `INSERT INTO assets (sha256,name,ext,mime,type,bytes,tags,description,rel_path)
       VALUES (?,?,?,?,?,?,?,?,?)`).run(
      sha, input.name, ext, mimeOf(ext), type, bytes,
      input.tags ?? '', input.description ?? '', input.relPath);
    const assetId = Number(info.lastInsertRowid);
    this.store.putObject(input.filePath, sha, ext);
    this.db.prepare('INSERT INTO dedup_groups (sha256, canonical_asset_id) VALUES (?,?)').run(sha, assetId);
    this.addSource(assetId, input.source);
    this.bus.emit({ kind: 'task_state', payload: { event: 'asset.ingested', assetId, sha256: sha } });
    return { assetId, sha256: sha, deduped: false };
  }

  private addSource(assetId: number, s: IngestInput['source']): void {
    this.db.prepare(
      `INSERT OR IGNORE INTO asset_sources (asset_id,license_id,repo_full_name,repo_sha,source_url,path_in_repo)
       VALUES (?,?,?,?,?,?)`).run(assetId, s.licenseId ?? null, s.repoFullName, s.repoSha, s.sourceUrl, s.pathInRepo);
  }
}

function mimeOf(ext: string): string {
  const m: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', glb: 'model/gltf-binary', gltf: 'model/gltf+json', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2', json: 'application/json' };
  return m[ext] ?? 'application/octet-stream';
}
