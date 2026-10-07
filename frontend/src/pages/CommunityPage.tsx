import { useEffect, useState } from "react";
import { usePosts } from "../context/PostsContext";
import { fetchCommunities } from "../services/api";
import PostCard from "../components/PostCard";
import type { Page, Community } from "../types";

interface Props {
  communityId: string;
  onNavigate: (page: Page) => void;
  onAuthRequired: () => void;
}

export default function CommunityPage({ communityId, onNavigate, onAuthRequired }: Props) {
  const { posts, loadingPosts, loadPosts } = usePosts();
  const [community, setCommunity] = useState<Community | null>(null);

  useEffect(() => {
    loadPosts("hot", communityId);
    fetchCommunities().then((cs) => {
      setCommunity(cs.find((c) => c.id === communityId) ?? null);
    });
  }, [communityId, loadPosts]);

  return (
    <div style={{ maxWidth: "1200px", margin: "0 auto", padding: "24px 16px" }}>
      {community && (
        <div
          style={{
            background: "var(--card)",
            border: "1px solid var(--border)",
            borderRadius: "8px",
            overflow: "hidden",
            marginBottom: "20px",
          }}
        >
          <div style={{ height: "80px", background: community.bannerColor + "cc" }} />
          <div style={{ padding: "16px 20px", display: "flex", alignItems: "center", gap: "14px" }}>
            <div
              style={{
                width: "48px",
                height: "48px",
                borderRadius: "50%",
                background: community.bannerColor,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "20px",
                fontWeight: 700,
                color: "#fff",
                border: "3px solid var(--background)",
                marginTop: "-28px",
                flexShrink: 0,
              }}
            >
              {community.name[0].toUpperCase()}
            </div>
            <div>
              <h1 style={{ fontFamily: "DM Serif Display, serif", fontSize: "20px", margin: 0 }}>
                r/{community.name}
              </h1>
              <p style={{ fontSize: "12px", color: "#6b6b78", margin: "2px 0 0" }}>
                {community.description}
              </p>
            </div>
          </div>
        </div>
      )}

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
          marginBottom: "16px",
          padding: 0,
          fontFamily: "Inter, sans-serif",
        }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <polyline points="15 18 9 12 15 6" />
        </svg>
        Back to all posts
      </button>

      {loadingPosts ? (
        <div style={{ color: "#6b6b78", fontSize: "13px" }}>Loading…</div>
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
              <p style={{ fontSize: "14px" }}>No posts in this community yet.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
