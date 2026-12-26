# GameAsset Hub 游戏资产工坊 — 系统架构与技术选型设计（Design）

> 任务 t3 产出 · architect · 2026-12-26
> 输入：[docs/research/feasibility.md](research/feasibility.md)（t1）、[docs/PRD.md](PRD.md)（t2）、captain 约束邮件（R1/R2/R3、OQ-1/OQ-2 决定）。
> 范围：技术栈决定、进程模型、模块边界、数据库 Schema、REST API 契约、目录结构、可插拔 AI 接口、备份恢复、存储策略。
> 编号口径：沿用 PRD §0 重建口径（FR-6.x ↔ 任务书 6.1–6.11）；**OQ-1 决定：维持现状，不再重编号**（captain 2026-12-26）。
> 工程要求说明：任务书第九章原文未随仓库落盘；本文按已入档约束执行——pnpm 唯一包管理（R1）、TypeScript strict、Vitest 测试先行、中文 UI 文案、Windows 路径一等公民、运行时零付费服务、版权证据强制。若第九章另有细则，以增量修订本文方式合入。

---

## 1. 架构总览与技术栈决定

### 1.1 形态决定：单体本地服务（采纳建议栈，理由如下）

**决定：单一 Node.js 进程承载 Fastify API + 静态托管 React SPA；嵌入式 SQLite 为唯一持久化；无云依赖、无账号体系。**

理由（对照备选）：

| 决策点 | 选择 | 备选与否决理由 |
|---|---|---|
| 部署形态 | 单进程单体 + 一键脚本启动 | Electron：绑定桌面壳、体积大、v1 定位为网页端（PRD 硬约束 1）；微服务：单人单机场景无收益，运维成本为正。 |
| 后端框架 | Fastify 5（TS） | Express：类型弱、生态旧；Hono：边缘导向，本机常驻服务无优势。Fastify schema 校验天然支撑 §5 API 契约。 |
| 前端 | React 18 + Vite（TS），构建产物由 server 静态托管 | Vue3 可行但团队栈统一 TS+React；SPA 直连同源 /api 免 CORS。 |
| 存储 | better-sqlite3（FTS5，trigram 分词） | node:sqlite 实验态弃用；Meilisearch 需常驻第二进程，违背"零运维"；Postgres 对单机过重。万级资产 FTS5 足够（PRD AC-6.9.1 p95<500ms）。 |
| 缩略图/派生 | sharp（libvips 预编译）+ FFmpeg（外部二进制，本机已有） | jimp 慢；ImageMagick 需另装。 |
| 3D 预览 | @google/model-viewer（Draco/meshopt 预处理） | three 裸写成本高；model-viewer 自带轨道控制/动画。 |
| 采集 | Octokit/rest.js + `git clone --depth 1` + sparse-checkout | 逐文件 API 在匿名限流下不可行（R2）。 |
| 解压 | yauzl(zip)/tar-stream；7z/rar 可选外部 7za，缺失降级"仅登记不解包"（R5） | — |

### 1.2 分层与依赖规则（六边形，依赖只向内指）

```
web/ (React SPA)                     ← 最外层，仅经 REST 通信
server/routes + schemas (Interface Adapters)
server/modules/* (应用层用例编排)      collector / downloads / library / search / license / ai-plug
server/core (领域内核)                实体、状态机、事件总线、端口(Port)定义 —— 不依赖框架/DB/HTTP
server/adapters (驱动实现)            SqliteAssetRepo、FsLibraryStore、GithubGateway、FfmpegAdapter…
```

规则：core 不得 import fastify/better-sqlite3/fs；模块间只经 Port 接口与事件总线通信；测试用 In-Memory Adapter，无 DB/网络即可跑 core 用例。

### 1.3 关键非功能指标（承接 PRD §1）

- 单仓 ≤200 文件采集入库 ≤3 min；检索 p95 <500ms（10k 资产）；重复入库率 0；许可证据覆盖率 100%。
- 服务仅绑定 `127.0.0.1:<port>`（默认 3210，可配）；GITHUB_TOKEN 存 settings 表（本机明文，文档注明风险与缓解：不进 git、导出包不含 token）。

---

