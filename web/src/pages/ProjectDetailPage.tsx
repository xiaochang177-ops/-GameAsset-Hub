import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api/client";
import type { Asset, ProjectDetail } from "../api/types";
import { ConfirmBtn, Modal } from "../components/ui";
import { useToast } from "../state/toast";

export default function ProjectDetailPage() {
  const { id } = useParams();
  const toast = useToast();
  const pid = Number(id);
  const [p, setP] = useState<ProjectDetail | null>(null);
  const [pick, setPick] = useState<Asset[] | null>(null);
  const [selIds, setSelIds] = useState<Set<number>>(new Set());
  const load = useCallback(() => api.getProject(pid).then(setP).catch(() => {}), [pid]);
  useEffect(() => { void load(); }, [load]);

  const addItems = async () => {
    const ids = [...selIds];
    if (!ids.length) return;
    setP(await api.setProjectItems(pid, ids, "add"));
    setPick(null); setSelIds(new Set());
    toast.push(`已加入 ${ids.length} 项`, "ok");
  };
  const removeItem = (aid: number) => api.setProjectItems(pid, [aid], "remove").then((n) => { setP(n); toast.push("已移出项目", "info"); });

  return (
    <div>
      {!p ? null : (
        <>
          <div className="gh-rowhead">
            <h1>{p.name}</h1>
            <div className="btnrow">
              <button className="gh-btn primary sm" onClick={() => { setSelIds(new Set()); api.listAssets().then((r) => setPick(r.items)).catch(() => setPick([])); }}>添加资产</button>
              <ConfirmBtn label="删除项目" danger confirmLabel="确认？" onOk={() => api.deleteProject(pid).then(() => window.location.assign("/projects"))} />
            </div>
          </div>
          <p className="muted">{p.description ?? "（无描述）"}{p.engine ? ` · 引擎：${p.engine}` : ""}</p>
          <div className="proj-riskline">
            许可风险：<span className="gh-chip ok">{p.licenseRisk.by} 已声明</span>{" "}
            {p.licenseRisk.undoc > 0 ? <span className="gh-chip undoc">{p.licenseRisk.undoc} 未声明</span> : null}
          </div>
          <div className="gh-collage2x2 wide">
            {p.items.map((a) => (
              <div key={a.id} className="collage-item">
                <Link to={`/assets/${a.id}`}><img src={a.preview.url} alt={a.name} /></Link>
                <button className="gh-iconbtn remove" title="移出项目" onClick={() => removeItem(a.id)}>✕</button>
              </div>
            ))}
            {p.items.length === 0 ? <p className="muted">项目为空，点「添加资产」归组素材。</p> : null}
          </div>
        </>
      )}
      {pick ? (
        <Modal title={`选择要加入的资产（已选 ${selIds.size}）`} onClose={() => setPick(null)} wide>
          <div className="cardgrid">
            {pick.map((a) => (
              <label key={a.id} className="pickitem">
                <input type="checkbox" checked={selIds.has(a.id)} onChange={(e) => setSelIds((s) => { const n = new Set(s); if (e.target.checked) n.add(a.id); else n.delete(a.id); return n; })} />
                <img src={a.preview.url} alt="" /><span>{a.name}</span>
              </label>
            ))}
          </div>
          <button className="gh-btn primary block" disabled={!selIds.size} onClick={addItems}>加入所选（{selIds.size}）</button>
        </Modal>
      ) : null}
    </div>
  );
}
