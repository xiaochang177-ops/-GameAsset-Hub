import t from 'node:test';
import a from 'node:assert/strict';
import { buildManifest, classifyPath, activityOf, extractPreviewImage, hintKinds, BIG_FILE_BYTES } from '../../server/src/modules/collector/analyzer.ts';
import type { TreeEntry } from '../../server/src/core/types.ts';

const e = (path: string, size = 1024): TreeEntry => ({ path, mode: '100644', type: 'blob', size, sha: 'x' });

t('classifyPath 类别映射', () => {
  a.equal(classifyPath('models/hero.glb'), 'model');
  a.equal(classifyPath('art/tile.png'), 'texture');
  a.equal(classifyPath('snd/hit.wav'), 'audio');
  a.equal(classifyPath('fonts/pixel.ttf'), 'font');
  a.equal(classifyPath('video/intro.mp4'), 'video');
  a.equal(classifyPath('docs/readme.md'), null);
});

t('AC-6.2.1 清单排除 .git 内容、仅媒体文件', () => {
  const { manifest } = buildManifest([
    e('.git/config', 10),
    e('assets/.git/keep.png', 10),
    e('assets/hero.png', 2048),
    e('assets/anim/sheet.gif', 4096),
    e('notes.txt', 100),
  ]);
  a.deepEqual(manifest.map((m) => m.path), ['assets/hero.png', 'assets/anim/sheet.gif']);
  a.ok(!manifest.some((m) => m.path.includes('.git')));
});

t('动画命名覆盖图像归类为 animation', () => {
  const { manifest } = buildManifest([e('frames/run_sheet.png')]);
  a.equal(manifest[0]!.kind, 'animation');
});

t('AC-6.2.2 >50MB 标记 bigFilePending，边界值不标', () => {
  const { manifest } = buildManifest([
    e('big.png', BIG_FILE_BYTES + 1),
    e('edge.png', BIG_FILE_BYTES),
  ]);
  a.equal(manifest[0]!.bigFilePending, true);
  a.equal(manifest[1]!.bigFilePending, false);
});

t('活跃度分桶边界', () => {
  const now = Date.parse('2026-06-01T00:00:00Z');
  const d = (days: number) => new Date(now - days * 86_400_000).toISOString();
  a.equal(activityOf(d(1), now), 'active');
  a.equal(activityOf(d(7), now), 'active');
  a.equal(activityOf(d(8), now), 'recent');
  a.equal(activityOf(d(30), now), 'recent');
  a.equal(activityOf(d(31), now), 'stale');
  a.equal(activityOf(d(180), now), 'stale');
  a.equal(activityOf(d(181), now), 'dormant');
});

t('预览图：markdown 首图 / html img / 相对路径拼 raw URL / 外链直用', () => {
  a.equal(
    extractPreviewImage('# T\n![cover](preview/cover.png)\n![](second.png)', 'o/r', 'main'),
    'https://raw.githubusercontent.com/o/r/main/preview/cover.png',
  );
  a.equal(extractPreviewImage('<img src="docs/x.jpg">', 'o/r', 'dev'), 'https://raw.githubusercontent.com/o/r/dev/docs/x.jpg');
  a.equal(extractPreviewImage('![c](https://cdn.x/y.png)', 'o/r', 'main'), 'https://cdn.x/y.png');
  a.equal(extractPreviewImage(null, 'o/r', 'main'), null);
  a.equal(extractPreviewImage('no images here', 'o/r', 'main'), null);
});

t('hintKinds 多类别提示（名称+描述+话题）', () => {
  const kinds = hintKinds({ fullName: 'pixel-rpg-tiles', description: 'character sprites and tileset', topics: ['game-assets'] });
  a.ok(kinds.includes('model'));
  a.ok(kinds.includes('scene'));
  a.ok(hintKinds({ fullName: 'plain', description: null, topics: [] }).length === 0);
});
