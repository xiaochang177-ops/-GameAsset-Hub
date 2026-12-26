import { createContext, useCallback, useContext, useRef, useState } from "react";

export type ToastKind = "info" | "ok" | "warn" | "error";

interface ToastItem {
  id: number;
  kind: ToastKind;
  msg: string;
}

interface ToastCtx {
  push: (msg: string, kind?: ToastKind) => void;
}

const Ctx = createContext<ToastCtx>({ push: () => {} });

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(1);
  const push = useCallback((msg: string, kind: ToastKind = "info") => {
    const id = seq.current++;
    setItems((prev) => [...prev, { id, kind, msg }]);
    window.setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), 4200);
  }, []);
  return (
    <Ctx.Provider value={{ push }}>
      {children}
      <div className="gh-toasts" role="status">
        {items.map((t) => (
          <div key={t.id} className={`gh-toast gh-toast-${t.kind === "ok" ? "success" : t.kind}`}>
            {t.msg}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  return useContext(Ctx);
}
