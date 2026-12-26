# PROJECT_STATE — GameAsset Hub 游戏资产工坊

本地部署的游戏资产自动搜集、分类、检索、预览及管理工具（网页端、中文 UI、Windows、GitHub 为核心来源）。
全自主开发流程：Feasibility → PRD → Design → TDD → WBS → Implementation → QA → UAT → Release。

## 当前阶段

**Release ✅ delivered**：t16 二次回归 9/9；t11 终验关闭 OC-1 残余（真服务关键词恒空 422 根因=task-repo params 键错配）并加管线降级韧性；vitest 85/85、regression-t13 真服务 9/9；tag `v1.0.0` 定于最终 HEAD，发布说明 [docs/RELEASE.md](RELEASE.md) 定稿。

## 阶段进度

| 阶段 | 状态 | 产出 |
|---|---|---|
| Feasibility | ✅ 完成 | [docs/research/feasibility.md](research/feasibility.md)；Git 仓库已初始化 |
| PRD | ✅ 完成 | [docs/PRD.md](PRD.md)：FR-6.1~6.11、验收标准、v1 闭环与非目标、后续版本 |
| Design | ✅ 完成 | [docs/architecture.md](architecture.md)：技术栈定稿、进程模型/一键启动、六模块边界、Schema(含 FTS5)、REST 契约、目录结构、AI 插件接口、备份恢复、存储策略；[docs/ui-spec.md](ui-spec.md)：九大功能区布局、网格+列表双视图、深浅色 Token、精灵图查看器、批量模式（t4） |
| TDD/WBS | ⏳ | — |
| Implementation | 🔶 进行中 | t5 后端核心 ✅：server/src（core 状态机/事件总线/日志/安全路径 + modules collector/downloads/library(ingest·LRU)/search/license/projects·collections/export/import/ai-plug/settings/backup + routes /api/v1 全契约 + index 引导）；adapters/sqlite（迁移器+001_init.sql 全 DDL 含 FTS5 trigram 与触发器）；tests 6 文件 24 用例全绿；服务冒烟启动通过（health/stats）。**t6 采集管线 ✅**：modules/collector（keywords 中英关键词库8类+话题、rate-limiter 双档配额/指数退避±25%抖动/Retry-After、analyzer 清单/大文件标记/预览图/活跃度、license-detector SPDX+README声明+子目录授权+代码证≠资产证隔离、pipeline 发现→分析→分批交接/增量seen游标/取消检查点/崩溃恢复、scheduler 定时）、adapters/github HttpGithubGateway（ETag缓存/Link分页/限流头喂门/可选token提速/code search降级）、tests/collector 6文件40用例全绿（node --test，稳定复跑×2）。**t7 Web前端 ✅**：web/（Vite6+React18+TS strict+react-router6）仪表盘/在线发现/资产库(网格+列表+批量+导出)/资产详情(图片缩放·透明底/精灵图切片播放器fps调速/音频试听波形/视频海报/model3d占位)/下载中心(暂停续传取消·降级大文件标记)/采集任务(阶段步进器·配额退避·取消重试)/游戏项目(增删资产·许可风险)/收藏集合/授权审核(逐条+分组两视图)/数据统计(容量环·30日趋势·许可分布·事件流)/系统设置(容量并发端口Token·未保存条)；深浅主题 Token 化；默认契约 mock（api/client.ts 一键切 live /api/v1，vite proxy :3210）；tsc --noEmit 零错、vite build 通过、preview 冒烟 HTTP 200。**t12 缺陷 D1/D4 ✅**：CollectorRunner（modules/collector/runner.ts）把 CollectorPipeline 接入执行链——POST /tasks 创建即 start（整数 id↔run_id uuid 经 SqliteTaskRepo.ensureRunId 绑定）、retry 同路；sink 将候选清单交 DownloadsService 入队（raw.githubusercontent URL、>50MB 跳过），item-done 回调 IngestPipeline 入库；SqliteTaskRepo（adapters/sqlite/task-repo.ts）实现 TaskRepo port（tasks 行+task_cursors 游标表+瞬态配额观测）；migrations/003 加 cancel_requested/run_id(唯一索引 ux_tasks_run_id，backend-dev d26a82d)+task_cursors+events CHECK 扩 collect.*/task.log；index.ts 总线→events 落库 recorder；cancel 置 cancel_requested 供管线检查点收敛；tests/integration/t12-wiring.test.ts 4 用例（queued→done、events 含 task.state/download.done、取消收敛、崩溃恢复不阻断）全绿；全仓 tsc 零错、vitest 15 文件 82 用例全绿 |
| Integration (t8) | ✅ 完成 | 集成联调与交付物：**/downloads 组端点落地**（GET 列表 / POST 入队 / :id pause·resume·cancel·retry，视图即前端 DownloadJob）并补入 architecture §5；**/stats 载荷对齐前端 StatsPayload**（trend30d 30 天、licenseDist、dedupSavedBytes=merge_history×规范体积、lruEstFree=maxBytes-used）；迁移 002 放宽 events.kind CHECK 容纳 download.done/failed；collector 模块 .ts→.js 导入统一（清 TS5097）、vitest 垫片 before/after 别名修复；一键启动 scripts/start.bat+start.ps1+stop.ps1（Node 定位→pnpm 引导→装依赖→建前端→后台起服→健康轮询→开浏览器→写 pid），默认仅本机监听 + settings.lanEnabled 局域网开关；web/dist 同源静态托管+SPA 回退（/api/* 仍 JSON 404）；新增 README.md、docs/manual.md、architecture.md §5 定稿补充。验证：vitest 12 文件 64 用例绿、tsc --noEmit 零错、实链路冒烟（导入→检索 rel_path 保留→统计契约→设置回显→导出 csv→根路径 200）、启动脚本 detached 自退出且 health ok |
| QA (t9/t10) | 🔶 有条件通过 | [docs/test-report.md](test-report.md)：HTTP E2E T0–T20 真素材 22/23 PASS（唯一 FAIL=事件流空→D4）；管线 E2E 真实仓库许可判定/断网/增量/ETag 实测；下载失败恢复·去重·导入·检索·项目·导出·备份·重启崩溃恢复·路径穿越防护全过。缺陷 D1(high 任务不入队执行)/D4(medium events 无写入)/D6/D7 转交修复后回归；顺手修 trend .get→.all、files safeJoin、export 契约字段。UI 交互走查受委托会话浏览器审批限制，以 dist 同源 200+契约对齐佐证。**t10 安全版权审核 ✅**：[docs/security-copyright-report.md](security-copyright-report.md) 通过带 S1(medium settings 明文 token)/S2(low 错误 envelope) 整改项；穿越/大文件门/LRU/本机默认/不执行外部内容/依赖全 MIT/证据链/备份实测 integrityOk 均达标。**t13 回归 🔶 6/8**：D1（scanning 起达终态）/D4（events n=18）/S1 掩码/S2 envelope/t9 抽测过；新缺陷 RA（终态 cancel→500 应 409）/RB（retry→500 且卡 queued）转 data-eng，OC-1 HTTP 关键词 search 422 待查。**t16 二次回归 ✅ 9/9**：RA=409 CONFLICT、RB retry 真重执行、OC-1 422 消失、D1/D4/S1/S2 抽测不回退 |
| UAT / Release | ✅ 完成 | t11：[docs/RELEASE.md](RELEASE.md) 定稿（交付清单/启动使用/基线/已知问题/迭代计划）；OC-1 残余修复（adapters/sqlite/task-repo.ts keyword 键归一 + collector/pipeline.ts 单计划失败降级 collect.degraded）；终验 vitest 85/85 + regression-t13 9/9；annotated tag v1.0.0 |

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
- **2026-12-26** t8 集成决定：① /downloads 契约缺口按前端 DownloadJob 视图补齐，进行中置前排序；② /stats 严格对齐前端 StatsPayload；③ 迁移 002 放宽 events.kind CHECK；④ 监听默认 127.0.0.1，lanEnabled=true 绑 0.0.0.0；⑤ web/dist 存在时 setNotFoundHandler 静态托管+SPA 回退；⑥ 模块内导入统一 .js 说明符（NodeNext），collector 的 .ts 写法全部改写，tsc 零错误。
- **2026-12-26** t8 教训：PowerShell 5.1 下 `Get-Content -Raw`+`Set-Content` 会按 ANSI 读写而损坏 UTF-8 中文注释——批量改码须用 `[System.IO.File]::ReadAllText/WriteAllText` 配 UTF8Encoding($false)；.ps1/.bat 含中文在无 BOM 时会被当 ANSI 解析致 ParserError，脚本注释改用 ASCII。
- **2026-12-26** 安全整改 t14：S1 GET/PUT /api/v1/settings 敏感键（SECRET_KEYS=['githubToken']）改为掩码视图 `SettingsService.view()`（前4…后4，≤8 位全掩），写路径仍收明文；前端整表回填会把掩码送回，故 set() 对「与现值掩码相同」的敏感键跳过写入以免污染真值。S2 新增 server/src/core/errors.ts（errorCodeOf/toEnvelope/installErrorEnvelope），index.ts 装全局 setErrorHandler，把裸 400/415/校验错统一为 {error:{code,message}}（INVALID_BODY/UNSUPPORTED_MEDIA_TYPE/VALIDATION_FAILED 等稳定码）。单测 tests/security/{settings-mask,error-envelope}.test.ts 共 14 用例绿。
- **2026-12-26** 迁移修复：003_task_wiring.sql 原写法 `ALTER TABLE tasks ADD COLUMN run_id TEXT UNIQUE` 在 SQLite 报 "Cannot add a UNIQUE column" 使任何全新库初始化失败——改为 ADD COLUMN + `CREATE UNIQUE INDEX ux_tasks_run_id`（语义等价）。
- **2026-12-26** t6 并发合并口径：state-machine.ts 与 events.ts 被并行贡献覆盖后按「双 API 并留」合并（状态机补 scanning→classifying 边与 RETRYABLE_STAGES/isTerminal/recoverCrashed；EventBus 同时支持 on(fn)/on(topic,fn) 与 emit(event)/emit(topic,payload)），避免互踩。
- **2026-12-26** computeBackoff 修正：cap 在抖动之后生效（硬上界），此前抖动可越 cap 25%。
- **2026-12-26** t6 测试运行器偏离架构：用 node --test + Node 类型剥离（零依赖，环境无 vitest CLI 入口时最稳）；.ts 直导需扩展名、禁 enum/namespace/参数属性。根级 tests/*.test.ts（队友 WIP）以 .js 扩展导入报 ERR_MODULE_NOT_FOUND，待其自修。
- **2026-12-26** t12 接线口径：任务执行键为 run_id(uuid)，整数 tasks.id 仅 REST 面；下载终态晚于任务终态（异步队列），事件断言须轮询；迁移 003 的 run_id 唯一性用 CREATE UNIQUE INDEX（SQLite 不允许 ADD COLUMN 带 UNIQUE）。
- **2026-12-26** t15 回归修复 ✅：RA service.cancel 幂等（已 cancelled 直接成功，done/failed 抛 statusCode=409 → envelope CONFLICT）；RB runner.retry 仅在 failed/cancelled 时调 pipeline.retry（try/catch）且始终 runTask，修「失败任务重试 500 + 卡 queued」；OC-1 register.ts 新增 qs() 查询归一（重复键取首值/空串视同缺省）用于 GET /assets、GET /search，CollectorService.create 数组 keywords 归一为字符串。测试 tests/integration/t15-regressions.test.ts 3 用例（真 fastify.inject）证明三行为；全套 16 文件 85 用例全绿、tsc 零错。
- **2026-12-26** R1 收尾：pnpm v12.31.0 装于 `C:\Users\Administrator\.pi\bin\pnpm.exe`（团队 PATH 共用）。pnpm12 破坏性变更：不再读 package.json `pnpm` 字段、`onlyBuiltDependencies` 已废弃 → web/pnpm-workspace.yaml 用 `allowBuilds: { esbuild: true }` 审批构建脚本（否则 ERR_PNPM_IGNORED_BUILDS 拦截 install）。
- **2026-12-26** t7 契约缺口备案：architecture §5 暂无 /downloads 组端点，mock 先行实现 listDownloads/downloadAction(pause|resume|cancel)，联调时需 architect 确认或补入契约。
- **2026-12-26** t9 QA 口径：E2E 一律真实 GitHub 仓库/素材，禁 mock 冒充；匿名档观测到 IP 级节流与 /rate_limit 计数背离（余额足仍 403），限流用例以任务 failed 可恢复为达标线；D1（POST /tasks 不驱动执行链，gateway/pipeline/sink/SqliteTaskRepo 未接线）为回归前置。
- **2026-12-26** t10 安全口径：Token 仅 Authorization 头不入日志；无解压逻辑故无 zip bomb 面（引入归档时须补条目数/解压比上限）；GET /settings 掩码 token 列为 S1 整改；依赖树全 MIT 无 GPL 污染；备份实测落盘+integrityOk。UI 截图待根会话补验（captain）。

## 环境快照（2026-12-26 实测）

- Win10 Pro 64 / RAM ~128GB / C 盘空闲 54.9GB（⚠️ 需库容量策略）
- Node v22.23.2（独立二进制，**无 npm/pnpm — 实施前须装 pnpm**）；Python 3.11.9 & 3.13.15；Git 2.55（身份 xiaochang177-ops）；FFmpeg 可用（.workbuddy\binaries）；7z 缺失
- 网络：github.com / api.github.com / registry.npmjs.org / pypi.org 均达

## 未决事项 / 风险跟踪

见 feasibility.md §6（R1 pnpm 缺失为最高优先；R2 GitHub 限流需 token；R3 磁盘上限）。
