// 许可证识别（FR-6.3 / R4 证据强制）：仓库 LICENSE + 目录内独立授权文件 + README 声明。
// 核心规则：代码许可证 ≠ 美术资产许可证 —— 根 LICENSE 为代码型许可且仓内含媒体资产、
// 无子目录覆盖、README 未声明时，资产许可判「不明」并隔离标记（quarantined），进审核队列。

import type { LicenseEvidence, LicenseVerdict } from '../../core/types.js';

/** SPDX 识别表：正则 → 标准 id（顺序即优先级，特例在前） */
const SPDX_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  // CC 系全名列举在前（Attribution-ShareAlike / Attribution 等官方文本形态）
  [/attribution[-\s]*noncommercial[\s\S]{0,40}?4(?:\.0)?|cc[-\s]by[-\s]nc/i, 'CC-BY-NC-4.0'],
  [/attribution[-\s]*share[\s-]*alike[\s\S]{0,20}?4(?:\.0)?|cc[-\s]by[-\s]sa/i, 'CC-BY-SA-4.0'],
  [/creative\s+commons\s+attribution[\s\S]{0,20}?4(?:\.0)?|cc[-\s]by(?![-\s](?:nc|sa))/i, 'CC-BY-4.0'],
  [/creative\s*commons\s*zero|cc0\b|no\s+rights\s+reserved/i, 'CC0-1.0'],
  [/apache\s+license[^.\n]*version\s+2/i, 'Apache-2.0'],
  [/gnu\s+general\s+public\s+license[^.\n]*version\s+3/i, 'GPL-3.0-only'],
  [/gnu\s+general\s+public\s+license[^.\n]*version\s+2/i, 'GPL-2.0-only'],
  [/lesser\s+general\s+public\s+license[^.\n]*version\s+(?:2\.1|3)/i, 'LGPL-3.0-only'],
  [/mozilla\s+public\s+license[^.\n]*version\s+2/i, 'MPL-2.0'],
  [/sil\s+open\s+font\s+license/i, 'OFL-1.1'],
  [/mit\s+license|(?:the\s+)?mit\s+license/i, 'MIT'],
  [/permission\s+is\s+hereby\s+granted,\s+free\s+of\s+charge[^.\n]*the\s+software/i, 'MIT'], // MIT 正文特征
  [/bsd\s+3[- ]clause|new\s+bsd/i, 'BSD-3-Clause'],
  [/bsd\s+2[- ]clause|simplified\s+bsd/i, 'BSD-2-Clause'],
  [/isc\s+license/i, 'ISC'],
  [/unlicense/i, 'Unlicense'],
  [/do\s+what\s+the\s+fuck\s+you\s+want\s+to\s+public\s+license|wtfpl/i, 'WTFPL'],
  [/zlib\/libpng\s+license/i, 'Zlib'],
  [/all\s+rights\s+reserved/i, 'ALL-RIGHTS-RESERVED'],
];

/** 代码型许可（对美术资产不构成授权依据） */
export const CODE_LICENSES = new Set([
  'MIT', 'Apache-2.0', 'GPL-2.0-only', 'GPL-3.0-only', 'LGPL-3.0-only',
  'AGPL-3.0-only', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'MPL-2.0', 'Zlib', 'Unlicense', 'WTFPL',
]);

/** 资产友好型许可（可直接作为美术资产授权依据；CC0/CC-BY 系） */
export const ASSET_LICENSES = new Set([
  'CC0-1.0', 'CC-BY-4.0', 'CC-BY-SA-4.0', 'CC-BY-NC-4.0', 'CC-BY-3.0', 'CC-BY-SA-3.0', 'OFL-1.1',
]);

const EXCERPT_MAX = 240;

function excerpt(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > EXCERPT_MAX ? `${t.slice(0, EXCERPT_MAX)}…` : t;
}

/** 从任意文本识别 SPDX；未命中返回 null（有文本但未识别仍留证据） */
export function parseSpdxFromText(text: string): { spdx: string | null; excerpt: string } {
  for (const [re, spdx] of SPDX_PATTERNS) {
    const m = text.match(re);
    if (m) {
      const start = Math.max(0, (m.index ?? 0) - 40);
      return { spdx, excerpt: excerpt(text.slice(start, (m.index ?? 0) + m[0].length + 80)) };
    }
  }
  return { spdx: null, excerpt: excerpt(text) };
}

