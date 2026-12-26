# 安全与版权合规审核报告 — GameAsset Hub（t10）

日期：2026-12-26 · 审核人：qa-sec · 基线 commit 867b8b1 · 证据均来自源码定位与运行中服务实测（端口 3210，数据目录 data/e2e）。

## 1. 敏感信息（Token）保护

- Token 仅经 `Authorization: Bearer` 头发送（server/adapters/github/github-gateway.ts:67），不写日志、不入 URL。
- 存储于 settings 表（默认空串，modules/settings/service.ts:11）。
- **S1（medium）**：`GET /api/v1/settings` 直接 `d.settings.all()`（routes/register.ts:100）→ githubToken 明文回显。实测响应含 githubToken 键。缓解：默认仅本机监听；建议 GET 时掩码（如 `ghp_****尾4位`）。转交 backend。

## 2. 路径穿越 / 危险压缩包 / 超大文件

- **路径穿越**：静态 files 路由已接 core/safeJoin（t9 修复）；实测 `..%2F..%2Fserver.config.json` 与绝对路径注入均 404。导出/备份目标目录为服务端生成（manifestPath/backups 固定目录名），无用户可控拼接。
- **危险压缩包**：全库无解压逻辑（grep `.zip|extract` 零命中）——资产以单文件入库，不存在 zip bomb 面；若后续引入归档需补条目数/解压比上限。记 N/A+前瞻。
- **超大文件**：>50MB 置 bigFilePending 人工审（collector/analyzer.ts:42 AC-6.2.2；downloads/service.ts:63），不自动下载；库容量 LRU enforce(maxBytes=40GB)（library/lru.ts:13，派生物先清、项目引用豁免）。传输期未设硬断流上限（低风险，队列侧已有标记门）。

## 3. 不自动执行外部内容

- 本地导入跳过可执行/隐藏文件（import/local）；资产仅作字节存储与浏览器端预览（img/audio/video/model-viewer），服务端无 eval/子进程执行资产内容；FFmpeg 仅用于派生且输入为受控库内文件。达标。

## 4. 默认本机访问与局域网控制

- index.ts:82-84：host = lanEnabled ? '0.0.0.0' : '127.0.0.1'，默认仅本机；启动日志明示 LAN 状态。达标。

## 5. 依赖授权合规

- 运行时依赖 better-sqlite3(MIT)、fastify(MIT)；dev：typescript/vitest/tsx/@types 均 MIT；web：react/vite MIT。**无 GPL/AGPL 污染**，再分发义务仅署名声明，随包 LICENSE 即可。达标。

## 6. 许可证证据链抽查

- 证据模型：licenses 表 scope∈{repo,subdir,attribution} + attribution_note + human_reviewed（001_init.sql:24-25）；检测器含 SPDX 表 + README 中英文声明 + CC-BY-NC/SA/BY 正则（license-detector.ts:10-12）；「代码证≠资产证」隔离留 reasons/evidence（t9 T4/T5 实测：Spoon-Knife 隔离、react MIT+coreutils COPYING 证据保留）。
- 署名/商用/再分发：export 清单带 needsAttribution 与 commercialCount（export/service.ts:19,47）；projects license-summary bySpdx+needAttribution（t9 T17 实测 UNDECLARED:3）。UNDECLARED 计入不可商用口径正确。达标；建议 v1.x 在导出 CSV 头部附逐条 NOTICE 文本（增强项，非缺陷）。

## 7. 备份恢复可用性（实测）

- POST /system/backup → 落盘 hub-2026-12-26T09-44-12-014Z.db（Test-Path True）；GET /system/restore/status → `{backups:2, latest:…, integrityOk:true}`。在线 backup+integrity_check+留 7 份策略生效。达标。

## 8. 问题项汇总（转交修复后回归）

| ID | 严重度 | 项 | 归属 |
|---|---|---|---|
| S1 | medium | GET /settings 明文回显 githubToken，建议掩码 | backend |
| S2 | low | 空 body/缺 content-type 返回 400/415 而非错误 envelope（同 t9 D7） | backend |

已知限制：UI 交互截图待根会话浏览器补验（captain 安排）；GitHub 匿名 IP 级节流观测见 test-report §5。

## 9. 结论

安全与版权合规**通过（带 1 medium + 1 low 整改项）**：防护面（穿越/大文件/LRU/本机默认/不执行外部内容）齐备且实测有效，证据链与备份可用。S1/S2 修复后由 qa-sec 回归销项。