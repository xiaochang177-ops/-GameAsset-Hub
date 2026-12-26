/* REST /api/v1 契约类型 — 对照 docs/architecture.md §5（Fastify schema 为单一事实源，此处为 web 端镜像） */

export type AssetType = 'image' | 'audio' | 'video' | 'model3d' | 'font' | 'data';

export interface PreviewDescriptor {
  kind: 'image' | 'spritesheet' | 'audio' | 'video' | 'model3d';
  url: string;
  peaksUrl?: string;
  atlasUrl?: string;
  posterUrl?: string;
  draco?: boolean;
}

export interface LicenseInfo {
  id: number;
  spdx: string | null; // null = 未声明（UNDECLARED）
  scope: 'repo' | 'subdir' | 'attribution';
  attributionNote: string | null;
  textExcerpt: string | null;
  humanReviewed: boolean;
}

export interface AssetSource {
  repoFullName: string;
  repoSha: string;
  sourceUrl: string;
  pathInRepo: string;
  addedAt: string;
  license: LicenseInfo | null;
}

export interface Asset {
  id: number;
  sha256: string;
  name: string;
  ext: string;
  mime: string | null;
  type: AssetType;
  bytes: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  fps: number | null;
  spriteRows: number | null;
  spriteCols: number | null;
  bigFilePending: boolean;
  starred: boolean;
  tags: string[];
  createdAt: string;
  lastAccessedAt: string;
  sources: AssetSource[];
  preview: PreviewDescriptor;
}

export interface Paged<T> {
  items: T[];
  nextCursor: string | null;
  total?: number;
}

export interface RepoCandidate {
  fullName: string;
  owner: string;
  description: string;
  stars: number;
  licenseSpdx: string | null;
  updatedAt: string;
  topics: string[];
}

export type TaskStatus =
  | 'queued' | 'scanning' | 'downloading' | 'unpacking' | 'classifying' | 'ingesting'
  | 'done' | 'failed' | 'cancelled';

export const TASK_STAGES: TaskStatus[] = ['queued', 'scanning', 'downloading', 'unpacking', 'classifying', 'ingesting'];

export interface TaskProgress {
  stage: TaskStatus;
  done: number;
  total: number;
  quotaRemaining: number | null;
  backoffUntil: string | null;
  downloaded: number;
  dedupHits: number;
  ingested: number;
}

export interface TaskReport {
  dedupHits: { name: string; repo: string }[];
  degraded: { name: string; reason: string }[];
  msElapsed: number;
}

export interface CollectTask {
  id: number;
  status: TaskStatus;
  stage: string | null; // 失败阶段，供 retry(stage)
  params: { keywords?: string; topics?: string[]; repos?: string[] };
  progress: TaskProgress | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  report?: TaskReport;
}

export interface DownloadJob {
  id: number;
  taskId: number;
  fileName: string;
  bytes: number;
  receivedBytes: number;
  speedBps: number;
  phase: 'cache' | 'verify' | 'unpack';
  status: 'active' | 'paused' | 'done' | 'cancelled' | 'failed';
  degraded: boolean; // 7z/rar 缺外部工具，仅登记不解包（R5）
  bigFilePending: boolean; // >50MB 待审（AC-6.2.2）
  resumed: boolean; // 断点续传
  finishedAt: string | null;
}

export interface StatsPayload {
  assetCount: number;
  packCount: number;
  projectCount: number;
  downloadsActive: number;
  licenseApprovedPct: number;
  lastUpdateRel: string;
  trend30d: { date: string; image: number; audio: number; video: number; model3d: number; font: number; data: number }[];
  licenseDist: { spdx: string; count: number }[];
  diskUsedBytes: number;
  maxBytes: number;
  lruEstFreeBytes: number;
  dedupSavedBytes: number;
  dedupGroups: number;
}

export type EventKind = 'task_state' | 'license_change' | 'cleanup' | 'dedup_merge' | 'export' | 'setting_change';

export interface EventRow {
  id: number;
  kind: EventKind;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface ReviewItem {
  licenseId: number;
  assetId: number;
  assetName: string;
  thumbUrl: string;
  currentSpdx: string | null;
  evidence: string; // LICENSE 首 200 字或「无 LICENSE」
  reason: 'undoc' | 'attribution' | 'conflict';
}

export interface SettingsPayload {
  maxBytes: number;
  concurrency: number;
  port: number;
  cleanupEnabled: boolean;
  githubToken: string;
  libraryRoot: string;
}

export interface PackSummary {
  id: number;
  name: string;
  description: string | null;
  coverAssetId: number | null;
  createdAt: string;
  itemCount: number;
  covers: string[]; // 缩略 url（≤4）
  licenseAgg: { undoc: number; by: number };
}

export interface PackDetail extends PackSummary {
  items: Asset[];
}

export interface ProjectSummary {
  id: number;
  name: string;
  description: string | null;
  engine: string | null;
  createdAt: string;
  updatedAt: string;
  assetCount: number;
  licenseRisk: { by: number; undoc: number };
}

export interface ProjectDetail extends ProjectSummary {
  items: Asset[];
}

export interface CollectionSummary {
  id: number;
  name: string;
  createdAt: string;
  itemCount: number;
}

export interface SearchFacets {
  type: Partial<Record<AssetType, number>>;
  license: Record<string, number>;
}

export interface ExportResult {
  ok: true;
  format: 'csv' | 'json';
  exported: number;
  skippedUndeclared: number;
  targetDir: string;
}
