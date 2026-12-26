// 中英文关键词库与搜索策略构建（FR-6.1：关键词/topic/描述/README 四路）。
// GitHub repository search 限定符：in:name、in:description、topics:；README 无仓库级限定符，
// 用 code search（filename:README.md）近似并去重 full_name（需 token，未认证降级登记 R5）。

import type { QueryPlan, SearchStrategy } from '../../core/types.js';

export interface KeywordCategory {
  id: string;
  zh: string;                 // 中文类别名（UI 展示）
  en: string;
  termsZh: readonly string[]; // 中文关键词
  termsEn: readonly string[]; // 英文关键词
  topics: readonly string[];  // topic 标签（小写连字符）
}

export const KEYWORD_CATEGORIES: readonly KeywordCategory[] = [
  {
    id: 'character', zh: '角色与立绘', en: 'characters',
    termsZh: ['角色模型', '立绘', '像素角色', '人物素材'],
    termsEn: ['character model', 'character sprite', 'pixel art character', 'chibi asset pack'],
    topics: ['game-assets', 'pixel-art', 'character-design', 'sprites'],
  },
  {
    id: 'environment', zh: '场景与地图', en: 'environments',
    termsZh: ['场景素材', '地图块', '地牢图块', '瓦片集'],
    termsEn: ['tileset', 'dungeon tiles', 'environment pack', 'top down tiles'],
    topics: ['tileset', 'game-map', 'environment-art', 'roguelike'],
  },
  {
    id: 'animation', zh: '动画与骨骼', en: 'animations',
    termsZh: ['帧动画', '骨骼动画', '动作素材', 'Spine 资产'],
    termsEn: ['sprite animation', 'skeletal animation', 'animated spritesheet', 'spine asset'],
    topics: ['animation', 'spritesheet', 'spine'],
  },
  {
    id: 'ui', zh: '界面与图标', en: 'ui-icons',
    termsZh: ['游戏界面', 'UI 套件', '技能图标', '对话框素材'],
    termsEn: ['game ui kit', 'icon pack', 'rpg menu', 'dialogue box assets'],
    topics: ['game-ui', 'ui-kit', 'icons'],
  },
  {
    id: 'texture', zh: '贴图材质', en: 'textures',
    termsZh: ['贴图', '材质', 'PBR 素材', '法线贴图'],
    termsEn: ['pbr textures', 'texture pack', 'material library', 'normal map'],
    topics: ['textures', 'pbr', 'materials'],
  },
  {
    id: 'audio', zh: '音效音乐', en: 'audio',
    termsZh: ['游戏音效', '背景音乐', '音频素材', '8bit 音乐'],
    termsEn: ['game sfx', 'music loop', 'chiptune', 'audio pack'],
    topics: ['game-audio', 'sfx', 'ost'],
  },
  {
    id: 'vfx', zh: '特效粒子', en: 'vfx',
    termsZh: ['特效', '粒子效果', '技能特效'],
    termsEn: ['particle vfx', 'skill effects', 'spell effects'],
    topics: ['vfx', 'particles', 'effects'],
  },
  {
    id: 'font', zh: '字体字库', en: 'fonts',
    termsZh: ['游戏字体', '点阵字体', '书法字体'],
    termsEn: ['pixel font', 'game font', 'bitmap font'],
    topics: ['font', 'pixel-font'],
  },
] as const;

export const DEFAULT_STRATEGIES: readonly SearchStrategy[] = ['keyword', 'topic', 'readme'];

/** q 串转义：双引号内的 " 与 \ 需反斜杠转义（GitHub search 语法） */
export function escapeTerm(term: string): string {
  return term.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** 单术语 → 各策略查询计划。keyword 策略同时覆盖 name+description（in:name,description）。 */
export function buildQueriesForTerm(term: string, strategies: readonly SearchStrategy[]): QueryPlan[] {
  const esc = escapeTerm(term);
  const plans: QueryPlan[] = [];
  if (strategies.includes('keyword')) {
    plans.push({
      id: `kw:${term}`, q: `"${esc}" in:name,description`, strategy: 'keyword', term,
      label: `关键词「${term}」(名称/描述)`,
    });
  }
  if (strategies.includes('readme')) {
    plans.push({
      id: `rd:${term}`, q: `${esc} in:file filename:README.md`, strategy: 'readme', term,
      label: `README 提及「${term}」`,
    });
  }
  return plans;
}

/** 类别 → topic 策略查询（topics: 限定符值不加引号，多词以连字符计） */
export function buildTopicQuery(category: KeywordCategory): QueryPlan {
  const tag = category.topics[0] ?? category.id;
  return {
    id: `tp:${category.id}`, q: `topic:${tag}`, strategy: 'topic', term: tag,
    label: `话题 #${tag}（${category.zh}）`,
  };
}

/** 完整计划：每个类别的 zh/en 术语 × 所选策略 + 各类别 topic 查询 */
export function buildQueryPlans(
  categories: readonly KeywordCategory[],
  strategies: readonly SearchStrategy[] = DEFAULT_STRATEGIES,
  withTopics = true,
): QueryPlan[] {
  const plans: QueryPlan[] = [];
  for (const cat of categories) {
    for (const term of [...cat.termsZh, ...cat.termsEn]) {
      plans.push(...buildQueriesForTerm(term, strategies));
    }
    if (withTopics && strategies.includes('topic')) plans.push(buildTopicQuery(cat));
  }
  return plans;
}

/** 免费词搜索排序参数：star 降序 + 近期推送过滤可选（增量采集用 pushed:>date） */
export function sortSuffix(opts: { minStars?: number | undefined; pushedAfter?: string | undefined }): string {
  const bits: string[] = [];
  if (opts.minStars !== undefined) bits.push(`stars:>=${opts.minStars}`);
  if (opts.pushedAfter !== undefined) bits.push(`pushed:>=${opts.pushedAfter}`);
  return bits.length ? ` ${bits.join(' ')}` : '';
}
