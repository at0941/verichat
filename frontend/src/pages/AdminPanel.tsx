import { useEffect, useState, useCallback } from "react";
import { useAuth } from "../context/AuthContext";
import {
  fetchReports,
  dismissReport,
  actionReport,
  type Report,
  type ReportStatus,
} from "../services/reports";
import { removePost, removeComment, restorePost, restoreComment } from "../services/moderation";
import { MOCK_POSTS, MOCK_COMMENTS, MOCK_USERS } from "../services/mockData";
import type { Page, Post, Comment } from "../types";

interface Props {
  onNavigate: (page: Page) => void;
}

type FilterTab = "pending" | "dismissed" | "actioned" | "all";

const REASON_LABELS: Record<string, string> = {
  misinformation: "Misinformation",
  spam: "Spam",
  harassment: "Harassment",
  hate_speech: "Hate speech",
  violence: "Violence",
  nsfw: "NSFW",
  copyright: "Copyright",
  other: "Other",
};

const STATUS_CONFIG: Record<ReportStatus, { color: string; bg: string; label: string }> = {
  pending:   { color: "#f59e0b", bg: "#78350f22", label: "Pending" },
  dismissed: { color: "#6b6b78", bg: "var(--muted)",   label: "Dismissed" },
  actioned:  { color: "#10b981", bg: "#064e3b22", label: "Actioned" },
};

// Group reports by target so the admin sees all reports on one item together
interface ReportGroup {
  targetType: "post" | "comment";
  targetId: string;
  reports: Report[];
  target: Post | Comment | null;
  latestStatus: ReportStatus;
}

function groupReports(reports: Report[]): ReportGroup[] {
  const map = new Map<string, ReportGroup>();
  for (const r of reports) {
    const key = `${r.targetType}:${r.targetId}`;
    if (!map.has(key)) {
      const target =
        r.targetType === "post"
          ? (MOCK_POSTS.find((p) => p.id === r.targetId) ?? null)
          : (MOCK_COMMENTS.find((c) => c.id === r.targetId) ?? null);
      map.set(key, { targetType: r.targetType, targetId: r.targetId, reports: [], target, latestStatus: r.status });
    }
    map.get(key)!.reports.push(r);
  }
  // Compute group status: if any pending → pending, else if any actioned → actioned, else dismissed
  for (const g of map.values()) {
    if (g.reports.some((r) => r.status === "pending")) g.latestStatus = "pending";
    else if (g.reports.some((r) => r.status === "actioned")) g.latestStatus = "actioned";
    else g.latestStatus = "dismissed";
  }
  return [...map.values()].sort((a, b) => {
    const order = { pending: 0, actioned: 1, dismissed: 2 };
    return order[a.latestStatus] - order[b.latestStatus];
  });
}

