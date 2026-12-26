# GameAsset Hub 可行性研究与选型报告

> 任务 t1 产出 · researcher · 2026-12-26
> 项目根目录：`C:\Users\Administrator\Desktop\github\gameasset-hub`

## 1. 结论（TL;DR）

**可行，建议立项。** 本机环境满足全部开发需求；GitHub/npm/PyPI 网络通畅；"本地部署的游戏资产自动搜集+分类+检索+预览"这一细分赛道没有强势开源竞品（最接近的 electron-dam 仅 17★），差异化空间明确。核心技术栈建议：**Node.js 22 + TypeScript 单体应用（Fastify 后端 + React/Vite 前端）+ SQLite(better-sqlite3, FTS5) + sharp 缩略图 + FFmpeg 音视频处理 + model-viewer/three.js 3D预览**。主要风险：本机缺 npm/pnpm（一条命令可装）、GitHub API 匿名限流、大体积资产的磁盘占用。

## 2. 本机环境检查结果（2026-12-26 实测）

| 项目 | 结果 | 评价 |
|---|---|---|
| OS | Windows 10 专业版 64 位 | ✅ 目标平台 |
| 内存 | ~127.7 GB（TotalVisibleMemorySize 133925396 KB） | ✅ 充裕 |
| 磁盘 C: | 空闲 54.9 GB / 已用 410.8 GB | ⚠️ 中等，资产库需设容量上限与清理策略 |
| Node.js | v22.23.2（`C:\Users\Administrator\.pi\bin\node.exe`，独立二进制） | ✅ 满足 sharp(≥20.9)、node:sqlite 等 |
| npm / pnpm | **均不在 PATH**（.pi\bin 下无 npm；`%LOCALAPPDATA%\pnpm` 仅有 store） | ⚠️ 实施前需安装（见 §6 风险 R1） |
| Python | 3.11.9 与 3.13.15 双版本可用 | ✅ 备选脚本语言 |
| Git | 2.55.0.windows.3，全局身份已配置（xiaochang177-ops） | ✅ 仓库已初始化 |
| FFmpeg | `C:\Users\Administrator\.workbuddy\binaries\ffmpeg\bin\ffmpeg.exe`（N-130073, 2026-12 构建） | ✅ 视频缩略图/音频波形可用 |
| 7-Zip | 不在 PATH | ⚠️ 解压 7z/rar 需另选方案（见 §4） |
| 网络 | github.com / api.github.com / registry.npmjs.org / pypi.org 均 HTTP 200 | ✅ |

## 3. 竞品调研

### 3.1 开源竞品（GitHub Search "game asset manager"，按 star 排序，2026-12-26 实测）

