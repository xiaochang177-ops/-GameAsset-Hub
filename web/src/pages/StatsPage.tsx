import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { EventRow, StatsPayload } from "../api/types";
import { EmptyState, Skeleton } from "../components/ui";

const fmtBytes = (n: number) => (n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(1)}GB` : n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)}MB` : `${Math.round(n / 1024)}KB`);
const KIND_ZH: Record<EventRow["kind"], string> = { task_state: "任务状态", license_change: "许可变更", cleanup: "LRU 清理", dedup_merge: "去重合并", export: "导出", setting_change: "设置变更" };
const COLORS = ["var(--gh-blue)", "var(--gh-green)", "var(--gh-orange)", "var(--gh-purple)", "var(--gh-pink)", "var(--gh-teal)"];
const TYPES = ["image", "audio", "video", "model3d", "font", "data"] as const;

/** 数据统计独立区：容量环 + 30 日趋势堆叠条 + 许可分布 + 事件流 */
export default function StatsPage() {
  const [s, setS] = useState<StatsPayload | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);
  useEffect(() => { api.stats().then(setS).catch(() => {}); api.events().then((p) => setEvents(p.items)).catch(() => {}); }, []);

  if (!s) return <Skeleton rows={6} />;
  const pct = s.maxBytes ? Math.min(100, (s.diskUsedBytes / s.maxBytes) * 100) : 0;
  const maxDay = Math.max(1, ...s.trend30d.map((d) => d.image + d.audio + d.video + d.model3d + d.font + d.data));
  const maxLic = Math.max(1, ...s.licenseDist.map((l) => l.count));

  return (
    <div>
      <div className="gh-rowhead"><h1>数据统计</h1><span className="muted">最近入库：{s.lastUpdateRel}</span></div>
      <div className="gh-statsgrid">
        <section className="gh-panel ring-panel">
          <h2>磁盘容量</h2>
          <div className="gh-ring" style={{ ["--p" as string]: `${pct}%` }}><b>{fmtBytes(s.diskUsedBytes)}</b><span>/ {fmtBytes(s.maxBytes)}</span></div>
          <p className="muted">LRU 可释放约 {fmtBytes(s.lruEstFreeBytes)} · 去重节省 {fmtBytes(s.dedupSavedBytes)}（{s.dedupGroups} 组）</p>
        </section>
        <section className="gh-panel">
          <h2>近 30 日入库趋势</h2>
          <div className="trendbars">
            {s.trend30d.map((d) => (
              <div key={d.date} className="trendbar" title={`${d.date}：共 ${d.image + d.audio + d.video + d.model3d + d.font + d.data}`}>
                {TYPES.map((t, i) => d[t] > 0 ? <i key={t} style={{ height: `${(d[t] / maxDay) * 100}%`, background: COLORS[i] }} /> : null)}
              </div>
            ))}
          </div>
          <div className="legend">{TYPES.map((t, i) => <span key={t}><i style={{ background: COLORS[i] }} />{t}</span>)}</div>
        </section>
        <section className="gh-panel">
          <h2>许可证分布</h2>
          {s.licenseDist.map((l) => (
            <div key={l.spdx} className="licbar-row"><span>{l.spdx}</span><div className="licbar"><i style={{ width: `${(l.count / maxLic) * 100}%` }} /></div><b>{l.count}</b></div>
          ))}
        </section>
        <section className="gh-panel">
          <div className="gh-rowhead"><h2>事件流</h2></div>
          {events.length === 0 ? <EmptyState text="暂无事件" /> : events.slice(0, 20).map((e) => (
            <div key={e.id} className="eventrow"><span className="gh-chip">{KIND_ZH[e.kind]}</span><code className="evpayload">{JSON.stringify(e.payload).slice(0, 80)}</code><span className="muted">{new Date(e.createdAt).toLocaleString("zh-CN")}</span></div>
          ))}
        </section>
      </div>
    </div>
  );
}
