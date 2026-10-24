import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import type { Post, Comment, SortOrder } from "../types";
import { createComment, fetchComments, voteComment } from "../services/comments";
import { DEFAULT_POLL_MS, fetchFactCheckSummaries, isCheckPending, toFactCheckResult } from "../services/factChecks";
import { createPost, fetchPost, fetchPostPage, votePost, type FeedQuery, type NewPost } from "../services/posts";

interface PostsContextValue {
  posts: Post[];
  loadingPosts: boolean;
  /** Whether the feed has more pages to fetch with loadMore(). */
  hasMore: boolean;
  loadingMore: boolean;
  postsError: string | null;
  loadPosts: (sort?: SortOrder, communityId?: string) => Promise<void>;
  /** Fetch the next page of the current feed and append it (infinite scroll). */
  loadMore: () => Promise<void>;
  getPost: (id: string) => Promise<Post | null>;
  /** Create a post; rejects with an Error whose message is fit to show the user. */
  submitPost: (data: NewPost) => Promise<Post>;
  /** Vote on a post; resolves to its new totals, or null if the vote didn't go through. */
  castVote: (postId: string, vote: 1 | -1 | 0) => Promise<VoteTotals | null>;
  getComments: (postId: string) => Promise<Comment[]>;
  /** Comment on a post; rejects with an Error whose message is fit to show the user. */
  addComment: (postId: string, body: string, parentId?: string | null) => Promise<Comment>;
  /** Vote on a comment; resolves to its new totals, or null if the vote didn't go through. */
  castCommentVote: (commentId: string, vote: 1 | -1 | 0) => Promise<VoteTotals | null>;
  updatePost: (post: Post) => void;
}

type VoteTotals = Pick<Post, "upvotes" | "downvotes" | "userVote">;

const noOp = async () => {};
const POSTS_FALLBACK: PostsContextValue = {
  posts: [],
  loadingPosts: false,
  hasMore: false,
  loadingMore: false,
  postsError: null,
  loadPosts: noOp,
  loadMore: noOp,
  getPost: async () => null,
  submitPost: () => Promise.reject(new Error("PostsProvider not mounted")),
  castVote: async () => null,
  getComments: async () => [],
  addComment: () => Promise.reject(new Error("PostsProvider not mounted")),
  castCommentVote: async () => null,
  updatePost: () => {},
};

const PostsContext = createContext<PostsContextValue>(POSTS_FALLBACK);

/** The feed being browsed: what was asked for, how far it has got, and the moment it's sorted as of. */
interface Browse {
  id: number;
  query: FeedQuery;
  nextPage: number;
  asOf?: string;
  hasMore?: boolean;
}

export function PostsProvider({ children }: { children: ReactNode }) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [postsError, setPostsError] = useState<string | null>(null);

  // Only the latest browse may update state, so switching sort or community
  // quickly never shows an older, slower response or appends to the wrong feed.
  const browse = useRef<Browse>({ id: 0, query: { sort: "hot" }, nextPage: 1 });
  const fetchingMore = useRef(false);

  const loadPosts = useCallback(async (sort: SortOrder = "hot", communityId?: string) => {
    const current: Browse = { id: browse.current.id + 1, query: { sort, communityId }, nextPage: 1 };
    browse.current = current;
    fetchingMore.current = false;
    setLoadingPosts(true);
    setLoadingMore(false);
    setPostsError(null);
    setPosts([]);
    setHasMore(false);

    const result = await fetchPostPage(current.query);
    if (browse.current !== current) return;
    if (result.error) {
      setPostsError(result.error.message);
      setHasMore(false);
    } else {
      current.nextPage = 2;
      current.asOf = result.data.asOf;
      current.hasMore = result.data.hasMore;
      setPosts(result.data.posts);
      setHasMore(result.data.hasMore);
    }
    setLoadingPosts(false);
  }, []);

  const loadMore = useCallback(async () => {
    const current = browse.current;
    if (fetchingMore.current || !current.asOf || !current.hasMore) return;
    fetchingMore.current = true;
    setLoadingMore(true);
    setPostsError(null);

    const result = await fetchPostPage(current.query, current.nextPage, current.asOf);
    if (browse.current !== current) return;
    fetchingMore.current = false;
    setLoadingMore(false);
    if (result.error) {
      setPostsError(result.error.message);
      return;
    }
    current.nextPage += 1;
    current.hasMore = result.data.hasMore;
    setHasMore(result.data.hasMore);
    // Also avoid duplicates if an item was inserted locally after submitting it.
    setPosts((prev) => {
      const shown = new Set(prev.map((p) => p.id));
      return [...prev, ...result.data.posts.filter((p) => !shown.has(p.id))];
    });
  }, []);

  // Keep asking about fact-checks still running until they finish, so the
  // "Checking…" badges turn into verdicts without a refresh.
  // pollTick re-arms the timer when a poll comes back with the same checks still pending.
  const [pollTick, setPollTick] = useState(0);
  const pendingCheckIds = [...new Set(posts.filter(isCheckPending).map((p) => p.factCheckId!))].sort().join(",");
  useEffect(() => {
    if (!pendingCheckIds) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const summaries = await fetchFactCheckSummaries(pendingCheckIds.split(","));
      if (cancelled) return;
      setPosts((prev) =>
        prev.map((p) => {
          const summary = p.factCheckId ? summaries.get(p.factCheckId) : undefined;
          return summary ? { ...p, factCheck: toFactCheckResult(summary) } : p;
        })
      );
      setPollTick((t) => t + 1);
    }, DEFAULT_POLL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pendingCheckIds, pollTick]);

  const getPost = useCallback((id: string) => fetchPost(id), []);

  const submitPost = useCallback(async (data: NewPost): Promise<Post> => {
    const result = await createPost(data);
    if (result.error) {
      const fields = result.error.fields;
      throw new Error(fields ? Object.values(fields)[0] : result.error.message);
    }
    setPosts((prev) => [result.data, ...prev]);
    return result.data;
  }, []);

  const castVote = useCallback(async (postId: string, vote: 1 | -1 | 0): Promise<VoteTotals | null> => {
    const result = await votePost(postId, vote);
    if (result.error) return null;
    const totals = result.data;
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, ...totals } : p)));
    return totals;
  }, []);

  const getComments = useCallback((postId: string) => fetchComments(postId), []);

  const addComment = useCallback(async (postId: string, body: string, parentId: string | null = null) => {
    const result = await createComment(postId, body, parentId);
    if (result.error) {
      const fields = result.error.fields;
      throw new Error(fields ? Object.values(fields)[0] : result.error.message);
    }
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, commentCount: p.commentCount + 1 } : p)));
    return result.data;
  }, []);

  const castCommentVote = useCallback(async (commentId: string, vote: 1 | -1 | 0): Promise<VoteTotals | null> => {
    const result = await voteComment(commentId, vote);
    return result.error ? null : result.data;
  }, []);

  const updatePost = useCallback((post: Post) => {
    setPosts((prev) => prev.map((p) => (p.id === post.id ? post : p)));
  }, []);

  return (
    <PostsContext.Provider
      value={{
        posts,
        loadingPosts,
        hasMore,
        loadingMore,
        postsError,
        loadPosts,
        loadMore,
        getPost,
        submitPost,
        castVote,
        getComments,
        addComment,
        castCommentVote,
        updatePost,
      }}
    >
      {children}
    </PostsContext.Provider>
  );
}

export function usePosts(): PostsContextValue {
  return useContext(PostsContext);
}
