import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import { TASK_STAGES } from "../api/types";
import type { CollectTask } from "../api/types";
import { ConfirmBtn, EmptyState, Progress, Skeleton } from "../components/ui";
import { useToast } from "../state/toast";

const ACTIVE = new Set(["queued", "scanning", "downloading", "unpacking", "classifying", "ingesting"]);

function Stepper({ t }: { t: CollectTask }) {
  const idx = t.progress ? TASK_STAGES.indexOf(t.progress.stage) : t.status === "done" ? TASK_STAGES.length : -1;
  return (
    <div className="gh-stepper">
      {TASK_STAGES.map((s, i) => (
        <span key={s} className={`dot${i < idx || t.status === "done" ? " done" : ""}${i === idx && ACTIVE.has(t.status) ? " pulse" : ""}`} title={s} />
      ))}
    </div>
  );
}

export default function TasksPage() {
  const toast = useToast();
  const [tasks, setTasks] = useState<CollectTask[] | null>(null);
  const [kw, setKw] = useState("");
  const timer = useRef<number | null>(null);

  const reload = () => api.listTasks().then(setTasks).catch(() => setTasks([]));
  useEffect(() => { void reload(); }, []);
  useEffect(() => {
    const anyActive = tasks?.some((t) => ACTIVE.has(t.status));
    if (anyActive && !timer.current) timer.current = window.setInterval(reload, 2500);
    if (!anyActive && timer.current) { window.clearInterval(timer.current); timer.current = null; }
    return () => { if (timer.current) { window.clearInterval(timer.current); timer.current = null; } };
  }, [tasks]);

  const create = async () => {
    if (!kw.trim()) return;
    try { const t = await api.createTask({ keywords: kw.trim() }); toast.push(`任务 #${t.id} 已排队`, "ok"); void reload(); } catch (e) { toast.push((e as Error).message, "error"); }
  };

  return (
    <div>
      <div className="gh-rowhead"><h1>采集任务管理</h1></div>
      <section className="gh-panel">
        <div className="gh-rowhead"><h2>发起新采集</h2></div>
        <div className="formrow">
          <input value={kw} onChange={(e) => setKw(e.target.value)} placeholder="关键词（如 tileset / pixel character）" onKeyDown={(e) => e.key === "Enter" && create()} />
          <button className="gh-btn primary" onClick={create}>创建任务</button>
        </div>
      </section>
      {!tasks ? <Skeleton rows={4} /> : tasks.length === 0 ? <EmptyState text="暂无任务" /> : tasks.map((t) => (
        <section key={t.id} className="gh-panel gh-taskcard">
          <div className="head">
            <span className={`gh-statuspill ${t.status}`}>{t.status}</span>
            <b>#{t.id}</b>
            <span className="muted">{t.params.keywords ?? t.params.topics?.join("、") ?? t.params.repos?.join("、")}</span>
            <Stepper t={t} />
          </div>
          {t.progress && ACTIVE.has(t.status) ? (
            <>
              <Progress value={t.progress.total ? (t.progress.done / t.progress.total) * 100 : 0} label={`${t.progress.done}/${t.progress.total} · 去重命中 ${t.progress.dedupHits} · 已入库 ${t.progress.ingested}`} />
              {t.progress.quotaRemaining !== null ? <div className="muted">GitHub 配额剩余：{t.progress.quotaRemaining}</div> : null}
              {t.progress.backoffUntil ? <div className="gh-backoff">限流退避至 {new Date(t.progress.backoffUntil).toLocaleTimeString("zh-CN")}</div> : null}
            </>
          ) : null}
          {t.error ? <div className="err-text">失败于 {t.stage}：{t.error}</div> : null}
          {t.report ? (
            <div className="muted">耗时 {(t.report.msElapsed / 1000).toFixed(1)}s · 去重 {t.report.dedupHits.length} · 降级 {t.report.degraded.length}{t.report.degraded.map((d) => `（${d.name}：${d.reason}）`).join("")}</div>
          ) : null}
          <div className="btnrow">
            {ACTIVE.has(t.status) ? <ConfirmBtn label="取消" danger onOk={() => api.cancelTask(t.id).then(reload)} /> : null}
            {t.status === "failed" ? <button className="gh-btn sm" onClick={() => api.retryTask(t.id, t.stage ?? undefined).then(reload)}>从 {t.stage ?? "头"} 重试</button> : null}
          </div>
        </section>
      ))}
    </div>
  );
}
