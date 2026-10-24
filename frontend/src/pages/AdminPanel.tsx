import { useEffect, useState, useCallback, useRef } from "react";
import { useAuth } from "../context/AuthContext";
import { removeComment, restoreComment } from "../services/comments";
import { removePost, restorePost } from "../services/posts";
import {
  REPORT_QUEUE_PAGE_SIZE,
  fetchReportCounts,
  fetchOlderReports,
  fetchReportQueue,
  resolveReport,
  type QueueFilter,
  type ReportGroup,
  type ReportStatus,
  type Report,
} from "../services/reports";
import type { ApiResult, Page } from "../types";

interface Props {
  onNavigate: (page: Page) => void;
}

/** "history" shows decided items; HistoryFilter narrows it to one kind of decision. */
type FilterTab = "pending" | "history" | "all";
type HistoryFilter = "resolved" | "actioned" | "dismissed";

// The server pages up to 50 items; after an action the panel reloads what was on screen, capped there
const MAX_RELOAD_PAGE_SIZE = 50;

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

const HISTORY_FILTERS: { value: HistoryFilter; label: string }[] = [
  { value: "resolved", label: "All decisions" },
  { value: "actioned", label: "Actioned" },
  { value: "dismissed", label: "Dismissed" },
];

/** Posts and comments have separate ids, so a group is identified by both. */
function groupKey(group: ReportGroup): string {
  return `${group.targetType}:${group.targetId}`;
}

