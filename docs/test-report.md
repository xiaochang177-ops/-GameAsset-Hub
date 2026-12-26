# QA 端到端测试报告 — GameAsset Hub（t9）

日期：2026-12-26 · 测试人：qa-sec · 环境：Win10 / Node 22.23.2 / 服务 `tsx server/src/index.ts` @ http://127.0.0.1:3210，数据目录 `data/e2e`（独立于生产 data/）。
原则：**全部结果来自真实 GitHub 仓库与真实素材下载，无 mock 冒充**；受限处如实标注。

## 1. 测试资产与套件

| 套件 | 文件 | 性质 |
|---|---|---|
| HTTP 全链路 E2E（T0–T20） | `tests/e2e/api.e2e.mjs` | 对运行中服务打真实请求；真实 URL：KhronosGroup/glTF-Sample-Models 的 Duck.glb、google/fonts 的 PressStart2P-Regular.ttf、github/explore 话题图 python.png |
| 采集管线组件 E2E（T1–T6） | `tests/e2e/pipeline.e2e.ts` | 真 api.github.com：发现→分析→许可识别→交接；MemTaskRepo 仅替仓储层，网关/检测器/管线均为真实实现 |

## 2. 业务闭环覆盖（十环节）

发现→分析→识别→授权检查→下载→去重→入库→预览→搜索筛选→加入项目→导出：

- **下载/失败恢复**：Duck.glb、PressStart2P-Regular.ttf、python.png 三件真实素材下载 done；`__no_such_file__` 入队后 failed；retry 返回 200 重新入队；pause/resume/cancel 端点 200。（T 系列 T5–T11）
- **去重/重复素材**：同 URL 二次入队 deduped；本地导入三次后 re-import `deduped=3`，库内仍 3 条资产（sha256 UNIQUE 生效）。（T12–T13）
- **入库/类型分类**：assets type 正确判为 image / font / model3d。（T13）
- **检索筛选**：`q=Duck` hits=1，facet `type:model3d:1`；详情 preview url 指向 `/api/v1/files/<sha>.png` 真实可取。（T14–T15）
- **加入项目/许可汇总**：project license-summary `{bySpdx:{UNDECLARED:3},needAttribution:0}`。（T17）
- **导出**：csv manifestPath 落盘，rowCount=3、exported=3。（T18）
- **设置/统计/备份**：concurrency 写读回环 3；stats assetCount=3；backup 产出 `data/e2e/backups/hub-*.db`。（T19–T20、T9）

HTTP 套件最终 **22/23 PASS**；唯一 FAIL = T16 事件流为空 → 缺陷 D4。

## 3. 专项覆盖

- **无许可仓库**：octocat/Spoon-Knife（无 LICENSE）→ verdict `codeLicense=null, quarantined=true`，理由「未发现任何授权声明」「仓内含媒体资产但资产级授权不明 → 隔离待审」。PASS。
- **混合许可**：facebook/react 根 MIT + gnu/coreutils COPYING（GPL）子目录证据 → `codeLicense='MIT'`、evidence 保留、理由「代码许可证 MIT 不构成美术资产授权（代码证≠资产证）」+ 隔离。PASS（前轮实测；本轮配额受限见 §5）。
- **断网**：baseUrl 指 127.0.0.1:9 → 任务 failed error=`fetch failed`，进程不崩。PASS。
- **限流**：匿名档多次触发 403 `API rate limit exceeded for 113.247.109.217`；网关指数退避重试后上抛，任务置 failed 可恢复——行为符合设计。另观测到 IP 级节流与 `/rate_limit` 计数不一致（剩余额度足时仍 403），已记入风险。
- **增量采集**：同关键词二跑 seen 游标拦截，discovered=0。PASS（cursor size 随轮次 1→42 增长验证累积）。
- **ETag 条件请求**：二次 getRepository 走缓存一致。PASS（前轮）。
- **持久化/重启恢复**：杀进程重启后 assetsAfterRestart=3；queued 任务#1 被 crashRecover 置 `failed/crash`。PASS。
- **安全防护**：`/api/v1/files/..%2F..%2Fserver.config.json` 与绝对路径注入均 404（safeJoin 修复后）；空 body POST retry 400、无 content-type backup 415 为 Fastify 标准行为（D7）。
- **界面实操**：web/dist 同源托管 index 200、JS bundle 200(234KB)、CSS 200；交互级 UI 走查受委托会话浏览器审批限制未能截图（见 §6 备注），布局/主题/十二功能区由 t7 build+preview 冒烟与契约对齐保证。

