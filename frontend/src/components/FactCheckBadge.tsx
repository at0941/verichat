import { useState } from "react";
import type { FactCheckResult, FactVerdict } from "../types";

interface Props {
  result: FactCheckResult | null;
  compact?: boolean;
}

const VERDICT_CONFIG: Record<
  FactVerdict,
  { label: string; icon: string; color: string; bg: string; border: string }
> = {
  VERIFIED: {
    label: "Verified",
    icon: "✓",
    color: "#10b981",
    bg: "var(--verdict-verified-bg)",
    border: "#10b98133",
  },
  INCORRECT: {
    label: "Disputed",
    icon: "✗",
    color: "#ef4444",
    bg: "var(--verdict-incorrect-bg)",
    border: "#ef444433",
  },
  UNVERIFIABLE: {
    label: "Unverifiable",
    icon: "?",
    color: "#f59e0b",
    bg: "var(--verdict-unverifiable-bg)",
    border: "#f59e0b33",
  },
  PENDING: {
    label: "Checking…",
    icon: "⟳",
    color: "#6b6b78",
    bg: "var(--muted)",
    border: "var(--border)",
  },
  NONE: {
    label: "Not checked",
    icon: "–",
    color: "#6b6b78",
    bg: "var(--muted)",
    border: "var(--border)",
  },
};

export default function FactCheckBadge({ result, compact = false }: Props) {
  const [expanded, setExpanded] = useState(false);

  const verdict: FactVerdict = result?.verdict ?? "NONE";
  const cfg = VERDICT_CONFIG[verdict];

  const isPending = verdict === "PENDING";

  if (compact) {
    return (
      <span
        title={result?.explanation ?? ""}
        style={{
          color: cfg.color,
          background: cfg.bg,
          border: `1px solid ${cfg.border}`,
          fontSize: "11px",
          fontFamily: "JetBrains Mono, monospace",
          letterSpacing: "0.04em",
          padding: "2px 8px",
          borderRadius: "4px",
          display: "inline-flex",
          alignItems: "center",
          gap: "4px",
          whiteSpace: "nowrap",
        }}
      >
        <span style={{ animation: isPending ? "spin 1s linear infinite" : "none" }}>
          {cfg.icon}
        </span>
        {cfg.label}
        {result && verdict !== "NONE" && verdict !== "PENDING" && (
          <span style={{ opacity: 0.6 }}>{result.confidence}%</span>
        )}
      </span>
    );
  }

  return (
    <div
      style={{
        border: `1px solid ${cfg.border}`,
        background: cfg.bg,
        borderRadius: "8px",
        overflow: "hidden",
      }}
    >
      <button
        onClick={() => !isPending && setExpanded((v) => !v)}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          gap: "10px",
          padding: "12px 16px",
          background: "transparent",
          border: "none",
          cursor: isPending ? "default" : "pointer",
          textAlign: "left",
        }}
      >
        {/* AI brain icon */}
        <span
          style={{
            width: "28px",
            height: "28px",
            borderRadius: "50%",
            background: cfg.color + "22",
            border: `1.5px solid ${cfg.color}44`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "13px",
            color: cfg.color,
            flexShrink: 0,
            animation: isPending ? "pulse 1.5s ease-in-out infinite" : "none",
          }}
        >
          {isPending ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20z" strokeDasharray="31.4" strokeDashoffset="0">
                <animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="1s" repeatCount="indefinite"/>
              </path>
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 15v-4H7l5-8v4h4l-5 8z"/>
            </svg>
          )}
        </span>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span
              style={{
                fontSize: "11px",
                fontFamily: "JetBrains Mono, monospace",
                letterSpacing: "0.08em",
                color: "#6b6b78",
                textTransform: "uppercase",
              }}
            >
              AI Fact Check
            </span>
            <span
              style={{
                color: cfg.color,
                fontFamily: "JetBrains Mono, monospace",
                fontSize: "12px",
                fontWeight: 500,
                letterSpacing: "0.04em",
              }}
            >
              {cfg.icon} {cfg.label}
            </span>
            {result && verdict !== "NONE" && verdict !== "PENDING" && (
              <span
                style={{
                  fontSize: "11px",
                  fontFamily: "JetBrains Mono, monospace",
                  color: "#6b6b78",
                }}
              >
                {result.confidence}% confidence
              </span>
            )}
          </div>
        </div>

        {result && verdict !== "NONE" && verdict !== "PENDING" && (
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#6b6b78"
            strokeWidth="2"
            style={{ transform: expanded ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 200ms ease", flexShrink: 0 }}
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        )}
      </button>

      {expanded && result && verdict !== "NONE" && verdict !== "PENDING" && (
        <div
          style={{
            padding: "0 16px 14px",
            borderTop: `1px solid ${cfg.border}`,
          }}
        >
          <p style={{ fontSize: "13px", color: "var(--secondary-foreground)", lineHeight: 1.6, margin: "12px 0 8px" }}>
            {result.explanation}
          </p>
          <div style={{ display: "flex", gap: "16px", fontSize: "11px", color: "#6b6b78", fontFamily: "JetBrains Mono, monospace" }}>
            <span>Checked {formatDate(result.checkedAt)}</span>
            <span style={{ color: "#3a3a3e" }}>·</span>
            <span>Powered by AI · Not legal advice</span>
          </div>
        </div>
      )}

      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
      `}</style>
    </div>
  );
}

function formatDate(iso: string): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
