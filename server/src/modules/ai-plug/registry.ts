import type { AssetType } from '../library/ingest.js';

export interface AiTagInput { assetId: number; name: string; type: AssetType; repoFullName: string; thumbPath?: string }
export interface TagSuggestion { tag: string; confidence: number; source: string }
export interface AiProvider {
  readonly id: string; readonly label: string;
  capabilities(): ('tag' | 'describe')[];
  isAvailable(): Promise<boolean>;
  tagBatch(items: AiTagInput[], opts?: { signal?: AbortSignal }): Promise<Map<number, TagSuggestion[]>>;
}

/** v1 NullProvider：占位实现，永远不可用（架构 §7）。相似检测同为占位接口。 */
export class NullProvider implements AiProvider {
  readonly id = 'null'; readonly label = '内置空提供者';
  capabilities(): ('tag' | 'describe')[] { return []; }
  async isAvailable(): Promise<boolean> { return false; }
  async tagBatch(): Promise<Map<number, TagSuggestion[]>> { return new Map(); }
}

export class AiRegistry {
  private providers: AiProvider[] = [];
  register(p: AiProvider): void { this.providers.push(p); }
  list(): AiProvider[] { return [...this.providers]; }
  async tagBatch(items: AiTagInput[]): Promise<Map<number, TagSuggestion[]>> {
    const out = new Map<number, TagSuggestion[]>();
    for (const p of this.providers) {
      if (!(await p.isAvailable())) continue;
      const r = await p.tagBatch(items);
      for (const [k, v] of r) out.set(k, [...(out.get(k) ?? []), ...v]);
    }
    return out;
  }
}

/** 相似检测占位（任务书要求）：v1 仅精确哈希去重；相似度接口预留。 */
export interface SimilarityDetector { findSimilar(assetId: number, limit?: number): Array<{ assetId: number; score: number }> }
export class NullSimilarityDetector implements SimilarityDetector {
  findSimilar(): Array<{ assetId: number; score: number }> { return []; }
}
