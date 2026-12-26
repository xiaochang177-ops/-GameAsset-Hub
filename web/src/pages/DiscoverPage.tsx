import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import type { RepoCandidate } from "../api/types";
import { EmptyState, Skeleton } from "../components/ui";
import { useToast } from "../state/toast";

/** 在线发现页：GitHub 仓库检索 + 一键发起采集任务 */
export default function DiscoverPage() {
  const nav = useNavigate();
  const toast = useToast();
  const [q, setQ] = useState("game assets pixel");
  const [items, setItems] = useState<RepoCandidate[] | null>(null);
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [busy, setBusy] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const cursor = cursorStack[cursorStack.length - 1];

  const load = useCallback(async (query: string, cur: string | null) => {
    setItems(null);
    try { const p = await api.repos(query, cur); setItems(p.items); setNextCursor(p.nextCursor); } catch { setItems([]); setNextCursor(null); }
  }, []);

  useEffect(() => { void load(q, cursor); }, [q, cursor, load]);

  const collect = async (repo: RepoCandidate) => {
    setBusy(true);
    try {
      const t = await api.createTask({ repos: [repo.fullName] });
      toast.push(`采集任务 #${t.id} 已创建`, "ok");
      nav("/tasks");
    } catch (e) { toast.push(`创建失败：${(e as Error).message}`, "error"); }
    finally { setBusy(false); }
  };

  return (
    <div>
      <div className="gh-rowhead">
        <h1>在线发现</h1>
        <form className="gh-searchbox" onSubmit={(e) => { e.preventDefault(); setCursorStack([null]); }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="关键词搜索 GitHub 仓库…" aria-label="仓库搜索" />
        </form>
      </div>
      {!items ? <Skeleton rows={5} /> : items.length === 0 ? <EmptyState text="没有匹配的仓库" hint="换个关键词试试，例如 pixel-art / tileset" /> : (
        <div className="cardgrid">
          {items.map((r) => (
            <article key={r.fullName} className="gh-repocard">
              <h3>{r.fullName}</h3>
              <p className="muted">{r.description || "（无描述）"}</p>
              <div className="topicrow">
                {r.licenseSpdx ? <span className="gh-chip ok">{r.licenseSpdx}</span> : <span className="gh-chip undoc">未声明许可</span>}
                {r.topics.slice(0, 3).map((t) => <span key={t} className="gh-topicchip">{t}</span>)}
              </div>
              <div className="repocard-foot">
                <span className="muted">★ {r.stars} · 更新 {r.updatedAt.slice(0, 10)}</span>
                <button className="gh-btn primary sm" disabled={busy} onClick={() => collect(r)}>发起采集</button>
              </div>
            </article>
          ))}
        </div>
      )}
      <div className="gh-pager">
        <button className="gh-btn ghost sm" disabled={cursorStack.length === 1} onClick={() => setCursorStack((s) => s.slice(0, -1))}>← 上一页</button>
        <button className="gh-btn ghost sm" disabled={!nextCursor} onClick={() => setCursorStack((s) => [...s, nextCursor])}>下一页 →</button>
      </div>
    </div>
  );
}
