# GameAsset Hub 游戏资产工坊

本地部署的游戏资产自动搜集、分类、检索、预览与管理工具。网页端 + 中文 UI + Windows，以 GitHub 为核心来源。

## 快速开始（一键）

双击仓库根目录的 `scripts\start.bat`，或命令行执行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start.ps1
```

脚本会依次完成：定位 Node → 引导 pnpm（环境无 npm/pnpm 亦可，走 `tools\pnpm.cjs`）→ 安装依赖 → 构建前端 → 后台起服 → 轮询健康检查 → 打开默认浏览器。服务默认监听 `http://127.0.0.1:3210`。

停止服务：任务管理器结束对应 node 进程，或记录脚本输出的 PID 后 `Stop-Process -Id <pid>`。

## 手动启动（开发）

```powershell
node tools\pnpm.cjs install                      # 根依赖
node tools\pnpm.cjs --filter @gameasset-hub/web install   # 前端依赖
node tools\pnpm.cjs --filter @gameasset-hub/web build     # 前端构建到 web/dist
node --import tsx server/src/index.ts            # 后端（免编译直跑 TS）
```

测试与类型检查：

```powershell
.\node_modules\.bin\vitest.cmd run        # 单元/集成测试（12 文件 64 用例）
.\node_modules\.bin\tsc.cmd --noEmit      # 严格类型检查
```

## 配置

设置项存于 SQLite `settings` 表，可通过 Web「设置」页或 `PUT /api/v1/settings` 修改：

| 键 | 默认 | 说明 |
|---|---|---|
| `port` | 3210 | 服务端口 |
| `lanEnabled` | false | **默认仅本机监听**；开启后绑 `0.0.0.0`，局域网内其他设备可访问 |
| `maxBytes` | 40GB | 资产库容量上限，超限触发 LRU 清理（派生物先清、项目引用豁免） |
| `concurrency` | 2 | 下载并发数 |
| `cleanupEnabled` | true | 关闭后超容仅告警不清理 |
| `githubToken` | 空 | GitHub API Token，显著提升限流额度（匿名 60 次/小时） |
| `proxy` | 空 | HTTP 代理地址 |
| `libraryRoot` | 空（data/library） | 资产库根目录 |
| `webDist` | 空（web/dist） | 前端静态目录覆盖 |

数据目录由环境变量 `HUB_DATA_DIR` 指定，默认 `<仓库根>/data`（含 `hub.db`、`library/`、`backups/`、`logs/`、`cache/downloads/`）。

## 目录结构

```
server/           后端（Fastify 5 + better-sqlite3，六边形分层）
  src/core/       状态机、事件总线、日志、安全路径、端口接口
  src/modules/    collector downloads library search license projects export import ai-plug settings backup
  src/routes/     REST /api/v1 契约实现
  adapters/       sqlite（迁移器+DDL）、github HTTP 适配器
web/              前端（React 18 + Vite，十二功能区，深浅主题）
docs/             PRD、架构、UI 规范、使用手册、可行性研究
scripts/          start.bat / start.ps1 一键启动
tests/            vitest 测试（含 collector 子套件）
```

## 文档

- [docs/PRD.md](docs/PRD.md) — 需求与 v1 范围
- [docs/architecture.md](docs/architecture.md) — 系统架构与技术选型
- [docs/ui-spec.md](docs/ui-spec.md) — UI/UX 规范与信息架构
- [docs/manual.md](docs/manual.md) — 用户使用手册
- [docs/PROJECT_STATE.md](docs/PROJECT_STATE.md) — 项目持久化状态

## 已知限制

- 压缩包解包依赖外部 `7z`（缺失时登记为降级项，不解包）。
- AI 打标为插件端口，v1 内置 NullProvider（不产生标注）。
- 相似资产检测为占位实现，待后续版本接入嵌入向量。