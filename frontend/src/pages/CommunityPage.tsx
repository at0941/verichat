import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { usePosts } from "../context/PostsContext";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../components/Toast";
import { fetchCommunityList, joinCommunity, leaveCommunity } from "../services/communities";
import PostList from "../components/PostList";
import SidebarLayout from "../components/SidebarLayout";
import SortBar, { useSortPreference } from "../components/SortBar";
import {
  CommunitiesCard,
  CommunityIcon,
  FactCheckCard,
  RulesCard,
  SidebarCard,
  formatNum,
} from "../components/SidebarCards";
import type { Page, Community, Post } from "../types";

interface Props {
  communityId: string;
  onNavigate: (page: Page) => void;
  onAuthRequired: () => void;
}

export default function CommunityPage({ communityId, onNavigate, onAuthRequired }: Props) {
  const { user } = useAuth();
  // Personal state and outstanding requests belong to this viewer and page.
  return (
    <CommunityPageContent
      key={`${user?.id ?? "anonymous"}:${communityId}`}
      {...{ communityId, onNavigate, onAuthRequired }}
    />
  );
}

function CommunityPageContent({ communityId, onNavigate, onAuthRequired }: Props) {
  const { posts, loadingPosts, loadPosts, loadMore, hasMore, loadingMore, postsError } = usePosts();
  const { user } = useAuth();
  const toast = useToast();
  const [sort, setSort] = useSortPreference();
  const [communities, setCommunities] = useState<Community[] | null>(null);
  const [communitiesError, setCommunitiesError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    loadPosts(sort, communityId);
  }, [sort, communityId, loadPosts]);

  // The keyed page reloads membership for each viewer and ignores departed requests.
  const active = useRef(false);
  const pending = useRef(false);
  useEffect(() => {
    active.current = true;
    let cancelled = false;
    setCommunitiesError(null);
    fetchCommunityList().then((result) => {
      if (cancelled) return;
      if (result.error) setCommunitiesError(result.error.message);
      else setCommunities(result.data);
    });
    return () => {
      cancelled = true;
      active.current = false;
    };
  }, [reload]);

  // The posts list is shared with the feed, so ignore anything from another
  // community while this page's request is still loading.
  const communityPosts = useMemo(() => posts.filter((p) => p.communityId === communityId), [posts, communityId]);
  const community = communities?.find((c) => c.id === communityId) ?? null;

  function handleCreatePost() {
    if (!user) return onAuthRequired();
    onNavigate({ name: "submit", communityId });
  }

  const [membershipPending, setMembershipPending] = useState(false);

  async function handleToggleMembership() {
    if (!user) return onAuthRequired();
    if (!community || pending.current) return;
    pending.current = true;
    setMembershipPending(true);
    const result = community.isMember ? await leaveCommunity(community.id) : await joinCommunity(community.id);
    if (!active.current) return;
    pending.current = false;
    setMembershipPending(false);
    if (result.error) {
      if (result.error.code === "401") {
        setCommunities((prev) => prev && prev.map((c) => ({ ...c, isMember: false })));
        onAuthRequired();
      }
      toast.show(result.error.message, "error");
      return;
    }
    // The server's count, not a local +1/-1, so other people's joins are reflected too.
    // Updating `communities` refreshes the header, About card and sidebar together.
    const { isMember, memberCount } = result.data;
    setCommunities((prev) => prev && prev.map((c) => (c.id === community.id ? { ...c, isMember, memberCount } : c)));
    toast.show(isMember ? `Joined r/${community.name}` : `Left r/${community.name}`, isMember ? "success" : "info");
  }

  if (communitiesError) {
    return (
      <div role="alert" className="community-page" style={{ maxWidth: "720px", margin: "0 auto", padding: "24px 16px" }}>
        <p>{communitiesError}</p>
        <button onClick={() => setReload((value) => value + 1)} style={primaryBtn}>Retry communities</button>
      </div>
    );
  }

  if (communities && !community) {
    return (
      <div style={{ maxWidth: "720px", margin: "0 auto", padding: "64px 16px", textAlign: "center" }}>
        <h1 style={{ fontFamily: "DM Serif Display, serif", fontSize: "22px", margin: "0 0 8px" }}>
          Community not found
        </h1>
        <p style={{ color: "#6b6b78", fontSize: "13px", margin: "0 0 20px" }}>
          It may have been renamed or removed.
        </p>
        <button onClick={() => onNavigate({ name: "feed" })} style={primaryBtn}>
          Back to all posts
        </button>
      </div>
    );
  }

  return (
    <div className="community-page">
      <SidebarLayout
        sidebar={
          <>
            {community && <AboutCard community={community} posts={communityPosts} onCreatePost={handleCreatePost} />}
            <CommunitiesCard communities={communities ?? []} activeId={communityId} onNavigate={onNavigate} />
            <FactCheckCard />
            <RulesCard />
          </>
        }
      >
        <button onClick={() => onNavigate({ name: "feed" })} style={backBtn}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="15 18 9 12 15 6" />
          </svg>
          All posts
        </button>

        {community ? (
          <CommunityHeader
            community={community}
            onCreatePost={handleCreatePost}
            onToggleMembership={handleToggleMembership}
            membershipPending={membershipPending}
          />
        ) : (
          <HeaderSkeleton />
        )}

        <SortBar
          value={sort}
          onChange={setSort}
          summary={loadingPosts ? undefined : `${communityPosts.length} post${communityPosts.length === 1 ? "" : "s"}`}
        />
        <PostList
          posts={communityPosts}
          loading={loadingPosts}
          error={postsError}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={loadMore}
          onNavigate={onNavigate}
          onAuthRequired={onAuthRequired}
          emptyMessage={`No posts in r/${community?.name ?? "this community"} yet. Start the conversation.`}
        />
      </SidebarLayout>
    </div>
  );
}

