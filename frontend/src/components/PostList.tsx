import PostCard from "./PostCard";
import type { Page, Post } from "../types";

interface Props {
  posts: Post[];
  loading: boolean;
  onNavigate: (page: Page) => void;
  onAuthRequired: () => void;
  emptyMessage: string;
}

/**
 * Post feed with loading states. Skeletons only show when there is nothing to
 * display yet; when re-sorting, the current posts stay visible (dimmed) so the
 * page doesn't flash or jump.
 */
export default function PostList({ posts, loading, onNavigate, onAuthRequired, emptyMessage }: Props) {
  if (loading && posts.length === 0) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }} aria-busy="true">
        {[1, 2, 3, 4].map((i) => (
          <SkeletonCard key={i} />
        ))}
      </div>
    );
  }

  if (posts.length === 0) {
    return (
      <div
        style={{
          textAlign: "center",
          padding: "48px 16px",
          color: "#6b6b78",
          background: "var(--card)",
          border: "1px dashed var(--border)",
          borderRadius: "8px",
        }}
      >
        <p style={{ fontSize: "14px", margin: 0 }}>{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div
      aria-busy={loading}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        opacity: loading ? 0.55 : 1,
        transition: "opacity 150ms ease",
      }}
    >
      {posts.map((post) => (
        <PostCard key={post.id} post={post} onNavigate={onNavigate} onAuthRequired={onAuthRequired} />
      ))}
    </div>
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
