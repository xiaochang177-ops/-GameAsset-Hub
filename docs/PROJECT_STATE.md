# PROJECT_STATE — GameAsset Hub 游戏资产工坊

本地部署的游戏资产自动搜集、分类、检索、预览及管理工具（网页端、中文 UI、Windows、GitHub 为核心来源）。
全自主开发流程：Feasibility → PRD → Design → TDD → WBS → Implementation → QA → UAT → Release。

## 当前阶段

**Feasibility ✅ 已完成**（t1，researcher，2026-12-26）→ 下一阶段：PRD。

## 阶段进度

| 阶段 | 状态 | 产出 |
|---|---|---|
| Feasibility | ✅ 完成 | [docs/research/feasibility.md](research/feasibility.md)；Git 仓库已初始化 |
| PRD | ⏳ 待开始 | — |
| Design | ⏳ | — |
| TDD/WBS | ⏳ | — |
| Implementation | ⏳ | — |
| QA / UAT / Release | ⏳ | — |

## 关键决策（持续追加）

- **2026-12-26** 技术栈倾向：Node 22 + TS + Fastify + React/Vite + better-sqlite3(FTS5) + sharp + FFmpeg + model-viewer/three.js（详见 feasibility §4–5，待 Design 确认）。
- **2026-12-26** 差异化定位：网页端+中文UI+GitHub 中心自动采集；开源竞品无强势对手（最接近 electron-dam 17★）。

## 环境快照（2026-12-26 实测）

- Win10 Pro 64 / RAM ~128GB / C 盘空闲 54.9GB（⚠️ 需库容量策略）
- Node v22.23.2（独立二进制，**无 npm/pnpm — 实施前须装 pnpm**）；Python 3.11.9 & 3.13.15；Git 2.55（身份 xiaochang177-ops）；FFmpeg 可用（.workbuddy\binaries）；7z 缺失
- 网络：github.com / api.github.com / registry.npmjs.org / pypi.org 均达

## 未决事项 / 风险跟踪

见 feasibility.md §6（R1 pnpm 缺失为最高优先；R2 GitHub 限流需 token；R3 磁盘上限）。