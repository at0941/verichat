import {
  createContext,
  useContext,
  useRef,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import type { Post, Comment, SortOrder } from "../types";
import {
  fetchPosts,
  fetchPost,
  createPost,
  votePost,
  fetchComments,
  createComment,
  voteComment,
} from "../services/api";
import { checkFacts } from "../services/factChecker";
import { useAuth } from "./AuthContext";

interface PostsContextValue {
  posts: Post[];
  loadingPosts: boolean;
  loadPosts: (sort?: SortOrder, communityId?: string) => Promise<void>;
  getPost: (id: string) => Promise<Post | null>;
  submitPost: (data: Pick<Post, "title" | "body" | "url" | "communityId">) => Promise<Post>;
  castVote: (postId: string, vote: 1 | -1 | 0) => Promise<void>;
  getComments: (postId: string) => Promise<Comment[]>;
  addComment: (postId: string, body: string, parentId?: string | null) => Promise<Comment>;
  castCommentVote: (commentId: string, vote: 1 | -1 | 0) => Promise<void>;
  updatePost: (post: Post) => void;
}

const noOp = async () => {};
const POSTS_FALLBACK: PostsContextValue = {
  posts: [],
  loadingPosts: false,
  loadPosts: noOp,
  getPost: async () => null,
  submitPost: () => Promise.reject(new Error("PostsProvider not mounted")),
  castVote: noOp,
  getComments: async () => [],
  addComment: () => Promise.reject(new Error("PostsProvider not mounted")),
  castCommentVote: noOp,
  updatePost: () => {},
};

const PostsContext = createContext<PostsContextValue>(POSTS_FALLBACK);

export function PostsProvider({ children }: { children: ReactNode }) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const { user } = useAuth();

  // Only the latest loadPosts call may update state, so switching sort or
  // community quickly never shows an older, slower response.
  const latestLoad = useRef(0);

  const loadPosts = useCallback(async (sort: SortOrder = "hot", communityId?: string) => {
    const requestId = ++latestLoad.current;
    setLoadingPosts(true);
    const data = await fetchPosts(sort, communityId);
    if (requestId !== latestLoad.current) return;
    setPosts(data);
    setLoadingPosts(false);
  }, []);

  const getPost = useCallback(async (id: string): Promise<Post | null> => {
    return fetchPost(id);
  }, []);

  const submitPost = useCallback(
    async (data: Pick<Post, "title" | "body" | "url" | "communityId">): Promise<Post> => {
      const post = await createPost(data, user);

      // Immediately mark as PENDING
      const pendingPost = { ...post, factCheck: { verdict: "PENDING" as const, confidence: 0, explanation: "", checkedAt: "" } };
      setPosts((prev) => [pendingPost, ...prev]);

      // Run fact check async — update the post when it resolves
      checkFacts({ title: post.title, body: post.body })
        .then((result) => {
          const verified: Post = { ...post, factCheck: result };
          setPosts((prev) => prev.map((p) => (p.id === post.id ? verified : p)));
        })
        .catch(() => {
          // Fact check failed — clear pending state
          setPosts((prev) =>
            prev.map((p) =>
              p.id === post.id ? { ...p, factCheck: { verdict: "NONE" as const, confidence: 0, explanation: "", checkedAt: "" } } : p
            )
          );
        });

      return pendingPost;
    },
    [user]
  );

  const castVote = useCallback(async (postId: string, vote: 1 | -1 | 0) => {
    await votePost(postId, vote);
    setPosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;
        let up = p.upvotes;
        let down = p.downvotes;
        if (p.userVote === 1) up--;
        if (p.userVote === -1) down--;
        if (vote === 1) up++;
        if (vote === -1) down++;
        return { ...p, userVote: vote, upvotes: up, downvotes: down };
      })
    );
  }, []);

  const getComments = useCallback((postId: string) => fetchComments(postId), []);

  const addComment = useCallback(
    (postId: string, body: string, parentId: string | null = null) =>
      createComment(postId, body, parentId, user),
    [user]
  );

  const castCommentVote = useCallback(
    (commentId: string, vote: 1 | -1 | 0) => voteComment(commentId, vote),
    []
  );

  const updatePost = useCallback((post: Post) => {
    setPosts((prev) => prev.map((p) => (p.id === post.id ? post : p)));
  }, []);

  return (
    <PostsContext.Provider
      value={{
        posts,
        loadingPosts,
        loadPosts,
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
