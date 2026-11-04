import { useState, type SubmitEvent, useEffect } from "react";
import { usePosts } from "../context/PostsContext";
import { useAuth } from "../context/AuthContext";
import { fetchCommunities } from "../services/communities";
import type { Page, Community } from "../types";

interface Props {
  /** Pre-selects this community, e.g. when opened from a community page. */
  communityId?: string;
  onNavigate: (page: Page) => void;
}

export default function SubmitPage({ communityId: initialCommunityId, onNavigate }: Props) {
  const { submitPost } = usePosts();
  const { user } = useAuth();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("");
  const [communityId, setCommunityId] = useState(initialCommunityId ?? "");
  const [communities, setCommunities] = useState<Community[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchCommunities().then((c) => {
      setCommunities(c);
      if (!initialCommunityId && c.length > 0) setCommunityId(c[0].id);
    });
  }, [initialCommunityId]);

  // Redirect if not logged in
  if (!user) {
    return (
      <div
        style={{
          maxWidth: "600px",
          margin: "0 auto",
          padding: "48px 16px",
          textAlign: "center",
        }}
      >
        <div
          style={{
            background: "var(--card)",
            border: "1px solid var(--border)",
            borderRadius: "12px",
            padding: "32px",
          }}
        >
          <div style={{ fontSize: "32px", marginBottom: "12px" }}>🔒</div>
          <h2 style={{ fontFamily: "DM Serif Display, serif", fontSize: "22px", margin: "0 0 8px" }}>
            Sign in to post
          </h2>
          <p style={{ fontSize: "13px", color: "#6b6b78", margin: "0 0 20px" }}>
            You need an account to share posts on VeriChat.
          </p>
          <div style={{ display: "flex", gap: "10px", justifyContent: "center" }}>
            <button
              onClick={() => onNavigate({ name: "auth", mode: "login" })}
              style={ghostBtn}
            >
              Log in
            </button>
            <button
              onClick={() => onNavigate({ name: "auth", mode: "register" })}
              style={primaryBtn}
            >
              Sign up
            </button>
          </div>
        </div>
      </div>
    );
  }

  async function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (!title.trim()) { setError("Title is required."); return; }
    if (!communityId) { setError("Please select a community."); return; }
    if (!body.trim() && !url.trim()) { setError("Post must have text or a URL."); return; }
    if (url && !isValidUrl(url)) { setError("Please enter a valid URL."); return; }

    setSubmitting(true);
    try {
      const post = await submitPost({
        title: title.trim(),
        body: body.trim(),
        url: url.trim() || undefined,
        communityId,
      });
      onNavigate({ name: "post", postId: post.id });
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Failed to submit post. Please try again.");
      setSubmitting(false);
    }
  }

  const titleCount = title.length;
  // Match the backend's Post limits (core/models/post.py).
  const titleMax = 150;
  const bodyMax = 800;

  return (
    <div style={{ maxWidth: "720px", margin: "0 auto", padding: "24px 16px" }}>
      <button
        onClick={() => onNavigate({ name: "feed" })}
        style={{
          background: "none",
          border: "none",
          cursor: "pointer",
          color: "#6b6b78",
          fontSize: "13px",
          display: "flex",
          alignItems: "center",
          gap: "4px",
          marginBottom: "20px",
          padding: 0,
          fontFamily: "Inter, sans-serif",
        }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <polyline points="15 18 9 12 15 6" />
        </svg>
        Back to feed
      </button>

      <h1
        style={{
          fontFamily: "DM Serif Display, serif",
          fontSize: "26px",
          margin: "0 0 4px",
          letterSpacing: "-0.02em",
        }}
      >
        Create a post
      </h1>
      <p style={{ fontSize: "12px", color: "#6b6b78", margin: "0 0 24px" }}>
        Your post will be automatically fact-checked by AI after submission.
      </p>

      {/* AI notice */}
      <div
        style={{
          background: "#78350f15",
          border: "1px solid #f59e0b33",
          borderRadius: "8px",
          padding: "12px 16px",
          display: "flex",
          gap: "10px",
          alignItems: "flex-start",
          marginBottom: "20px",
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" style={{ flexShrink: 0, marginTop: "1px" }}>
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 15v-4H7l5-8v4h4l-5 8z"/>
        </svg>
        <div>
          <p style={{ fontSize: "12px", color: "#f59e0b", fontWeight: 600, margin: "0 0 2px" }}>
            AI Fact-Check enabled
          </p>
          <p style={{ fontSize: "12px", color: "var(--secondary-foreground)", margin: 0, lineHeight: 1.5 }}>
            After posting, an AI will analyze your claims and return a verdict:
            Verified, Disputed, or Unverifiable. This takes 2–5 seconds.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
        {/* Community */}
        <div>
          <label style={labelStyle}>Community</label>
          <select
            value={communityId}
            onChange={(e) => setCommunityId(e.target.value)}
            style={{ ...inputStyle, cursor: "pointer" }}
          >
            {communities.map((c) => (
              <option key={c.id} value={c.id}>
                v/{c.name}
              </option>
            ))}
          </select>
        </div>

        {/* Title */}
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
            <label style={labelStyle}>Title</label>
            <span
              style={{
                fontSize: "11px",
                fontFamily: "JetBrains Mono, monospace",
                color: titleCount > titleMax * 0.9 ? "#ef4444" : "#6b6b78",
              }}
            >
              {titleCount}/{titleMax}
            </span>
          </div>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value.slice(0, titleMax))}
            placeholder="An accurate, specific title helps readers understand your post"
            style={{ ...inputStyle, fontSize: "15px" }}
            required
          />
        </div>

        {/* Body */}
        <div>
          <label style={labelStyle}>Post body</label>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value.slice(0, bodyMax))}
            placeholder="Describe your post, share evidence, cite sources…"
            rows={6}
            style={{ ...inputStyle, resize: "vertical", lineHeight: 1.6 }}
          />
        </div>

        {/* URL (optional) */}
        <div>
          <label style={labelStyle}>Link (optional)</label>
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/source"
            style={inputStyle}
          />
        </div>

        {error && (
          <div
            style={{
              background: "#7f1d1d22",
              border: "1px solid #ef444433",
              borderRadius: "6px",
              padding: "10px 12px",
              fontSize: "13px",
              color: "#ef4444",
              display: "flex",
              alignItems: "flex-start",
              gap: "8px",
            }}
          >
            <span>⚠</span>
            {error}
          </div>
        )}

        <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
          <button
            type="button"
            onClick={() => onNavigate({ name: "feed" })}
            style={ghostBtn}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            style={{
              ...primaryBtn,
              opacity: submitting ? 0.7 : 1,
              cursor: submitting ? "not-allowed" : "pointer",
              display: "flex",
              alignItems: "center",
              gap: "8px",
            }}
          >
            {submitting ? (
              <>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 2a10 10 0 1 1 0 20">
                    <animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="0.8s" repeatCount="indefinite"/>
                  </path>
                </svg>
                Submitting…
              </>
            ) : (
              "Post & fact-check"
            )}
          </button>
        </div>
      </form>
    </div>
  );
}