export default function AdminPanel({ onNavigate }: Props) {
  const { user } = useAuth();
  const [groups, setGroups] = useState<ReportGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterTab>("pending");
  const [acting, setActing] = useState<string | null>(null); // targetId being actioned

  const reload = useCallback(async () => {
    const reports = await fetchReports();
    setGroups(groupReports(reports));
    setLoading(false);
  }, []);

  useEffect(() => { reload(); }, [reload]);

  // Guard — redirect non-admins
  if (!user?.isAdmin) {
    return (
      <div style={{ maxWidth: "600px", margin: "80px auto", padding: "0 16px", textAlign: "center" }}>
        <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: "10px", padding: "40px" }}>
          <div style={{ fontSize: "32px", marginBottom: "12px" }}>🔒</div>
          <h2 style={{ fontFamily: "DM Serif Display, serif", fontSize: "22px", margin: "0 0 8px" }}>
            Access denied
          </h2>
          <p style={{ fontSize: "13px", color: "#6b6b78", margin: "0 0 20px" }}>
            This page is restricted to administrators.
          </p>
          <button onClick={() => onNavigate({ name: "feed" })} style={primaryBtn}>
            Back to feed
          </button>
        </div>
      </div>
    );
  }

  const filtered = groups.filter((g) => filter === "all" || g.latestStatus === filter);
  const pendingCount = groups.filter((g) => g.latestStatus === "pending").length;

  async function handleRemove(group: ReportGroup) {
    setActing(group.targetId);
    const firstPendingReportId = group.reports.find((r) => r.status === "pending")?.id;
    if (!firstPendingReportId) { setActing(null); return; }
    if (group.targetType === "post") await removePost(group.targetId);
    else await removeComment(group.targetId);
    await actionReport(firstPendingReportId, user!.id);
    await reload();
    setActing(null);
  }

  async function handleRestore(group: ReportGroup) {
    setActing(group.targetId);
    if (group.targetType === "post") await restorePost(group.targetId);
    else await restoreComment(group.targetId);
    await reload();
    setActing(null);
  }

  async function handleDismissAll(group: ReportGroup) {
    setActing(group.targetId);
    for (const r of group.reports.filter((r) => r.status === "pending")) {
      await dismissReport(r.id, user!.id);
    }
    await reload();
    setActing(null);
  }

  return (
    <div style={{ maxWidth: "1000px", margin: "0 auto", padding: "24px 16px" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "24px", flexWrap: "wrap" }}>
        <button onClick={() => onNavigate({ name: "feed" })} style={backBtn}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <div>
          <h1 style={{ fontFamily: "DM Serif Display, serif", fontSize: "24px", margin: 0, letterSpacing: "-0.02em", display: "flex", alignItems: "center", gap: "10px" }}>
            Admin Panel
            <span style={{ fontSize: "11px", fontFamily: "JetBrains Mono, monospace", background: "#dc262622", color: "#dc2626", border: "1px solid #dc262633", borderRadius: "4px", padding: "2px 8px", letterSpacing: "0.06em" }}>
              RESTRICTED
            </span>
          </h1>
          <p style={{ fontSize: "12px", color: "#6b6b78", margin: "2px 0 0" }}>
            Logged in as {user.displayName || user.username}
          </p>
        </div>
      </div>

      {/* Stats row */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "10px", marginBottom: "20px" }}>
        {(["pending", "actioned", "dismissed"] as const).map((s) => {
          const count = groups.filter((g) => g.latestStatus === s).length;
          const cfg = STATUS_CONFIG[s];
          return (
            <div
              key={s}
              style={{
                background: "var(--card)",
                border: `1px solid var(--border)`,
                borderRadius: "8px",
                padding: "14px 16px",
                cursor: "pointer",
                transition: "border-color 150ms ease",
                borderLeftColor: cfg.color,
                borderLeftWidth: "3px",
              }}
              onClick={() => setFilter(s)}
            >
              <div style={{ fontSize: "22px", fontWeight: 700, fontFamily: "JetBrains Mono, monospace", color: cfg.color }}>
                {count}
              </div>
              <div style={{ fontSize: "11px", color: "#6b6b78", textTransform: "uppercase", letterSpacing: "0.08em", fontFamily: "JetBrains Mono, monospace", marginTop: "2px" }}>
                {cfg.label}
              </div>
            </div>
          );
        })}
      </div>

      {/* Filter tabs */}
      <div style={{ display: "flex", gap: "4px", marginBottom: "16px", background: "var(--card)", border: "1px solid var(--border)", borderRadius: "8px", padding: "4px" }}>
        {(["pending", "actioned", "dismissed", "all"] as FilterTab[]).map((tab) => (
          <button
            key={tab}
            onClick={() => setFilter(tab)}
            style={{
              padding: "6px 14px",
              border: "none",
              borderRadius: "5px",
              cursor: "pointer",
              fontSize: "12px",
              fontWeight: filter === tab ? 600 : 400,
              fontFamily: "Inter, sans-serif",
              background: filter === tab ? "#f59e0b" : "transparent",
              color: filter === tab ? "#0d0d0f" : "#6b6b78",
              transition: "all 150ms ease",
              display: "flex",
              alignItems: "center",
              gap: "5px",
            }}
          >
            {tab.charAt(0).toUpperCase() + tab.slice(1)}
            {tab === "pending" && pendingCount > 0 && (
              <span style={{ background: "#dc2626", color: "#fff", borderRadius: "10px", fontSize: "10px", padding: "1px 5px", fontFamily: "JetBrains Mono, monospace" }}>
                {pendingCount}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Report groups */}
      {loading ? (
        <div style={{ color: "#6b6b78", fontSize: "13px", padding: "24px" }}>Loading reports…</div>
      ) : filtered.length === 0 ? (
        <EmptyState filter={filter} />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {filtered.map((group) => (
            <ReportGroupCard
              key={`${group.targetType}:${group.targetId}`}
              group={group}
              acting={acting === group.targetId}
              onRemove={() => handleRemove(group)}
              onRestore={() => handleRestore(group)}
              onDismissAll={() => handleDismissAll(group)}
              onNavigate={onNavigate}
              adminId={user.id}
              onReload={reload}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ReportGroupCard({
  group,
  acting,
  onRemove,
  onRestore,
  onDismissAll,
  onNavigate,
  adminId,
  onReload,
}: {
  group: ReportGroup;
  acting: boolean;
  onRemove: () => void;
  onRestore: () => void;
  onDismissAll: () => void;
  onNavigate: (p: Page) => void;
  adminId: string;
  onReload: () => Promise<void>;
}) {
  const [expanded, setExpanded] = useState(false);
  const cfg = STATUS_CONFIG[group.latestStatus];
  const target = group.target;
  const isRemoved = target ? ("removed" in target ? target.removed : false) : false;

  const isPost = group.targetType === "post";
  const post = isPost ? (target as Post | null) : null;
  const comment = !isPost ? (target as Comment | null) : null;

  const snippet = post
    ? (post.removed ? "[removed by moderator]" : post.title)
    : comment
    ? (comment.removed ? "[removed by moderator]" : comment.body.slice(0, 120))
    : "[content not found]";

  const authorUsername = post?.authorUsername ?? comment?.authorUsername ?? "unknown";
  const communityName = post?.communityName;
  const pendingReports = group.reports.filter((r) => r.status === "pending");

  // Resolve reporters to usernames
  function reporterName(userId: string) {
    return MOCK_USERS.find((u) => u.id === userId)?.username ?? userId;
  }

  return (
    <div
      style={{
        background: "var(--card)",
        border: `1px solid var(--border)`,
        borderRadius: "8px",
        overflow: "hidden",
        borderLeftWidth: "3px",
        borderLeftColor: cfg.color,
      }}
    >
      {/* Card header */}
      <div style={{ padding: "14px 16px" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: "12px", flexWrap: "wrap" }}>
          {/* Type badge */}
          <span
            style={{
              fontSize: "10px",
              fontFamily: "JetBrains Mono, monospace",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              background: isPost ? "#1d4ed822" : "#7c3aed22",
              color: isPost ? "#60a5fa" : "#a78bfa",
              border: `1px solid ${isPost ? "#1d4ed833" : "#7c3aed33"}`,
              borderRadius: "4px",
              padding: "2px 7px",
              flexShrink: 0,
              marginTop: "1px",
            }}
          >
            {group.targetType}
          </span>

          {/* Content snippet */}
          <div style={{ flex: 1, minWidth: 0 }}>
            <p
              style={{
                fontSize: "13px",
                color: isRemoved ? "#6b6b78" : "var(--foreground)",
                fontStyle: isRemoved ? "italic" : "normal",
                margin: 0,
                lineHeight: 1.4,
                wordBreak: "break-word",
              }}
            >
              {snippet}
            </p>
            <div style={{ display: "flex", gap: "10px", marginTop: "5px", flexWrap: "wrap", fontSize: "11px", color: "#6b6b78", fontFamily: "JetBrains Mono, monospace" }}>
              <span>u/{authorUsername}</span>
              {communityName && <span>r/{communityName}</span>}
              <span style={{ color: cfg.color }}>{cfg.label}</span>
              <span>{group.reports.length} report{group.reports.length !== 1 ? "s" : ""}</span>
            </div>
          </div>

          {/* Status badge */}
          <span
            style={{
              fontSize: "10px",
              fontFamily: "JetBrains Mono, monospace",
              letterSpacing: "0.06em",
              background: cfg.bg,
              color: cfg.color,
              border: `1px solid ${cfg.color}33`,
              borderRadius: "4px",
              padding: "2px 8px",
              flexShrink: 0,
            }}
          >
            {cfg.label.toUpperCase()}
          </span>
        </div>

        {/* Reason pills */}
        <div style={{ display: "flex", gap: "6px", marginTop: "10px", flexWrap: "wrap" }}>
          {[...new Set(group.reports.map((r) => r.reason))].map((reason) => (
            <span
              key={reason}
              style={{
                fontSize: "10px",
                fontFamily: "JetBrains Mono, monospace",
                background: "var(--muted)",
                color: "var(--secondary-foreground)",
                border: "1px solid var(--border)",
                borderRadius: "4px",
                padding: "2px 7px",
              }}
            >
              {REASON_LABELS[reason] ?? reason}
            </span>
          ))}
        </div>

        {/* Actions */}
        <div style={{ display: "flex", gap: "8px", marginTop: "12px", alignItems: "center", flexWrap: "wrap" }}>
          {isPost && post && !post.removed && (
            <button
              onClick={() => onNavigate({ name: "post", postId: group.targetId })}
              style={ghostSmBtn}
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
              </svg>
              View post
            </button>
          )}

          <button
            onClick={() => setExpanded((v) => !v)}
            style={ghostSmBtn}
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
            </svg>
            {expanded ? "Hide" : "Show"} reports ({group.reports.length})
          </button>

          <div style={{ marginLeft: "auto", display: "flex", gap: "6px" }}>
            {group.latestStatus === "pending" && (
              <>
                <button onClick={onDismissAll} disabled={acting} style={{ ...ghostSmBtn, opacity: acting ? 0.5 : 1 }}>
                  Dismiss all
                </button>
                {!isRemoved && (
                  <button
                    onClick={onRemove}
                    disabled={acting}
                    style={{
                      ...ghostSmBtn,
                      color: "#ef4444",
                      borderColor: "#ef444433",
                      opacity: acting ? 0.5 : 1,
                      display: "flex",
                      alignItems: "center",
                      gap: "5px",
                    }}
                  >
                    {acting ? (
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M12 2a10 10 0 1 1 0 20">
                          <animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="0.8s" repeatCount="indefinite"/>
                        </path>
                      </svg>
                    ) : (
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/>
                      </svg>
                    )}
                    Remove {group.targetType}
                  </button>
                )}
              </>
            )}
            {isRemoved && (
              <button
                onClick={onRestore}
                disabled={acting}
                style={{
                  ...ghostSmBtn,
                  color: "#10b981",
                  borderColor: "#10b98133",
                  opacity: acting ? 0.5 : 1,
                }}
              >
                Restore {group.targetType}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Expanded report list */}
      {expanded && (
        <div style={{ borderTop: "1px solid var(--border)" }}>
          {group.reports.map((r, i) => (
            <div
              key={r.id}
              style={{
                padding: "12px 16px",
                borderBottom: i < group.reports.length - 1 ? "1px solid var(--muted)" : "none",
                display: "flex",
                gap: "12px",
                alignItems: "flex-start",
              }}
            >
              <div
                style={{
                  width: "6px",
                  height: "6px",
                  borderRadius: "50%",
                  background: STATUS_CONFIG[r.status].color,
                  marginTop: "5px",
                  flexShrink: 0,
                }}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", gap: "8px", alignItems: "center", marginBottom: "3px", flexWrap: "wrap" }}>
                  <span style={{ fontSize: "11px", fontWeight: 600, color: "var(--secondary-foreground)" }}>
                    {REASON_LABELS[r.reason]}
                  </span>
                  <span style={{ fontSize: "10px", color: "#6b6b78", fontFamily: "JetBrains Mono, monospace" }}>
                    u/{reporterName(r.reportedBy)} · {formatDate(r.createdAt)}
                  </span>
                  {r.resolvedAt && (
                    <span style={{ fontSize: "10px", color: STATUS_CONFIG[r.status].color, fontFamily: "JetBrains Mono, monospace" }}>
                      {r.status} by u/{r.resolvedBy ?? "admin"} · {formatDate(r.resolvedAt)}
                    </span>
                  )}
                </div>
                {r.detail && (
                  <p style={{ fontSize: "12px", color: "#6b6b78", margin: 0, lineHeight: 1.5, fontStyle: "italic" }}>
                    "{r.detail}"
                  </p>
                )}
              </div>
              {r.status === "pending" && (
                <button
                  onClick={async () => {
                    await dismissReport(r.id, adminId);
                    await onReload();
                  }}
                  style={{ ...ghostSmBtn, fontSize: "10px", padding: "3px 8px", flexShrink: 0 }}
                >
                  Dismiss
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function EmptyState({ filter }: { filter: FilterTab }) {
  const msgs: Record<FilterTab, string> = {
    pending: "No pending reports. The platform is clean.",
    dismissed: "No dismissed reports yet.",
    actioned: "No actioned reports yet.",
    all: "No reports have been submitted yet.",
  };
  return (
    <div style={{ textAlign: "center", padding: "48px", background: "var(--card)", border: "1px solid var(--border)", borderRadius: "8px" }}>
      <div style={{ fontSize: "28px", marginBottom: "10px" }}>✓</div>
      <p style={{ fontSize: "14px", color: "#6b6b78", margin: 0 }}>{msgs[filter]}</p>
    </div>
  );
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

const primaryBtn: React.CSSProperties = {
  padding: "8px 18px",
  background: "#f59e0b",
  color: "#0d0d0f",
  border: "none",
  borderRadius: "6px",
  cursor: "pointer",
  fontSize: "13px",
  fontWeight: 600,
  fontFamily: "Inter, sans-serif",
};

const backBtn: React.CSSProperties = {
  width: "32px",
  height: "32px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "var(--card)",
  border: "1px solid var(--border)",
  borderRadius: "6px",
  cursor: "pointer",
  color: "var(--secondary-foreground)",
  flexShrink: 0,
};

const ghostSmBtn: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "5px",
  padding: "5px 10px",
  background: "transparent",
  color: "var(--secondary-foreground)",
  border: "1px solid var(--border)",
  borderRadius: "5px",
  cursor: "pointer",
  fontSize: "11px",
  fontWeight: 500,
  fontFamily: "Inter, sans-serif",
  transition: "border-color 150ms ease, color 150ms ease",
};
