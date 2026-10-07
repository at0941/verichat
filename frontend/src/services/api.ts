/**
 * API service layer — all data operations go through here.
 * Swap mock implementations for real fetch() calls when a backend is ready.
 * Shape every function to match the expected API contract.
 */

import type {
  Post,
  Comment,
  Community,
  User,
  SortOrder,
  ApiResult,
} from "../types";
import { MOCK_POSTS, MOCK_COMMUNITIES, MOCK_USERS, MOCK_COMMENTS } from "./mockData";

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "";

// When BASE_URL is set, use real fetch. Otherwise fall through to mocks.
async function request<T>(
  path: string,
  options?: RequestInit
): Promise<ApiResult<T>> {
  if (!BASE_URL) {
    // Mock path — handled by callers
    return { data: null as T, error: null };
  }
  try {
    const res = await fetch(`${BASE_URL}${path}`, {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${localStorage.getItem("auth_token") ?? ""}`,
      },
      ...options,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ message: res.statusText }));
      return { data: null, error: { code: String(res.status), message: err.message } };
    }
    const data = await res.json();
    return { data, error: null };
  } catch (e) {
    return { data: null, error: { code: "NETWORK_ERROR", message: String(e) } };
  }
}

// --- Posts ---

export async function fetchPosts(
  sort: SortOrder = "hot",
  communityId?: string
): Promise<Post[]> {
  // Real: GET /api/posts?sort=hot&community=...
  await delay(300);
  let posts = [...MOCK_POSTS];
  if (communityId) posts = posts.filter((p) => p.communityId === communityId);
  if (sort === "new") posts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (sort === "top") posts.sort((a, b) => b.upvotes - a.upvotes);
  if (sort === "hot") posts.sort((a, b) => hotScore(b) - hotScore(a));
  return posts;
}

export async function fetchPost(postId: string): Promise<Post | null> {
  // Real: GET /api/posts/:id
  await delay(200);
  return MOCK_POSTS.find((p) => p.id === postId) ?? null;
}

export async function createPost(
  data: Pick<Post, "title" | "body" | "url" | "communityId">
): Promise<Post> {
  // Real: POST /api/posts
  await delay(400);
  const user = currentUser();
  const community = MOCK_COMMUNITIES.find((c) => c.id === data.communityId);
  const post: Post = {
    id: generateId(),
    title: sanitize(data.title),
    body: sanitize(data.body),
    url: data.url,
    communityId: data.communityId,
    communityName: community?.name ?? "general",
    authorId: user?.id ?? "anon",
    authorUsername: user?.username ?? "anon",
    upvotes: 1,
    downvotes: 0,
    userVote: 1,
    commentCount: 0,
    factCheck: null,
    createdAt: new Date().toISOString(),
  };
  MOCK_POSTS.unshift(post);
  return post;
}

export async function votePost(
  postId: string,
  vote: 1 | -1 | 0
): Promise<void> {
  // Real: POST /api/posts/:id/vote { direction: 1 | -1 | 0 }
  await delay(100);
  const post = MOCK_POSTS.find((p) => p.id === postId);
  if (!post) return;
  if (post.userVote === 1) post.upvotes--;
  if (post.userVote === -1) post.downvotes--;
  post.userVote = vote;
  if (vote === 1) post.upvotes++;
  if (vote === -1) post.downvotes++;
}

// --- Comments ---

export async function fetchComments(postId: string): Promise<Comment[]> {
  // Real: GET /api/posts/:id/comments
  await delay(200);
  return MOCK_COMMENTS.filter((c) => c.postId === postId);
}

export async function createComment(
  postId: string,
  body: string,
  parentId: string | null = null
): Promise<Comment> {
  // Real: POST /api/posts/:id/comments
  await delay(300);
  const user = currentUser();
  const comment: Comment = {
    id: generateId(),
    postId,
    authorId: user?.id ?? "anon",
    authorUsername: user?.username ?? "anon",
    body: sanitize(body),
    upvotes: 1,
    downvotes: 0,
    userVote: 1,
    createdAt: new Date().toISOString(),
    parentId,
  };
  MOCK_COMMENTS.push(comment);
  const post = MOCK_POSTS.find((p) => p.id === postId);
  if (post) post.commentCount++;
  return comment;
}

export async function voteComment(
  commentId: string,
  vote: 1 | -1 | 0
): Promise<void> {
  // Real: POST /api/comments/:id/vote
  await delay(100);
  const comment = MOCK_COMMENTS.find((c) => c.id === commentId);
  if (!comment) return;
  if (comment.userVote === 1) comment.upvotes--;
  if (comment.userVote === -1) comment.downvotes--;
  comment.userVote = vote;
  if (vote === 1) comment.upvotes++;
  if (vote === -1) comment.downvotes++;
}

// --- Communities ---

export async function fetchCommunities(): Promise<Community[]> {
  // Real: GET /api/communities
  await delay(150);
  return [...MOCK_COMMUNITIES];
}

// --- Users ---

export async function fetchUser(userId: string): Promise<User | null> {
  // Real: GET /api/users/:id
  await delay(150);
  return MOCK_USERS.find((u) => u.id === userId) ?? null;
}

// --- Helpers ---

function hotScore(post: Post): number {
  const score = post.upvotes - post.downvotes;
  const order = Math.log10(Math.max(Math.abs(score), 1));
  const sign = score > 0 ? 1 : score < 0 ? -1 : 0;
  const epoch = new Date(post.createdAt).getTime() / 1000 - 1704067200;
  return sign * order + epoch / 45000;
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function generateId(): string {
  return Math.random().toString(36).slice(2, 10);
}

function sanitize(text: string): string {
  return text
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/&(?!amp;|lt;|gt;)/g, "&amp;");
}

function currentUser(): User | null {
  const id = localStorage.getItem("user_id");
  return id ? MOCK_USERS.find((u) => u.id === id) ?? null : null;
}

void request; // suppress unused warning until real API is wired
