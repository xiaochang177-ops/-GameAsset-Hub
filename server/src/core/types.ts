// 领域共享类型（core：不依赖框架/DB/HTTP —— architecture.md §1.2）

/** GitHub 搜索返回的仓库摘要（AC-6.1.1：star/license/更新时间必须可见） */
export interface RepoSummary {
  fullName: string;          // "owner/repo"
  description: string | null;
  stars: number;
  forks: number;
  topics: string[];
  language: string | null;
  pushedAt: string;          // ISO
  updatedAt: string;         // ISO
  htmlUrl: string;
  sizeKb: number;            // 仓库体积（KB，GitHub 口径）
  licenseSpdx: string | null; // API license 字段（可能为 null）
  isFork: boolean;
  defaultBranch: string;
  archived: boolean;
}

/** 仓库详情（getRepo 扩展字段，v1 与摘要同构，预留扩展） */
export type RepoDetail = RepoSummary;

/** git tree 条目（recursive=1） */
export interface TreeEntry {
  path: string;
  mode: string;
  type: 'blob' | 'tree';
  size?: number;
  sha: string;
}

/** 检索策略：关键词 / 话题 / README（code search 近似） */
export type SearchStrategy = 'keyword' | 'topic' | 'readme';

/** 一条已构建的搜索查询计划 */
export interface QueryPlan {
  id: string;                // 稳定 id：strategy+term hash
  q: string;                 // GitHub search q 串
  strategy: SearchStrategy;
  term: string;              // 原关键词（中文或英文）
  label: string;             // 任务台展示名
}

/** 资产类别提示 */
export type AssetKindHint =
  | 'model' | 'animation' | 'texture' | 'ui' | 'audio'
  | 'scene' | 'font' | 'video' | 'other';

/** 清单条目（FR-6.2：不含 .git；>50MB 标记大文件待审 AC-6.2.2） */
export interface ManifestEntry {
  path: string;
  sizeBytes: number;
  kind: AssetKindHint;
  bigFilePending: boolean;   // >50MB：不自动下载，待人工审
}

/** 活跃度分桶 */
export type ActivityBucket = 'active' | 'recent' | 'stale' | 'dormant';

/** 许可证证据（R4：强制留存） */
export interface LicenseEvidence {
  source: 'root-license' | 'subdir-license' | 'readme' | 'api-field';
  path?: string;             // 文件路径（root/subdir 时）
  spdx: string | null;       // 识别出的 SPDX（null=有文本但未识别）
  excerpt: string;           // 证据摘录（≤240 chars）
  detectedAt: string;        // ISO
}

/** 许可证判定结果（代码许可证 ≠ 美术资产许可证；不明者隔离） */
export interface LicenseVerdict {
  codeLicense: string | null;
  assetLicense: string | null;
  quarantined: boolean;      // true → 进审核队列，不自动入库
  reasons: string[];
  evidence: LicenseEvidence[];
}

/** 候选仓库分析结果（collector 产出，交 downloads/library 入库） */
export interface CandidateAnalysis {
  candidate: RepoSummary;
  kinds: AssetKindHint[];            // 类别提示（可多个）
  manifest: ManifestEntry[];
  manifestTruncated: boolean;        // tree API truncated 标志
  previewImage: string | null;       // raw URL 或 null
  activity: ActivityBucket;
  license: LicenseVerdict;
  analyzedAt: string;                // ISO
}

/** 采集任务记录（tasks 表的应用层形态） */
export interface TaskRecord {
  id: string;
  keyword: string;
  strategies: SearchStrategy[];
  status: TaskStatus;
  stage: TaskStage | null;
  progress: { discovered: number; analyzed: number; handedOff: number };
  quotaRemaining: number | null;     // AC-6.1.2 任务台显示
  backoffUntil: string | null;       // AC-6.1.2 恢复时间
  error: string | null;
  cancelRequested: boolean;
  createdAt: string;
  updatedAt: string;
}

/** PRD §状态机：queued → scanning → downloading → unpacking → classifying → ingesting → done|failed|cancelled */
export type TaskStatus =
  | 'queued' | 'scanning' | 'downloading' | 'unpacking'
  | 'classifying' | 'ingesting' | 'done' | 'failed' | 'cancelled';

/** 可重试阶段（失败卡「重试该阶段」按钮 retry(stage)，ui-spec L59） */
export type TaskStage = 'scanning' | 'downloading' | 'unpacking' | 'classifying' | 'ingesting';
