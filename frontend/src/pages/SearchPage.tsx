import { useEffect, useState } from "react";
import { searchContent, type SearchResults } from "../services/api";
import { fetchCommunities } from "../services/communities";
import PostList from "../components/PostList";
import SidebarLayout from "../components/SidebarLayout";
import { CommunitiesCard, CommunityIcon, FactCheckCard, formatNum } from "../components/SidebarCards";
import type { Community, Page } from "../types";

interface Props {
  query: string;
  onNavigate: (page: Page) => void;
  onAuthRequired: () => void;
}

export default function SearchPage({ query, onNavigate, onAuthRequired }: Props) {
  const [results, setResults] = useState<SearchResults | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [allCommunities, setAllCommunities] = useState<Community[]>([]);

  useEffect(() => {
    let cancelled = false;
    setResults(null);
    setError(null);
    searchContent(query).then((r) => {
      if (!cancelled) setResults(r);
    }).catch(err => {
      if (!cancelled) {
        setError(err instanceof Error ? err.message : "Couldn't search posts.");
        setResults({ communities: [], posts: [] });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [query]);

  useEffect(() => {
    fetchCommunities().then(setAllCommunities);
  }, []);

  const total = results ? results.posts.length + results.communities.length : 0;

  return (
    <SidebarLayout
      sidebar={
        <>
          <CommunitiesCard communities={allCommunities} onNavigate={onNavigate} />
          <FactCheckCard />
        </>
      }
    >
      <div style={{ marginBottom: "14px" }}>
        <h1 style={{ fontFamily: "DM Serif Display, serif", fontSize: "22px", fontWeight: 400, margin: 0 }}>
          Results for “{query}”
        </h1>
        <p style={{ fontSize: "12px", color: "#6b6b78", margin: "2px 0 0", fontFamily: "JetBrains Mono, monospace" }}>
          {results ? `${total} result${total === 1 ? "" : "s"}` : "Searching…"}
        </p>
      </div>

      {results && results.communities.length > 0 && (
        <section style={{ marginBottom: "18px" }}>
          <h2 style={sectionTitle}>Communities</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "8px" }}>
            {results.communities.map((c) => (
              <button
                key={c.id}
                onClick={() => onNavigate({ name: "community", communityId: c.id })}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  padding: "10px 12px",
                  background: "var(--card)",
                  border: "1px solid var(--border)",
                  borderRadius: "8px",
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <CommunityIcon community={c} size={32} />
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: "13px", fontWeight: 600, color: "var(--foreground)" }}>
                    r/{c.name}
                  </span>
                  <span style={{ fontSize: "10px", color: "#6b6b78", fontFamily: "JetBrains Mono, monospace" }}>
                    {formatNum(c.memberCount)} members
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section>
        {results && results.communities.length > 0 && <h2 style={sectionTitle}>Posts</h2>}
        <PostList
          posts={results?.posts ?? []}
          loading={!results}
          error={error}
          onNavigate={onNavigate}
          onAuthRequired={onAuthRequired}
          emptyMessage={`No posts match “${query}”. Try fewer or different words.`}
        />
      </section>
    </SidebarLayout>
  );
}

const sectionTitle: React.CSSProperties = {
  fontSize: "11px",
  fontWeight: 600,
  color: "#6b6b78",
  textTransform: "uppercase",
  letterSpacing: "0.06em",
  margin: "0 0 8px",
};
