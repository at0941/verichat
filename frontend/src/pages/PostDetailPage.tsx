import { useEffect, useState, type SubmitEvent } from "react";
import { usePosts } from "../context/PostsContext";
import { useAuth } from "../context/AuthContext";
import PostCard from "../components/PostCard";
import FactCheckBadge from "../components/FactCheckBadge";
import VoteButtons from "../components/VoteButtons";
import ReportModal from "../components/ReportModal";
import SidebarLayout from "../components/SidebarLayout";
import { CommunitySummaryCard, FactCheckCard } from "../components/SidebarCards";
import { fetchCommunities } from "../services/communities";
import { DEFAULT_POLL_MS, fetchFactCheck, isCheckPending, toFactCheckResult } from "../services/factChecks";
import { COMMENT_MAX_LENGTH, removeComment, restoreComment } from "../services/comments";
import type { Post, Comment, Community, Page } from "../types";

interface Props {
  postId: string;
  onNavigate: (page: Page) => void;
  onAuthRequired: () => void;
}

export default function PostDetailPage({ postId, onNavigate, onAuthRequired }: Props) {
  const { getPost, getComments, addComment, castCommentVote } = usePosts();
  const { user } = useAuth();
  const [post, setPost] = useState<Post | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadTick, setLoadTick] = useState(0);
  const [commentBody, setCommentBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [commentError, setCommentError] = useState<string | null>(null);
  const narrow = useMediaQuery(NARROW_SCREEN);
  const [communities, setCommunities] = useState<Community[]>([]);

  useEffect(() => {
    fetchCommunities().then(setCommunities);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPost(null);
    setComments([]);
    setLoadError(null);
    async function load() {
      try {
        const p = await getPost(postId);
        if (cancelled) return;
        const c = p && !p.removed ? await getComments(postId) : [];
        if (cancelled) return;
        setPost(p);
        setComments(c);
      } catch (err) {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "Couldn't load this thread.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [postId, getPost, getComments, loadTick]);

  // A post just submitted lands here while its fact-check is still running:
  // keep asking until the verdict is in, then show it with its explanation.
  const pendingCheckId = post && isCheckPending(post) ? post.factCheckId! : null;
  const [pollTick, setPollTick] = useState(0);
  useEffect(() => {
    if (!pendingCheckId) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const check = await fetchFactCheck(pendingCheckId);
      if (cancelled) return;
      if (check) setPost((p) => (p && p.factCheckId === pendingCheckId ? { ...p, factCheck: toFactCheckResult(check) } : p));
      setPollTick((t) => t + 1);
    }, DEFAULT_POLL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pendingCheckId, pollTick]);

  async function handleComment(e: SubmitEvent<HTMLFormElement>, parentId: string | null = null) {
    e.preventDefault();
    if (!user) { onAuthRequired(); return; }
    if (!commentBody.trim()) return;
    if (await postComment(commentBody, parentId)) setCommentBody("");
  }

  /** Send a comment or reply; returns whether it went through. Errors show above the thread. */
  async function postComment(body: string, parentId: string | null): Promise<boolean> {
    if (submitting) return false;
    setSubmitting(true);
    setCommentError(null);
    try {
      const comment = await addComment(postId, body, parentId);
      setComments((prev) => [...prev, comment]);
      setPost((p) => (p ? { ...p, commentCount: p.commentCount + 1 } : p));
      setReplyTo(null);
      return true;
    } catch (err) {
      setCommentError(err instanceof Error && err.message ? err.message : "Couldn't post your comment. Please try again.");
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCommentVote(commentId: string, vote: 1 | -1 | 0) {
    if (!user) { onAuthRequired(); return; }
    const totals = await castCommentVote(commentId, vote);
    if (totals) setComments((prev) => prev.map((c) => (c.id === commentId ? { ...c, ...totals } : c)));
    else setCommentError("Couldn't save your vote. Please try again.");
  }

  async function handleRemoveComment(id: string) {
    const result = await removeComment(id);
    if (result.error) { setCommentError(result.error.message); return; }
    setComments((prev) => prev.map((c) => (c.id === id ? { ...c, removed: true, removedAt: new Date().toISOString() } : c)));
    setPost((p) => (p ? { ...p, commentCount: Math.max(0, p.commentCount - 1) } : p));
  }

  async function handleRestoreComment(id: string) {
    const result = await restoreComment(id);
    if (result.error) { setCommentError(result.error.message); return; }
    setComments((prev) => prev.map((c) => (c.id === id ? result.data : c)));
    setPost((p) => (p ? { ...p, commentCount: p.commentCount + 1 } : p));
  }

  if (loading) {
    return (
      <SidebarLayout sidebar={<FactCheckCard />}>
        <div
          aria-busy="true"
          style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: "8px", height: "220px" }}
        />
      </SidebarLayout>
    );
  }

  if (loadError) {
    return <div role="alert"><p>{loadError}</p><button onClick={() => setLoadTick(t => t + 1)}>Retry loading thread</button></div>;
  }

  if (!post) {
    return (
      <div style={{ maxWidth: "720px", margin: "0 auto", padding: "48px 16px", textAlign: "center" }}>
        <p style={{ color: "#6b6b78", fontSize: "14px" }}>Post not found.</p>
        <button
          onClick={() => onNavigate({ name: "feed" })}
          style={{ marginTop: "12px", background: "none", border: "none", cursor: "pointer", color: "#f59e0b", fontSize: "13px" }}
        >
          ← Back to feed
        </button>
      </div>
    );
  }

  if (post.removed) {
    return <PostCard post={post} onNavigate={onNavigate} onAuthRequired={onAuthRequired} onPostChange={setPost} />;
  }

  const thread = buildThread(comments);
  const commentActions: CommentActions = {
    user,
    onAuthRequired,
    onVote: handleCommentVote,
    replyTo,
    setReplyTo,
    onReply: async (body, parentId) => {
      if (!user) { onAuthRequired(); return false; }
      return postComment(body, parentId);
    },
    onRemove: handleRemoveComment,
    onAdminRestore: handleRestoreComment,
    maxIndentDepth: narrow ? MAX_INDENT_DEPTH_NARROW : MAX_INDENT_DEPTH,
  };
  const community = communities.find((c) => c.id === post.communityId);

  return (
    <SidebarLayout
      sidebar={
        <>
          {community && <CommunitySummaryCard community={community} onNavigate={onNavigate} />}
          <FactCheckCard />
        </>
      }
    >
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "10px", fontSize: "12px" }}>
        <button onClick={() => onNavigate({ name: "feed" })} style={crumbBtn}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="15 18 9 12 15 6" />
          </svg>
          Feed
        </button>
        <span style={{ color: "#3a3a3e" }}>/</span>
        <button onClick={() => onNavigate({ name: "community", communityId: post.communityId })} style={crumbBtn}>
          r/{post.communityName}
        </button>
      </nav>

      {/* Post */}
      <PostCard post={post} onNavigate={onNavigate} onAuthRequired={onAuthRequired} compact={false} onPostChange={setPost} />

      {/* Fact check — full expanded view */}
      {post.factCheck && (
        <div style={{ marginTop: "10px" }}>
          <FactCheckBadge result={post.factCheck} />
        </div>
      )}

      {/* Comment composer */}
      <div
        style={{
          background: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "8px",
          padding: "12px 14px",
          marginTop: "12px",
        }}
      >
        <h3 style={{ fontSize: "12px", fontWeight: 600, color: "var(--secondary-foreground)", margin: "0 0 10px", letterSpacing: "0.04em" }}>
          {post.commentCount} {post.commentCount === 1 ? "COMMENT" : "COMMENTS"}
        </h3>

        {commentError && (
          <p role="alert" style={{ fontSize: "12px", color: "#ef4444", margin: "0 0 8px" }}>
            {commentError}
          </p>
        )}

        {user ? (
          <form onSubmit={(e) => handleComment(e, null)}>
            <textarea
              value={commentBody}
              onChange={(e) => setCommentBody(e.target.value)}
              maxLength={COMMENT_MAX_LENGTH}
              placeholder="Share your thoughts…"
              rows={2}
              style={{
                width: "100%",
                background: "var(--secondary)",
                border: "1px solid var(--border)",
                borderRadius: "6px",
                padding: "10px 12px",
                color: "var(--foreground)",
                fontSize: "13px",
                fontFamily: "Inter, sans-serif",
                resize: "vertical",
                outline: "none",
                boxSizing: "border-box",
              }}
            />
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "6px" }}>
              <button
                type="submit"
                disabled={submitting || !commentBody.trim()}
                style={{
                  padding: "7px 16px",
                  background: submitting || !commentBody.trim() ? "#78350f" : "#f59e0b",
                  color: "#0d0d0f",
                  border: "none",
                  borderRadius: "6px",
                  cursor: submitting || !commentBody.trim() ? "not-allowed" : "pointer",
                  fontSize: "13px",
                  fontWeight: 600,
                  fontFamily: "Inter, sans-serif",
                  transition: "background 150ms ease",
                }}
              >
                {submitting ? "Posting…" : "Comment"}
              </button>
            </div>
          </form>
        ) : (
          <div
            style={{
              background: "var(--secondary)",
              border: "1px solid var(--border)",
              borderRadius: "6px",
              padding: "10px 12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              flexWrap: "wrap",
            }}
          >
            <p style={{ fontSize: "13px", color: "#6b6b78", margin: 0 }}>
              Join VeriChat to comment
            </p>
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                onClick={() => onNavigate({ name: "auth", mode: "login" })}
                style={ghostSmBtn}
              >
                Log in
              </button>
              <button
                onClick={() => onNavigate({ name: "auth", mode: "register" })}
                style={primarySmBtn}
              >
                Sign up
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Comments list */}
      <div style={{ marginTop: "8px", display: "flex", flexDirection: "column" }}>
        {(thread.get(null) ?? []).map((comment) => (
          <CommentNode
            key={comment.id}
            comment={comment}
            depth={0}
            thread={thread}
            actions={commentActions}
          />
        ))}
      </div>
    </SidebarLayout>
  );
}

