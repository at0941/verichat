import { useState } from "react";
import type { SortOrder } from "../types";

const SORT_OPTIONS: { value: SortOrder; label: string; icon: string; hint: string }[] = [
  { value: "hot", label: "Hot", icon: "🔥", hint: "Popular right now: score weighted by recency" },
  { value: "new", label: "New", icon: "✦", hint: "Most recent first" },
  { value: "top", label: "Top", icon: "▲", hint: "Highest score of all time" },
  { value: "rising", label: "Rising", icon: "↑", hint: "Gaining votes fastest for their age" },
];

const STORAGE_KEY = "verichat-sort";

/** Sort order remembered per browser, so it survives navigation and reloads. */
export function useSortPreference(): [SortOrder, (sort: SortOrder) => void] {
  const [sort, setSort] = useState<SortOrder>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return SORT_OPTIONS.some((o) => o.value === stored) ? (stored as SortOrder) : "hot";
    } catch {
      return "hot";
    }
  });

  function update(next: SortOrder) {
    setSort(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // storage unavailable (private mode etc.): keep it in memory only
    }
  }

  return [sort, update];
}

interface Props {
  value: SortOrder;
  onChange: (sort: SortOrder) => void;
  /** Shown on the right, e.g. "12 posts". */
  summary?: string;
}

export default function SortBar({ value, onChange, summary }: Props) {
  return (
    <div
      role="toolbar"
      aria-label="Sort posts"
      style={{
        background: "var(--card)",
        border: "1px solid var(--border)",
        borderRadius: "8px",
        padding: "6px",
        display: "flex",
        alignItems: "center",
        gap: "4px",
        marginBottom: "12px",
        flexWrap: "wrap",
      }}
    >
      {SORT_OPTIONS.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            onClick={() => onChange(opt.value)}
            aria-pressed={active}
            title={opt.hint}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              padding: "6px 14px",
              border: "none",
              borderRadius: "6px",
              cursor: "pointer",
              fontSize: "13px",
              fontWeight: active ? 600 : 500,
              fontFamily: "Inter, sans-serif",
              background: active ? "#f59e0b" : "transparent",
              color: active ? "#0d0d0f" : "var(--secondary-foreground)",
              transition: "background 150ms ease, color 150ms ease",
            }}
            onMouseEnter={(e) => {
              if (!active) e.currentTarget.style.background = "var(--secondary)";
            }}
            onMouseLeave={(e) => {
              if (!active) e.currentTarget.style.background = "transparent";
            }}
          >
            <span style={{ fontSize: "11px" }} aria-hidden="true">
              {opt.icon}
            </span>
            {opt.label}
          </button>
        );
      })}
      {summary && (
        <span
          style={{
            marginLeft: "auto",
            padding: "0 8px",
            fontSize: "11px",
            color: "#6b6b78",
            fontFamily: "JetBrains Mono, monospace",
          }}
        >
          {summary}
        </span>
      )}
    </div>
  );
}
