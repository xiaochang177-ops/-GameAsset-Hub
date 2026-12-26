import { useEffect } from "react";

/** 通用模态框 */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <>
      <div className="gh-scrim" onClick={onClose} />
      <div className={`gh-modal${wide ? " modal-wide" : ""}`} role="dialog" aria-label={title}>
        <div className="gh-rowhead">
          <h2>{title}</h2>
          <button className="gh-iconbtn" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </>
  );
}

/** 进度条（可带文案） */
export function Progress({ value, label }: { value: number; label?: string }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className="progress-wrap">
      <div className="gh-progress"><i style={{ width: `${pct}%` }} /></div>
      {label ? <span className="progress-label">{label}</span> : null}
    </div>
  );
}

/** 空状态 */
export function EmptyState({ text, hint }: { text: string; hint?: string }) {
  return (
    <div className="gh-empty">
      <div className="t">{text}</div>
      {hint ? <div className="empty-hint">{hint}</div> : null}
    </div>
  );
}

/** 骨架加载块 */
export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="gh-skeleton" style={{ height: 44, marginBottom: 8 }} />
      ))}
    </div>
  );
}

/** 分页器（cursor 翻页，上一页由调用方维护栈） */
export function Pager({ hasPrev, hasNext, onPage, page }: { hasPrev: boolean; hasNext: boolean; onPage: (dir: -1 | 1) => void; page: number }) {
  return (
    <div className="gh-pager">
      <button className="gh-btn ghost sm" disabled={!hasPrev} onClick={() => onPage(-1)}>← 上一页</button>
      <span className="pager-page">第 {page} 页</span>
      <button className="gh-btn ghost sm" disabled={!hasNext} onClick={() => onPage(1)}>下一页 →</button>
    </div>
  );
}

/** 分段控件 */
export function Seg<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="gh-seg" role="tablist">
      {options.map((o) => (
        <button key={o.v} role="tab" aria-selected={value === o.v} className={value === o.v ? "active" : ""} onClick={() => onChange(o.v)}>{o.label}</button>
      ))}
    </div>
  );
}

/** 确认按钮：点击后进入确认态，再点执行 */
export function ConfirmBtn({ label, confirmLabel = "确认？", onOk, danger }: { label: string; confirmLabel?: string; onOk: () => void; danger?: boolean }) {
  let armed = false;
  return (
    <button
      className={`gh-btn sm ${danger ? "danger" : "ghost"}`}
      onClick={(e) => {
        const btn = e.currentTarget;
        if (!armed) {
          armed = true;
          btn.textContent = confirmLabel;
          window.setTimeout(() => { armed = false; btn.textContent = label; }, 2600);
        } else {
          armed = false;
          btn.textContent = label;
          onOk();
        }
      }}
    >
      {label}
    </button>
  );
}