## 2. 进程模型与一键启动

### 2.1 进程拓扑

```
start.ps1 ──▶ hub-server (Node 单进程, Fastify)
                ├─ HTTP: /api/v1/* + 静态 web/dist
                ├─ 采集管线：进程内异步队列（并发数可配，默认 2）
                ├─ worker_threads: sharp 切片/peaks 等 CPU 密集派生
                └─ child_process: ffmpeg 抽帧、git clone、可选 7za
```

- 队列与状态机在进程内实现（单用户无需消息中间件）；崩溃后 tasks 表中 `queued/scanning/...` 态于启动时标记为 `failed(reason=crash)` 并可 retry(stage)。
- 取消语义：管线在每个检查点（清单条目、下载块、解包条目、入库批次）检查 cancel 标志，不留半写文件（AC-6.1.3）——写入一律"临时文件 + rename"。
- 日志：`data/logs/app.log` 按日轮转，结构化 JSON 行；任务台事件流读 events 表而非日志。

### 2.2 一键启动脚本（scripts/start.ps1，配套 stop.ps1）

流程：① 探测 node/pnpm（缺 pnpm 则执行 R1 安装命令）→ ② `pnpm install`（lockfile 新鲜时跳过）→ ③ web/dist 缺失或过期则 `pnpm build:web` → ④ 启动 `node server/dist/index.js`（后台，PID 写 `data/hub.pid`）→ ⑤ 打开浏览器 `http://127.0.0.1:3210`。开发模式 `pnpm dev`：vite dev server + `--watch` 后端，proxy /api。所有脚本走 pnpm（约束 6/R1）。

### 2.3 引导配置（数据库之前存在）

`data/config.json`：`{ port, libraryRoot, dataDir, githubToken? }`。其余全部设置（maxBytes、并发、清理开关等）入 settings 表，经 /api/settings 读写（FR-6.11）。

---

## 3. 模块边界（collector / library / downloads / search / license / ai-plug）

| 模块 | 职责（对应 FR） | 拥有数据 | 依赖（Port） | 对外 Port |
|---|---|---|---|---|
| **collector** | GitHub 发现（关键词/topic）、仓库分析（浅克隆+清单解析，6.1/6.2）、任务状态机编排（§6 状态机） | tasks | GithubGateway、TaskRepo | `createTask/discover/retry/cancel` |
| **downloads** | 缓存区下载、校验 sha256、断点策略、解包过滤（6.4） | cache/downloads | FsCache、Hasher | `fetchManifest/unpack` |
| **library** | 内容寻址存储、入库管线（去重 6.6→派生 6.7→落库）、容量治理 LRU（6.5）、库审计 | library/、assets、dedup_groups、events(cleanup/dedup) | LibraryStore、Deriver(sharp/ffmpeg)、AssetRepo | `ingest/capacityCheck/audit` |
| **search** | FTS5 查询构建、筛选器、facet 计数（6.9） | asset_fts（读） | AssetRepo | `query/facet` |
| **license** | LICENSE 抓取、SPDX 识别、最严合并、子目录覆盖、审核队列、署名备注（6.3） | licenses、asset_sources.license_scope | LicenseFetcher | `resolve/reviewQueue/setAttribution` |
| **ai-plug** | 可插拔打标接口注册与调度（v1 无实装，仅接口+null provider；见 §7） | —（建议写回 assets.tags 候选列） | AiProviderRegistry | `register/tagBatch` |

横切：`core/events`（进程内事件总线：task.state、asset.ingested、cleanup.ran、license.changed）、`core/db`（迁移器）、`adapters/github`、`adapters/media`。

依赖图（无环）：

```mermaid
graph TD
  routes --> collector & library & search & license & aiplug_app
  collector --> core_state & gh_port
  library --> core_events & store_port & deriver_port
  downloads --> fs_port
  search --> repo_port
  license --> fetch_port
  adapters[adapters: sqlite/fs/github/ffmpeg/sharp] -.实现.- store_port & gh_port & deriver_port & fetch_port & repo_port
```

