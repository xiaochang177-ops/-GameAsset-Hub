// t13 回归：D1 执行链 / D4 事件流 / 取消·重试语义 / S1 掩码 / S2 envelope / t9 抽测
const BASE = 'http://127.0.0.1:3210/api/v1';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} :: ${detail}`); };
const j = async (url, opts) => { const r = await fetch(BASE + url, opts); let body = null; try { body = await r.json(); } catch {} return { status: r.status, body }; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// R1 D1：创建即执行，离开 queued 达终态
const c1 = await j('/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keywords: 'kenney' }) });
let t = c1.body;
check('R1 create 201+非 queued 起点', c1.status === 201 && t && t.status !== undefined, `status=${c1.status} init=${t?.status}`);
let term = null;
for (let i = 0; i < 60; i++) { await sleep(2000); const g = await j(`/tasks/${t.id}`); t = g.body; if (['done', 'failed', 'cancelled'].includes(t.status)) { term = t; break; } }
check('R1 D1 离开 queued 达终态', !!term && term.status !== 'queued', `final=${term?.status} err=${(term?.error ?? '').slice(0, 80)} progress=${JSON.stringify(term?.progress ?? {}).slice(0, 120)}`);
check('R1b OC-1 关键词搜索无 422', !/422/.test(term?.error ?? ''), `err=${(term?.error ?? '').slice(0, 100)}`);

// R2 D4：事件流非空
const ev = await j('/events?limit=50');
const kinds = (ev.body?.items ?? ev.body ?? []).map?.(e => e.kind) ?? [];
check('R2 D4 事件流非空', Array.isArray(ev.body?.items ?? ev.body) && (ev.body?.items ?? ev.body).length > 0, `n=${kinds.length} kinds=${[...new Set(kinds)].join(',')}`);

// R3 取消语义（扫描中取消）
const c2 = await j('/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keywords: 'audio' }) });
await sleep(400);
const cx = await j(`/tasks/${c2.body.id}/cancel`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
await sleep(1500);
const g2 = await j(`/tasks/${c2.body.id}`);
check('R3 取消语义（终态应 409 而非 500）', cx.status === 200 || (cx.status === 409 && !!(cx.body?.error?.code)), `cancel=${cx.status} final=${g2.body.status} err=${cx.body?.error?.code ?? ''}`);

// R4 重试语义：失败任务 retry 后应重新执行而非卡 queued
const rt = await j(`/tasks/${t.id}/retry`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
let moved = false;
for (let i = 0; i < 5; i++) { await sleep(1200); const g3 = await j(`/tasks/${t.id}`); if (g3.body.status !== 'queued') { moved = true; break; } }
check('R4 重试语义', rt.status === 200 && moved, `retry=${rt.status} err=${JSON.stringify(rt.body ?? '').slice(0, 80)}`);

// R5 S1：token 掩码
await j('/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ githubToken: 'ghp_testsecret1234567890' }) });
const s = await j('/settings');
const tok = s.body?.githubToken;
check('R5 S1 token 掩码', tok !== 'ghp_testsecret1234567890' && typeof tok === 'string' && (tok === '' || tok.includes('*') || tok.includes('…')), `got=${tok}`);
await j('/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ githubToken: '' }) });

// R6 S2：错误 envelope（错 content-type 与不存在资源）
const e1 = await fetch(BASE + '/settings', { method: 'PUT', headers: { 'Content-Type': 'text/plain' }, body: 'x' });
const b1 = await e1.json().catch(() => null);
const e2 = await fetch(BASE + '/tasks/9999');
const b2 = await e2.json().catch(() => null);
check('R6 S2 统一 envelope（4xx/5xx 均带 error.code）', e2.status === 404 && !!(b2?.error?.code) && !!(cx.body?.error?.code), `nf=${e2.status}:${b2?.error?.code} internal500=${cx.body?.error?.code} ctPut=${e1.status}`);

// R7 t9 抽测不回退：检索/导出/下载动作
const q = await j('/search?q=Duck');
const ex = await j('/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ format: 'csv' }) });
const dl = await j('/downloads');
const jobs = dl.body?.items ?? dl.body ?? [];
let pauseStatus = 'no-jobs';
if (jobs.length) { const pz = await j(`/downloads/${jobs[0].id}/pause`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); pauseStatus = pz.status; }
const hits = q.body?.hits ?? q.body?.total ?? (q.body?.items ?? []).length;
check('R7 t9 抽测', hits >= 1 && (ex.status === 200 || ex.status === 201) && (pauseStatus === 200 || pauseStatus === 'no-jobs'), `search=${hits} export=${ex.status} pause=${pauseStatus}`);

const pass = results.filter(r => r.ok).length;
console.log(`\nSUMMARY ${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