function CommunityHeader({
  community,
  onCreatePost,
  onToggleMembership,
  membershipPending,
}: {
  community: Community;
  onCreatePost: () => void;
  onToggleMembership: () => void;
  membershipPending: boolean;
}) {
  const membershipHelpId = useId();
  const membershipButton = useRef<HTMLButtonElement>(null);
  const restoreMembershipFocus = useRef(false);
  const wasMembershipPending = useRef(false);

  useEffect(() => {
    const completed = wasMembershipPending.current && !membershipPending;
    wasMembershipPending.current = membershipPending;
    if (!completed || !restoreMembershipFocus.current) return;
    // Native disabled buttons lose focus. Restore it unless the viewer moved
    // to another control while waiting; never steal that control's focus.
    if (document.activeElement === document.body) {
      membershipButton.current?.focus({ preventScroll: true });
    }
    restoreMembershipFocus.current = false;
  }, [membershipPending]);
  return (
    <div
      style={{
        background: "var(--card)",
        border: "1px solid var(--border)",
        borderRadius: "8px",
        overflow: "hidden",
        marginBottom: "12px",
      }}
    >
      <div
        style={{
          height: "64px",
          background: `linear-gradient(120deg, ${community.bannerColor}, ${community.bannerColor}66)`,
        }}
      />
      <div style={{ padding: "0 16px 14px", display: "flex", alignItems: "flex-end", gap: "14px", flexWrap: "wrap" }}>
        <div style={{ marginTop: "-24px", borderRadius: "50%", border: "3px solid var(--card)" }}>
          <CommunityIcon community={community} size={52} />
        </div>
        <div style={{ flex: "1 1 160px", minWidth: 0 }}>
          <h1 style={{ fontFamily: "DM Serif Display, serif", fontSize: "22px", fontWeight: 400, margin: "8px 0 0" }}>
            r/{community.name}
          </h1>
          <div style={{ fontSize: "11px", color: "#6b6b78", fontFamily: "JetBrains Mono, monospace" }}>
            {formatNum(community.memberCount)} members
          </div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          <button
            ref={membershipButton}
            onClick={() => {
              restoreMembershipFocus.current = document.activeElement === membershipButton.current;
              onToggleMembership();
            }}
            disabled={membershipPending}
            aria-pressed={community.isMember}
            aria-busy={membershipPending}
            aria-describedby={membershipHelpId}
            style={{ ...(community.isMember ? ghostBtn : primaryBtn), opacity: membershipPending ? 0.6 : 1 }}
          >
            {community.isMember ? "Joined" : "Join"}
          </button>
          <span id={membershipHelpId} className="sr-only">
            {community.isMember ? "Leave this community" : "Join this community"}
          </span>
          <span role="status" className="sr-only">
            {membershipPending ? "Updating membership…" : ""}
          </span>
          <button onClick={onCreatePost} style={community.isMember ? primaryBtn : ghostBtn}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            Post here
          </button>
        </div>
      </div>
      <p style={{ fontSize: "13px", color: "var(--secondary-foreground)", margin: 0, padding: "0 16px 14px" }}>
        {community.description}
      </p>
    </div>
  );
}

