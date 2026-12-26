import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { ReviewItem } from "../api/types";
import { EmptyState, Seg, Skeleton } from "../components/ui";
import { useToast } from "../state/toast";

const REASON_ZH: Record<ReviewItem["reason"], string> = { undoc: "无 LICENSE", attribution: "需署名", conflict: "许可冲突" };

/** 授权审核中心：逐条审核 + 按许可证分组两视图 */
export default function ReviewPage() {
  const toast = useToast();
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [view, setView] = useState<"list" | "group">("list");
  const [note, setNote] = useState<Record<number, string>>({});
  const reload = () => api.reviewQueue().then(setItems).catch(() => setItems([]));
  useEffect(() => { void reload(); }, []);

  const approve = async (it: ReviewItem, spdx: string | null) => {
    try { await api.setAttribution(it.licenseId, { spdx, note: note[it.licenseId] }); toast.push(`${it.assetName} → ${spdx}`, "ok"); void reload(); } catch (e) { toast.push((e as Error).message, "error"); }
  };

  const groups = new Map<string, ReviewItem[]>();
  items?.forEach((it) => { const k = it.currentSpdx ?? "未声明"; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(it); });

  return (
    <div>
      <div className="gh-rowhead">
        <h1>授权审核中心</h1>
        <Seg value={view} options={[{ v: "list", label: "逐条审核" }, { v: "group", label: "按许可分组" }]} onChange={setView} />
      </div>
      {!items ? <Skeleton rows={5} /> : items.length === 0 ? <EmptyState text="审核队列已清空" hint="新采集到未声明/需署名的资产会进入这里" /> : view === "list" ? (
        items.map((it) => (
          <section key={it.licenseId} className="gh-panel gh-reviewrow">
            <img src={it.thumbUrl} alt="" className="reviewthumb" />
            <div className="reviewbody">
              <b><Link to={`/assets/${it.assetId}`}>{it.assetName}</Link></b>
              <span className={`gh-chip ${it.reason === "undoc" ? "undoc" : it.reason === "conflict" ? "risk" : "info"}`}>{REASON_ZH[it.reason]}</span>
              {it.currentSpdx ? <span className="gh-chip">{it.currentSpdx}</span> : null}
              <pre className="lic-excerpt small">{it.evidence}</pre>
            </div>
            <div className="reviewacts">
              <input placeholder="署名备注（可选）" value={note[it.licenseId] ?? ""} onChange={(e) => setNote((n) => ({ ...n, [it.licenseId]: e.target.value }))} />
              <div className="btnrow">
                <button className="gh-btn primary sm" onClick={() => approve(it, "MIT")}>标为 MIT</button>
                <button className="gh-btn ghost sm" onClick={() => approve(it, "CC-BY-4.0")}>CC-BY-4.0</button>
                <button className="gh-btn ghost sm" onClick={() => approve(it, null)}>保持未声明</button>
              </div>
            </div>
          </section>
        ))
      ) : (
        [...groups.entries()].map(([k, list]) => (
          <section key={k} className="gh-panel">
            <div className="gh-rowhead"><h2>{k} · {list.length} 项</h2></div>
            {list.map((it) => (
              <div key={it.licenseId} className="eventrow">
                <Link to={`/assets/${it.assetId}`}>{it.assetName}</Link>
                <span className="muted">{REASON_ZH[it.reason]}</span>
                <button className="gh-btn ghost sm" onClick={() => approve(it, k === "未声明" ? "MIT" : k)}>快速通过</button>
              </div>
            ))}
          </section>
        ))
      )}
    </div>
  );
}
