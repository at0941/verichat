import { useEffect, useState } from "react";
import { usePosts } from "../context/PostsContext";
import { fetchCommunities } from "../services/api";
import PostList from "../components/PostList";
import SidebarLayout from "../components/SidebarLayout";
import SortBar, { useSortPreference } from "../components/SortBar";
import { CommunitiesCard, FactCheckCard, RulesCard } from "../components/SidebarCards";
import type { Page, Community } from "../types";

interface Props {
  onNavigate: (page: Page) => void;
  onAuthRequired: () => void;
}

export default function FeedPage({ onNavigate, onAuthRequired }: Props) {
  const { posts, loadingPosts, loadPosts } = usePosts();
  const [sort, setSort] = useSortPreference();
  const [communities, setCommunities] = useState<Community[]>([]);

  useEffect(() => {
    loadPosts(sort);
  }, [sort, loadPosts]);

  useEffect(() => {
    fetchCommunities().then(setCommunities);
  }, []);

  return (
    <SidebarLayout
      sidebar={
        <>
          <FactCheckCard />
          <CommunitiesCard communities={communities} onNavigate={onNavigate} />
          <RulesCard />
        </>
      }
    >
      <SortBar value={sort} onChange={setSort} />
      <PostList
        posts={posts}
        loading={loadingPosts}
        onNavigate={onNavigate}
        onAuthRequired={onAuthRequired}
        emptyMessage="No posts yet. Be the first to share something."
      />
    </SidebarLayout>
  );
}