模块 ↔ FR 映射完整性自查：6.1/6.2 collector；6.3 license；6.4 downloads；6.5/6.6/6.7 library；6.8 web 预览器矩阵（前端组件，契约见 §5 preview 字段）；6.9 search；6.10 projects/collections（应用层薄模块，挂 library 路由组）；6.11 export/settings（routes 直接编排 repo）。

---

## 4. 数据库 Schema（SQLite，better-sqlite3，FTS5）

迁移：`server/adapters/sqlite/migrations/NNN_*.sql` 顺序执行，`schema_migrations(version PK, applied_at)` 记录。PRAGMA：`journal_mode=WAL, foreign_keys=ON`。

```sql
CREATE TABLE settings (
  key TEXT PRIMARY KEY,              -- maxBytes / concurrency / port / cleanupEnabled / githubToken ...
  value TEXT NOT NULL,               -- JSON 标量
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK(kind IN ('collect')),
  status TEXT NOT NULL CHECK(status IN ('queued','scanning','downloading','unpacking','classifying','ingesting','done','failed','cancelled')),
  stage TEXT,                        -- 失败阶段，供 retry(stage)
  params JSON NOT NULL,              -- {keywords?, topics?, repos?, tokenMode}
  progress JSON,                     -- {stage, done, total, quotaRemaining, backoffUntil}
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT, finished_at TEXT
);

CREATE TABLE licenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  spdx TEXT,                         -- 'MIT'/'CC0'/'CC-BY'… NULL='未声明'(UNDECLARED)
  text_path TEXT,                    -- data/library/_licenses/<id>.txt 原文摘录或全文
  scope TEXT NOT NULL CHECK(scope IN ('repo','subdir','attribution')),
  attribution_note TEXT,             -- AC-6.3.3 改判"需署名"
  human_reviewed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sha256 TEXT NOT NULL UNIQUE,       -- 内容寻址 + 去重键（FR-6.6）
  name TEXT NOT NULL, ext TEXT NOT NULL, mime TEXT,
  type TEXT NOT NULL CHECK(type IN ('image','audio','video','model3d','font','data')),
  bytes INTEGER NOT NULL,
  width INT, height INT, duration_ms INT, fps REAL,   -- 派生元数据（6.7）
  peaks_path TEXT,                   -- 音频 peaks JSON（R8）
  atlas_path TEXT, sprite_rows INT, sprite_cols INT,  -- spritesheet（AC-6.7.1）
  big_file_pending INTEGER NOT NULL DEFAULT 0,        -- >50MB 待审（AC-6.2.2）
  last_accessed_at TEXT NOT NULL DEFAULT (datetime('now')),  -- LRU 依据
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_assets_type ON assets(type);
CREATE INDEX idx_assets_lru ON assets(last_accessed_at);

CREATE TABLE asset_sources (          -- 一资产多来源（去重合并历史，AC-6.6.1）
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_id INTEGER NOT NULL REFERENCES assets(id),
  license_id INTEGER REFERENCES licenses(id),
  repo_full_name TEXT NOT NULL, repo_sha TEXT NOT NULL,
  source_url TEXT NOT NULL, path_in_repo TEXT NOT NULL,
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(asset_id, repo_full_name, path_in_repo)
);
CREATE INDEX idx_sources_repo ON asset_sources(repo_full_name);

CREATE TABLE dedup_groups (           -- 审计视图的物化（PRD §8 实体清单要求）
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sha256 TEXT NOT NULL UNIQUE,
  canonical_asset_id INTEGER NOT NULL REFERENCES assets(id),
  merge_history JSON NOT NULL DEFAULT '[]',  -- [{assetId, mergedAt, fromRepo}]
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE packs (                  -- 素材包管理（导航第 4 项）
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, description TEXT, cover_asset_id INTEGER REFERENCES assets(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE pack_items (pack_id INTEGER REFERENCES packs(id), asset_id INTEGER REFERENCES assets(id), position INT, PRIMARY KEY(pack_id, asset_id));

CREATE TABLE projects (               -- FR-6.10
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, description TEXT, engine TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE project_items (project_id INTEGER REFERENCES projects(id), asset_id INTEGER REFERENCES assets(id), added_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY(project_id, asset_id));

CREATE TABLE collections (            -- 轻量自定义分组
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE collection_items (collection_id INTEGER REFERENCES collections(id), asset_id INTEGER REFERENCES assets(id), PRIMARY KEY(collection_id, asset_id));

CREATE TABLE events (                 -- 审计事件流（设置页可见：许可变更/清理/去重合并）
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK(kind IN ('task_state','license_change','cleanup','dedup_merge','export','setting_change')),
  payload JSON NOT NULL,              -- cleanup: {freedBytes, objects, reason}; license_change: {assetId, from, to}
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_events_kind_time ON events(kind, created_at);

-- 全文检索（R6：trigram 支持中文子串匹配）
CREATE VIRTUAL TABLE asset_fts USING fts5(
  name, tags, description, repo_full_name,
  content='assets', content_rowid='id', tokenize='trigram'
);
CREATE TRIGGER assets_ai AFTER INSERT ON assets BEGIN
  INSERT INTO asset_fts(rowid, name, tags, description, repo_full_name)
  VALUES (new.id, new.name, coalesce((SELECT group_concat(distinct s.repo_full_name) FROM asset_sources s WHERE s.asset_id=new.id),''), '', '');
END;
-- UPDATE/DELETE 触发器同理维护；tags 列经 rebuild 命令同步手动标签。
```

