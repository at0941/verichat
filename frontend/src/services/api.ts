/**
 * API service layer — all data operations go through here.
 *
 * Posts, comments and communities are still MOCKED until their backend
 * endpoints exist. Real calls go through ./http (apiFetch); users and auth
 * already do (see ./users and ./auth).
 */

import type {
  Post,
  Comment,
  Community,
  User,
  SortOrder,
} from "../types";
import { MOCK_POSTS, MOCK_COMMUNITIES, MOCK_USERS, MOCK_COMMENTS } from "./mockData";
import { fetchUser as fetchApiUser } from "./users";

/** Who is creating content. TODO: drop once the backend sets the author from the session. */
export type Author = Pick<User, "id" | "username">;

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
  if (sort === "top") posts.sort((a, b) => netScore(b) - netScore(a));
  if (sort === "hot") posts.sort((a, b) => hotScore(b) - hotScore(a));
  if (sort === "rising") posts.sort((a, b) => risingScore(b) - risingScore(a));
  return posts;
}

export async function fetchPost(postId: string): Promise<Post | null> {
  // Real: GET /api/posts/:id
  await delay(200);
  return MOCK_POSTS.find((p) => p.id === postId) ?? null;
}

export async function createPost(
  data: Pick<Post, "title" | "body" | "url" | "communityId">,
  user: Author | null
): Promise<Post> {
  // Real: POST /api/posts
  await delay(400);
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
  parentId: string | null = null,
  user: Author | null = null
): Promise<Comment> {
  // Real: POST /api/posts/:id/comments
  await delay(300);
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

// --- Search ---

export interface SearchResults {
  communities: Community[];
  posts: Post[];
}

/**
 * Case-insensitive search over communities and posts. Every word in the query
 * must match somewhere; title and name matches rank above body matches.
 */
export async function searchContent(query: string): Promise<SearchResults> {
  // Real: GET /api/search?q=...
  await delay(120);
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return { communities: [], posts: [] };

  const communities = rank(MOCK_COMMUNITIES, terms, (c) => [c.name, c.description]);
  const posts = rank(
    MOCK_POSTS.filter((p) => !p.removed),
    terms,
    (p) => [p.title, `${p.body} ${p.communityName} ${p.authorUsername}`]
  );
  return { communities, posts };
}

/** Keep items where every term appears in `primary` or `secondary`; primary hits score higher. */
function rank<T>(items: T[], terms: string[], fields: (item: T) => [string, string]): T[] {
  return items
    .map((item) => {
      const [primary, secondary] = fields(item).map((f) => f.toLowerCase());
      let score = 0;
      for (const term of terms) {
        if (primary.includes(term)) score += 3;
        else if (secondary.includes(term)) score += 1;
        else return null;
      }
      return { item, score };
    })
    .filter((r): r is { item: T; score: number } => r !== null)
    .sort((a, b) => b.score - a.score)
    .map((r) => r.item);
}

// --- Users ---

export async function fetchUser(userId: string): Promise<User | null> {
  const result = await fetchApiUser(userId);
  if (result.data) return result.data;
  // TODO: remove once posts come from the API. Mock posts are authored by
  // mock users ("u1", ...) who don't exist in the database.
  return MOCK_USERS.find((u) => u.id === userId) ?? null;
}

// --- Helpers ---

function netScore(post: Post): number {
  return post.upvotes - post.downvotes;
}

/** Reddit-style: log of the score plus a recency bonus, so new popular posts outrank old ones. */
function hotScore(post: Post): number {
  const score = netScore(post);
  const order = Math.log10(Math.max(Math.abs(score), 1));
  const sign = score > 0 ? 1 : score < 0 ? -1 : 0;
  const epoch = new Date(post.createdAt).getTime() / 1000 - 1704067200;
  return sign * order + epoch / 45000;
}

/** Votes per hour with gravity (Hacker News style): favours young posts gaining votes quickly. */
function risingScore(post: Post): number {
  const ageHours = Math.max(0, (Date.now() - new Date(post.createdAt).getTime()) / 3_600_000);
  return netScore(post) / Math.pow(ageHours + 2, 1.5);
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