| 项目 | Star | 说明 | 借鉴点 |
|---|---|---|---|
| [GoldenGnu/jeveassets](https://github.com/GoldenGnu/jeveassets) | 198 | EVE Online 游戏内资产管理器（Java, GPL-2.0） | 领域专用，非通用；证明"资产聚合"有真实需求 |
| [Yuric3135/tungsten-asset-forge](https://github.com/Yuric3135/tungsten-asset-forge) | 70 | Roblox 资产 CLI 同步工具 | CLI 采集管线设计 |
| [Bowtie8904/BtAssetManager](https://github.com/Bowtie8904/BtAssetManager) | — | 图片/音效打标分类工具 | 标签检索交互 |
| [simeonradivoev/electron-dam](https://github.com/simeonradivoev/electron-dam) | 17 | **概念最接近**：Electron+React+TS 游戏资产 DAM，语义搜索、音频搜索、商店导入、Ollama 本地 AI 打标、MCP server | 功能清单对照表；但它绑定 Electron 桌面形态且无中文 UI、无 GitHub 为中心的自动采集 |
| [RPicster/Godot-Asset-Manager](https://github.com/RPicster/Godot-Asset-Manager) / [Assets-Manager/AssetsManager](https://github.com/Assets-Manager/AssetsManager) 等 | ≤23 | Godot 引擎插件类 | 均为引擎内插件，非独立本地中枢 |

### 3.2 闭源竞品

- **Eagle**（付费，素材管理标杆：浏览器捕捉、智能文件夹、标签）——交互范本。
- **Billfish**（免费国产素材管理）——中文用户习惯参照。
- Unity/Godot 内置 Asset 浏览器——引擎锁定，不构成直接竞争。

### 3.3 定位结论

市场空白 = **"网页端 + 中文 UI + Windows 本地部署 + GitHub 为核心来源的自动搜集"**。现有开源项目要么绑引擎、要么绑生态（Roblox/EVE）、要么是纯手动 DAM。GameAsset Hub 的自动化采集管线（GitHub topic/repo 扫描 → 下载 → 解包 → 分类 → 入库）是核心差异。

## 4. 可复用开源组件选型

| 能力 | 首选 | 版本/许可（实测） | 备选 | 理由 |
|---|---|---|---|---|
| 运行时/后端 | Node.js 22 + TypeScript + Fastify | v22.23.2 本机已有 | Express/Hono | 团队栈统一 TS；Fastify 轻快 |
| 前端 | React 18 + Vite | — | Vue3 | 生态最大；中文 UI 无障碍 |
| 存储/索引 | SQLite（better-sqlite3，FTS5 全文索引） | MIT；Node22 亦带实验性 node:sqlite | Meilisearch(MIT，需常驻进程) | 零运维单文件；FTS5 足够万级资产；中文分词用 trigram/tokenizer 扩展 |
| GitHub 采集 | Octokit/rest.js + git clone --depth 1 | MIT | 裸 REST fetch | 认证后 5000 req/h；匿名仅 60 req/h + search 10/min（[docs](https://docs.github.com/en/rest/quickstart)），必须支持 token |
| 图片缩略图 | **sharp** | 0.35.6 Apache-2.0，预编译 win32-x64 libvips，要求 Node≥20.9 | jimp(纯JS慢)/ImageMagick(外部依赖) | 性能最好、免安装二进制 |
| 视频缩略图/转码 | FFmpeg（本机已有） | LGPL/GPL 构建 | — | `ffmpeg -ss … -frames:v 1` 抽帧即可 |
| 音频波形 | **wavesurfer.js**（前端渲染）+ ffmpeg 提取 peaks | 8.1.6 BSD-3-Clause | audio-waveform-data(离线峰值) | 前端波形+播放一行集成 |
| 精灵图切片 | sharp 网格切分自研（约定 rows×cols / 自动白边检测） | — | TexturePacker(付费)、free-tex-packer(JS) | 游戏 spritesheet 规则简单，自研可控；输出 JSON atlas 元数据 |
| 3D 预览 (glTF/GLB) | **@google/model-viewer** | 4.4.0 Apache-2.0（peer three ^0.183） | three 0.188.0 MIT 裸写 | model-viewer 自带轨道控制/AR/动画，接入成本最低 |
| 压缩包解压 | yauzl(zip) + tar-stream；7z/rar 走可选外部 7za | MIT | node-7z | 7z 不在 PATH → 设为可选增强 |
| 去重/校验 | xxhash64/sha256（node:crypto 内置） | — | — | 内容寻址入库 |
| 元数据读取 | image-size + exif-reader（随 sharp） | MIT | — | 尺寸/格式/EXIF |

## 5. 建议架构（供 Design 阶段细化）

```
gameasset-hub/
├─ server/          Fastify API：collect / assets / search / preview
│  ├─ collectors/   github-collector（topic 扫描→浅克隆→清单解析）
│  ├─ pipeline/     解包→分类(类型/标签)→缩略图(sharp/ffmpeg)→波形(peaks)→入库
│  └─ db/           better-sqlite3 + FTS5 schema + 迁移
├─ web/             React+Vite 中文 UI：资产墙/详情(预览器矩阵)/检索/采集任务台
├─ library/         内容寻址资产库（默认 <root>/library，容量上限可配）
└─ docs/            PROJECT_STATE.md、research/、PRD、设计
```

数据流：采集任务 → 仓库清单(README/assets 目录约定) → 下载缓存 → 解包过滤(图像/音视频/3D/字体/数据) → 派生缩略图与波形 → 元数据+标签入 SQLite → FTS5/标签检索 → Web 预览。

## 6. 风险清单

| # | 风险 | 等级 | 缓解 |
|---|---|---|---|
| R1 | 本机无 npm/pnpm，Node 为独立二进制 | 高（阻断实施起点） | 实施首步执行 `iwr https://get.pnpm.io/install.ps1 | iex` 或官方 Node MSI 修复；网络已验证可达 registry |
| R2 | GitHub API 匿名限流 60 req/h、search 10/min | 中 | 强制可配 GITHUB_TOKEN（5000 req/h）；采集队列限速+退避；优先 git clone 而非逐文件 API |
| R3 | C 盘仅 54.9 GB 空闲 | 中 | library 设容量上限+LRU 清理；缩略图/原图分级存储；大仓 shallow clone + sparse-checkout |
| R4 | 资产许可混杂（CC0/MIT/CC-BY…） | 中 | 入库时抓取 LICENSE 原文并记录 SPDX；UI 显示许可列 |
| R5 | 非 zip 压缩格式（7z/rar）缺外部工具 | 低 | 可选集成 7za；管线对未知格式降级为"仅登记不解包" |
| R6 | 中文全文检索分词 | 低 | FTS5 trigram 或对 tag/name 字段单独 jieba 分词列 |
| R7 | 大型 3D 模型浏览器卡顿 | 低 | Draco/meshopt 压缩预处理 + 延迟加载 |
| R8 | wavesurfer 对超长音频内存占用 | 低 | 预生成 peaks JSON，前端只载峰值 |

## 7. 下一步

1. PRD 阶段：冻结 MVP 范围（建议：GitHub topic 采集 + 图片/音频/3D 三类预览 + FTS5 检索 + 中文 UI）。
2. Design 阶段：确定 DB schema、采集清单协议、预览器矩阵。
3. 实施首步：安装 pnpm（R1），`pnpm create vite` 脚手架。