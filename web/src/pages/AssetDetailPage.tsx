import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api/client";
import type { Asset } from "../api/types";
import { ConfirmBtn } from "../components/ui";
import { IconChevronL, IconChevronR, IconPause, IconPlay, IconStar } from "../components/Icons";
import { useToast } from "../state/toast";

/** 精灵图切片播放器：行列 × fps 调速，canvas 逐帧绘制 */
function SpritePlayer({ a }: { a: Asset }) {
  const rows = a.spriteRows ?? 4, cols = a.spriteCols ?? 4;
  const [frame, setFrame] = useState(0);
  const [fps, setFps] = useState(a.fps ?? 8);
  const [playing, setPlaying] = useState(true);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!playing) return;
    const iv = window.setInterval(() => setFrame((f) => (f + 1) % (rows * cols)), Math.max(30, 1000 / fps));
    return () => window.clearInterval(iv);
  }, [playing, fps, rows, cols]);
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const img = new Image();
    img.onload = () => {
      const ctx = cv.getContext("2d")!;
      const fw = img.width / cols, fh = img.height / rows;
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.drawImage(img, (frame % cols) * fw, Math.floor(frame / cols) * fh, fw, fh, 0, 0, cv.width, cv.height);
    };
    img.src = a.preview.url;
  }, [frame, a.preview.url, rows, cols]);
  return (
    <div className="sprite-player">
      <div className="gh-viewer-stage checker"><canvas ref={ref} width={192} height={192} style={{ imageRendering: "pixelated" }} /></div>
      <div className="gh-sprite-controls">
        <button className="gh-iconbtn" onClick={() => setPlaying((p) => !p)} aria-label="播放/暂停">{playing ? <IconPause size={14} /> : <IconPlay size={14} />}</button>
        <button className="gh-iconbtn" onClick={() => setFrame((f) => (f - 1 + rows * cols) % (rows * cols))} aria-label="上一帧"><IconChevronL size={14} /></button>
        <span className="numin">帧 {frame + 1}/{rows * cols}</span>
        <button className="gh-iconbtn" onClick={() => setFrame((f) => (f + 1) % (rows * cols))} aria-label="下一帧"><IconChevronR size={14} /></button>
        <label className="muted">FPS <input className="numin" type="number" min={1} max={60} value={fps} onChange={(e) => setFps(Number(e.target.value) || 1)} /></label>
        <label className="muted">行 <b>{rows}</b></label><label className="muted">列 <b>{cols}</b></label>
      </div>
    </div>
  );
}

export default function AssetDetailPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const [a, setA] = useState<Asset | null>(null);
  const [zoom, setZoom] = useState(1);
  const [checker, setChecker] = useState(false);
  const aid = Number(id);

  useEffect(() => { api.getAsset(aid).then(setA).catch(() => nav("/assets")); }, [aid, nav]);
  if (!a) return null;

  const src0 = a.sources[0];
  const lic = src0?.license;

  return (
    <div>
      <div className="gh-rowhead">
        <h1>{a.name}</h1>
        <div className="btnrow">
          <button className={`gh-btn ghost sm${a.starred ? " on" : ""}`} onClick={() => api.patchAsset(a.id, { starred: !a.starred }).then((n) => setA(n))}><IconStar size={14} /> {a.starred ? "已收藏" : "收藏"}</button>
          <ConfirmBtn label="删除资产" danger confirmLabel="确认删除？" onOk={() => api.deleteAsset(a.id).then(() => { toast.push("已删除", "ok"); nav("/assets"); })} />
        </div>
      </div>

      <div className="detail-grid">
        <section className="gh-panel viewer-panel">
          {a.preview.kind === "image" ? (
            <>
              <div className={`gh-viewer-stage${checker ? " checker" : ""}`}>
                <img src={a.preview.url} alt={a.name} style={{ transform: `scale(${zoom})`, imageRendering: zoom > 1.5 ? "pixelated" : undefined, maxWidth: "100%" }} />
              </div>
              <div className="gh-viewer-tools">
                <label className="muted">放大 <input type="range" min={1} max={4} step={0.25} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} /></label>
                <label className="switch"><input type="checkbox" checked={checker} onChange={(e) => setChecker(e.target.checked)} /><i />透明背景</label>
              </div>
            </>
          ) : a.preview.kind === "spritesheet" ? <SpritePlayer a={a} />
            : a.preview.kind === "audio" ? (
              <div className="audio-block">
                <audio controls src={a.preview.url} style={{ width: "100%" }} />
                {a.preview.peaksUrl ? <img className="gh-waveform" src={a.preview.peaksUrl} alt="波形" /> : null}
              </div>
            ) : a.preview.kind === "video" ? (
              <div className="gh-viewer-stage"><img src={a.preview.posterUrl ?? a.preview.url} alt="视频海报" style={{ maxWidth: "100%" }} /><div className="poster-note muted">视频占位海报（联调后接播放器）· {(a.durationMs! / 1000).toFixed(1)}s</div></div>
            ) : (
              <div className="gh-viewer-stage model3d"><div className="gh-cube"><i>3D</i></div><div className="poster-note muted">模型占位预览（联调后接 model-viewer{a.preview.draco ? " · Draco" : ""}）</div></div>
            )}
        </section>

        <section className="gh-panel">
          <div className="gh-rowhead"><h2>元数据</h2></div>
          <table className="gh-meta-table">
            <tbody>
              <tr><th>SHA256</th><td><code>{a.sha256.slice(0, 16)}…</code></td></tr>
              <tr><th>类型 / 格式</th><td>{a.type} / {a.ext}</td></tr>
              <tr><th>大小</th><td>{(a.bytes / 1024).toFixed(1)} KB</td></tr>
              {a.width ? <tr><th>尺寸</th><td>{a.width}×{a.height}px</td></tr> : null}
              {a.fps ? <tr><th>帧率</th><td>{a.fps} fps · {a.spriteRows}×{a.spriteCols}</td></tr> : null}
              <tr><th>标签</th><td>{a.tags.length ? a.tags.map((t) => <span key={t} className="gh-chip">{t}</span>) : <span className="muted">无</span>}</td></tr>
              <tr><th>入库时间</th><td>{new Date(a.createdAt).toLocaleString("zh-CN")}</td></tr>
            </tbody>
          </table>
          <div className="gh-license-block">
            <h3>许可 {lic ? (lic.spdx ? <span className="gh-chip ok">{lic.spdx}</span> : <span className="gh-chip undoc">未声明</span>) : <span className="gh-chip warn">待审</span>} {lic?.humanReviewed ? <span className="gh-chip ok">人工已核</span> : null}</h3>
            {lic?.attributionNote ? <p className="muted">署名要求：{lic.attributionNote}</p> : null}
            {lic?.textExcerpt ? <pre className="lic-excerpt">{lic.textExcerpt}</pre> : null}
            {src0 ? <p className="muted">来源：<Link to="/discover">{src0.repoFullName}</Link> · {src0.pathInRepo} · <a href={src0.sourceUrl} target="_blank" rel="noreferrer">原页</a></p> : null}
          </div>
        </section>
      </div>
    </div>
  );
}
