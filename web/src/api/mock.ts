/* 契约 mock：后端未就绪期间的并行开发数据源（任务书 t7）。
 * 端点与载荷严格对照 docs/architecture.md §5；/downloads 为契约缺口，mock 先行提供，联调时需 architect 确认。
 * 媒体资产以运行时 canvas/WAV 生成 data URI，保证离线可预览（精灵图 8×8、音频可试听、图像带透明区）。 */

import type {
  Asset, AssetType, CollectTask, CollectionSummary, DownloadJob, EventRow, LicenseInfo,
  PackDetail, PackSummary, Paged, PreviewDescriptor, ProjectDetail, ProjectSummary,
  RepoCandidate, ReviewItem, SearchFacets, SettingsPayload, StatsPayload,
} from './types';

/* ---------- 运行时媒体生成 ---------- */

function cnv(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

const PALETTES = [
  ['#7c5cff', '#38bdf8', '#34d399', '#fbbf24', '#f87171'],
  ['#f472b6', '#a78bfa', '#34d399', '#fb923c', '#60a5fa'],
  ['#facc15', '#4ade80', '#22d3ee', '#f87171', '#c084fc'],
];

/** 像素风占位图；seed 决定构图；transparent=true 时留透明区（棋盘格演示） */
export function makePixelArt(seed: number, w = 320, h = 200, transparent = false): string {
  const [c, g] = cnv(w, h);
  const pal = PALETTES[seed % PALETTES.length];
  let s = seed * 2654435761;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  g.fillStyle = transparent ? 'rgba(0,0,0,0)' : '#11141b';
  g.fillRect(0, 0, w, h);
  const cell = 16;
  for (let y = 0; y < h; y += cell) {
    for (let x = 0; x < w; x += cell) {
      if (transparent && rnd() < 0.3) continue; // 透明洞
      g.fillStyle = pal[Math.floor(rnd() * pal.length)];
      g.globalAlpha = 0.55 + rnd() * 0.45;
      g.fillRect(x, y, cell - 1, cell - 1);
    }
  }
  g.globalAlpha = 1;
  return c.toDataURL('image/png');
}

/** 精灵图：rows×cols 帧，每帧编号+图形，供切片查看器验证 AC-6.7.1（8×8→64 格） */
export function makeSpriteSheet(rows = 8, cols = 8, frame = 64): string {
  const [c, g] = cnv(cols * frame, rows * frame);
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const i = r * cols + col;
      const x = col * frame, y = r * frame;
      g.fillStyle = i % 2 === 0 ? '#161b25' : '#1b2130';
      g.fillRect(x, y, frame, frame);
      g.strokeStyle = 'rgba(124,92,255,.5)';
      g.strokeRect(x + 2.5, y + 2.5, frame - 5, frame - 5);
      g.fillStyle = PALETTES[i % PALETTES.length][i % 5];
      const m = frame * 0.22;
      if (i % 3 === 0) { g.beginPath(); g.arc(x + frame / 2, y + frame / 2, frame / 2 - m, 0, Math.PI * 2); g.fill(); }
      else if (i % 3 === 1) g.fillRect(x + m, y + m, frame - 2 * m, frame - 2 * m);
      else { g.beginPath(); g.moveTo(x + frame / 2, y + m); g.lineTo(x + frame - m, y + frame - m); g.lineTo(x + m, y + frame - m); g.closePath(); g.fill(); }
      g.fillStyle = '#e8ebf2';
      g.font = `${Math.floor(frame / 4)}px monospace`;
      g.fillText(String(i).padStart(2, '0'), x + 5, y + frame - 7);
    }
  }
  return c.toDataURL('image/png');
}

/** 合成 WAV（PCM16 单声道）data URI —— 音频试听离线可用 */
export function makeWav(seconds = 1.2, freq = 440): string {
  const sr = 8000;
  const n = Math.floor(sr * seconds);
  const buf = new DataView(new ArrayBuffer(44 + n * 2));
  const ws = (o: number, s: string) => { for (let i = 0; i < s.length; i++) buf.setUint8(o + i, s.charCodeAt(i)); };
  ws(0, 'RIFF'); buf.setUint32(4, 36 + n * 2, true); ws(8, 'WAVE'); ws(12, 'fmt ');
  buf.setUint32(16, 16, true); buf.setUint16(20, 1, true); buf.setUint16(22, 1, true);
  buf.setUint32(24, sr, true); buf.setUint32(28, sr * 2, true); buf.setUint16(32, 2, true); buf.setUint16(34, 16, true);
  ws(36, 'data'); buf.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const env = Math.min(1, t * 20) * Math.max(0, 1 - t / seconds);
    const v = (Math.sin(2 * Math.PI * freq * t) * 0.6 + Math.sin(2 * Math.PI * freq * 2 * t) * 0.25) * env;
    buf.setInt16(44 + i * 2, v * 32767, true);
  }
  let bin = '';
  const u8 = new Uint8Array(buf.buffer);
  for (let i = 0; i < u8.length; i += 8192) bin += String.fromCharCode(...u8.subarray(i, i + 8192));
  return 'data:audio/wav;base64,' + btoa(bin);
}

