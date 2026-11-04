import { useState } from "react";
import { useToast } from "./Toast";
import type { Post, Page } from "../types";
import FactCheckBadge from "./FactCheckBadge";
import VoteButtons from "./VoteButtons";
import ReportModal from "./ReportModal";
import { useAuth } from "../context/AuthContext";
import { usePosts } from "../context/PostsContext";
import { removePost, restorePost } from "../services/posts";

interface Props {
  post: Post;
  onNavigate: (page: Page) => void;
  onAuthRequired: () => void;
  compact?: boolean;
  /** Called with the updated post after a vote, removal or restore, for pages that hold their own copy. */
  onPostChange?: (post: Post) => void;
}

export default function PostCard({ post, onNavigate, onAuthRequired, compact = true, onPostChange }: Props) {
  const toast = useToast();
  const { user } = useAuth();
  const { castVote, updatePost } = usePosts();
  const [shareLabel, setShareLabel] = useState("share");
  const [reporting, setReporting] = useState(false);
  const [moderating, setModerating] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  // Authors may delete their own posts (FR-08); admins may remove any (FR-14).
  const isAuthor = !!user && user.id === post.authorId;
  const canRemove = isAuthor || !!user?.isAdmin;

  function applyChange(next: Post) {
    updatePost(next);
    onPostChange?.(next);
  }

  async function handleVote(vote: 1 | -1 | 0) {
    const totals = await castVote(post.id, vote);
    if (totals) onPostChange?.({ ...post, ...totals });
    else toast.show("Couldn't save your vote. Please try again.", "error");
  }

  async function handleRemove() {
    if (!canRemove) return;
    // Authors confirm inline first. Not window.confirm(): embedded browsers may suppress it,
    // which silently cancelled every author's delete
    if (isAuthor && !user?.isAdmin && !confirmingRemove) {
      setConfirmingRemove(true);
      return;
    }
    setConfirmingRemove(false);
    setModerating(true);
    const result = await removePost(post.id);
    if (!result.error) applyChange({ ...post, removed: true, removedAt: new Date().toISOString() });
    else toast.show(result.error.message, "error");
    setModerating(false);
  }

  async function handleAdminRestore() {
    if (!user?.isAdmin) return;
    setModerating(true);
    const result = await restorePost(post.id);
    if (!result.error) applyChange({ ...post, removed: false, removedAt: undefined });
    else toast.show(result.error.message, "error");
    setModerating(false);
  }

  const timeAgo = getTimeAgo(post.createdAt);

  function handleShare() {
    const url = `${window.location.origin}${window.location.pathname}#/post/${post.id}`;
    navigator.clipboard
      .writeText(url)
      .then(() => {
        setShareLabel("copied!");
        setTimeout(() => setShareLabel("share"), 2000);
      })
      .catch(() => {
        setShareLabel("error");
        setTimeout(() => setShareLabel("share"), 2000);
      });
  }

  if (post.removed) {
    return (
      <div
        style={{
          background: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "8px",
          padding: "14px 16px",
          display: "flex",
          alignItems: "center",
          gap: "10px",
          opacity: 0.7,
        }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6b6b78" strokeWidth="2">
          <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/>
        </svg>
        <span style={{ fontSize: "13px", color: "#6b6b78", fontStyle: "italic", fontFamily: "Inter, sans-serif" }}>
          [ removed ]
        </span>
        {post.removedAt && (
          <span style={{ fontSize: "10px", color: "#4a4a52", fontFamily: "JetBrains Mono, monospace" }}>
            {new Date(post.removedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
          </span>
        )}
        {user?.isAdmin && (
          <button
            onClick={handleAdminRestore}
            disabled={moderating}
            style={{ ...adminRestoreBtn, marginLeft: "auto" }}
          >
            {moderating ? "…" : "Restore"}
          </button>
        )}
      </div>
    );
  }

  return (
    <article
      style={{
        background: "var(--card)",
        border: "1px solid var(--border)",
        borderRadius: "8px",
        display: "flex",
        overflow: "hidden",
        transition: "border-color 150ms ease",
      }}
      onMouseEnter={(e) => (e.currentTarget.style.borderColor = "#3a3a3e")}
      onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--border)")}
    >
      {/* Vote column */}
      <div
        style={{
          background: "var(--well)",
          padding: "10px 8px",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          minWidth: "52px",
          borderRight: "1px solid var(--border)",
        }}
      >
        <VoteButtons
          upvotes={post.upvotes}
          downvotes={post.downvotes}
          userVote={post.userVote}
          onVote={handleVote}
          requiresAuth={!user}
          onAuthRequired={onAuthRequired}
        />
      </div>

      {/* Content */}
      <div style={{ flex: 1, padding: "12px 14px", minWidth: 0 }}>
        {/* Meta row */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            fontSize: "11px",
            color: "#6b6b78",
            fontFamily: "JetBrains Mono, monospace",
            marginBottom: "6px",
            flexWrap: "wrap",
          }}
        >
          <button
            onClick={() => onNavigate({ name: "community", communityId: post.communityId })}
            style={metaLinkStyle("#f59e0b")}
          >
            v/{post.communityName}
          </button>
          <span style={{ color: "#3a3a3e" }}>·</span>
          <span>posted by </span>
          <button
            onClick={() => onNavigate({ name: "profile", userId: post.authorId })}
            style={metaLinkStyle("var(--secondary-foreground)")}
          >
            u/{post.authorUsername}
          </button>
          <span style={{ color: "#3a3a3e" }}>·</span>
          <span>{timeAgo}</span>
          {post.factCheck && (
            <>
              <span style={{ color: "#3a3a3e" }}>·</span>
              <FactCheckBadge result={post.factCheck} compact />
            </>
          )}
        </div>

        {/* Title */}
        <button
          onClick={() => onNavigate({ name: "post", postId: post.id })}
          style={{ background: "none", border: "none", cursor: "pointer", padding: 0, textAlign: "left", width: "100%" }}
        >
          <h2
            style={{
              fontFamily: "DM Serif Display, serif",
              fontSize: compact ? "16px" : "20px",
              fontWeight: 400,
              color: "var(--foreground)",
              margin: 0,
              lineHeight: 1.3,
              transition: "color 150ms ease",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = "#f59e0b")}
            onMouseLeave={(e) => (e.currentTarget.style.color = "var(--foreground)")}
          >
            {unescapeHtml(post.title)}
          </h2>
        </button>

        {post.body && compact && (
          <p
            style={{
              fontSize: "13px",
              color: "var(--secondary-foreground)",
              margin: "6px 0 0",
              lineHeight: 1.6,
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {unescapeHtml(post.body)}
          </p>
        )}

        {!compact && post.body && (
          <p style={{ fontSize: "14px", color: "#c0c0cc", margin: "10px 0 0", lineHeight: 1.7 }}>
            {unescapeHtml(post.body)}
          </p>
        )}

        {post.url && /^https?:\/\//i.test(post.url) && (
          <a href={post.url} target="_blank" rel="noopener noreferrer" style={{ overflowWrap: "anywhere" }}>{post.url}</a>
        )}

        {/* Action row */}
        <div style={{ display: "flex", alignItems: "center", gap: "4px", marginTop: "10px", flexWrap: "wrap" }}>
          <button onClick={() => onNavigate({ name: "post", postId: post.id })} style={actionStyle}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
            {post.commentCount} comments
          </button>

          <button onClick={handleShare} style={actionStyle}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="18" cy="5" r="3" />
              <circle cx="6" cy="12" r="3" />
              <circle cx="18" cy="19" r="3" />
              <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
              <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
            </svg>
            {shareLabel}
          </button>

          <button
            onClick={() => setReporting(true)}
            style={{ ...actionStyle, marginLeft: "auto", color: "#4a4a52" }}
            onMouseEnter={(e) => (e.currentTarget.style.color = "#ef4444")}
            onMouseLeave={(e) => (e.currentTarget.style.color = "#4a4a52")}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
              <line x1="4" y1="22" x2="4" y2="15" />
            </svg>
            report
          </button>

          {canRemove && confirmingRemove && (
            <span style={{ display: "flex", alignItems: "center", gap: "2px", fontSize: "12px", color: "#6b6b78" }}>
              Delete this post?
              <button onClick={handleRemove} style={{ ...actionStyle, color: "#ef4444" }}>
                yes, delete
              </button>
              <button onClick={() => setConfirmingRemove(false)} style={actionStyle}>
                cancel
              </button>
            </span>
          )}

          {canRemove && !confirmingRemove && (
            <button
              onClick={handleRemove}
              disabled={moderating}
              style={{ ...actionStyle, color: "#4a4a52" }}
              title={isAuthor ? "Delete your post" : "Admin: remove post"}
              onMouseEnter={(e) => (e.currentTarget.style.color = "#ef4444")}
              onMouseLeave={(e) => (e.currentTarget.style.color = "#4a4a52")}
            >
              {moderating ? (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 2a10 10 0 1 1 0 20">
                    <animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="0.8s" repeatCount="indefinite"/>
                  </path>
                </svg>
              ) : (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/>
                </svg>
              )}
              {isAuthor ? "delete" : "remove"}
            </button>
          )}
        </div>
      </div>

      {reporting && (
        <ReportModal
          targetType="post"
          targetId={post.id}
          targetSnippet={unescapeHtml(post.title)}
          onClose={() => setReporting(false)}
          onAuthRequired={() => { setReporting(false); onAuthRequired(); }}
        />
      )}
    </article>
  );
}

const adminRestoreBtn: React.CSSProperties = {
  padding: "3px 10px",
  background: "#10b98118",
  color: "#10b981",
  border: "1px solid #10b98133",
  borderRadius: "4px",
  cursor: "pointer",
  fontSize: "11px",
  fontWeight: 600,
  fontFamily: "JetBrains Mono, monospace",
  transition: "background 150ms ease",
};

function metaLinkStyle(color: string): React.CSSProperties {
  return {
    background: "none",
    border: "none",
    cursor: "pointer",
    color,
    fontFamily: "JetBrains Mono, monospace",
    fontSize: "11px",
    fontWeight: 600,
    padding: 0,
    transition: "opacity 150ms ease",
  };
}

const actionStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "5px",
  padding: "4px 8px",
  background: "none",
  border: "none",
  cursor: "pointer",
  color: "#6b6b78",
  fontSize: "12px",
  fontWeight: 500,
  borderRadius: "4px",
  transition: "background 150ms ease, color 150ms ease",
  fontFamily: "Inter, sans-serif",
};

function getTimeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function unescapeHtml(text: string): string {
  return text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}
