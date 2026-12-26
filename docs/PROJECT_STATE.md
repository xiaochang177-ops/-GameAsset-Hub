# PROJECT_STATE — GameAsset Hub 游戏资产工坊

本地部署的游戏资产自动搜集、分类、检索、预览及管理工具（网页端、中文 UI、Windows、GitHub 为核心来源）。
全自主开发流程：Feasibility → PRD → Design → TDD → WBS → Implementation → QA → UAT → Release。

## 当前阶段

**Design ✅ 已完成**（t3，architect，2026-12-26）→ 下一阶段：TDD/WBS。

## 阶段进度

| 阶段 | 状态 | 产出 |
|---|---|---|
| Feasibility | ✅ 完成 | [docs/research/feasibility.md](research/feasibility.md)；Git 仓库已初始化 |
| PRD | ✅ 完成 | [docs/PRD.md](PRD.md)：FR-6.1~6.11、验收标准、v1 闭环与非目标、后续版本 |
| Design | ✅ 完成 | [docs/architecture.md](architecture.md)：技术栈定稿、进程模型/一键启动、六模块边界、Schema(含 FTS5)、REST 契约、目录结构、AI 插件接口、备份恢复、存储策略；[docs/ui-spec.md](ui-spec.md)：九大功能区布局、网格+列表双视图、深浅色 Token、精灵图查看器、批量模式（t4） |
| TDD/WBS | ⏳ | — |
| Implementation | 🔶 进行中 | t5 后端核心 ✅：server/src（core 状态机/事件总线/日志/安全路径 + modules collector/downloads/library(ingest·LRU)/search/license/projects·collections/export/import/ai-plug/settings/backup + routes /api/v1 全契约 + index 引导）；adapters/sqlite（迁移器+001_init.sql 全 DDL 含 FTS5 trigram 与触发器）；tests 6 文件 24 用例全绿；服务冒烟启动通过（health/stats）。**t6 采集管线 ✅**：modules/collector（keywords 中英关键词库8类+话题、rate-limiter 双档配额/指数退避±25%抖动/Retry-After、analyzer 清单/大文件标记/预览图/活跃度、license-detector SPDX+README声明+子目录授权+代码证≠资产证隔离、pipeline 发现→分析→分批交接/增量seen游标/取消检查点/崩溃恢复、scheduler 定时）、adapters/github HttpGithubGateway（ETag缓存/Link分页/限流头喂门/可选token提速/code search降级）、tests/collector 6文件40用例全绿（node --test，稳定复跑×2） |
| QA / UAT / Release | ⏳ | — |

## 关键决策（持续追加）

- **2026-12-26** 技术栈倾向：Node 22 + TS + Fastify + React/Vite + better-sqlite3(FTS5) + sharp + FFmpeg + model-viewer/three.js（详见 feasibility §4–5，待 Design 确认）。
- **2026-12-26** 差异化定位：网页端+中文UI+GitHub 中心自动采集；开源竞品无强势对手（最接近 electron-dam 17★）。
- **2026-12-26** v1 范围冻结：闭环十环节（发现→分析→授权→下载→去重→入库→预览→搜索筛选→加入项目→导出），来源仅 GitHub；非目标见 PRD §5。
- **2026-12-26** 硬约束入档：本地优先/中文UI/Windows/零付费服务/版权证据强制；实施首步装 pnpm（R1）；Token 可配采集（R2）；库容量上限+LRU 清理（R3，默认建议 40GB 待确认）。
- **2026-12-26** PRD 的 6.1–6.11 章节映射为重建口径（任务书未落盘）；若正式编号有出入按 FR 标题语义一次性重编号（PRD OQ-1）。
- **2026-12-26** UI 基线冻结：`docs/design/reference-ui.png` 为首页总览视觉/布局基线（captain 指定）；ui-spec.md 保留九大功能区差异（授权审核中心三视图、数据统计独立区、批量条、退避横幅等）并给出深浅双主题 `--gh-*` Token 表；frontend-dev 以此图为实现基准。
- **2026-12-26** captain 决定：**OQ-2 磁盘容量上限采纳默认 40GB**（settings.maxBytes 可配置，超限触发 LRU 清理并写事件流留痕；派生物先清、项目引用者豁免）→ 已落入 architecture.md §9。
- **2026-12-26** captain 决定：**OQ-1 编号映射维持现状，不再重编号**（FR-6.x ↔ 任务书 6.1–6.11 沿用 PRD §0 重建口径）→ 已落入 architecture.md 头部说明与 §9。
- **2026-12-26** Design 定稿：单体 Fastify+React/Vite+better-sqlite3(FTS5 trigram)+sharp+FFmpeg+model-viewer；单进程+worker_threads/子进程做重活；内容寻址库 data/library/<sha前2>/<sha>；API /api/v1 以 TypeBox schema 为契约源；备份=db 在线 backup+可选 library 复制；AI 打标仅留 AiProvider 端口（v1 NullProvider）。详见 docs/architecture.md。
- **2026-12-26** R1 落地：环境无 npm/pnpm，经 get.pnpm.io/v6.js 引导安装 pnpm 于 `tools/pnpm.cjs`（node 直跑），依赖已装（fastify5/better-sqlite3 11/vitest2/tsx5.9）；后续脚本统一走该引导。
- **2026-12-26** 发起人授权远程仓库 origin=https://github.com/xiaochang177-ops/-GameAsset-Hub.git；阶段里程碑可自行 push，冲突以远端为准 rebase。
- **2026-12-26** 检索实现细节：trigram 对 <3 字符查询无法成组，SearchService 降级 LIKE 子串匹配（≥3 字符走 FTS MATCH）；中文短词检索由此覆盖。
- **2026-12-26** 入库保留原始目录结构落 assets.rel_path（内容寻址存储不变，来源路径另存 asset_sources.path_in_repo）；本地导入跳过可执行/隐藏文件。
- **2026-12-26** t6 并发合并口径：state-machine.ts 与 events.ts 被并行贡献覆盖后按「双 API 并留」合并（状态机补 scanning→classifying 边与 RETRYABLE_STAGES/isTerminal/recoverCrashed；EventBus 同时支持 on(fn)/on(topic,fn) 与 emit(event)/emit(topic,payload)），避免互踩。
- **2026-12-26** computeBackoff 修正：cap 在抖动之后生效（硬上界），此前抖动可越 cap 25%。
- **2026-12-26** t6 测试运行器偏离架构：用 node --test + Node 类型剥离（零依赖，环境无 vitest CLI 入口时最稳）；.ts 直导需扩展名、禁 enum/namespace/参数属性。根级 tests/*.test.ts（队友 WIP）以 .js 扩展导入报 ERR_MODULE_NOT_FOUND，待其自修。

## 环境快照（2026-12-26 实测）

- Win10 Pro 64 / RAM ~128GB / C 盘空闲 54.9GB（⚠️ 需库容量策略）
- Node v22.23.2（独立二进制，**无 npm/pnpm — 实施前须装 pnpm**）；Python 3.11.9 & 3.13.15；Git 2.55（身份 xiaochang177-ops）；FFmpeg 可用（.workbuddy\binaries）；7z 缺失
- 网络：github.com / api.github.com / registry.npmjs.org / pypi.org 均达

## 未决事项 / 风险跟踪

见 feasibility.md §6（R1 pnpm 缺失为最高优先；R2 GitHub 限流需 token；R3 磁盘上限）。
