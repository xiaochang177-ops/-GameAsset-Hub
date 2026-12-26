import t from 'node:test';
import a from 'node:assert/strict';
import {
  KEYWORD_CATEGORIES, buildQueriesForTerm, buildTopicQuery, buildQueryPlans,
  escapeTerm, sortSuffix, DEFAULT_STRATEGIES,
} from '../../server/src/modules/collector/keywords.js';

t('关键词库：每类别含中英文术语与话题', () => {
  a.ok(KEYWORD_CATEGORIES.length >= 6);
  for (const c of KEYWORD_CATEGORIES) {
    a.ok(c.termsZh.length > 0, `${c.id} zh`);
    a.ok(c.termsEn.length > 0, `${c.id} en`);
    a.ok(c.topics.length > 0, `${c.id} topics`);
    a.ok(c.zh.length > 0 && c.en.length > 0);
  }
});

t('escapeTerm 转义引号与反斜杠', () => {
  a.equal(escapeTerm('say "hi"'), 'say \\"hi\\"');
  a.equal(escapeTerm('a\\b'), 'a\\\\b');
});

t('buildQueriesForTerm：keyword 策略覆盖名称+描述，readme 策略走 code search', () => {
  const plans = buildQueriesForTerm('pixel art rpg', ['keyword', 'readme']);
  a.equal(plans.length, 2);
  const kw = plans[0]!;
  a.equal(kw.strategy, 'keyword');
  a.match(kw.q, /^"pixel art rpg" in:name,description$/);
  const rd = plans[1]!;
  a.equal(rd.strategy, 'readme');
  a.match(rd.q, /in:file filename:README\.md$/);
});

t('topic 查询不加引号且取首个话题标签', () => {
  const cat = KEYWORD_CATEGORIES[0]!;
  const p = buildTopicQuery(cat);
  a.equal(p.q, `topic:${cat.topics[0]}`);
  a.equal(p.strategy, 'topic');
});

t('buildQueryPlans 全量：zh+en 术语 × 策略 + 各类别 topic', () => {
  const plans = buildQueryPlans(KEYWORD_CATEGORIES, DEFAULT_STRATEGIES);
  const totalTerms = KEYWORD_CATEGORIES.reduce((n, c) => n + c.termsZh.length + c.termsEn.length, 0);
  // keyword+readme 每术语 2 条；topic 每类别 1 条
  a.equal(plans.length, totalTerms * 2 + KEYWORD_CATEGORIES.length);
  a.ok(plans.every((p) => p.q.length > 0 && p.label.length > 0));
});

t('sortSuffix：stars/pushedAfter 过滤拼接', () => {
  a.equal(sortSuffix({}), '');
  a.equal(sortSuffix({ minStars: 10 }), ' stars:>=10');
  a.equal(sortSuffix({ pushedAfter: '2026-01-01' }), ' pushed:>=2026-01-01');
  a.equal(sortSuffix({ minStars: 5, pushedAfter: '2026-01-01' }), ' stars:>=5 pushed:>=2026-01-01');
});
