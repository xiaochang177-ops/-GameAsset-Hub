import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { ProjectSummary } from "../api/types";
import { EmptyState, Skeleton } from "../components/ui";
import { useToast } from "../state/toast";

export default function ProjectsPage() {
  const toast = useToast();
  const [items, setItems] = useState<ProjectSummary[] | null>(null);
  const [name, setName] = useState("");
  const reload = () => api.listProjects().then(setItems).catch(() => setItems([]));
  useEffect(() => { void reload(); }, []);

  const create = async () => {
    if (!name.trim()) return;
    try { await api.createProject({ name: name.trim() }); toast.push("项目已创建", "ok"); setName(""); void reload(); } catch (e) { toast.push((e as Error).message, "error"); }
  };

  return (
    <div>
      <div className="gh-rowhead"><h1>游戏项目集合</h1></div>
      <section className="gh-panel">
        <div className="formrow">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="新项目名称" onKeyDown={(e) => e.key === "Enter" && create()} />
          <button className="gh-btn primary" onClick={create}>创建项目</button>
        </div>
      </section>
      {!items ? <Skeleton rows={3} /> : items.length === 0 ? <EmptyState text="还没有游戏项目" hint="创建项目后可把资产库素材归组进去" /> : (
        <div className="cardgrid">
          {items.map((p) => (
            <Link key={p.id} to={`/projects/${p.id}`} className="gh-projectcard">
              <b>{p.name}</b>
              <span className="muted">{p.assetCount} 项资产{p.engine ? ` · ${p.engine}` : ""}</span>
              <span className="gh-proj-badge">{p.licenseRisk.undoc > 0 ? <span className="gh-chip undoc">{p.licenseRisk.undoc} 未声明</span> : <span className="gh-chip ok">许可齐备</span>}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
