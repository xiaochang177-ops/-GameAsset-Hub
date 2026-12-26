// t9 E2E（HTTP 实链路）：对运行中的服务器跑完整业务流。
// 环境：HUB_DATA_DIR 指向全新目录；BASE=http://127.0.0.1:3210。
// 覆盖：健康/下载(真实URL)/失败重试/本地导入/去重/检索筛选/项目/导出/统计/设置/安全/持久化前置。
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.E2E_BASE ?? 'http://127.0.0.1:3210';
const DATA = process.env.HUB_DATA_DIR ?? path.join(process.cwd(), 'data', 'e2e');
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} :: ${detail}`); };
const api = async (method, p, body) => {
  const res = await fetch(BASE + '/api/v1' + p, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null; try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, json };
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 真实素材 URL（稳定大仓 raw 路径）
const REAL = {
  glb: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Models/master/2.0/Duck/glTF-Binary/Duck.glb',
  font: 'https://raw.githubusercontent.com/google/fonts/main/ofl/pressstart2p/PressStart2P-Regular.ttf',
  png: 'https://raw.githubusercontent.com/github/explore/main/topics/python/python.png',
  bad: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Models/master/2.0/__no_such_file__.glb',
};

// T0 health
let h = await api('GET', '/health');
check('T0 health', h.status === 200 && h.json?.ok === true, JSON.stringify(h.json));

// T1 采集任务入队（记录 D1：管线未接线→停留 queued）
let t = await api('POST', '/tasks', { keywords: 'pixel art' });
const taskId = t.json?.id;
await sleep(1500);
let tg = await api('GET', `/tasks/${taskId}`);
check('T1 tasks endpoint creates+reads', t.status === 201 && tg.status === 200, `id=${taskId} status=${tg.json?.status}`);

// T2 下载队列：真实 URL 三件 + 一件必败
t = await api('POST', '/downloads', { taskId: taskId ?? 1, entries: [
  { url: REAL.glb, relPath: 'khronos/Duck.glb' },
  { url: REAL.font, relPath: 'google/PressStart2P-Regular.ttf' },
  { url: REAL.png, relPath: 'explore/python.png' },
  { url: REAL.bad, relPath: 'khronos/missing.glb' },
] });
check('T2 downloads enqueued', t.status === 201 && Array.isArray(t.json) && t.json.length === 4, `count=${t.json?.length}`);
let dl = null;
for (let i = 0; i < 60; i++) { await sleep(1000); dl = (await api('GET', '/downloads')).json; if (dl.every(d => ['done', 'failed', 'cancelled'].includes(d.status))) break; }
const done = dl.filter(d => d.status === 'done'), failed = dl.filter(d => d.status === 'failed');
check('T2 real downloads done', done.length === 3, `done=${done.map(d => d.fileName).join(',')} bytes=${done.map(d => d.bytes).join(',')}`);
check('T2 failure recorded', failed.length === 1, `failed=${failed.map(f => f.fileName).join(',')}`);
// T3 失败重试动作
if (failed[0]) {
  const rEmpty = await fetch(`${BASE}/api/v1/downloads/${failed[0].id}/retry`, { method: 'POST' });
  const r = await api('POST', `/downloads/${failed[0].id}/retry`, {});
  check('T3 retry action ok', r.status === 200, `emptyBody=${rEmpty.status}(期望缺陷备案) withBody=${r.status}`);
}
// T4 pause/resume/cancel 动作面（带空体）
const act = await api('POST', `/downloads/${done[0]?.id ?? 1}/pause`, {});
check('T4 download actions respond', act.status === 200, `status=${act.status}`);

// T5 本地导入（导入刚下载的缓存目录 → 入库+分类）
const cacheDir = path.join(DATA, 'cache', 'downloads');
let imp = await api('POST', '/import/local', { dir: cacheDir, label: 'e2e-cache' });
check('T5 local import', imp.status === 201 && (imp.json?.imported ?? 0) >= 2, JSON.stringify(imp.json));

// T6 去重：同目录再导入一次 → 全部 deduped
imp = await api('POST', '/import/local', { dir: cacheDir, label: 'e2e-cache-again' });
check('T6 dedup on re-import', (imp.json?.deduped ?? 0) >= 3 && (imp.json?.imported ?? 0) === 0, JSON.stringify(imp.json));

// T7 资产列表+类型筛选
let assets = (await api('GET', '/assets?limit=50')).json?.items ?? [];
const byType = {}; for (const a of assets) byType[a.type] = (byType[a.type] ?? 0) + 1;
check('T7 assets listed+typed', assets.length >= 3 && byType.model3d >= 1 && byType.font >= 1 && byType.image >= 1, JSON.stringify(byType));
// T8 FTS 检索 + facet
let s = await api('GET', '/search?q=Duck&facets=type');
check('T8 search hits', Array.isArray(s.json?.items) && s.json.items.some(i => String(i.name ?? '').includes('Duck')), `hits=${s.json?.items?.length} facets=${JSON.stringify(s.json?.facets).slice(0, 100)}`);
// T9 资产详情含预览描述符与来源
const firstId = assets[0]?.id;
const det = await api('GET', `/assets/${firstId}`);
check('T9 detail preview+sources', det.status === 200 && det.json?.preview?.url?.startsWith('/api/v1/files/') && Array.isArray(det.json.sources), JSON.stringify(det.json?.preview));
// T10 文件流服务真实字节
const fileRes = await fetch(BASE + det.json.preview.url);
check('T10 files stream 200', fileRes.status === 200, `status=${fileRes.status} len=${fileRes.headers.get('content-length')}`);

// T11 项目：创建→加入资产→license-summary
let pr = await api('POST', '/projects', { name: 'E2E平台跳跃', description: '回归用', engine: 'godot' });
const pid = pr.json?.id;
await api('PUT', `/projects/${pid}/items`, { assetIds: assets.slice(0, 3).map(a => a.id) });
const ls = await api('GET', `/projects/${pid}/license-summary`);
check('T11 project items+summary', pr.status === 201 && ls.status === 200, `summary=${JSON.stringify(ls.json).slice(0, 160)}`);
// T12 收藏集合
const co = await api('POST', '/collections', { name: 'E2E收藏' });
await api('PUT', `/collections/${co.json.id}/items`, { assetIds: [assets[0].id] });
check('T12 collection items', co.status === 201, `id=${co.json?.id}`);
// T13 导出 csv+json
const exj = await api('POST', '/export', { format: 'json' });
const exc = await api('POST', '/export', { format: 'csv' });
check('T13 export json+csv', exj.status === 201 && exc.status === 201 && !!exj.json?.manifestPath && exj.json?.exported >= 3 && !!exc.json?.manifestPath, `json=${exj.json?.manifestPath} rowCount=${exj.json?.rowCount} exported=${exj.json?.exported}`);
// T14 统计契约字段
const st = await api('GET', '/stats');
const need = ['assetCount', 'trend30d', 'licenseDist', 'diskUsedBytes', 'maxBytes', 'lruEstFreeBytes', 'dedupSavedBytes', 'dedupGroups'];
check('T14 stats contract', need.every(k => k in (st.json ?? {})) && st.json.assetCount >= 3, `assetCount=${st.json?.assetCount} keys ok=${need.every(k => k in (st.json ?? {}))}`);
// T15 设置回显+更新
await api('PUT', '/settings', { concurrency: 3 });
const se = await api('GET', '/settings');
check('T15 settings roundtrip', se.json?.concurrency === 3, JSON.stringify(se.json)?.slice(0, 140));
// T16 事件流含下载事件
const ev = await api('GET', '/events?limit=50');
check('T16 events recorded', Array.isArray(ev.json) && ev.json.some(e => String(e.kind).startsWith('download.') || e.kind === 'dedup_merge'), `kinds=${[...new Set((ev.json ?? []).map(e => e.kind))].join(',')}`);
// T17 安全：路径穿越
const trav = await fetch(BASE + '/api/v1/files/..%2Fhub.db');
const trav2 = await fetch(BASE + '/api/v1/files/' + encodeURIComponent('../../hub.db'));
check('T17 path traversal blocked', trav.status === 404 && trav2.status === 404, `s1=${trav.status} s2=${trav2.status}`);
// T18 错误 envelope
const nf = await api('GET', '/assets/999999');
check('T18 error envelope', nf.status === 404 && nf.json?.error?.code === 'NOT_FOUND', JSON.stringify(nf.json));
// T19 SPA 静态托管
const root = await fetch(BASE + '/');
const html = await root.text();
check('T19 SPA index served', root.status === 200 && html.includes('<div id="root"'), `len=${html.length}`);
// T20 备份
const bk = await api('POST', '/system/backup', {});
check('T20 backup ok', bk.status === 200 && !!bk.json?.path, String(bk.json?.path));

fs.writeFileSync(path.join(DATA, 'e2e-api-results.json'), JSON.stringify(results, null, 2));
const pass = results.filter(r => r.ok).length;
console.log(`\nSUMMARY ${pass}/${results.length} passed`);
if (pass !== results.length) process.exitCode = 1;