function peaksSvg(seed: number, len = 160): string {
  let s = seed * 7919;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const vals = Array.from({ length: len }, (_, i) => 0.25 + 0.7 * Math.abs(Math.sin(i / 9 + seed)) * (0.5 + rnd() * 0.5));
  const pts = vals.map((v, i) => `${((i / (len - 1)) * 320).toFixed(1)},${((1 - v) * 40).toFixed(1)}`).join(" ");
  return "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="40"><polyline fill="none" stroke="#38bdf8" stroke-width="1.5" points="${pts}"/></svg>`);
}

/* ---------- mock 存储 ---------- */

interface LicSeed { spdx: string | null; scope: LicenseInfo['scope']; note?: string; excerpt?: string }
const LIC_MIT: LicSeed = { spdx: 'MIT', scope: 'repo', excerpt: 'Permission is hereby granted, free of charge, to any person obtaining a copy…' };
const LIC_CC0: LicSeed = { spdx: 'CC0-1.0', scope: 'repo', excerpt: 'Creative Commons Legal Code — CC0 1.0 Universal … no rights reserved.' };
const LIC_BY: LicSeed = { spdx: 'CC-BY-4.0', scope: 'attribution', note: '署名：Kenney Vleugels', excerpt: 'Attribution 4.0 International — You must give appropriate credit…' };
const LIC_GPL: LicSeed = { spdx: 'GPL-3.0', scope: 'repo', excerpt: 'GNU GENERAL PUBLIC LICENSE Version 3, 29 June 2007 …' };
const LIC_NONE: LicSeed = { spdx: null, scope: 'repo', excerpt: '' };

let licId = 0;
function mkLic(s: LicSeed): LicenseInfo {
  return { id: ++licId, spdx: s.spdx, scope: s.scope, attributionNote: s.note ?? null, textExcerpt: s.excerpt || null, humanReviewed: false };
}

interface AssetSeed {
  name: string; type: AssetType; ext: string; bytes: number; lic: LicSeed; repo: string; path: string;
  tags: string[]; w?: number; h?: number; durMs?: number; rows?: number; cols?: number; big?: boolean; star?: boolean; daysAgo: number;
}

const SEEDS: AssetSeed[] = [
  { name: '像素战士spritesheet-8x8', type: 'image', ext: 'png', bytes: 84_213, lic: LIC_MIT, repo: 'openpixel/rogue-tiles', path: 'sheets/warrior.png', tags: ['角色', '像素'], rows: 8, cols: 8, w: 512, h: 512, daysAgo: 1, star: true },
  { name: '古风UI按钮集', type: 'image', ext: 'png', bytes: 156_004, lic: LIC_BY, repo: 'uxsnippets/guofeng-ui', path: 'buttons/set1.png', tags: ['UI界面', '国风'], w: 640, h: 400, daysAgo: 2 },
  { name: '森林tileset-四季', type: 'image', ext: 'png', bytes: 240_112, lic: LIC_CC0, repo: 'kenney-assets/tilekits', path: 'forest/tileset.png', tags: ['地图', '像素'], w: 512, h: 512, daysAgo: 3, star: true },
  { name: 'Boss红龙立绘-透明底', type: 'image', ext: 'png', bytes: 890_331, lic: LIC_NONE, repo: 'dragonpack/legends', path: 'art/boss_red.png', tags: ['怪物', '立绘'], w: 1024, h: 1024, daysAgo: 4 },
  { name: '特效-火焰连帧sheet', type: 'image', ext: 'png', bytes: 132_760, lic: LIC_MIT, repo: 'fxlib/pixel-fx', path: 'fire/sheet.png', tags: ['特效'], rows: 4, cols: 6, w: 384, h: 256, daysAgo: 5 },
  { name: '剑击音效.wav', type: 'audio', ext: 'wav', bytes: 19_220, lic: LIC_CC0, repo: 'freesound-lite/swords', path: 'hit_sword.wav', tags: ['音频', '战斗'], durMs: 1200, daysAgo: 2 },
  { name: 'BGM-草原风琴.wav', type: 'audio', ext: 'wav', bytes: 211_004, lic: LIC_BY, repo: 'chiptune-archive/fields', path: 'bgm_grass.wav', tags: ['音频', 'BGM'], durMs: 4200, daysAgo: 6 },
  { name: '开场CG海报帧', type: 'video', ext: 'mp4', bytes: 4_212_900, lic: LIC_GPL, repo: 'studio/opening-cg', path: 'poster/frame0.png', tags: ['视频'], durMs: 8400, daysAgo: 7 },
  { name: '低多边形树-模型占位', type: 'model3d', ext: 'glb', bytes: 2_311_008, lic: LIC_CC0, repo: 'poly-tree/pack', path: 'tree_low.glb', tags: ['3D模型'], daysAgo: 3 },
  { name: '圆体字体-标题款', type: 'font', ext: 'ttf', bytes: 1_120_340, lic: LIC_BY, repo: 'fontlab/round-gothic', path: 'RoundGothic-Bold.ttf', tags: ['字体'], daysAgo: 8 },
  { name: '物品表-data.json', type: 'data', ext: 'json', bytes: 45_120, lic: LIC_MIT, repo: 'rpgdata/items-db', path: 'items.json', tags: ['数据'], daysAgo: 9 },
  { name: '地牢砖块集合-暗色', type: 'image', ext: 'png', bytes: 98_400, lic: LIC_CC0, repo: 'kenney-assets/dungeon', path: 'tiles_dark.png', tags: ['地图'], w: 320, h: 320, daysAgo: 4 },
  { name: 'UI九宫格窗体-紫', type: 'image', ext: 'png', bytes: 33_210, lic: LIC_MIT, repo: 'uxsnippets/nine-slice', path: 'window_purple.png', tags: ['UI界面'], w: 256, h: 256, daysAgo: 5 },
  { name: '受击反馈闪白帧', type: 'image', ext: 'png', bytes: 8_112, lic: LIC_NONE, repo: 'fxlib/pixel-fx', path: 'hit_flash.png', tags: ['特效'], w: 64, h: 64, big: false, daysAgo: 6 },
  { name: '地图物-宝箱交互帧', type: 'image', ext: 'png', bytes: 22_040, lic: LIC_BY, repo: 'openpixel/rogue-tiles', path: 'props/chest.png', tags: ['地图', '交互'], rows: 1, cols: 6, w: 384, h: 64, daysAgo: 7 },
  { name: '环境音-洞穴滴水.wav', type: 'audio', ext: 'wav', bytes: 88_300, lic: LIC_CC0, repo: 'freesound-lite/cave', path: 'drip.wav', tags: ['音频', '环境'], durMs: 2600, daysAgo: 8 },
  { name: '雪原tileset', type: 'image', ext: 'png', bytes: 187_600, lic: LIC_CC0, repo: 'kenney-assets/tilekits', path: 'snow/tileset.png', tags: ['地图'], w: 512, h: 512, daysAgo: 10 },
  { name: '技能图标sheet-16格', type: 'image', ext: 'png', bytes: 66_500, lic: LIC_MIT, repo: 'iconforge/skills', path: 'skills_4x4.png', tags: ['UI界面', '图标'], rows: 4, cols: 4, w: 256, h: 256, daysAgo: 3, star: true },
  { name: '过场漫画-第一话', type: 'image', ext: 'png', bytes: 1_890_220, lic: LIC_NONE, repo: 'manga-export/ep01', path: 'page01.png', tags: ['立绘'], w: 1200, h: 1600, big: true, daysAgo: 11 },
  { name: 'UI音效-确认音.wav', type: 'audio', ext: 'wav', bytes: 9_400, lic: LIC_MIT, repo: 'chiptune-archive/ui', path: 'confirm.wav', tags: ['音频', 'UI'], durMs: 600, daysAgo: 12 },
];