存储布局（内容寻址，FR-6.5）：`data/library/<sha前2>/<sha>.<ext>` 原文件；`data/library/_deriv/<sha前2>/<sha>/thumb.webp|peaks.json|atlas.json|frames/` 派生物（可重建，LRU 先清）；`data/library/_licenses/<licenseId>.txt`；下载缓存区 `data/cache/downloads/<taskId>/` 与库分离（FR-6.4）。

---

## 5. REST API 契约（/api/v1，错误 envelopes 统一）

约定：JSON body；分页 cursor（`?cursor=&limit=`，响应带 `nextCursor`）；错误体 `{ "error": { "code": "...", "message": "中文", "details?" } }`；所有写操作幂等键为业务唯一约束（如 task params、UNIQUE 键），重放返回既有资源。Fastify schema 即契约单一事实源，web 端类型由 `fastify typebox` 生成共享。

| 组 | 端点 | 说明 |
|---|---|---|
| discover | `GET /github/repos?q=&topics=&page=` | 关键词/topic 候选仓库（star/license/updated，AC-6.1.1） |
| tasks | `POST /tasks` `{keywords?,topics?,repos?}` → 201 task | 创建采集任务 |
| | `GET /tasks?status=` / `GET /tasks/:id` | 列表/详情（含 progress.quotaRemaining/backoffUntil，AC-6.1.2） |
| | `POST /tasks/:id/cancel` · `POST /tasks/:id/retry {stage}` | 检查点取消 / 单阶段重试 |
| assets | `GET /assets?type=&tag=&license=&repo=&sort=&cursor=` | 资产墙筛选（AC-6.9.2） |
| | `GET /assets/:id`（含 sources/licenses/preview 描述符） · `PATCH /assets/:id`（标签编辑） · `DELETE /assets/:id` | 详情/改标签/删除 |
| search | `GET /search?q=&type=&facets=type,license` | FTS5 查询 + facet 计数 |
| licenses | `GET /licenses/review-queue` · `POST /licenses/:id/attribution {note}` | 授权审核页（FR-6.3） |
| packs | `GET/POST /packs` · `GET/PATCH/DELETE /packs/:id` · `PUT /packs/:id/items {assetIds[]}` | 素材包 CRUD |
| projects | `GET/POST /projects` · `GET/DELETE /projects/:id` · `PUT /projects/:id/items {assetIds[],mode:add|remove}` · `GET /projects/:id/license-summary` | FR-6.10（聚合"需署名 ×n"，AC-6.10.2） |
| collections | `GET/POST /collections` · `PUT /collections/:id/items` | 轻量分组 |
| export | `POST /export {assetIds[], format:'csv'|'json', copyFiles?:bool, targetDir?}` | 版权证据包（AC-6.11.1；未声明资产不入"可商用"结果，AC-6.3.2） |
| downloads | `GET /downloads` · `POST /downloads {taskId, entries[{url,relPath,sha256?,bytes?}]}` · `POST /downloads/:id/(pause\|resume\|cancel\|retry)` | FR-6.4 下载中心；视图载荷即前端 `DownloadJob`（id/taskId/fileName/bytes/receivedBytes/speedBps/phase/status/degraded/bigFilePending/resumed/finishedAt），进行中置前（t8 联调补入契约缺口） |
| settings | `GET/PUT /settings {maxBytes,concurrency,port,cleanupEnabled,githubToken,libraryRoot?}` | AC-6.11.2 回显 |
| stats | `GET /stats` | 仪表盘/统计区；载荷严格对齐前端 `StatsPayload`（assetCount/packCount/projectCount/downloadsActive/licenseApprovedPct/lastUpdateRel/trend30d[30]/licenseDist/diskUsedBytes/maxBytes/lruEstFreeBytes/dedupSavedBytes/dedupGroups） |
| events | `GET /events?kind=&cursor=` | 审计事件流 |
| system | `GET /health` · `POST /system/backup` · `GET /system/restore/status` | §8 备份恢复触发 |

