import { useEffect, useState } from "react";
import { usePosts } from "../context/PostsContext";
import { fetchCommunities } from "../services/api";
import PostCard from "../components/PostCard";
import type { Page, Community, SortOrder } from "../types";

interface Props {
  onNavigate: (page: Page) => void;
  onAuthRequired: () => void;
}

const SORT_OPTIONS: { value: SortOrder; label: string; icon: string }[] = [
  { value: "hot", label: "Hot", icon: "🔥" },
  { value: "new", label: "New", icon: "✦" },
  { value: "top", label: "Top", icon: "▲" },
  { value: "rising", label: "Rising", icon: "↑" },
];

export default function FeedPage({ onNavigate, onAuthRequired }: Props) {
  const { posts, loadingPosts, loadPosts } = usePosts();
  const [sort, setSort] = useState<SortOrder>("hot");
  const [communities, setCommunities] = useState<Community[]>([]);

  useEffect(() => {
    loadPosts(sort);
  }, [sort, loadPosts]);

  useEffect(() => {
    fetchCommunities().then(setCommunities);
  }, []);

  return (
    <div style={{ maxWidth: "1200px", margin: "0 auto", padding: "24px 16px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 300px", gap: "24px", alignItems: "start" }}>
        {/* Main column */}
        <div>
          {/* Sort controls */}
          <div
            style={{
              background: "var(--card)",
              border: "1px solid var(--border)",
              borderRadius: "8px",
              padding: "8px",
              display: "flex",
              gap: "4px",
              marginBottom: "16px",
            }}
          >
            {SORT_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                onClick={() => setSort(opt.value)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "6px 14px",
                  border: "none",
                  borderRadius: "6px",
                  cursor: "pointer",
                  fontSize: "13px",
                  fontWeight: sort === opt.value ? 600 : 400,
                  fontFamily: "Inter, sans-serif",
                  background: sort === opt.value ? "#f59e0b" : "transparent",
                  color: sort === opt.value ? "#0d0d0f" : "#6b6b78",
                  transition: "all 150ms ease",
                }}
              >
                <span style={{ fontSize: "11px" }}>{opt.icon}</span>
                {opt.label}
              </button>
            ))}
          </div>

          {/* Posts */}
          {loadingPosts ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {[1, 2, 3, 4].map((i) => (
                <SkeletonCard key={i} />
              ))}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {posts.map((post) => (
                <PostCard
                  key={post.id}
                  post={post}
                  onNavigate={onNavigate}
                  onAuthRequired={onAuthRequired}
                />
              ))}
              {posts.length === 0 && (
                <div style={{ textAlign: "center", padding: "48px", color: "#6b6b78" }}>
                  <p style={{ fontSize: "14px" }}>No posts yet. Be the first to share something.</p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sidebar */}
        <aside style={{ display: "flex", flexDirection: "column", gap: "16px", position: "sticky", top: "72px" }}>
          {/* AI Fact Check explainer */}
          <div
            style={{
              background: "var(--card)",
              border: "1px solid var(--border)",
              borderRadius: "8px",
              padding: "16px",
            }}
          >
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
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 15v-4H7l5-8v4h4l-5 8z"/>
                </svg>
              </div>
              <span style={{ fontFamily: "DM Serif Display, serif", fontSize: "15px", color: "var(--foreground)" }}>
                AI Fact Checker
              </span>
            </div>
            <p style={{ fontSize: "12px", color: "var(--secondary-foreground)", lineHeight: 1.6, margin: 0 }}>
              Every post on Veritas is automatically analyzed by an AI fact-checker.
              Claims are marked as <VerdictPill color="#10b981">Verified</VerdictPill>,{" "}
              <VerdictPill color="#ef4444">Disputed</VerdictPill>, or{" "}
              <VerdictPill color="#f59e0b">Unverifiable</VerdictPill> — with an explanation.
            </p>
            <p style={{ fontSize: "11px", color: "#6b6b78", margin: "8px 0 0", lineHeight: 1.5 }}>
              AI fact-checks are not infallible. Always consult primary sources.
            </p>
          </div>

          {/* Communities */}
          <div
            style={{
              background: "var(--card)",
              border: "1px solid var(--border)",
              borderRadius: "8px",
              padding: "16px",
            }}
          >
            <h3
              style={{
                fontFamily: "DM Serif Display, serif",
                fontSize: "15px",
                margin: "0 0 12px",
                color: "var(--foreground)",
              }}
            >
              Communities
            </h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              {communities.map((c) => (
                <button
                  key={c.id}
                  onClick={() => onNavigate({ name: "community", communityId: c.id })}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    padding: "7px 8px",
                    background: "none",
                    border: "none",
                    borderRadius: "6px",
                    cursor: "pointer",
                    textAlign: "left",
                    transition: "background 150ms ease",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--secondary)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
                >
                  <div
                    style={{
                      width: "24px",
                      height: "24px",
                      borderRadius: "50%",
                      background: c.bannerColor,
                      flexShrink: 0,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: "10px",
                      color: "#fff",
                      fontWeight: 700,
                    }}
                  >
                    {c.name[0].toUpperCase()}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: "12px", fontWeight: 600, color: "var(--foreground)" }}>
                      r/{c.name}
                    </div>
                    <div style={{ fontSize: "10px", color: "#6b6b78", fontFamily: "JetBrains Mono, monospace" }}>
                      {formatNum(c.memberCount)} members
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Rules */}
          <div
            style={{
              background: "var(--card)",
              border: "1px solid var(--border)",
              borderRadius: "8px",
              padding: "16px",
            }}
          >
            <h3 style={{ fontFamily: "DM Serif Display, serif", fontSize: "15px", margin: "0 0 10px", color: "var(--foreground)" }}>
              Community Rules
            </h3>
            {[
              "Be civil and constructive",
              "Cite sources for factual claims",
              "No deliberate misinformation",
              "Respect AI fact-check verdicts",
              "No spam or self-promotion",
            ].map((rule, i) => (
              <div key={i} style={{ display: "flex", gap: "8px", fontSize: "12px", color: "var(--secondary-foreground)", marginBottom: "6px" }}>
                <span style={{ color: "#f59e0b", fontFamily: "JetBrains Mono, monospace", flexShrink: 0 }}>
                  {i + 1}.
                </span>
                {rule}
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}

function VerdictPill({ color, children }: { color: string; children: React.ReactNode }) {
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

function SkeletonCard() {
  return (
    <div
      style={{
        background: "var(--card)",
        border: "1px solid var(--border)",
        borderRadius: "8px",
        height: "110px",
        overflow: "hidden",
        position: "relative",
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: "linear-gradient(90deg, transparent 0%, #ffffff08 50%, transparent 100%)",
          animation: "shimmer 1.5s ease-in-out infinite",
          backgroundSize: "200% 100%",
        }}
      />
      <style>{`@keyframes shimmer { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }`}</style>
    </div>
  );
}

function formatNum(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}
