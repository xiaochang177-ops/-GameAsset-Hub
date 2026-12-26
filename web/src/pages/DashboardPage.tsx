import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { CollectTask, EventRow, StatsPayload } from "../api/types";
import { EmptyState, Progress, Skeleton } from "../components/ui";

const fmtBytes = (n: number) => (n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(1)}GB` : n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)}MB` : `${Math.round(n / 1024)}KB`);

export default function DashboardPage() {
  const [stats, setStats] = useState<StatsPayload | null>(null);
  const [tasks, setTasks] = useState<CollectTask[] | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);

  useEffect(() => {
    api.stats().then(setStats).catch(() => {});
    api.listTasks().then((t) => setTasks(t.slice(0, 4))).catch(() => setTasks([]));
    api.events().then((p) => setEvents(p.items.slice(0, 6))).catch(() => {});
  }, []);

  return (
    <div>
      <section className="gh-hero">
        <h1>游戏资产工坊</h1>
        <p>本地部署 · GitHub 为核心来源的资产自动搜集、分类、检索、预览与管理。当前为契约 Mock 数据，联调后切换真实后端。</p>
      </section>

      <section className="gh-statgrid">
        {!stats ? <Skeleton rows={1} /> : (
          <>
            <div className="gh-statcard"><b className="num">{stats.assetCount}</b><span className="lab">入库资产</span></div>
            <div className="gh-statcard"><b className="num">{stats.packCount}</b><span className="lab">资产包</span></div>
            <div className="gh-statcard"><b className="num">{stats.projectCount}</b><span className="lab">游戏项目</span></div>
            <div className="gh-statcard"><b className="num">{stats.downloadsActive}</b><span className="lab">进行中下载</span></div>
            <div className="gh-statcard"><b className="num">{fmtBytes(stats.diskUsedBytes)}</b><span className="lab">磁盘占用 / {fmtBytes(stats.maxBytes)}</span></div>
            <div className="gh-statcard"><b className="num">{stats.licenseApprovedPct}%</b><span className="lab">授权已确认率</span></div>
          </>
        )}
      </section>

      <div className="gh-dash-cols">
        <section className="gh-panel">
          <div className="gh-rowhead"><h2>最近采集任务</h2><Link className="gh-btn ghost sm" to="/tasks">全部任务</Link></div>
          {!tasks ? <Skeleton rows={2} /> : tasks.length === 0 ? <EmptyState text="暂无采集任务" hint="到「在线发现」发起第一个采集" /> : (
            tasks.map((t) => (
              <div key={t.id} className="gh-taskcard">
                <div className="head">
                  <span className={`gh-statuspill ${t.status}`}>{t.status}</span>
                  <span className="muted">#{t.id} · {t.params.keywords ?? t.params.topics?.join("、") ?? t.params.repos?.join("、")}</span>
                </div>
                {t.progress && t.status !== "done" && t.status !== "failed" && t.status !== "cancelled" ? (
                  <Progress value={t.progress.total ? (t.progress.done / t.progress.total) * 100 : 0} label={`${t.progress.done}/${t.progress.total}`} />
                ) : null}
                {t.error ? <div className="err-text">{t.error}</div> : null}
              </div>
            ))
          )}
        </section>

        <section className="gh-panel">
          <div className="gh-rowhead"><h2>系统事件</h2><Link className="gh-btn ghost sm" to="/stats">数据统计</Link></div>
          {events.length === 0 ? <EmptyState text="暂无事件" /> : events.map((e) => (
            <div key={e.id} className="eventrow"><code>{e.kind}</code><span className="muted">{new Date(e.createdAt).toLocaleString("zh-CN")}</span></div>
          ))}
        </section>
      </div>
    </div>
  );
}