function isValidUrl(url: string): boolean {
  try { new URL(url); return true; } catch { return false; }
}

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: "12px",
  fontWeight: 600,
  color: "var(--secondary-foreground)",
  fontFamily: "Inter, sans-serif",
  letterSpacing: "0.02em",
  marginBottom: "6px",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "10px 12px",
  background: "var(--card)",
  border: "1px solid var(--border)",
  borderRadius: "6px",
  color: "var(--foreground)",
  fontSize: "14px",
  fontFamily: "Inter, sans-serif",
  outline: "none",
  boxSizing: "border-box",
  transition: "border-color 150ms ease",
};

const primaryBtn: React.CSSProperties = {
  padding: "9px 20px",
  background: "#f59e0b",
  color: "#0d0d0f",
  border: "none",
  borderRadius: "6px",
  cursor: "pointer",
  fontSize: "13px",
  fontWeight: 600,
  fontFamily: "Inter, sans-serif",
  transition: "background 150ms ease",
};

const ghostBtn: React.CSSProperties = {
  padding: "9px 16px",
  background: "transparent",
  color: "var(--foreground)",
  border: "1px solid var(--border)",
  borderRadius: "6px",
  cursor: "pointer",
  fontSize: "13px",
  fontWeight: 500,
  fontFamily: "Inter, sans-serif",
};