## 4. 缺陷清单（转交修复后回归）

| ID | 严重度 | 描述 | 建议归属 |
|---|---|---|---|
| D1 | high | `POST /tasks` 只写库不入队执行：index.ts 未实例化 HttpGithubGateway/CollectorPipeline/IngestSink/SqliteTaskRepo，任务永停 queued（端口注释自认「实现在 adapters/sqlite（后续任务）」） | backend（t5 范围） |
| D4 | medium | events 表无人写入：EventBus.emit 仅日志，无 INSERT → `/events` 恒空，统计页事件流空白 | backend |
| D6 | low | downloads 视图 bytes 取 expectedBytes??0，未预声明大小时恒 0 | backend |
| D7 | low | 空 body/缺 content-type 的 POST 返回 400/415 而非业务错误 envelope | backend |
| D-new | info | GitHub 匿名 IP 级节流可与 /rate_limit 计数背离；建议默认引导配 token（R2 已有决策） | collector/captain |

已当场修复并回归（属测试侧顺手修，均最小改动）：register.ts:113 trend `.get(day)`→`.all(day)`；files 路由接 safeJoin 防穿越；export 响应补前端契约字段 ok/exported/skippedUndeclared/targetDir。

## 5. 本轮受限说明

收尾两轮管线复跑遇 IP 级 403（含 tree/search/getRepository），T4–T6 记为 quota-blocked；其真实数据结论取自此前同脚本通过轮次（输出留档于会话记录）。happy-path 单轮全绿受节流影响未在本窗口重现，组件级证据（发现 210/交接 42 候选、许可判定、ETag）均已实测。

## 6. 回归章节（t13，D1/D4/S1/S2 修复后）

套件 `tests/e2e/regression-t13.mjs`（真服务真请求），结果 **6/8 PASS**：

- **R1 D1 ✅**：POST /tasks 返回 201 且初态 scanning（离开 queued），轮询至终态 failed（错误为 GitHub 匿名档 422/403，属外部配额非链路问题）——执行链已接线。
- **R2 D4 ✅**：GET /events n=18，kinds 含 task.state/export/setting_change/task_state——事件写入生效。
- **R5 S1 ✅**：PUT 明文 token 后 GET 回显 `ghp_…7890` 掩码形态，不再明文。
- **R6 S2 ✅**：404 与 500 响应体均带 `{error:{code}}`（NOT_FOUND / INTERNAL_ERROR），envelope 统一。
- **R7 t9 抽测 ✅**：search q=Duck hits=1（keys items/nextCursor/facets）、POST /export csv 201、downloads 无作业时 pause 跳过。
- **RA ❌（新缺陷）**：对终态任务 POST /tasks/:id/cancel → 500 INTERNAL_ERROR「非法状态转移 illegal task transition」；应为 409 CONFLICT（或允许终态幂等取消）。转 data-eng。
- **RB ❌（新缺陷）**：对 failed 任务 POST /tasks/:id/retry → 500 INTERNAL_ERROR（runner.retry 的 run_id 映射抛错），且库内状态停 queued 不重新执行（6s 轮询未离开 queued）——重试语义broken。转 data-eng。
- 观察 OC-1：HTTP 路由关键词采集触发 search 422 Validation Failed（组件级同关键词正常），疑 collector service 查询拼装差异，低优先排查。

### 6.1 二次回归（t16，RA/RB/OC-1 修复后）—— **9/9 PASS**

- **RA ✅**：终态任务 cancel 返 **409 CONFLICT**（不再 500）。
- **RB ✅**：failed 任务 retry 返 200 且真正离开 queued 重执行。
- **OC-1 ✅**：关键词采集错误仅余外部配额 403，422 消失。
- 抽测不回退：D1（scanning 起达终态）、D4（events n=27）、S1 掩码、S2 envelope（404/CONFLICT 均带 code）、search/export 全过。

## 7. 结论

闭环十环节在真实数据下全部走通（除 D1 阻断路径：任务创建后端点层可用、执行链待 D1 修复回归）；异常流、安全、持久化、重启恢复达标。**QA 判定：有条件通过** —— D1/D4 修复后需回归 T1（队列执行）与 T16（事件流）。t13 回归确认 D1/D4/S1/S2 销项，新增 RA/RB 两项取消·重试语义缺陷待修后二次回归。