function iso(daysAgo: number, h = 9): string {
  const d = new Date(Date.now() - daysAgo * 86_400_000);
  d.setHours(h, (daysAgo * 7) % 60, 0, 0);
  return d.toISOString();
}

function sha(seed: number): string {
  let s = '';
  let x = seed * 2246822519;
  for (let i = 0; i < 40; i++) { x = (x * 48271) & 0x7fffffff; s += (x % 16).toString(16); }
  return s;
}

function previewFor(a: Omit<Asset, 'preview'>): PreviewDescriptor {
  if (a.type === 'image' && a.spriteRows) return { kind: 'spritesheet', url: makeSpriteSheet(a.spriteRows, a.spriteCols ?? 8, a.width ? Math.floor(a.width / (a.spriteCols ?? 8)) : 64), atlasUrl: 'mock://atlas' };
  if (a.type === 'image') return { kind: 'image', url: makePixelArt(a.id * 31 + 7, 480, 300, a.name.includes('透明')) };
  if (a.type === 'audio') return { kind: 'audio', url: makeWav(Math.min(3, (a.durationMs ?? 1200) / 1000), 320 + (a.id % 5) * 110), peaksUrl: peaksSvg(a.id) };
  if (a.type === 'video') return { kind: 'video', url: '', posterUrl: makePixelArt(a.id * 17 + 3, 480, 270) };
  return { kind: 'model3d', url: '', draco: true };
}

const store = {
  assets: [] as Asset[],
  tasks: [] as CollectTask[],
  downloads: [] as DownloadJob[],
  packs: [] as PackDetail[],
  projects: [] as ProjectDetail[],
  collections: [] as CollectionSummary[],
  collectionItems: new Map<number, number[]>(),
  events: [] as EventRow[],
  repos: [] as RepoCandidate[],
  settings: { maxBytes: 40 * 1024 ** 3, concurrency: 2, port: 3210, cleanupEnabled: true, githubToken: '', libraryRoot: 'C:\\Users\\Administrator\\Desktop\\github\\gameasset-hub\\data\\library' } as SettingsPayload,
  seq: { asset: 0, task: 0, dl: 0, pack: 0, proj: 0, coll: 0, ev: 0 },
};