/** README 授权声明：英文 licensed under X / License: X，中文「以 X 授权」「采用 X 协议」 */
export function parseReadmeDeclaration(readmeMd: string): { spdx: string; excerpt: string } | null {
  const patterns: RegExp[] = [
    /licen[sc]ed\s+under\s+(?:the\s+)?([A-Z0-9][A-Z0-9 .\-]{2,40}?)(?:\s*(?:license|licence)\b|[,.。\n])/i,
    /\*\*?\s*License\s*\*\*?\s*[:：]\s*([A-Za-z0-9 .\-]{2,40})/i,
    /(?:assets?|art|graphics|sprites?)\s+(?:are\s+)?licen[sc]ed\s+under\s+(?:the\s+)?([A-Z0-9][A-Z0-9 .\-]{2,40})/i,
    /以\s*([A-Z0-9][A-Z0-9 .\-]{2,40})\s*(?:协议|许可|授权)/i,
    /采用\s*([A-Z0-9][A-Z0-9 .\-]{2,40})\s*(?:协议|许可|授权)/i,
  ];
  for (const re of patterns) {
    const m = readmeMd.match(re);
    if (!m) continue;
    const raw = m[1]!.trim();
    const parsed = parseSpdxFromText(raw);
    if (parsed.spdx) return { spdx: parsed.spdx, excerpt: excerpt(m[0]) };
    // 原文直书 id（如 "CC-BY 4.0"）也接受规范化
    const norm = raw.toUpperCase().replace(/\s+/g, '-');
    if (/^(CC0|CC-BY|APACHE|MIT|GPL|BSD|ISC|MPL|OFL|UNLICENSE)/.test(norm)) {
      return { spdx: norm, excerpt: excerpt(m[0]) };
    }
  }
  return null;
}

export interface DetectInput {
  rootLicenseText: string | null;   // 根 LICENSE 文件内容
  subdirLicenses: Array<{ path: string; text: string }>; // 目录内独立授权文件
  readmeText: string | null;
  apiLicenseSpdx: string | null;    // GitHub API license 字段（辅助证据）
  hasMediaAssets: boolean;          // 清单含媒体文件
  nowIso: string;
}

/** 主判定：证据全留存；代码许可≠资产许可；不明者隔离。 */
export function detectLicense(input: DetectInput): LicenseVerdict {
  const evidence: LicenseEvidence[] = [];
  const reasons: string[] = [];

  let codeLicense: string | null = null;
  if (input.rootLicenseText) {
    const p = parseSpdxFromText(input.rootLicenseText);
    evidence.push({ source: 'root-license', spdx: p.spdx, excerpt: p.excerpt, detectedAt: input.nowIso });
    codeLicense = p.spdx;
  } else if (input.apiLicenseSpdx) {
    evidence.push({ source: 'api-field', spdx: input.apiLicenseSpdx, excerpt: `API license field: ${input.apiLicenseSpdx}`, detectedAt: input.nowIso });
    codeLicense = input.apiLicenseSpdx;
  }

  // 子目录独立授权：对所在目录范围生效（最具体者优先，此处记录全部证据）
  const subdirSpdx = new Map<string, string>();
  for (const sl of input.subdirLicenses) {
    const p = parseSpdxFromText(sl.text);
    evidence.push({ source: 'subdir-license', path: sl.path, spdx: p.spdx, excerpt: p.excerpt, detectedAt: input.nowIso });
    if (p.spdx) subdirSpdx.set(sl.path, p.spdx);
  }

  // README 声明
  let readmeDecl: { spdx: string; excerpt: string } | null = null;
  if (input.readmeText) {
    readmeDecl = parseReadmeDeclaration(input.readmeText);
    if (readmeDecl) {
      evidence.push({ source: 'readme', spdx: readmeDecl.spdx, excerpt: readmeDecl.excerpt, detectedAt: input.nowIso });
    }
  }

  // 资产许可判定：README 声明 > 子目录覆盖 > （代码许可且为资产型时顺延）> 不明
  let assetLicense: string | null = null;
  if (readmeDecl) {
    assetLicense = readmeDecl.spdx;
  } else if (subdirSpdx.size > 0) {
    const first = subdirSpdx.values().next().value!;
    assetLicense = first;
    reasons.push(`子目录授权文件覆盖（${[...subdirSpdx.keys()][0]}）`);
  } else if (codeLicense && ASSET_LICENSES.has(codeLicense)) {
    assetLicense = codeLicense; // CC0/CC-BY 等本身即资产友好
  }

  let quarantined = false;
  if (!assetLicense) {
    quarantined = true;
    if (codeLicense && CODE_LICENSES.has(codeLicense)) {
      reasons.push(`代码许可证 ${codeLicense} 不构成美术资产授权（代码证≠资产证）`);
    } else if (codeLicense === 'ALL-RIGHTS-RESERVED') {
      reasons.push('All Rights Reserved：默认保留所有权利');
    } else {
      reasons.push('未发现任何授权声明');
    }
    if (input.hasMediaAssets) reasons.push('仓内含媒体资产但资产级授权不明 → 隔离待审');
  }

  return { codeLicense, assetLicense, quarantined, reasons, evidence };
}
