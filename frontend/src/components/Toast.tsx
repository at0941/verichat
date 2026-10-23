import { useEffect, useState, createContext, useContext, useCallback, type ReactNode } from "react";

interface ToastItem {
  id: string;
  message: string;
  type: "success" | "error" | "info";
  leaving?: boolean; // fading out, about to be removed
}

const TOAST_DURATION_MS = 3000;
const TOAST_FADE_MS = 200;

interface ToastContextValue {
  show: (message: string, type?: ToastItem["type"]) => void;
}

const ToastContext = createContext<ToastContextValue>({ show: () => {} });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const show = useCallback((message: string, type: ToastItem["type"] = "success") => {
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => [...prev, { id, message, type }]);
    // Fade out first, then remove, so it doesn't just vanish
    setTimeout(() => {
      setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    }, TOAST_DURATION_MS - TOAST_FADE_MS);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, TOAST_DURATION_MS);
  }, []);

  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      <div
        role="status"
        aria-live="polite"
        style={{
          position: "fixed",
          bottom: "24px",
          right: "24px",
          maxWidth: "calc(100vw - 48px)",
          display: "flex",
          flexDirection: "column",
          gap: "8px",
          zIndex: 9999,
          pointerEvents: "none",
        }}
      >
        {toasts.map((t) => (
          <ToastBubble key={t.id} toast={t} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function ToastBubble({ toast }: { toast: ToastItem }) {
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    requestAnimationFrame(() => setEntered(true));
  }, []);

  const visible = entered && !toast.leaving;

  const colors: Record<ToastItem["type"], { bg: string; border: string; icon: string }> = {
    success: { bg: "#064e3b22", border: "#10b98155", icon: "✓" },
    error:   { bg: "#7f1d1d22", border: "#ef444455", icon: "✗" },
    info:    { bg: "#1e3a5f22", border: "#3b82f655", icon: "i" },
  };
  const c = colors[toast.type];

  return (
    <div
      style={{
        background: "var(--card)",
        border: `1px solid ${c.border}`,
        borderRadius: "8px",
        padding: "10px 16px",
        display: "flex",
        alignItems: "center",
        gap: "8px",
        fontSize: "13px",
        color: "var(--foreground)",
        fontFamily: "Inter, sans-serif",
        boxShadow: "0 4px 24px rgba(0,0,0,0.4)",
        pointerEvents: "auto",
        opacity: visible ? 1 : 0,
        transform: visible ? "translateY(0)" : "translateY(8px)",
        transition: `opacity ${TOAST_FADE_MS}ms ease, transform ${TOAST_FADE_MS}ms ease`,
        overflowWrap: "anywhere",
      }}
    >
      <span
        style={{
          width: "18px",
          height: "18px",
          borderRadius: "50%",
          background: c.bg,
          border: `1px solid ${c.border}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: "10px",
          fontWeight: 700,
          color: toast.type === "success" ? "#10b981" : toast.type === "error" ? "#ef4444" : "#3b82f6",
          flexShrink: 0,
        }}
      >
        {c.icon}
      </span>
      {toast.message}
    </div>
  );
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}