/* 种子装配 */
for (const s of SEEDS) {
  const id = ++store.seq.asset;
  const base: Omit<Asset, 'preview'> = {
    id, sha256: sha(id), name: s.name, ext: s.ext, mime: null, type: s.type, bytes: s.bytes,
    width: s.w ?? null, height: s.h ?? null, durationMs: s.durMs ?? null, fps: s.rows ? 8 : null,
    spriteRows: s.rows ?? null, spriteCols: s.cols ?? null, bigFilePending: !!s.big && s.bytes > 50 * 1024 * 1024,
    starred: !!s.star, tags: s.tags, createdAt: iso(s.daysAgo), lastAccessedAt: iso(Math.max(0, s.daysAgo - 1)),
    sources: [{ repoFullName: s.repo, repoSha: sha(id + 99).slice(0, 10), sourceUrl: `https://github.com/${s.repo}`, pathInRepo: s.path, addedAt: iso(s.daysAgo), license: mkLic(s.lic) }],
  };
  store.assets.push({ ...base, preview: previewFor(base) });
}

store.tasks = [
  { id: ++store.seq.task, status: 'done', stage: null, params: { keywords: 'pixel art rpg' }, progress: { stage: 'ingesting', done: 42, total: 42, quotaRemaining: null, backoffUntil: null, downloaded: 42, dedupHits: 6, ingested: 36 }, error: null, createdAt: iso(3), startedAt: iso(3), finishedAt: iso(3, 11), report: { dedupHits: [{ name: '森林tileset-四季', repo: 'kenney-assets/tilekits' }, { name: '剑击音效.wav', repo: 'freesound-lite/swords' }], degraded: [], msElapsed: 142_000 } },
  { id: ++store.seq.task, status: 'downloading', stage: null, params: { keywords: 'guofeng ui' }, progress: { stage: 'downloading', done: 17, total: 34, quotaRemaining: 12, backoffUntil: new Date(Date.now() + 37 * 60_000).toISOString(), downloaded: 17, dedupHits: 3, ingested: 0 }, error: null, createdAt: iso(0, 8), startedAt: iso(0, 8), finishedAt: null },
  { id: ++store.seq.task, status: 'failed', stage: 'unpacking', params: { repos: ['dragonpack/legends'] }, progress: { stage: 'unpacking', done: 2, total: 9, quotaRemaining: null, backoffUntil: null, downloaded: 9, dedupHits: 0, ingested: 2 }, error: '缺少外部工具 7za，zip 内嵌 rar 分卷无法解包（已降级登记）', createdAt: iso(1), startedAt: iso(1), finishedAt: iso(1, 14), report: { dedupHits: [], degraded: [{ name: 'legends-extra.7z.002', reason: '缺 7za，仅登记不解包' }], msElapsed: 61_000 } },
  { id: ++store.seq.task, status: 'queued', stage: null, params: { topics: ['game-art', 'pixel-art'] }, progress: null, error: null, createdAt: iso(0, 10), startedAt: null, finishedAt: null },
];

store.downloads = [
  { id: ++store.seq.dl, taskId: 2, fileName: 'guofeng-ui-set1.zip', bytes: 18_400_000, receivedBytes: 11_900_000, speedBps: 820_000, phase: 'cache', status: 'active', degraded: false, bigFilePending: false, resumed: true, finishedAt: null },
  { id: ++store.seq.dl, taskId: 2, fileName: 'guofeng-font-pack.7z', bytes: 52_300_000, receivedBytes: 4_100_000, speedBps: 0, phase: 'cache', status: 'paused', degraded: false, bigFilePending: true, resumed: false, finishedAt: null },
  { id: ++store.seq.dl, taskId: 3, fileName: 'legends-extra.7z.002', bytes: 96_000_000, receivedBytes: 96_000_000, speedBps: 0, phase: 'unpack', status: 'done', degraded: true, bigFilePending: true, resumed: false, finishedAt: iso(1, 14) },
  { id: ++store.seq.dl, taskId: 1, fileName: 'rogue-tiles-main.zip', bytes: 7_300_000, receivedBytes: 7_300_000, speedBps: 0, phase: 'verify', status: 'done', degraded: false, bigFilePending: false, resumed: false, finishedAt: iso(3, 11) },
];

const coverOf = (i: number) => store.assets[i].preview.url;
store.packs = [
  { id: ++store.seq.pack, name: '国风像素包', description: '古风UI+地图 tileset 合集', coverAssetId: 2, createdAt: iso(5), itemCount: 4, covers: [coverOf(1), coverOf(2), coverOf(12), coverOf(16)], licenseAgg: { undoc: 0, by: 2 }, items: [store.assets[1], store.assets[2], store.assets[12], store.assets[16]] },
  { id: ++store.seq.pack, name: '战斗特效套件', description: null, coverAssetId: 5, createdAt: iso(2), itemCount: 3, covers: [coverOf(4), coverOf(13), coverOf(0)], licenseAgg: { undoc: 1, by: 0 }, items: [store.assets[4], store.assets[13], store.assets[0]] },
];
store.projects = [
  { id: ++store.seq.proj, name: '武侠RPG-重制版', description: '像素风武侠项目，Unity 管线', engine: 'Unity', createdAt: iso(10), updatedAt: iso(1), assetCount: 5, licenseRisk: { by: 2, undoc: 1 }, items: [store.assets[0], store.assets[1], store.assets[3], store.assets[5], store.assets[17]] },
  { id: ++store.seq.proj, name: '太空射击-demo', description: null, engine: 'Godot', createdAt: iso(6), updatedAt: iso(3), assetCount: 3, licenseRisk: { by: 0, undoc: 0 }, items: [store.assets[8], store.assets[10], store.assets[15]] },
];
store.collections = [{ id: ++store.seq.coll, name: '关卡参考', createdAt: iso(4), itemCount: 2 }];
store.collectionItems.set(1, [2, 16]);

