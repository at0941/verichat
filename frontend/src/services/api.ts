/**
 * API service layer for what doesn't have its own module yet.
 *
 * Comments are still MOCKED until their backend endpoints exist. Posts,
 * communities, users and auth go through ./http (apiFetch) in ./posts,
 * ./communities, ./users and ./auth.
 */

import type { Post, Comment, Community, User } from "../types";
import { fetchCommunities } from "./communities";
import { MOCK_POSTS, MOCK_USERS, MOCK_COMMENTS } from "./mockData";
import { fetchPostPage } from "./posts";
import { fetchUser as fetchApiUser } from "./users";

/** Who is creating content. TODO: drop once the backend sets the author from the session. */
export type Author = Pick<User, "id" | "username">;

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

// --- Search ---

export interface SearchResults {
  communities: Community[];
  posts: Post[];
}

const SEARCH_POST_LIMIT = 50;

/**
 * Case-insensitive search over communities and posts. Every word in the query
 * must match somewhere; title and name matches rank above body matches. The
 * server narrows posts to those matching every word (?q=); ranking is done here.
 */
export async function searchContent(query: string): Promise<SearchResults> {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return { communities: [], posts: [] };

  const [allCommunities, page] = await Promise.all([
    fetchCommunities(),
    fetchPostPage({ sort: "top", query: terms.join(" ") }, 1, undefined, SEARCH_POST_LIMIT),
  ]);
  const communities = rank(allCommunities, terms, (c) => [c.name, c.description]);
  const posts = rank(page.data?.posts ?? [], terms, (p) => [
    p.title,
    `${p.body} ${p.communityName} ${p.authorUsername}`,
  ]);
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
  // TODO: remove once comments come from the API. Mock comments are authored
  // by mock users ("u1", ...) who don't exist in the database.
  return MOCK_USERS.find((u) => u.id === userId) ?? null;
}

// --- Helpers ---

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
