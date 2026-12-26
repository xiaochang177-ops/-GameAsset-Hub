# GameAsset Hub v1.0.0 发布说明与交付清单（汇编稿）

> 任务 t11 产出 · pm · 2026-12-26
> **状态：定稿。** 闸门=t15+t16 通过（9/9）；t11 终验追加关闭 OC-1 残余项（见 §6），tag `v1.0.0` 打在最终 HEAD。

## 1. 发布闸门

| 项 | 状态 |
|---|---|
| 单元/集成测试 vitest | **85/85 绿**（16 文件，t11 终验实测 2026-12-26） |
| 严格类型检查 tsc --noEmit | 零错误（t8/t14 实测） |
| E2E HTTP 套件 T0–T20 | 22/23 PASS（唯一 FAIL=D4，已由 t12 修复、t13 回归 ✅） |
| 安全整改 S1/S2 | 已关闭（t14，commit d26a82d） |
| 缺陷 D1/D4 | 已关闭（t12 修复 163b13a；t13 回归 ✅） |
| 缺陷 RA/RB/OC-1 | 已关闭（t15 修复 068c904；t16 回归 9/9） |
| OC-1 残余项（真服务 422 根因） | 已关闭（t11 终验：task-repo keyword 键错配修复 + pipeline 单计划降级韧性，回归 9/9） |
| Git tag v1.0.0 | 打在最终 HEAD 并 `git push origin --tags` |

## 2. 交付物清单

| 类别 | 路径 | 说明 |
|---|---|---|
| 源码·后端 | [server/](../server/) | Fastify 5 + TS strict，六边形分层：core/modules/routes/adapters |
| 源码·前端 | [web/](../web/) | React 18 + Vite，十二功能区，深浅主题，mock/live 双契约 |
| 启动脚本 | [scripts/start.bat](../scripts/start.bat)、[scripts/start.ps1](../scripts/start.ps1)、[scripts/stop.ps1](../scripts/stop.ps1) | 一键装依赖→建前端→后台起服→健康轮询→开浏览器；停服用 stop.ps1 |
| pnpm 引导 | [tools/pnpm.cjs](../tools/pnpm.cjs) | 环境无 npm/pnpm 时的自举入口（R1 缓解） |
| 环境说明 | [README.md](../README.md)、[docs/research/feasibility.md](research/feasibility.md) | Node 22/FFmpeg/Git 实测；配置键表（port/lanEnabled/maxBytes/concurrency/githubToken/proxy/libraryRoot/webDist）；数据目录 HUB_DATA_DIR 默认 `<root>/data` |
| 用户手册 | [docs/manual.md](manual.md) | 十一节：启动退出/仪表盘/在线发现/资产库/下载中心/项目集合/授权审核/导出/本地导入/统计/设置 |
| 架构文档 | [docs/architecture.md](architecture.md) | 选型与否决理由、进程模型、模块边界与依赖图、全 Schema DDL、REST 契约、备份恢复 |
| UI 规范 | [docs/ui-spec.md](ui-spec.md) | 九功能区布局、双视图、--gh-* Token、精灵图查看器、批量操作 |
| PRD | [docs/PRD.md](PRD.md) | FR-6.1~6.11 + 验收标准 + v1 闭环与非目标 |
| 测试报告 | [docs/test-report.md](test-report.md) | T0–T20、管线 E2E、回归章节（含 RA/RB/OC-1 记录） |
| 安全版权报告 | [docs/security-copyright-report.md](security-copyright-report.md) | S1/S2 证据链、许可合规、依赖树 MIT 核查 |
| 项目状态 | [docs/PROJECT_STATE.md](PROJECT_STATE.md) | 阶段进度与决策日志 |
| 数据库迁移 | server/adapters/sqlite（001_init/002_events/003_task_wiring） | 全新库可初始化（t14 修 UNIQUE ALTER 阻塞项） |

## 3. 启动方式与使用方式（对外摘要）

- 一键：双击 `scripts\start.bat` 或 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start.ps1`；默认监听 `http://127.0.0.1:3210` 并自动开浏览器。停止：`scripts\stop.ps1` 或结束 node 进程。
- 开发手动：`node tools\pnpm.cjs install` → `--filter @gameasset-hub/web build` → `node --import tsx server/src/index.ts`。
- 测试：`.\node_modules\.bin\vitest.cmd run`（64 用例）、`.\node_modules\.bin\tsc.cmd --noEmit`。
- 使用主链路：在线发现输关键词/topic 建采集任务 → 步进器观察五阶段 → 资产库筛选/全文检索/五类预览 → 加入项目看许可汇总 → 授权审核确认 SPDX → 导出 CSV/JSON 含版权声明。匿名限流 60/h，设置页填 GitHub Token 提额；>50MB 文件人工门；超 40GB 自动 LRU 清理留痕。

## 4. 真实测试结果基线（截至汇编稿）

- vitest：16 文件 85 用例全绿（t11 终验实测）。
- 回归 regression-t13.mjs 真服务真请求：**9/9 PASS**（含 R1b OC-1 无 422；发现 270 候选后因匿名限流 tree 403 终止，属环境配额非代码缺陷）。
- E2E T0–T20：22/23 PASS（FAIL=D4 已闭环）。
- 冒烟：启动脚本 detached 自退出且 health ok；导入→检索→统计→设置回显→导出 csv→根路径 200 实链路通过（t8）。

## 5. 后续迭代计划

- v1.1：第二来源（OpenGameArt/Kenney）实装 + 本地文件夹导入向导增强。
- v1.2：可插拔 AI 打标（本地 Ollama 可选）、语义检索预研、相似检测接嵌入向量。
- v2：多来源聚合排序、项目模板、局域网团队共享库、打包发布器。

## 6. 已知问题与限制（定稿时刷新）

- OC-1 残余（已修）：真服务下关键词任务曾恒 422，根因=SqliteTaskRepo.map 读 `params.keyword` 而 CollectorService 存 `params.keywords` → q=`"" in:name,description`；修复后另加管线韧性：单个查询计划失败降级为 collect.degraded 事件继续其余计划，全部失败才落 failed。
- 匿名 GitHub API 限流 60/h：未填 Token 时大候选集采集可能以 tree 403 中断（可在设置页填 Token 提额后重试）。
- 压缩包解包依赖外部 7z，缺失时降级"仅登记不解包"。
- AI 打标 v1 内置 NullProvider（不产生标注）；相似检测为占位。
- UI 交互截图补验受委托会话浏览器审批限制（t9/t10 备案），captain 已安排根会话补验。