store.events = [
  { id: ++store.seq.ev, kind: 'cleanup', payload: { freedBytes: 18_200_000, objects: 34, reason: '派生物超限清理' }, createdAt: iso(1, 22) },
  { id: ++store.seq.ev, kind: 'dedup_merge', payload: { sha256: sha(3).slice(0, 12), merged: 2, into: '森林tileset-四季' }, createdAt: iso(2, 15) },
  { id: ++store.seq.ev, kind: 'license_change', payload: { assetId: 4, from: null, to: 'CC-BY-4.0', by: '本机用户' }, createdAt: iso(2, 10) },
  { id: ++store.seq.ev, kind: 'export', payload: { format: 'csv', exported: 12, targetDir: 'D:\\exports\\wuxia' }, createdAt: iso(3, 17) },
  { id: ++store.seq.ev, kind: 'setting_change', payload: { key: 'maxBytes', to: 40 * 1024 ** 3 }, createdAt: iso(4, 9) },
];

store.repos = [
  { fullName: 'kenney-assets/tilekits', owner: 'kenney-assets', description: 'Kit 风格 tileset 合集（CC0）', stars: 1240, licenseSpdx: 'CC0-1.0', updatedAt: iso(2), topics: ['tileset', 'pixel-art', 'game-art'] },
  { fullName: 'openpixel/rogue-tiles', owner: 'openpixel', description: 'Roguelike 角色/道具 sprite 库', stars: 860, licenseSpdx: 'MIT', updatedAt: iso(1), topics: ['roguelike', 'sprites'] },
  { fullName: 'uxsnippets/guofeng-ui', owner: 'uxsnippets', description: '国风游戏 UI 组件素材', stars: 430, licenseSpdx: 'CC-BY-4.0', updatedAt: iso(3), topics: ['ui', 'guofeng'] },
  { fullName: 'fxlib/pixel-fx', owner: 'fxlib', description: '像素特效帧动画集合', stars: 655, licenseSpdx: 'MIT', updatedAt: iso(5), topics: ['vfx', 'animation'] },
  { fullName: 'freesound-lite/swords', owner: 'freesound-lite', description: '冷兵器音效库', stars: 210, licenseSpdx: 'CC0-1.0', updatedAt: iso(8), topics: ['audio', 'sfx'] },
  { fullName: 'chiptune-archive/fields', owner: 'chiptune-archive', description: '芯片音乐 BGM 归档', stars: 340, licenseSpdx: 'CC-BY-4.0', updatedAt: iso(6), topics: ['music', 'chiptune'] },
  { fullName: 'dragonpack/legends', owner: 'dragonpack', description: 'Boss 立绘包（许可待审）', stars: 95, licenseSpdx: null, updatedAt: iso(4), topics: ['art', 'boss'] },
  { fullName: 'poly-tree/pack', owner: 'poly-tree', description: '低多边形植被 GLB', stars: 505, licenseSpdx: 'CC0-1.0', updatedAt: iso(9), topics: ['3d', 'lowpoly'] },
  { fullName: 'fontlab/round-gothic', owner: 'fontlab', description: '圆体中文字体', stars: 780, licenseSpdx: 'CC-BY-4.0', updatedAt: iso(12), topics: ['font', 'cjk'] },
  { fullName: 'rpgdata/items-db', owner: 'rpgdata', description: 'RPG 物品数值表 JSON', stars: 150, licenseSpdx: 'MIT', updatedAt: iso(15), topics: ['data', 'rpg'] },
  { fullName: 'iconforge/skills', owner: 'iconforge', description: '技能图标 sheet', stars: 290, licenseSpdx: 'MIT', updatedAt: iso(3), topics: ['icons'] },
  { fullName: 'manga-export/ep01', owner: 'manga-export', description: '过场漫画导出（大文件）', stars: 40, licenseSpdx: null, updatedAt: iso(11), topics: ['comic'] },
];

/* ---------- mock 处理器 ---------- */

const now = () => new Date().toISOString();
const delay = <T,>(v: T, ms = 90): Promise<T> => new Promise((res) => setTimeout(() => res(v), ms));

function paginate<T>(items: T[], cursor: string | null, limit = 12): Paged<T> {
  const start = cursor ? parseInt(cursor, 10) : 0;
  const slice = items.slice(start, start + limit);
  const next = start + limit < items.length ? String(start + limit) : null;
  return { items: slice, nextCursor: next, total: items.length };
}

