import { useEffect, useState } from "react";
import { api, apiMode, setApiMode } from "../api/client";
import type { SettingsPayload } from "../api/types";
import { Skeleton } from "../components/ui";
import { useToast } from "../state/toast";

const fmtGB = (n: number) => `${(n / (1 << 30)).toFixed(1)}GB`;

/** 系统设置：存储上限/并发/端口/清理/GitHub Token/库路径 + API 模式切换 */
export default function SettingsPage() {
  const toast = useToast();
  const [s, setS] = useState<SettingsPayload | null>(null);
  const [dirty, setDirty] = useState(false);
  const mode = apiMode();
  useEffect(() => { api.getSettings().then(setS).catch(() => {}); }, []);
  if (!s) return <Skeleton rows={5} />;

  const set = <K extends keyof SettingsPayload>(k: K, v: SettingsPayload[K]) => { setS((p) => p && { ...p, [k]: v }); setDirty(true); };
  const save = async () => {
    try { setS(await api.putSettings(s)); setDirty(false); toast.push("设置已保存", "ok"); } catch (e) { toast.push((e as Error).message, "error"); }
  };

  return (
    <div className="settings">
      <div className="gh-rowhead"><h1>系统设置</h1></div>
      <section className="gh-panel setgrid">
        <label>存储上限（maxBytes）
          <input type="number" min={1} value={Math.round(s.maxBytes / (1 << 30))} onChange={(e) => set("maxBytes", Math.max(1, Number(e.target.value)) * (1 << 30))} />
          <span className="muted">当前 {fmtGB(s.maxBytes)}，超限触发 LRU 清理（派生物先清、项目引用豁免）</span>
        </label>
        <label>采集并发数
          <input type="number" min={1} max={8} value={s.concurrency} onChange={(e) => set("concurrency", Number(e.target.value))} />
        </label>
        <label>服务端口
          <input type="number" min={1} max={65535} value={s.port} onChange={(e) => set("port", Number(e.target.value))} />
        </label>
        <label className="checkline"><input type="checkbox" checked={s.cleanupEnabled} onChange={(e) => set("cleanupEnabled", e.target.checked)} /> 启用自动 LRU 清理</label>
        <label>GitHub Token（提高限流配额）
          <input type="password" value={s.githubToken} placeholder="ghp_…（留空则匿名 60 次/时）" onChange={(e) => set("githubToken", e.target.value)} />
        </label>
        <label>资产库根目录
          <input value={s.libraryRoot} onChange={(e) => set("libraryRoot", e.target.value)} />
        </label>
      </section>
      <section className="gh-panel">
        <div className="gh-rowhead"><h2>API 模式</h2></div>
        <p className="muted">当前：<b>{mode === "live" ? "真实后端 /api/v1" : "契约 Mock"}</b>。联调阶段切到真实后端。</p>
        <button className="gh-btn sm" onClick={() => { setApiMode(mode === "live" ? "mock" : "live"); toast.push("已切换，刷新后生效", "info"); }}>切换到{mode === "live" ? " Mock" : "真实后端"}</button>
        <button className="gh-btn ghost sm" style={{ marginLeft: 8 }} onClick={() => api.backup().then((r) => toast.push(`备份完成：${r.file}`, "ok"))}>立即备份数据库</button>
      </section>
      {dirty ? <div className="gh-unsaved-bar">有未保存的更改 <button className="gh-btn primary sm" onClick={save}>保存</button></div> : null}
    </div>
  );
}