export default function AdminPanel({ onNavigate }: Props) {
  const { user } = useAuth();
  const isAdmin = !!user?.isAdmin;
  const [tab, setTab] = useState<FilterTab>("pending");
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("resolved");
  const [groups, setGroups] = useState<ReportGroup[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [paging, setPaging] = useState<{ nextPage: number; pageSize: number; revision?: string }>({ nextPage: 2, pageSize: REPORT_QUEUE_PAGE_SIZE });
  const [counts, setCounts] = useState<Record<ReportStatus, number>>({ pending: 0, actioned: 0, dismissed: 0 });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acting, setActing] = useState<string | null>(null); // groupKey being worked on

  const filter: QueueFilter = tab === "history" ? historyFilter : tab;
  // Only the latest load may update the list, so switching tabs quickly never shows a stale page
  const latestLoad = useRef(0);
  const latestCounts = useRef(0);
  const fetchingMore = useRef(false);
  const actionPending = useRef(false);
  const currentFilter = useRef(filter);
  currentFilter.current = filter;

  const loadCounts = useCallback(async () => {
    const requestId = ++latestCounts.current;
    const result = await fetchReportCounts();
    if (requestId !== latestCounts.current) return;
    if (result.error) setError(result.error.message);
    else setCounts(result.data);
  }, []);

  /** Load the list from the start, `pageSize` items at once. */
  const loadFirstPage = useCallback(async (f: QueueFilter, pageSize = REPORT_QUEUE_PAGE_SIZE) => {
    const loadId = ++latestLoad.current;
    setLoading(true);
    setLoadingMore(false);
    fetchingMore.current = false;
    setGroups([]);
    setHasMore(false);
    setError(null);
    let result = await fetchReportQueue(f, 1, pageSize);
    if (result.error?.code === "409") result = await fetchReportQueue(f, 1, pageSize);
    if (loadId !== latestLoad.current) return;
    if (result.error) {
      setError(result.error.message);
    } else {
      setGroups(result.data.groups);
      setHasMore(result.data.hasMore);
      setPaging({ nextPage: 2, pageSize, revision: result.data.revision });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    loadFirstPage(filter);
  }, [isAdmin, filter, loadFirstPage]);

  useEffect(() => {
    if (isAdmin) loadCounts();
  }, [isAdmin, loadCounts]);

  useEffect(() => () => { latestLoad.current++; latestCounts.current++; }, []);

  async function loadMore() {
    if (fetchingMore.current || loading || !hasMore || actionPending.current) return;
    const loadId = latestLoad.current;
    fetchingMore.current = true;
    setLoadingMore(true);
    setError(null);
    const result = await fetchReportQueue(filter, paging.nextPage, paging.pageSize, paging.revision);
    if (loadId !== latestLoad.current) return;
    fetchingMore.current = false;
    setLoadingMore(false);
    if (result.error) {
      if (result.error.code === "409") {
        await Promise.all([loadFirstPage(currentFilter.current), loadCounts()]);
        return;
      }
      setError(result.error.message);
      return;
    }
    // Items can shift between pages as others are resolved; skip any already shown
    setGroups((prev) => {
      const shown = new Set(prev.map(groupKey));
      return [...prev, ...result.data.groups.filter((g) => !shown.has(groupKey(g)))];
    });
    setHasMore(result.data.hasMore);
    setPaging((p) => ({ ...p, nextPage: p.nextPage + 1 }));
  }

  /**
   * Run an action on a group, then reload what was on screen and the counts.
   * Resolved items leave the pending list and the rest move up, so the list
   * is reloaded from the start rather than paged onward.
   */
  async function act(group: ReportGroup, action: () => Promise<ApiResult<unknown> | void>) {
    if (actionPending.current) return;
    actionPending.current = true;
    setActing(groupKey(group));
    setError(null);
    try {
      const result = await action();
      const onScreen = Math.min(Math.max(groups.length, REPORT_QUEUE_PAGE_SIZE), MAX_RELOAD_PAGE_SIZE);
      await Promise.all([loadFirstPage(currentFilter.current, onScreen), loadCounts()]);
      if (result?.error) setError(result.error.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The moderation action failed. Please try again.");
    } finally {
      actionPending.current = false;
      setActing(null);
    }
  }

  function handleRemove(group: ReportGroup) {
    const pending = group.pendingReportId ?? group.reports.find((r) => r.status === "pending")?.id;
    if (!pending) return;
    return act(group, async () => {
      const removed = group.targetType === "post" ? await removePost(group.targetId) : await removeComment(group.targetId);
      // 404 means it was already removed (e.g. by its author): still settle the reports
      if (removed.error && removed.error.code !== "404") return removed;
      return resolveReport(pending, "actioned"); // settles every pending report on the item
    });
  }

  function handleRestore(group: ReportGroup) {
    return act(group, () => (group.targetType === "post" ? restorePost(group.targetId) : restoreComment(group.targetId)));
  }

  function handleDismissAll(group: ReportGroup) {
    const pending = group.pendingReportId ?? group.reports.find((r) => r.status === "pending")?.id;
    if (pending) return act(group, () => resolveReport(pending, "dismissed", true));
  }

  function handleDismissOne(group: ReportGroup, reportId: string) {
    return act(group, () => resolveReport(reportId, "dismissed"));
  }

  function handleActionOne(group: ReportGroup, reportId: string) {
    return act(group, () => resolveReport(reportId, "actioned"));
  }

  // Guard — redirect non-admins
  if (!isAdmin) {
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
            Logged in as {user!.displayName || user!.username}
          </p>
        </div>
      </div>

      {/* Stats row: reported items by status; clicking one opens its list */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "10px", marginBottom: "20px" }}>
        {(["pending", "actioned", "dismissed"] as const).map((s) => {
          const cfg = STATUS_CONFIG[s];
          return (
            <button
              key={s}
              type="button"
              disabled={!!acting}
              aria-label={`${cfg.label}: ${counts[s]} reported items`}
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
              onClick={() => {
                if (s === "pending") return setTab("pending");
                setTab("history");
                setHistoryFilter(s);
              }}
            >
              <div style={{ fontSize: "22px", fontWeight: 700, fontFamily: "JetBrains Mono, monospace", color: cfg.color }}>
                {counts[s]}
              </div>
              <div style={{ fontSize: "11px", color: "#6b6b78", textTransform: "uppercase", letterSpacing: "0.08em", fontFamily: "JetBrains Mono, monospace", marginTop: "2px" }}>
                {cfg.label}
              </div>
            </button>
          );
        })}
      </div>

      {/* Filter tabs */}
      <div style={{ display: "flex", gap: "4px", marginBottom: tab === "history" ? "10px" : "16px", background: "var(--card)", border: "1px solid var(--border)", borderRadius: "8px", padding: "4px" }}>
        {(["pending", "history", "all"] as FilterTab[]).map((t) => (
          <button
            key={t}
            disabled={!!acting}
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
            style={{
              padding: "6px 14px",
              border: "none",
              borderRadius: "5px",
              cursor: "pointer",
              fontSize: "12px",
              fontWeight: tab === t ? 600 : 400,
              fontFamily: "Inter, sans-serif",
              background: tab === t ? "#f59e0b" : "transparent",
              color: tab === t ? "#0d0d0f" : "#6b6b78",
              transition: "all 150ms ease",
              display: "flex",
              alignItems: "center",
              gap: "5px",
            }}
          >
            {t.charAt(0).toUpperCase() + t.slice(1)}
            {t === "pending" && counts.pending > 0 && (
              <span style={{ background: "#dc2626", color: "#fff", borderRadius: "10px", fontSize: "10px", padding: "1px 5px", fontFamily: "JetBrains Mono, monospace" }}>
                {counts.pending}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* History narrows to one kind of decision */}
      {tab === "history" && (
        <div style={{ display: "flex", gap: "6px", marginBottom: "16px", flexWrap: "wrap" }}>
          {HISTORY_FILTERS.map(({ value, label }) => (
            <button
              key={value}
              disabled={!!acting}
              aria-pressed={historyFilter === value}
              onClick={() => setHistoryFilter(value)}
              style={{
                ...ghostSmBtn,
                borderColor: historyFilter === value ? "#f59e0b" : "var(--border)",
                color: historyFilter === value ? "#f59e0b" : "var(--secondary-foreground)",
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {error && (
        <p role="alert" style={{ fontSize: "12px", color: "#ef4444", margin: "0 0 12px" }}>
          {error}
        </p>
      )}

      {/* Report groups */}
      {loading && groups.length === 0 ? (
        <div style={{ color: "#6b6b78", fontSize: "13px", padding: "24px" }}>Loading reports…</div>
      ) : groups.length === 0 ? (
        <EmptyState filter={filter} />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px", opacity: loading ? 0.6 : 1, transition: "opacity 150ms ease" }}>
          {groups.map((group) => (
            <ReportGroupCard
              key={groupKey(group)}
              group={group}
              acting={!!acting}
              onRemove={() => handleRemove(group)}
              onRestore={() => handleRestore(group)}
              onDismissAll={() => handleDismissAll(group)}
              onDismissOne={(reportId) => handleDismissOne(group, reportId)}
              onActionOne={(reportId) => handleActionOne(group, reportId)}
              onNavigate={onNavigate}
            />
          ))}
          {hasMore && (
            <button onClick={loadMore} disabled={loadingMore || !!acting} style={{ ...ghostSmBtn, alignSelf: "center", padding: "7px 16px", fontSize: "12px" }}>
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          )}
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
  onDismissOne,
  onActionOne,
  onNavigate,
}: {
  group: ReportGroup;
  acting: boolean;
  onRemove: () => void;
  onRestore: () => void;
  onDismissAll: () => void;
  onDismissOne: (reportId: string) => void;
  onActionOne: (reportId: string) => void;
  onNavigate: (p: Page) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [olderReports, setOlderReports] = useState<Report[]>([]);
  const [cursor, setCursor] = useState(group.nextReportCursor);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState<string | null>(null);
  const olderRequest = useRef(0);
  const fetchingOlder = useRef(false);
  useEffect(() => {
    olderRequest.current++;
    fetchingOlder.current = false;
    setOlderReports([]); setCursor(group.nextReportCursor); setOlderError(null); setLoadingOlder(false);
    return () => { olderRequest.current++; };
  }, [group]);
  const reports = [...group.reports, ...olderReports];
  async function loadOlder() {
    if (!cursor || fetchingOlder.current || !group.reports[0]) return;
    const request = olderRequest.current;
    fetchingOlder.current = true; setLoadingOlder(true); setOlderError(null);
    const result = await fetchOlderReports(group.reports[0].id, cursor);
    if (request !== olderRequest.current) return;
    fetchingOlder.current = false; setLoadingOlder(false);
    if (result.error) { setOlderError(result.error.message); return; }
    setOlderReports(previous => {
      const ids = new Set([...group.reports, ...previous].map(report => report.id));
      return [...previous, ...result.data.reports.filter(report => !ids.has(report.id))];
    });
    setCursor(result.data.nextCursor);
  }
  const cfg = STATUS_CONFIG[group.status];
  const { target } = group;
  const isRemoved = target.removed;
  const isPost = group.targetType === "post";

  // Admins see the content even once removed, so they can judge a restore
  const snippet = target.title ?? target.body.slice(0, 120);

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
              <span>u/{target.authorUsername}</span>
              {isRemoved && <span>removed</span>}
              <span>{group.reportCount} report{group.reportCount !== 1 ? "s" : ""}</span>
              {group.status !== "pending" && group.resolvedAt && (
                <span style={{ color: cfg.color }}>
                  {cfg.label.toLowerCase()} by u/{group.resolvedBy ?? "admin"} · {formatDate(group.resolvedAt)}
                </span>
              )}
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
          {[...new Set(reports.map((r) => r.reason))].map((reason) => (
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
          <button
            onClick={() => onNavigate({ name: "post", postId: target.postId })}
            style={ghostSmBtn}
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
            </svg>
            {isPost ? "View post" : "View thread"}
          </button>

          <button
            onClick={() => setExpanded((v) => !v)}
            style={ghostSmBtn}
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
            </svg>
            {expanded ? "Hide" : "Show"} reports ({group.reportCount})
          </button>

          <div style={{ marginLeft: "auto", display: "flex", gap: "6px" }}>
            {group.status === "pending" && (
              <>
                <button onClick={onDismissAll} disabled={acting} style={{ ...ghostSmBtn, opacity: acting ? 0.5 : 1 }}>
                  Dismiss all
                </button>
                {isRemoved && <button onClick={onRemove} disabled={acting} style={ghostSmBtn}>Action reports</button>}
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
          {reports.map((r, i) => (
            <div
              key={r.id}
              style={{
                padding: "12px 16px",
                borderBottom: i < reports.length - 1 ? "1px solid var(--muted)" : "none",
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
                    u/{r.reportedBy} · {formatDate(r.createdAt)}
                  </span>
                  {r.resolvedAt && (
                    <span style={{ fontSize: "10px", color: STATUS_CONFIG[r.status].color, fontFamily: "JetBrains Mono, monospace" }}>
                      {r.status} by u/{r.resolvedBy ?? "admin"} · {formatDate(r.resolvedAt)}
                    </span>
                  )}
                </div>
                {r.detail && (
                  <p style={{ fontSize: "12px", color: "#6b6b78", margin: 0, lineHeight: 1.5, fontStyle: "italic", overflowWrap: "anywhere" }}>
                    "{r.detail}"
                  </p>
                )}
              </div>
              {r.status !== "dismissed" && (
                <button
                  onClick={() => onDismissOne(r.id)}
                  disabled={acting}
                  style={{ ...ghostSmBtn, fontSize: "10px", padding: "3px 8px", flexShrink: 0 }}
                >
                  Dismiss
                </button>
              )}
              {r.status !== "actioned" && <button onClick={() => onActionOne(r.id)} disabled={acting} style={ghostSmBtn}>Action</button>}
            </div>
          ))}
          {olderError && <p role="alert">{olderError}</p>}
          {cursor && <button onClick={loadOlder} disabled={loadingOlder || acting} style={ghostSmBtn}>
            {loadingOlder ? "Loading older reports…" : `Load older reports (${reports.length}/${group.reportCount} shown)`}
          </button>}
        </div>
      )}
    </div>
  );
}

function EmptyState({ filter }: { filter: QueueFilter }) {
  const msgs: Record<QueueFilter, string> = {
    pending: "No pending reports. The platform is clean.",
    resolved: "No decisions yet.",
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
