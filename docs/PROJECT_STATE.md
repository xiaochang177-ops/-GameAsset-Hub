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
| Design | ✅ 完成 | [docs/architecture.md](architecture.md)：技术栈定稿、进程模型/一键启动、六模块边界、Schema(含 FTS5)、REST 契约、目录结构、AI 插件接口、备份恢复、存储策略 |
| TDD/WBS | ⏳ | — |
| Implementation | ⏳ | — |
| QA / UAT / Release | ⏳ | — |

## 关键决策（持续追加）

- **2026-12-26** 技术栈倾向：Node 22 + TS + Fastify + React/Vite + better-sqlite3(FTS5) + sharp + FFmpeg + model-viewer/three.js（详见 feasibility §4–5，待 Design 确认）。
- **2026-12-26** 差异化定位：网页端+中文UI+GitHub 中心自动采集；开源竞品无强势对手（最接近 electron-dam 17★）。
- **2026-12-26** v1 范围冻结：闭环十环节（发现→分析→授权→下载→去重→入库→预览→搜索筛选→加入项目→导出），来源仅 GitHub；非目标见 PRD §5。
- **2026-12-26** 硬约束入档：本地优先/中文UI/Windows/零付费服务/版权证据强制；实施首步装 pnpm（R1）；Token 可配采集（R2）；库容量上限+LRU 清理（R3，默认建议 40GB 待确认）。
- **2026-12-26** PRD 的 6.1–6.11 章节映射为重建口径（任务书未落盘）；若正式编号有出入按 FR 标题语义一次性重编号（PRD OQ-1）。
- **2026-12-26** captain 决定：**OQ-2 磁盘容量上限采纳默认 40GB**（settings.maxBytes 可配置，超限触发 LRU 清理并写事件流留痕；派生物先清、项目引用者豁免）→ 已落入 architecture.md §9。
- **2026-12-26** captain 决定：**OQ-1 编号映射维持现状，不再重编号**（FR-6.x ↔ 任务书 6.1–6.11 沿用 PRD §0 重建口径）→ 已落入 architecture.md 头部说明与 §9。
- **2026-12-26** Design 定稿：单体 Fastify+React/Vite+better-sqlite3(FTS5 trigram)+sharp+FFmpeg+model-viewer；单进程+worker_threads/子进程做重活；内容寻址库 data/library/<sha前2>/<sha>；API /api/v1 以 TypeBox schema 为契约源；备份=db 在线 backup+可选 library 复制；AI 打标仅留 AiProvider 端口（v1 NullProvider）。详见 docs/architecture.md。

## 环境快照（2026-12-26 实测）

- Win10 Pro 64 / RAM ~128GB / C 盘空闲 54.9GB（⚠️ 需库容量策略）
- Node v22.23.2（独立二进制，**无 npm/pnpm — 实施前须装 pnpm**）；Python 3.11.9 & 3.13.15；Git 2.55（身份 xiaochang177-ops）；FFmpeg 可用（.workbuddy\binaries）；7z 缺失
- 网络：github.com / api.github.com / registry.npmjs.org / pypi.org 均达

## 未决事项 / 风险跟踪

见 feasibility.md §6（R1 pnpm 缺失为最高优先；R2 GitHub 限流需 token；R3 磁盘上限）。