/** Replies indent up to this depth; deeper ones line up with it and say who they answer. */
const MAX_INDENT_DEPTH = 4;
/** On phones each level of indent costs more of the width, so stop sooner. */
const MAX_INDENT_DEPTH_NARROW = 2;
const NARROW_SCREEN = "(max-width: 640px)";

/** Whether `query` matches, kept up to date as the window resizes. */
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}

const AVATAR_COLORS = ["#f59e0b", "#8b5cf6", "#10b981", "#3b82f6", "#ec4899", "#14b8a6"];

/** The same user always gets the same avatar colour. */
function avatarColor(username: string): string {
  let hash = 0;
  for (const ch of username) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

/** Comments grouped by parent id (null = top level), each group oldest first. */
type Thread = Map<string | null, Comment[]>;

function buildThread(comments: Comment[]): Thread {
  const ids = new Set(comments.map((c) => c.id));
  const thread: Thread = new Map();
  for (const comment of comments) {
    // A reply whose parent isn't in the list still shows, at the top level
    const parent = comment.parentId && ids.has(comment.parentId) ? comment.parentId : null;
    thread.set(parent, [...(thread.get(parent) ?? []), comment]);
  }
  return thread;
}

function countReplies(thread: Thread, id: string): number {
  return (thread.get(id) ?? []).reduce((total, reply) => total + 1 + countReplies(thread, reply.id), 0);
}

interface CommentActions {
  user: { id: string; username: string; isAdmin?: boolean } | null;
  onAuthRequired: () => void;
  onVote: (id: string, vote: 1 | -1 | 0) => void;
  replyTo: string | null;
  setReplyTo: (id: string | null) => void;
  /** Resolves to whether the reply went through. */
  onReply: (body: string, parentId: string) => Promise<boolean>;
  /** Remove a comment: its author (FR-09) or an admin (FR-14). */
  onRemove: (id: string) => Promise<void>;
  onAdminRestore: (id: string) => Promise<void>;
  maxIndentDepth: number;
}

/** One comment with its actions, and its replies beneath it, at any depth. */
function CommentNode({
  comment,
  depth,
  thread,
  actions,
  replyingTo,
}: {
  comment: Comment;
  depth: number;
  thread: Thread;
  actions: CommentActions;
  /** Set when this reply is too deep to indent, so readers can still tell who it answers. */
  replyingTo?: string;
}) {
  const { user, onAuthRequired, onVote, replyTo, setReplyTo, onReply, onRemove, onAdminRestore, maxIndentDepth } = actions;
  const [replyBody, setReplyBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [moderating, setModerating] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const replies = thread.get(comment.id) ?? [];
  const isAuthor = !!user && user.id === comment.authorId;
  const canRemove = isAuthor || !!user?.isAdmin;
  const isTopLevel = depth === 0;
  const indentReplies = depth < maxIndentDepth;
  const avatarSize = isTopLevel ? 24 : 20;

  async function handleReply(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting || !replyBody.trim()) return;
    setSubmitting(true);
    if (await onReply(replyBody, comment.id)) setReplyBody("");
    setSubmitting(false);
  }

  const replyNodes = replies.map((reply) => (
    <CommentNode
      key={reply.id}
      comment={reply}
      depth={depth + 1}
      thread={thread}
      actions={actions}
      replyingTo={indentReplies ? undefined : comment.authorUsername}
    />
  ));

  return (
    <div
      style={{
        padding: isTopLevel ? "12px 0" : "8px 0 0",
        borderBottom: isTopLevel ? "1px solid var(--border)" : "none",
      }}
    >
      <div style={{ display: "flex", gap: "10px" }}>
        {/* Avatar, with the thread line running down from it; clicking the line folds the replies */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0, width: `${avatarSize}px` }}>
          <div
            style={{
              width: `${avatarSize}px`,
              height: `${avatarSize}px`,
              borderRadius: "50%",
              background: comment.removed ? "var(--muted)" : avatarColor(comment.authorUsername),
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: isTopLevel ? "10px" : "9px",
              fontWeight: 700,
              color: "#0d0d0f",
            }}
          >
            {comment.authorUsername[0].toUpperCase()}
          </div>
          {replies.length > 0 && !collapsed && indentReplies && (
            <button
              onClick={() => setCollapsed(true)}
              aria-label={`Collapse replies to u/${comment.authorUsername}`}
              title="Collapse replies"
              className="comment-thread-line"
              style={{
                flex: 1,
                width: "12px",
                marginTop: "4px",
                background: "none",
                border: "none",
                padding: 0,
                cursor: "pointer",
                display: "flex",
                justifyContent: "center",
              }}
            >
              <span style={{ width: "2px", height: "100%", borderRadius: "1px", background: "var(--border)" }} />
            </button>
          )}
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px", flexWrap: "wrap" }}>
            <span style={{ fontSize: isTopLevel ? "12px" : "11px", fontWeight: 600, color: "var(--foreground)" }}>
              u/{comment.authorUsername}
            </span>
            {replyingTo && (
              <span style={{ fontSize: "10px", color: "#6b6b78", fontFamily: "JetBrains Mono, monospace" }}>
                ↳ u/{replyingTo}
              </span>
            )}
            <span style={{ fontSize: "11px", color: "#6b6b78", fontFamily: "JetBrains Mono, monospace" }}>
              {getTimeAgo(comment.createdAt)}
            </span>
          </div>

          {comment.removed ? (
            <p style={{ fontSize: "13px", color: "#4a4a52", fontStyle: "italic", margin: 0, display: "flex", alignItems: "center", gap: "6px" }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/>
              </svg>
              [ removed ]
            </p>
          ) : (
            <p style={{ fontSize: "13px", color: "#c0c0cc", lineHeight: 1.6, margin: 0, overflowWrap: "anywhere" }}>
              {unescapeHtml(comment.body)}
            </p>
          )}

          <div style={{ display: "flex", alignItems: "center", gap: "4px", marginTop: "6px", flexWrap: "wrap" }}>
            {/* Removed comments can't be voted on or replied to; the server refuses both */}
            {!comment.removed && (
              <>
                <VoteButtons
                  upvotes={comment.upvotes}
                  downvotes={comment.downvotes}
                  userVote={comment.userVote}
                  onVote={(v) => onVote(comment.id, v)}
                  vertical={false}
                  requiresAuth={!user}
                  onAuthRequired={onAuthRequired}
                />
                <button
                  onClick={() => {
                    if (!user) return onAuthRequired();
                    setReplyTo(replyTo === comment.id ? null : comment.id);
                  }}
                  style={commentActionBtn("#6b6b78")}
                >
                  reply
                </button>
                <button
                  onClick={() => setReporting(true)}
                  style={commentActionBtn("#4a4a52")}
                  onMouseEnter={(e) => (e.currentTarget.style.color = "#ef4444")}
                  onMouseLeave={(e) => (e.currentTarget.style.color = "#4a4a52")}
                >
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
                    <line x1="4" y1="22" x2="4" y2="15" />
                  </svg>
                  report
                </button>
              </>
            )}

            {canRemove && !comment.removed && confirmingRemove && (
              <span style={{ display: "flex", alignItems: "center", gap: "2px", fontSize: "11px", color: "#6b6b78", fontFamily: "JetBrains Mono, monospace" }}>
                delete?
                <button
                  onClick={async () => {
                    setConfirmingRemove(false);
                    setModerating(true);
                    await onRemove(comment.id);
                    setModerating(false);
                  }}
                  style={commentActionBtn("#ef4444")}
                >
                  yes
                </button>
                <button onClick={() => setConfirmingRemove(false)} style={commentActionBtn("#6b6b78")}>
                  cancel
                </button>
              </span>
            )}

            {canRemove && !comment.removed && !confirmingRemove && (
              <button
                onClick={async () => {
                  // Authors confirm inline first, like posts (see PostCard)
                  if (isAuthor && !user?.isAdmin) {
                    setConfirmingRemove(true);
                    return;
                  }
                  setModerating(true);
                  await onRemove(comment.id);
                  setModerating(false);
                }}
                disabled={moderating}
                style={{ ...commentActionBtn("#4a4a52"), cursor: moderating ? "not-allowed" : "pointer" }}
                onMouseEnter={(e) => { if (!moderating) e.currentTarget.style.color = "#ef4444"; }}
                onMouseLeave={(e) => (e.currentTarget.style.color = "#4a4a52")}
                title={isAuthor ? "Delete your comment" : "Admin: remove comment"}
              >
                {moderating ? "…" : (
                  <>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/>
                    </svg>
                    {isAuthor ? "delete" : "remove"}
                  </>
                )}
              </button>
            )}

            {user?.isAdmin && comment.removed && (
              <button
                onClick={async () => {
                  setModerating(true);
                  await onAdminRestore(comment.id);
                  setModerating(false);
                }}
                disabled={moderating}
                style={{ ...commentActionBtn("#10b981"), cursor: moderating ? "not-allowed" : "pointer" }}
                title="Admin: restore comment"
              >
                {moderating ? "…" : "restore"}
              </button>
            )}

            {collapsed && (
              <button onClick={() => setCollapsed(false)} style={commentActionBtn("#f59e0b")}>
                + {countReplies(thread, comment.id)} {countReplies(thread, comment.id) === 1 ? "reply" : "replies"}
              </button>
            )}
          </div>

          {reporting && (
            <ReportModal
              targetType="comment"
              targetId={comment.id}
              targetSnippet={unescapeHtml(comment.body)}
              onClose={() => setReporting(false)}
              onAuthRequired={() => { setReporting(false); onAuthRequired(); }}
            />
          )}

          {replyTo === comment.id && (
            <form onSubmit={handleReply} style={{ marginTop: "8px" }}>
              <textarea
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                maxLength={COMMENT_MAX_LENGTH}
                placeholder={`Reply to u/${comment.authorUsername}…`}
                rows={2}
                autoFocus
                style={{
                  width: "100%",
                  background: "var(--secondary)",
                  border: "1px solid var(--border)",
                  borderRadius: "6px",
                  padding: "8px 10px",
                  color: "var(--foreground)",
                  fontSize: "12px",
                  fontFamily: "Inter, sans-serif",
                  resize: "none",
                  outline: "none",
                  boxSizing: "border-box",
                }}
              />
              <div style={{ display: "flex", gap: "6px", marginTop: "4px", justifyContent: "flex-end" }}>
                <button type="button" onClick={() => setReplyTo(null)} style={ghostSmBtn}>Cancel</button>
                <button type="submit" disabled={submitting || !replyBody.trim()} style={primarySmBtn}>
                  {submitting ? "Posting…" : "Reply"}
                </button>
              </div>
            </form>
          )}

          {/* Replies nest inside this column, beside the thread line */}
          {!collapsed && indentReplies && replyNodes}
        </div>
      </div>

      {/* Too deep to indent further: replies continue at this level, tagged with who they answer */}
      {!collapsed && !indentReplies && replyNodes}
    </div>
  );
}

function commentActionBtn(color: string): React.CSSProperties {
  return {
    background: "none",
    border: "none",
    cursor: "pointer",
    fontSize: "11px",
    color,
    fontFamily: "JetBrains Mono, monospace",
    padding: "3px 6px",
    borderRadius: "4px",
    transition: "color 150ms ease",
    display: "flex",
    alignItems: "center",
    gap: "4px",
  };
}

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

const crumbBtn: React.CSSProperties = {
  background: "none",
  border: "none",
  cursor: "pointer",
  color: "#6b6b78",
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  padding: 0,
  fontSize: "12px",
  fontFamily: "Inter, sans-serif",
};

const primarySmBtn: React.CSSProperties = {
  padding: "5px 12px",
  background: "#f59e0b",
  color: "#0d0d0f",
  border: "none",
  borderRadius: "5px",
  cursor: "pointer",
  fontSize: "12px",
  fontWeight: 600,
  fontFamily: "Inter, sans-serif",
  transition: "background 150ms ease",
};

const ghostSmBtn: React.CSSProperties = {
  padding: "5px 12px",
  background: "transparent",
  color: "var(--foreground)",
  border: "1px solid var(--border)",
  borderRadius: "5px",
  cursor: "pointer",
  fontSize: "12px",
  fontWeight: 500,
  fontFamily: "Inter, sans-serif",
};