function reviewItems(): ReviewItem[] {
  const out: ReviewItem[] = [];
  for (const a of store.assets) {
    const lic = a.sources[0]?.license;
    if (!lic || lic.humanReviewed) continue;
    const reason: ReviewItem['reason'] = lic.spdx === null ? 'undoc' : lic.scope === 'attribution' ? 'attribution' : 'conflict';
    if (reason === 'conflict' && lic.spdx !== 'GPL-3.0') continue; // mock：仅 GPL 标冲突样例
    out.push({ licenseId: lic.id, assetId: a.id, assetName: a.name, thumbUrl: a.preview.url, currentSpdx: lic.spdx, evidence: lic.textExcerpt || '无 LICENSE', reason });
  }
  return out;
}

function statsPayload(): StatsPayload {
  const total = store.assets.length;
  const approved = store.assets.filter((a) => a.sources[0]?.license && a.sources[0].license.humanReviewed).length;
  const trend = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(Date.now() - (29 - i) * 86_400_000);
    const base = (i % 7) + 2;
    return { date: d.toISOString().slice(5, 10), image: base + (i % 3), audio: i % 2, video: i % 5 === 0 ? 1 : 0, model3d: i % 6 === 0 ? 1 : 0, font: 0, data: i % 9 === 0 ? 1 : 0 };
  });
  const dist: Record<string, number> = {};
  for (const a of store.assets) { const s = a.sources[0]?.license?.spdx ?? '未声明'; dist[s] = (dist[s] ?? 0) + 1; }
  return {
    assetCount: total, packCount: store.packs.length, projectCount: store.projects.length,
    downloadsActive: store.downloads.filter((d) => d.status === 'active').length,
    licenseApprovedPct: Math.round((approved / total) * 100),
    lastUpdateRel: '3 分钟前',
    trend30d: trend,
    licenseDist: Object.entries(dist).map(([spdx, count]) => ({ spdx, count })),
    diskUsedBytes: 6_800_000_000, maxBytes: store.settings.maxBytes,
    lruEstFreeBytes: 1_400_000_000, dedupSavedBytes: 322_000_000, dedupGroups: 6,
  };
}

export interface MockRequest { method: string; path: string; body?: unknown; query?: URLSearchParams }

