import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import type { Asset, AssetType, Paged } from "../api/types";
import { IconStar } from "../components/Icons";
import { ConfirmBtn, EmptyState, Modal, Pager, Seg, Skeleton } from "../components/ui";
import { useToast } from "../state/toast";

const TYPES: { v: AssetType | ""; label: string }[] = [
  { v: "", label: "全部" }, { v: "image", label: "图片" }, { v: "audio", label: "音频" },
  { v: "video", label: "视频" }, { v: "model3d", label: "模型" }, { v: "font", label: "字体" }, { v: "data", label: "数据" },
];
const LIC = [{ v: "", label: "全部许可" }, { v: "ok", label: "已声明" }, { v: "undoc", label: "未声明" }];

export default function LibraryPage() {
  const toast = useToast();
  const [sp] = useSearchParams();
  const q = sp.get("q") ?? "";
  const [page, setPage] = useState<Paged<Asset> | null>(null);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [type, setType] = useState<AssetType | "">("");
  const [lic, setLic] = useState("");
  const [sort, setSort] = useState("newest");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [batch, setBatch] = useState(false);
  const [collOpen, setCollOpen] = useState(false);
  const [collName, setCollName] = useState("");

  const cur = cursors[cursors.length - 1];
  const load = useCallback(() => {
    api.listAssets({ type: type || undefined, license: lic === "undoc" ? "__undoc" : undefined, sort, cursor: cur }).then(setPage).catch(() => setPage({ items: [], nextCursor: null }));
  }, [type, lic, sort, cur]);
  useEffect(() => { load(); }, [load]);

  const toggleSel = (id: number) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const exportSel = async (format: "csv" | "json") => {
    try { const r = await api.exportAssets({ assetIds: [...sel], format }); toast.push(`导出 ${r.exported} 项（跳过未声明 ${r.skippedUndeclared}）→ ${r.targetDir}`, "ok"); } catch (e) { toast.push((e as Error).message, "error"); }
  };
  const addColl = async () => {
    const c = collName.trim() ? await api.createCollection(collName.trim()) : null;
    const ids = [...sel];
    if (c) { await api.setCollectionItems(c.id, ids); toast.push(`新建集合并收藏 ${ids.length} 项`, "ok"); }
    setCollOpen(false); setCollName(""); setSel(new Set());
  };

  const items = page?.items ?? [];

  return (
    <div className="gh-liblayout">
      <aside className="gh-filterrail">
        <h3>类型</h3>
        <div className="chiprow">{TYPES.map((t) => <button key={t.v} className={`gh-chip${(type === t.v) ? " on" : ""}`} onClick={() => { setType(t.v); setCursors([null]); }}>{t.label}</button>)}</div>
        <h3>许可</h3>
        <div className="chiprow">{LIC.map((l) => <button key={l.v} className={`gh-chip${(lic === l.v) ? " on" : ""}`} onClick={() => { setLic(l.v); setCursors([null]); }}>{l.label}</button>)}</div>
        <h3>排序</h3>
        <Seg value={sort} options={[{ v: "newest", label: "最新" }, { v: "name", label: "名称" }, { v: "size", label: "大小" }]} onChange={(v) => { setSort(v); setCursors([null]); }} />
        {q ? <p className="muted">搜索词：{q}（由全局搜索带入）</p> : null}
      </aside>

      <section>
        <div className="gh-toolbar">
          <Seg value={view} options={[{ v: "grid", label: "网格" }, { v: "list", label: "列表" }]} onChange={setView} />
          <label className="switch"><input type="checkbox" checked={batch} onChange={(e) => { setBatch(e.target.checked); if (!e.target.checked) setSel(new Set()); }} /><i />批量模式</label>
          {batch && sel.size > 0 ? (
            <span className="gh-batchbar">
              已选 {sel.size} 项
              <button className="gh-btn ghost sm" onClick={() => setCollOpen(true)}>加入收藏</button>
              <button className="gh-btn ghost sm" onClick={() => exportSel("csv")}>导出 CSV</button>
              <button className="gh-btn ghost sm" onClick={() => exportSel("json")}>导出 JSON</button>
            </span>
          ) : null}
        </div>

        {!page ? <Skeleton rows={6} /> : items.length === 0 ? <EmptyState text="没有符合条件的资产" hint="调整筛选或先去「在线发现」采集" /> : view === "grid" ? (
          <div className="gh-assetgrid">
            {items.map((a) => (
              <article key={a.id} className={`gh-assetcard${sel.has(a.id) ? " selected" : ""}`}>
                <Link to={`/assets/${a.id}`}><img src={a.preview.url} alt={a.name} loading="lazy" /></Link>
                {batch ? <span className="gh-checkwrap"><input type="checkbox" checked={sel.has(a.id)} onChange={() => toggleSel(a.id)} aria-label={`选择 ${a.name}`} /></span> : null}
                <button className={`hoverbtn star${a.starred ? " on" : ""}`} title="收藏" onClick={() => api.patchAsset(a.id, { starred: !a.starred }).then(() => load())}><IconStar size={14} /></button>
                <div className="assetmeta"><b>{a.name}</b><span className="muted">{a.type} · {(a.bytes / 1024).toFixed(0)}KB</span></div>
              </article>
            ))}
          </div>
        ) : (
          <div className="gh-listview">
            {items.map((a) => (
              <div key={a.id} className={`gh-listrow${sel.has(a.id) ? " selected" : ""}`}>
                {batch ? <input type="checkbox" checked={sel.has(a.id)} onChange={() => toggleSel(a.id)} aria-label={`选择 ${a.name}`} /> : null}
                <img src={a.preview.url} alt="" />
                <Link to={`/assets/${a.id}`}>{a.name}</Link>
                <span>{a.type}</span>
                <span>{a.sources[0]?.license?.spdx ?? <em className="undoc">未声明</em>}</span>
                <span>{(a.bytes / 1024).toFixed(0)}KB</span>
                <span>{a.createdAt.slice(0, 10)}</span>
              </div>
            ))}
          </div>
        )}

        <Pager page={cursors.length} hasPrev={cursors.length > 1} hasNext={!!page?.nextCursor} onPage={(d) => setCursors((s) => d === 1 ? [...s, page!.nextCursor] : s.slice(0, -1))} />
      </section>

      {collOpen ? (
        <Modal title="加入收藏集合" onClose={() => setCollOpen(false)}>
          <div className="formrow">
            <input value={collName} onChange={(e) => setCollName(e.target.value)} placeholder="新集合名称（留空则不加）" />
            <ConfirmBtn label={`收藏 ${sel.size} 项`} onOk={addColl} />
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