function AboutCard({
  community,
  posts,
  onCreatePost,
}: {
  community: Community;
  posts: Post[];
  onCreatePost: () => void;
}) {
  const verdicts = { VERIFIED: 0, INCORRECT: 0, UNVERIFIABLE: 0 };
  for (const p of posts) {
    const v = p.factCheck?.verdict;
    if (v === "VERIFIED" || v === "INCORRECT" || v === "UNVERIFIABLE") verdicts[v]++;
  }

  return (
    <SidebarCard title={`About r/${community.name}`}>
      <p style={{ fontSize: "12px", color: "var(--secondary-foreground)", lineHeight: 1.6, margin: "0 0 12px" }}>
        {community.description}
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px", marginBottom: "12px" }}>
        <Stat label="Members" value={formatNum(community.memberCount)} />
        <Stat
          label="Created"
          value={new Date(community.createdAt).toLocaleDateString("en-AU", { month: "short", year: "numeric" })}
        />
      </div>
      <div style={{ fontSize: "11px", color: "#6b6b78", marginBottom: "6px" }}>Fact-checks in this community</div>
      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "14px" }}>
        <VerdictCount color="#10b981" label="Verified" count={verdicts.VERIFIED} />
        <VerdictCount color="#ef4444" label="Disputed" count={verdicts.INCORRECT} />
        <VerdictCount color="#f59e0b" label="Unverifiable" count={verdicts.UNVERIFIABLE} />
      </div>
      <button onClick={onCreatePost} style={{ ...primaryBtn, width: "100%", justifyContent: "center" }}>
        Create post
      </button>
    </SidebarCard>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ background: "var(--secondary)", borderRadius: "6px", padding: "8px 10px" }}>
      <div style={{ fontSize: "14px", fontWeight: 600, color: "var(--foreground)" }}>{value}</div>
      <div style={{ fontSize: "10px", color: "#6b6b78", textTransform: "uppercase", letterSpacing: "0.05em" }}>
        {label}
      </div>
    </div>
  );
}

function VerdictCount({ color, label, count }: { color: string; label: string; count: number }) {
  return (
    <span
      style={{
        background: color + "18",
        color,
        border: `1px solid ${color}33`,
        borderRadius: "4px",
        padding: "2px 8px",
        fontSize: "11px",
        fontFamily: "JetBrains Mono, monospace",
      }}
    >
      {count} {label}
    </span>
  );
}

function HeaderSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">Loading community…</span>
      <div
        aria-hidden="true"
        style={{
          height: "150px",
          background: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "8px",
          marginBottom: "12px",
        }}
      />
    </div>
  );
}

const backBtn: CSSProperties = {
  background: "none",
  border: "none",
  cursor: "pointer",
  color: "#6b6b78",
  fontSize: "12px",
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  marginBottom: "10px",
  padding: 0,
  fontFamily: "Inter, sans-serif",
};

// The secondary action: "Joined" once you're in, or "Post here" until you join
const ghostBtn: CSSProperties = {
  minHeight: "44px",
  minWidth: "44px",
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  padding: "7px 14px",
  background: "transparent",
  color: "var(--foreground)",
  border: "1px solid var(--border)",
  borderRadius: "6px",
  cursor: "pointer",
  fontSize: "13px",
  fontWeight: 600,
  fontFamily: "Inter, sans-serif",
  whiteSpace: "nowrap",
};

const primaryBtn: CSSProperties = {
  minHeight: "44px",
  minWidth: "44px",
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  padding: "7px 14px",
  background: "#f59e0b",
  color: "#0d0d0f",
  border: "none",
  borderRadius: "6px",
  cursor: "pointer",
  fontSize: "13px",
  fontWeight: 600,
  fontFamily: "Inter, sans-serif",
  whiteSpace: "nowrap",
};