**t8 集成定稿补充**：① 监听策略——默认 `127.0.0.1`，设置键 `lanEnabled=true` 时绑 `0.0.0.0`（局域网访问），端口取 `port`；② 前端同源托管——存在 `web/dist`（或 `webDist` 覆盖）时由 `setNotFoundHandler` 提供静态文件 + SPA 回退到 index.html，`/api/*` 仍返回 JSON 404 envelope；③ 事件种类扩展 `download.done`/`download.failed`，经迁移 `002_events_download_kinds.sql` 重建 events 表放宽 CHECK；④ 一键启动落地为 `scripts/start.bat` + `scripts/start.ps1`（Node 定位→tools/pnpm.cjs 引导→装依赖→建前端→后台起服→健康轮询→开浏览器），停止用 `scripts/stop.ps1`。

示例 — 创建任务：`POST /api/v1/tasks {"keywords":"pixel art rpg"}` → `201 {"id":7,"status":"queued",...}`；搜索：`GET /api/v1/search?q=古风 UI&facets=type,license` → `{"items":[…],"nextCursor":null,"facets":{"type":{"image":12,…}}}`。

预览契约：资产详情的 `preview` 字段给出类型分派描述符 `{kind:'image'|'spritesheet'|'audio'|'video'|'model3d', url, peaksUrl?, atlasUrl?, posterUrl?, draco?:bool}`，前端预览器矩阵按 kind 挂载（FR-6.8）。

---

## 6. 目录结构（pnpm workspace 单体仓库）

```
gameasset-hub/
├─ package.json / pnpm-workspace.yaml / tsconfig.base.json (strict)
├─ scripts/start.ps1 · stop.ps1 · dev.ps1        # 一键启动（§2.2）
├─ server/
│  ├─ src/index.ts            # 引导：迁移→注册路由→静态托管→监听
│  ├─ src/core/               # 领域内核：state-machine.ts、events.ts、ports/*.ts（无框架依赖）
│  ├─ src/modules/{collector,downloads,library,search,license,ai-plug,projects,export}/
│  ├─ src/routes/             # Fastify 插件 + TypeBox schema（API 契约）
│  └─ adapters/sqlite/migrations/*.sql · adapters/{github,media,fs}/
├─ web/                       # React+Vite SPA（中文 UI；预览器组件 previewers/*）
├─ tests/                     # vitest：core 单测（内存 adapter）+ 集成（临时库）
├─ docs/                      # PROJECT_STATE.md、research/、PRD、architecture、adr/
└─ data/                      # 运行时（gitignore）：hub.db、config.json、library/、cache/、logs/、backups/、hub.pid
```

---

## 7. 可插拔 AI 接口定义（v1 仅接口，PRD §5 非目标）

