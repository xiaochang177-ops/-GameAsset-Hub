import t from 'node:test';
import a from 'node:assert/strict';
import { detectLicense, parseSpdxFromText, parseReadmeDeclaration, CODE_LICENSES, ASSET_LICENSES } from '../../server/src/modules/collector/license-detector.ts';

const NOW = '2026-12-26T00:00:00.000Z';
const base = { subdirLicenses: [], readmeText: null, apiLicenseSpdx: null, hasMediaAssets: true, nowIso: NOW };

t('SPDX 识别：MIT/Apache/GPL/CC 系/CC0/AllRightsReserved', () => {
  a.equal(parseSpdxFromText('MIT License\n\nCopyright (c) 2020').spdx, 'MIT');
  a.equal(parseSpdxFromText('Apache License, Version 2.0').spdx, 'Apache-2.0');
  a.equal(parseSpdxFromText('GNU GENERAL PUBLIC LICENSE Version 3').spdx, 'GPL-3.0-only');
  a.equal(parseSpdxFromText('Creative Commons Attribution 4.0 International').spdx, 'CC-BY-4.0');
  a.equal(parseSpdxFromText('CC0 1.0 Universal').spdx, 'CC0-1.0');
  a.equal(parseSpdxFromText('ALL RIGHTS RESERVED').spdx, 'ALL-RIGHTS-RESERVED');
  a.equal(parseSpdxFromText('some random text').spdx, null);
});

t('代码许可证 ≠ 资产许可证：根 MIT + 媒体资产 → 隔离', () => {
  const v = detectLicense({ ...base, rootLicenseText: 'MIT License\n\nPermission is hereby granted...' });
  a.equal(v.codeLicense, 'MIT');
  a.equal(v.assetLicense, null);
  a.equal(v.quarantined, true);
  a.ok(v.reasons.some((r) => r.includes('不构成美术资产授权')));
  a.ok(v.evidence.length >= 1);
  a.equal(v.evidence[0]!.source, 'root-license');
  a.ok(v.evidence[0]!.excerpt.length <= 250); // 证据摘录有界
});

t('资产友好许可（CC0）直接作为资产授权，不隔离', () => {
  const v = detectLicense({ ...base, rootLicenseText: 'CC0 1.0 Universal' });
  a.equal(v.assetLicense, 'CC0-1.0');
  a.equal(v.quarantined, false);
});

t('README 声明优先：英文 licensed under CC-BY 4.0', () => {
  const decl = parseReadmeDeclaration('All assets are licensed under CC-BY 4.0 unless noted.');
  a.equal(decl?.spdx, 'CC-BY-4.0');
  const v = detectLicense({ ...base, rootLicenseText: 'MIT License', readmeText: 'All assets are licensed under CC-BY 4.0.' });
  a.equal(v.assetLicense, 'CC-BY-4.0');
  a.equal(v.quarantined, false);
  a.ok(v.evidence.some((ev) => ev.source === 'readme'));
});

t('README 中文声明：以 CC-BY 4.0 协议授权', () => {
  const decl = parseReadmeDeclaration('本仓库素材以 CC-BY 4.0 协议发布，署名即可商用。');
  a.equal(decl?.spdx, 'CC-BY-4.0');
});

t('子目录独立授权覆盖：assets/LICENSE CC-BY-SA → 资产许可取之', () => {
  const v = detectLicense({
    ...base,
    rootLicenseText: 'MIT License',
    subdirLicenses: [{ path: 'assets/LICENSE', text: 'Attribution-ShareAlike 4.0 International' }],
  });
  a.equal(v.assetLicense, 'CC-BY-SA-4.0');
  a.equal(v.quarantined, false);
  a.ok(v.evidence.some((ev) => ev.source === 'subdir-license' && ev.path === 'assets/LICENSE'));
});

t('无任何声明 + 无媒体 → 隔离且理由为未发现声明', () => {
  const v = detectLicense({ ...base, hasMediaAssets: false, rootLicenseText: null });
  a.equal(v.quarantined, true);
  a.ok(v.reasons.some((r) => r.includes('未发现任何授权声明')));
});

t('API license 字段作为辅助证据（无文件时）', () => {
  const v = detectLicense({ ...base, apiLicenseSpdx: 'MIT', rootLicenseText: null });
  a.equal(v.codeLicense, 'MIT');
  a.equal(v.evidence[0]!.source, 'api-field');
  a.equal(v.quarantined, true); // MIT 仍是代码证
});

t('集合划分：CODE_LICENSES 与 ASSET_LICENSES 不相交于 CC 系', () => {
  a.ok(CODE_LICENSES.has('MIT') && CODE_LICENSES.has('Apache-2.0'));
  a.ok(ASSET_LICENSES.has('CC0-1.0') && ASSET_LICENSES.has('CC-BY-4.0'));
  a.equal([...CODE_LICENSES].filter((x) => ASSET_LICENSES.has(x)).length, 0);
});
