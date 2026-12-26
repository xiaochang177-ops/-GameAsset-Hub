import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { CollectionSummary } from "../api/types";
import { EmptyState, Skeleton } from "../components/ui";
import { useToast } from "../state/toast";

/** 收藏集合页：收藏的资产按集合归档（v1 以列表呈现） */
export default function CollectionsPage() {
  const toast = useToast();
  const [items, setItems] = useState<CollectionSummary[] | null>(null);
  const [name, setName] = useState("");
  const reload = () => api.listCollections().then(setItems).catch(() => setItems([]));
  useEffect(() => { void reload(); }, []);

  const create = async () => {
    if (!name.trim()) return;
    try { await api.createCollection(name.trim()); toast.push("集合已创建", "ok"); setName(""); void reload(); } catch (e) { toast.push((e as Error).message, "error"); }
  };

  return (
    <div>
      <div className="gh-rowhead"><h1>收藏与集合</h1></div>
      <section className="gh-panel">
        <div className="formrow">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="新集合名称" onKeyDown={(e) => e.key === "Enter" && create()} />
          <button className="gh-btn primary" onClick={create}>新建集合</button>
        </div>
      </section>
      {!items ? <Skeleton rows={3} /> : items.length === 0 ? <EmptyState text="还没有集合" hint="在资产库批量模式下可一键加入收藏" /> : (
        <div className="cardgrid">
          {items.map((c) => (
            <div key={c.id} className="gh-projectcard static">
              <b>{c.name}</b>
              <span className="muted">{c.itemCount} 项资产</span>
              <Link className="gh-btn ghost sm" to={`/assets?coll=${c.id}`}>查看资产</Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