```ts
// server/src/core/ports/ai-provider.ts
interface AiTagInput { assetId: number; name: string; type: AssetType; repoFullName: string; thumbPath?: string }
interface TagSuggestion { tag: string; confidence: number; source: string }
interface AiProvider {
  readonly id: string; readonly label: string;          // 'ollama-local' | 'null'
  capabilities(): ('tag' | 'describe')[];
  isAvailable(): Promise<boolean>;                       // 如探测 Ollama 端口
  tagBatch(items: AiTagInput[], opts: { signal?: AbortSignal }): Promise<Map<number, TagSuggestion[]>>;
}
// 注册表：AiRegistry.register(provider)；调度：入库管线 classifying 阶段调用已启用 provider，
// 建议标签写 assets 候选列待人工确认（不自动覆盖手动标签）。v1 内置 NullProvider；v1.2 加 OllamaAdapter。
```

---

## 8. 备份与恢复方案

| 对象 | 方式 | 频率/保留 |
|---|---|---|
| hub.db | better-sqlite3 **在线 backup API**（不停服）→ `data/backups/hub-<ts>.db` | 每日一次 + 手动（POST /system/backup）；保留最近 7 份 |
| library 原文件 | 可选全量复制；默认仅备份 `_licenses/` 与导出包（原文件可由重跑采集任务再生，来源 URL+repo_sha 在 asset_sources） | 每周或手动 |
| config.json / 派生物 | config 随 db 备；派生物不备（按需重建，AC-6.5.3） | — |

恢复流程：停服 → 校验备份（`PRAGMA integrity_check` + sha256 清单抽查）→ 替换 hub.db/config → 启动时迁移器补齐版本 → 懒重建派生物。完整性巡检：每周对库跑 integrity_check 并对随机 1% 原文件验 sha256，失败写 events(kind=cleanup 同族新增 'integrity')。导出包（CSV/JSON+实体文件）本身即便携归档，视为第三层备份。

---

## 9. 存储策略（落 captain 决定：OQ-2 / OQ-1）

- **容量上限（OQ-2 采纳）**：`settings.maxBytes` **默认 40GB**，可在设置页修改（适配 C 盘 54.9GB 空闲，R3）。超限在下一次入库提交前触发 LRU 清理：①先清派生物（缩略图/peaks/atlas，可按需重建）→ ②再清最久未访问原资产，**被项目引用者豁免**（project_items EXISTS 跳过，AC-6.5.2）→ 执行至 ≤maxBytes；每次清理写 events(kind=cleanup){freedBytes,objects}，系统设置页事件流可见（AC-6.5.1）。清理策略开关 `cleanupEnabled` 可关（关了则超限时任务台告警不清理）。
- **编号口径（OQ-1 采纳）**：FR-6.x ↔ 任务书 6.1–6.11 维持 PRD §0 重建映射，不再重编号；本文所有 FR 引用同一口径。
- 分级存储：原图与派生缩略图分目录（约束 8/R3）；大仓 shallow clone + sparse-checkout 控制缓存区体积。

---

## 10. ADR 摘要（详录 docs/adr/，实施期补档亦可）

- **ADR-0001 单体本地服务**（而非 Electron/微服务）：单机单人、零运维、网页端定位。后果：无桌面壳分发，v1 以脚本启动为准（PRD 非目标已列）。
- **ADR-0002 SQLite+FTS5**（而非 Meilisearch/Postgres）：单文件零进程；trigram 解中文检索；万级规模足够。负面：并发写弱——单进程内串行化写入缓解。
- **ADR-0003 better-sqlite3**（而非 node:sqlite）：成熟稳定、同步 API 简化管线；Node22 实验态不作为 v1 依赖。
- **ADR-0004 内容寻址库**：sha256 即主键路径，去重天然成立（重复入库率 0），派生物可弃可重建。
- **ADR-0005 单进程 + worker_threads/child_process 做重活**：避免第二常驻进程；ffmpeg/git 走子进程隔离崩溃域。

## 11. 风险承接与交接

R1 pnpm 首步（start.ps1 内置检测安装）；R2 token 两档速率自动切换入 collector 队列参数；R3 maxBytes/LRU 见 §9；R4 license 模块强制证据；R5 降级登记；R6 trigram；R7 Draco 预处理入 deriver；R8 peaks 预生成。
**HANDOFF：ready for TDD/WBS** — 测试基线：core 状态机与 LRU 豁免逻辑内存单测先行；API 契约以 routes schema 为断言源；基准脚本验证 AC-6.9.1 p95。
