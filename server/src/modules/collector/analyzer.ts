// 候选仓库分析（FR-6.2）：清单解析（排除 .git、>50MB 大文件待审 AC-6.2.2）、
// 类别提示、活跃度分桶、预览图提取。纯函数集合，可单测。

import type { ActivityBucket, AssetKindHint, ManifestEntry, RepoSummary, TreeEntry } from '../../core/types.js';

export const BIG_FILE_BYTES = 50 * 1024 * 1024; // AC-6.2.2：>50MB 标记待审不自动下载

const EXT_KIND: ReadonlyArray<[RegExp, AssetKindHint]> = [
  [/\.(glb|gltf|fbx|obj|blend|vox|lwo|dae)$/i, 'model'],
  [/\.(png|jpg|jpeg|webp|gif|bmp|svg|ase|aseprite|psd|kra)$/i, 'texture'], // 图像默认归贴图/素材平面
  [/\.(mp4|webm|mov|avi|mkv)$/i, 'video'],
  [/\.(wav|mp3|ogg|flac|m4a|xmd)$/i, 'audio'],
  [/\.(ttf|otf|woff2?|fon)$/i, 'font'],
  [/\.(atlas|tilemap|tmj|tsx|json)$/i, 'other'],
];

/** 路径 → 资产类别提示；非媒体返回 null */
export function classifyPath(path: string): AssetKindHint | null {
  for (const [re, kind] of EXT_KIND) if (re.test(path)) return kind;
  return null;
}

/** 动画类特例：spritesheet/animation/frames 命名或目录视为 animation 覆盖图像归类 */
function refineKind(entry: { path: string }, base: AssetKindHint): AssetKindHint {
  if (/anim|sheet|frames|spine|skeleton/i.test(entry.path) && (base === 'texture' || base === 'other')) return 'animation';
  return base;
}

/** FR-6.2 清单：全部媒体文件、不含 .git 内容（AC-6.2.1）、>50MB bigFilePending（AC-6.2.2） */
export function buildManifest(entries: readonly TreeEntry[]): { manifest: ManifestEntry[]; truncatedNote: boolean } {
  const manifest: ManifestEntry[] = [];
  for (const e of entries) {
    if (e.type !== 'blob') continue;
    if (e.path.startsWith('.git/') || e.path.includes('/.git/')) continue; // AC-6.2.1
    const kind = classifyPath(e.path);
    if (!kind) continue;
    const size = e.size ?? 0;
    manifest.push({
      path: e.path,
      sizeBytes: size,
      kind: refineKind(e, kind),
      bigFilePending: size > BIG_FILE_BYTES, // AC-6.2.2
    });
  }
  return { manifest, truncatedNote: false };
}

/** 活跃度分桶：≤7d active，≤30d recent，≤180d stale，其余 dormant */
export function activityOf(pushedAtIso: string, nowMs: number): ActivityBucket {
  const days = (nowMs - Date.parse(pushedAtIso)) / 86_400_000;
  if (days <= 7) return 'active';
  if (days <= 30) return 'recent';
  if (days <= 180) return 'stale';
  return 'dormant';
}

/** README 首图提取：markdown ![..](url) 或 <img src="...">；相对路径拼 raw URL */
export function extractPreviewImage(readmeMd: string | null, fullName: string, branch: string): string | null {
  if (!readmeMd) return null;
  const md = readmeMd.match(/!\[[^\]]*\]\(([^)\s]+)/);
  const html = readmeMd.match(/<img[^>]+src=["']([^"']+)/i);
  const src = md?.[1] ?? html?.[1];
  if (!src) return null;
  if (/^https?:\/\//i.test(src)) return src;
  const clean = src.replace(/^\.\//, '');
  return `https://raw.githubusercontent.com/${fullName}/${branch}/${clean}`;
}

/** 类别提示：topics + 名称/描述关键词（中文词表同义映射） */
const HINT_RULES: ReadonlyArray<[RegExp, AssetKindHint]> = [
  [/character|sprite|立绘|角色|chibi/i, 'model'],
  [/tile|map|scene|environment|场景|地图|地牢/i, 'scene'],
  [/anim|帧|骨骼|spine/i, 'animation'],
  [/\bui\b|icon|界面|图标|hud/i, 'ui'],
  [/texture|material|pbr|贴图|材质/i, 'texture'],
  [/sfx|audio|music|音效|音乐|bgm/i, 'audio'],
  [/vfx|particle|特效/i, 'video'],
  [/font|字体|点阵/i, 'font'],
];

export function hintKinds(candidate: Pick<RepoSummary, 'fullName' | 'description' | 'topics'>): AssetKindHint[] {
  const hay = `${candidate.fullName} ${candidate.description ?? ''} ${candidate.topics.join(' ')}`;
  const out = new Set<AssetKindHint>();
  for (const [re, kind] of HINT_RULES) if (re.test(hay)) out.add(kind);
  return [...out];
}