export async function mockHandle(req: MockRequest): Promise<unknown> {
  const { method, path, body, query } = req;
  const u = new URL(path, 'http://mock');
  const p = u.pathname;
  const q = query ?? u.searchParams;
  // discover
  if (method === 'GET' && p === '/api/v1/github/repos') {
    const kw = (q.get('q') ?? '').toLowerCase();
    let list = store.repos;
    if (kw) list = list.filter((r) => r.fullName.toLowerCase().includes(kw) || r.description.toLowerCase().includes(kw) || r.topics.some((t) => t.includes(kw)));
    return delay(paginate(list, q.get('cursor'), 8));
  }
  // tasks
  if (p === '/api/v1/tasks' && method === 'GET') {
    let list = store.tasks;
    const st = q.get('status');
    if (st) list = list.filter((t) => t.status === st);
    return delay([...list].reverse());
  }
  if (p === '/api/v1/tasks' && method === 'POST') {
    const b = body as CollectTask['params'];
    const t: CollectTask = { id: ++store.seq.task, status: 'queued', stage: null, params: b, progress: null, error: null, createdAt: now(), startedAt: null, finishedAt: null };
    store.tasks.push(t);
    store.events.unshift({ id: ++store.seq.ev, kind: 'task_state', payload: { taskId: t.id, to: 'queued' }, createdAt: now() });
    return delay(t, 150);
  }
  let m: RegExpMatchArray | null;
  if ((m = p.match(/^\/api\/v1\/tasks\/(\d+)\/cancel$/)) && method === 'POST') {
    const t = store.tasks.find((x) => x.id === +m![1]);
    if (t && (t.status === 'queued' || ['scanning', 'downloading', 'unpacking', 'classifying', 'ingesting'].includes(t.status))) { t.status = 'cancelled'; t.finishedAt = now(); }
    return delay(t ?? null, 120);
  }
  if ((m = p.match(/^\/api\/v1\/tasks\/(\d+)\/retry$/)) && method === 'POST') {
    const t = store.tasks.find((x) => x.id === +m![1]);
    if (t) { t.status = 'queued'; t.error = null; t.stage = null; }
    return delay(t ?? null, 120);
  }
  if ((m = p.match(/^\/api\/v1\/tasks\/(\d+)$/)) && method === 'GET') {
    return delay(store.tasks.find((x) => x.id === +m![1]) ?? null);
  }
  // assets
  if (p === '/api/v1/assets' && method === 'GET') {
    let list = store.assets;
    if (q.get('type')) list = list.filter((a) => a.type === q.get('type'));
    if (q.get('tag')) list = list.filter((a) => a.tags.includes(q.get('tag')!));
    if (q.get('license')) list = list.filter((a) => (q.get('license') === '__undoc' ? !a.sources[0]?.license?.spdx : a.sources[0]?.license?.spdx === q.get('license')));
    if (q.get('repo')) list = list.filter((a) => a.sources.some((s) => s.repoFullName === q.get('repo')));
    if (q.get('star')) list = list.filter((a) => a.starred);
    const sort = q.get('sort');
    if (sort === 'stars') list = [...list].sort((x, y) => y.id - x.id);
    else if (sort === 'size') list = [...list].sort((x, y) => y.bytes - x.bytes);
    else list = [...list].sort((x, y) => y.createdAt.localeCompare(x.createdAt));
    return delay(paginate(list, q.get('cursor'), 24));
  }
  if ((m = p.match(/^\/api\/v1\/assets\/(\d+)$/)) ) {
    const a = store.assets.find((x) => x.id === +m![1]);
    if (method === 'GET') return delay(a ?? null);
    if (method === 'PATCH') {
      const b = body as { tags?: string[]; starred?: boolean };
      if (a) { if (b.tags) a.tags = b.tags; if (b.starred !== undefined) a.starred = b.starred; }
      return delay(a ?? null, 120);
    }
    if (method === 'DELETE') {
      const i = store.assets.indexOf(a!);
      if (i >= 0) store.assets.splice(i, 1);
      return delay({ ok: true }, 120);
    }
  }
  // search
  if (p === '/api/v1/search' && method === 'GET') {
    const kw = (q.get('q') ?? '').toLowerCase();
    const list = store.assets.filter((a) => a.name.toLowerCase().includes(kw) || a.tags.some((t) => t.includes(kw)) || a.sources.some((s) => s.repoFullName.toLowerCase().includes(kw)));
    const facets: SearchFacets = { type: {}, license: {} };
    for (const a of list) { facets.type[a.type] = (facets.type[a.type] ?? 0) + 1; const s = a.sources[0]?.license?.spdx ?? '未声明'; facets.license[s] = (facets.license[s] ?? 0) + 1; }
    return delay({ items: paginate(list, q.get('cursor'), 24).items, nextCursor: null, facets, total: list.length });
  }
  // licenses review
  if (p === '/api/v1/licenses/review-queue' && method === 'GET') return delay(reviewItems());
  if ((m = p.match(/^\/api\/v1\/licenses\/(\d+)\/attribution$/)) && method === 'POST') {
    const lic = [...store.assets.flatMap((a) => a.sources.map((s) => s.license)).filter(Boolean)] .find((l) => l!.id === +m![1]) as LicenseInfo | undefined;
    const b = body as { note?: string; spdx?: string | null };
    if (lic) { if (b.note !== undefined) lic.attributionNote = b.note; if (b.spdx !== undefined) lic.spdx = b.spdx; lic.humanReviewed = true; }
    if (lic) store.events.unshift({ id: ++store.seq.ev, kind: 'license_change', payload: { licenseId: lic.id, to: lic.spdx, by: '本机用户' }, createdAt: now() });
    return delay(lic ?? null, 120);
  }
  // downloads（契约缺口，mock 先行）
  if (p === '/api/v1/downloads' && method === 'GET') {
    return delay([...store.downloads].sort((a, b) => (a.finishedAt ? 1 : 0) - (b.finishedAt ? 1 : 0)));
  }
  if ((m = p.match(/^\/api\/v1\/downloads\/(\d+)\/(pause|resume|cancel)$/) ) && method === 'POST') {
    const d = store.downloads.find((x) => x.id === +m![1]);
    if (d) { if (m![2] === 'pause') d.status = 'paused'; else if (m![2] === 'resume') d.status = 'active'; else { d.status = 'cancelled'; d.finishedAt = now(); } }
    return delay(d ?? null, 100);
  }
  // packs
  if (p === '/api/v1/packs' && method === 'GET') {
    return delay(store.packs.map(({ items: _it, ...rest }) => rest as PackSummary));
  }
  if (p === '/api/v1/packs' && method === 'POST') {
    const b = body as { name: string; description?: string; assetIds: number[] };
    const items = b.assetIds.map((id) => store.assets.find((a) => a.id === id)!).filter(Boolean);
    const pk: PackDetail = { id: ++store.seq.pack, name: b.name, description: b.description ?? null, coverAssetId: items[0]?.id ?? null, createdAt: now(), itemCount: items.length, covers: items.slice(0, 4).map((a) => a.preview.url), licenseAgg: { undoc: items.filter((a) => !a.sources[0]?.license?.spdx).length, by: items.filter((a) => a.sources[0]?.license?.spdx === 'CC-BY-4.0').length }, items };
    store.packs.push(pk);
    return delay(pk, 150);
  }
  if ((m = p.match(/^\/api\/v1\/packs\/(\d+)$/))) {
    const pk = store.packs.find((x) => x.id === +m![1]);
    if (method === 'GET') return delay(pk ?? null);
    if (method === 'DELETE') { store.packs.splice(store.packs.indexOf(pk!), 1); return delay({ ok: true }, 100); }
  }
  if ((m = p.match(/^\/api\/v1\/packs\/(\d+)\/items$/)) && method === 'PUT') {
    const pk = store.packs.find((x) => x.id === +m![1]);
    const b = body as { assetIds: number[] };
    if (pk) { pk.items = b.assetIds.map((id) => store.assets.find((a) => a.id === id)!).filter(Boolean); pk.itemCount = pk.items.length; pk.covers = pk.items.slice(0, 4).map((a) => a.preview.url); }
    return delay(pk ?? null, 120);
  }
  // projects
  if (p === '/api/v1/projects' && method === 'GET') {
    return delay(store.projects.map(({ items: _it, ...rest }) => rest as ProjectSummary));
  }
  if (p === '/api/v1/projects' && method === 'POST') {
    const b = body as { name: string; description?: string; engine?: string };
    const pr: ProjectDetail = { id: ++store.seq.proj, name: b.name, description: b.description ?? null, engine: b.engine ?? null, createdAt: now(), updatedAt: now(), assetCount: 0, licenseRisk: { by: 0, undoc: 0 }, items: [] };
    store.projects.push(pr);
    return delay(pr, 150);
  }
  if ((m = p.match(/^\/api\/v1\/projects\/(\d+)$/))) {
    const pr = store.projects.find((x) => x.id === +m![1]);
    if (method === 'GET') return delay(pr ?? null);
    if (method === 'DELETE') { store.projects.splice(store.projects.indexOf(pr!), 1); return delay({ ok: true }, 100); }
  }
  if ((m = p.match(/^\/api\/v1\/projects\/(\d+)\/items$/)) && method === 'PUT') {
    const pr = store.projects.find((x) => x.id === +m![1]);
    const b = body as { assetIds: number[]; mode?: 'add' | 'remove' };
    if (pr) {
      if (b.mode === 'remove') pr.items = pr.items.filter((a) => !b.assetIds.includes(a.id));
      else for (const id of b.assetIds) { const a = store.assets.find((x) => x.id === id); if (a && !pr.items.some((x) => x.id === id)) pr.items.push(a); }
      pr.updatedAt = now(); pr.assetCount = pr.items.length;
      pr.licenseRisk = { by: pr.items.filter((a) => a.sources[0]?.license?.spdx === 'CC-BY-4.0').length, undoc: pr.items.filter((a) => !a.sources[0]?.license?.spdx).length };
    }
    return delay(pr ?? null, 120);
  }
  if ((m = p.match(/^\/api\/v1\/projects\/(\d+)\/license-summary$/)) && method === 'GET') {
    const pr = store.projects.find((x) => x.id === +m![1]);
    return delay(pr ? pr.licenseRisk : null, 80);
  }
  // collections
  if (p === '/api/v1/collections' && method === 'GET') return delay(store.collections);
  if (p === '/api/v1/collections' && method === 'POST') {
    const b = body as { name: string };
    const c: CollectionSummary = { id: ++store.seq.coll, name: b.name, createdAt: now(), itemCount: 0 };
    store.collections.push(c); store.collectionItems.set(c.id, []);
    return delay(c, 120);
  }
  if ((m = p.match(/^\/api\/v1\/collections\/(\d+)\/items$/)) && method === 'PUT') {
    const c = store.collections.find((x) => x.id === +m![1]);
    const b = body as { assetIds: number[] };
    if (c) { store.collectionItems.set(c.id, b.assetIds); c.itemCount = b.assetIds.length; }
    return delay(c ?? null, 100);
  }
  // export
  if (p === '/api/v1/export' && method === 'POST') {
    const b = body as { assetIds: number[]; format: 'csv' | 'json'; targetDir?: string };
    const picked = store.assets.filter((a) => b.assetIds.includes(a.id));
    const skippedUndeclared = picked.filter((a) => !a.sources[0]?.license?.spdx).length;
    store.events.unshift({ id: ++store.seq.ev, kind: 'export', payload: { format: b.format, exported: picked.length - skippedUndeclared, targetDir: b.targetDir ?? '' }, createdAt: now() });
    return delay({ ok: true, format: b.format, exported: picked.length - skippedUndeclared, skippedUndeclared, targetDir: b.targetDir ?? '' } satisfies import('./types').ExportResult, 200);
  }
  // settings
  if (p === '/api/v1/settings' && method === 'GET') return delay(store.settings);
  if (p === '/api/v1/settings' && method === 'PUT') {
    store.settings = { ...store.settings, ...(body as Partial<SettingsPayload>) };
    store.events.unshift({ id: ++store.seq.ev, kind: 'setting_change', payload: { keys: Object.keys(body as object) }, createdAt: now() });
    try { localStorage.setItem('gh-settings-mock', JSON.stringify(store.settings)); } catch { /* ignore */ }
    return delay(store.settings, 120);
  }
  // stats / events / system
  if (p === '/api/v1/stats' && method === 'GET') return delay(statsPayload());
  if (p === '/api/v1/events' && method === 'GET') {
    let list = store.events;
    if (q.get('kind')) list = list.filter((e) => e.kind === q.get('kind'));
    return delay(paginate(list, q.get('cursor'), 20));
  }
  if (p === '/api/v1/health' && method === 'GET') return delay({ ok: true, mode: 'mock' });
  if (p === '/api/v1/system/backup' && method === 'POST') return delay({ ok: true, file: `hub-${Date.now()}.db` }, 300);

  throw new Error(`mock 未实现端点: ${method} ${p}`);
}

/* 设置持久化回读（刷新后保留 mock 中的设置修改） */
try {
  const raw = localStorage.getItem('gh-settings-mock');
  if (raw) store.settings = { ...store.settings, ...JSON.parse(raw) };
} catch { /* ignore */ }
