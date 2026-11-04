import type { CSSProperties, ReactNode } from "react";
import type { Community, Page } from "../types";

export function SidebarCard({ title, children }: { title?: ReactNode; children: ReactNode }) {
  return (
    <section style={cardStyle}>
      {title && <h3 style={cardTitle}>{title}</h3>}
      {children}
    </section>
  );
}

export function FactCheckCard() {
  return (
    <section style={cardStyle}>
      <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "10px" }}>
        <div
          style={{
            width: "28px",
            height: "28px",
            borderRadius: "6px",
            background: "linear-gradient(135deg, #f59e0b22, #f59e0b44)",
            border: "1px solid #f59e0b33",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 15v-4H7l5-8v4h4l-5 8z" />
          </svg>
        </div>
        <span style={{ fontFamily: "DM Serif Display, serif", fontSize: "15px", color: "var(--foreground)" }}>
          AI Fact Checker
        </span>
      </div>
      <p style={{ fontSize: "12px", color: "var(--secondary-foreground)", lineHeight: 1.6, margin: 0 }}>
        Every post on VeriChat is automatically analyzed by an AI fact-checker. Claims are marked as{" "}
        <VerdictPill color="#10b981">Verified</VerdictPill>, <VerdictPill color="#ef4444">Disputed</VerdictPill>, or{" "}
        <VerdictPill color="#f59e0b">Unverifiable</VerdictPill> — with an explanation.
      </p>
      <p style={{ fontSize: "11px", color: "#6b6b78", margin: "8px 0 0", lineHeight: 1.5 }}>
        AI fact-checks are not infallible. Always consult primary sources.
      </p>
    </section>
  );
}

export function CommunitiesCard({
  communities,
  activeId,
  onNavigate,
}: {
  communities: Community[];
  activeId?: string;
  onNavigate: (page: Page) => void;
}) {
  return (
    <SidebarCard title="Communities">
      <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
        {communities.map((c) => {
          const active = c.id === activeId;
          return (
            <button
              key={c.id}
              onClick={() => onNavigate({ name: "community", communityId: c.id })}
              aria-current={active ? "page" : undefined}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                padding: "7px 8px",
                background: active ? "var(--secondary)" : "none",
                border: "none",
                borderRadius: "6px",
                cursor: "pointer",
                textAlign: "left",
                transition: "background 150ms ease",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "var(--secondary)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = active ? "var(--secondary)" : "none")}
            >
              <CommunityIcon community={c} size={24} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: "12px", fontWeight: 600, color: active ? "#f59e0b" : "var(--foreground)" }}>
                  v/{c.name}
                </div>
                <div style={{ fontSize: "10px", color: "#6b6b78", fontFamily: "JetBrains Mono, monospace" }}>
                  {formatNum(c.memberCount)} members
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </SidebarCard>
  );
}

/** Compact "which community is this from" card, e.g. beside a post. */
export function CommunitySummaryCard({
  community,
  onNavigate,
}: {
  community: Community;
  onNavigate: (page: Page) => void;
}) {
  return (
    <section style={{ ...cardStyle, padding: 0, overflow: "hidden" }}>
      <div style={{ height: "36px", background: `linear-gradient(120deg, ${community.bannerColor}, ${community.bannerColor}66)` }} />
      <div style={{ padding: "0 16px 16px" }}>
        <div style={{ display: "flex", alignItems: "flex-end", gap: "10px", marginTop: "-16px", marginBottom: "8px" }}>
          <div style={{ borderRadius: "50%", border: "3px solid var(--card)" }}>
            <CommunityIcon community={community} size={36} />
          </div>
          <div style={{ paddingBottom: "2px" }}>
            <div style={{ fontSize: "14px", fontWeight: 600, color: "var(--foreground)" }}>v/{community.name}</div>
            <div style={{ fontSize: "10px", color: "#6b6b78", fontFamily: "JetBrains Mono, monospace" }}>
              {formatNum(community.memberCount)} members
            </div>
          </div>
        </div>
        <p style={{ fontSize: "12px", color: "var(--secondary-foreground)", lineHeight: 1.6, margin: "0 0 12px" }}>
          {community.description}
        </p>
        <button
          onClick={() => onNavigate({ name: "community", communityId: community.id })}
          style={{
            width: "100%",
            padding: "7px 12px",
            background: "transparent",
            color: "var(--foreground)",
            border: "1px solid var(--border)",
            borderRadius: "6px",
            cursor: "pointer",
            fontSize: "12px",
            fontWeight: 600,
            fontFamily: "Inter, sans-serif",
          }}
        >
          View community
        </button>
      </div>
    </section>
  );
}

export function RulesCard() {
  return (
    <SidebarCard title="Community Rules">
      {RULES.map((rule, i) => (
        <div
          key={rule}
          style={{ display: "flex", gap: "8px", fontSize: "12px", color: "var(--secondary-foreground)", marginBottom: "6px" }}
        >
          <span style={{ color: "#f59e0b", fontFamily: "JetBrains Mono, monospace", flexShrink: 0 }}>{i + 1}.</span>
          {rule}
        </div>
      ))}
    </SidebarCard>
  );
}

export function CommunityIcon({ community, size }: { community: Community; size: number }) {
  return (
    <div
      aria-hidden="true"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: "50%",
        background: community.bannerColor,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: `${Math.round(size * 0.42)}px`,
        color: "#fff",
        fontWeight: 700,
      }}
    >
      {community.name[0].toUpperCase()}
    </div>
  );
}

function VerdictPill({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span
      style={{
        background: color + "22",
        color,
        border: `1px solid ${color}33`,
        borderRadius: "3px",
        padding: "1px 6px",
        fontSize: "11px",
        fontFamily: "JetBrains Mono, monospace",
        display: "inline",
      }}
    >
      {children}
    </span>
  );
}

export function formatNum(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

const RULES = [
  "Be civil and constructive",
  "Cite sources for factual claims",
  "No deliberate misinformation",
  "Respect AI fact-check verdicts",
  "No spam or self-promotion",
];

const cardStyle: CSSProperties = {
  background: "var(--card)",
  border: "1px solid var(--border)",
  borderRadius: "8px",
  padding: "16px",
  flexShrink: 0,
};

const cardTitle: CSSProperties = {
  fontFamily: "DM Serif Display, serif",
  fontSize: "15px",
  fontWeight: 400,
  margin: "0 0 12px",
  color: "var(--foreground)",
};
