/**
 * Posts API (backend: core/views/posts.py).
 *
 * toPost() is the single place the API's post shape is converted to the
 * frontend `Post` type. Fact-check badges are attached here too, so every
 * post a page receives already has its `factCheck`.
 */

import type { ApiPost, ApiPostPage, ApiResult, ApiVoteTotals, Post, SortOrder } from "../types";
import { attachFactChecks, fetchFactCheck, toFactCheckResult } from "./factChecks";
import { apiFetch } from "./http";

const DELETED_AUTHOR = "[deleted]";

export function toPost(api: ApiPost): Post {
  return {
    id: String(api.id),
    title: api.title,
    body: api.body,
    url: api.url || undefined,
    communityId: String(api.communityId),
    communityName: api.communityName,
    authorId: api.authorId === null ? "" : String(api.authorId),
    authorUsername: api.authorUsername ?? DELETED_AUTHOR,
    upvotes: api.upvotes,
    downvotes: api.downvotes,
    userVote: api.userVote,
    commentCount: api.commentCount,
    factCheck: null, // filled in by attachFactChecks()
    factCheckId: api.factCheckId === null ? null : String(api.factCheckId),
    createdAt: api.createdAt,
    isPinned: api.isPinned,
    removed: api.removed,
    removedAt: api.removedAt ?? undefined,
  };
}

export interface FeedQuery {
  sort: SortOrder;
  communityId?: string;
  authorId?: string;
  /** Search words; only posts matching every one are returned. */
  query?: string;
}

export interface PostPage {
  posts: Post[];
  hasMore: boolean;
  /** The moment this browse is sorted as of; pass it back for the next page. */
  asOf: string;
}

/**
 * One page of the feed. Leave `asOf` out for page 1; for later pages pass the
 * `asOf` page 1 returned, so the order stays put while the user scrolls.
 */
export async function fetchPostPage(
  query: FeedQuery,
  page = 1,
  asOf?: string,
  pageSize?: number
): Promise<ApiResult<PostPage>> {
  const params = new URLSearchParams({ sort: query.sort, page: String(page) });
  if (query.communityId) params.set("community", query.communityId);
  if (query.authorId) params.set("author", query.authorId);
  if (query.query) params.set("q", query.query);
  if (asOf) params.set("asOf", asOf);
  if (pageSize) params.set("pageSize", String(pageSize));

  const result = await apiFetch<ApiPostPage>(`/api/posts/?${params}`);
  if (result.error) return result;
  const posts = await attachFactChecks(result.data.results.map(toPost));
  return { data: { posts, hasMore: result.data.next !== null, asOf: result.data.asOf }, error: null };
}

/** A post with its full fact-check (explanation included), or null if it doesn't exist or was removed. */
export async function fetchPost(postId: string): Promise<Post | null> {
  const result = await apiFetch<ApiPost>(`/api/posts/${encodeURIComponent(postId)}/`);
  if (result.error) {
    if (result.error.code === "404") return null;
    throw new Error(result.error.message);
  }
  const post = toPost(result.data);
  if (!post.factCheckId) return post;
  const check = await fetchFactCheck(post.factCheckId);
  return check ? { ...post, factCheck: toFactCheckResult(check) } : post;
}

export interface NewPost {
  title: string;
  body: string;
  url?: string;
  communityId: string;
}

/** Create a post as the signed-in user. Field errors come back keyed title/body/url/communityId. */
export async function createPost(data: NewPost): Promise<ApiResult<Post>> {
  const result = await apiFetch<ApiPost>("/api/posts/", {
    method: "POST",
    json: { title: data.title, body: data.body, url: data.url ?? "", communityId: Number(data.communityId) },
  });
  if (result.error) return result;
  const [post] = await attachFactChecks([toPost(result.data)]);
  return { data: post, error: null };
}

/** Set the signed-in user's vote (0 clears it); returns the post's new totals. */
export async function votePost(postId: string, direction: 1 | -1 | 0): Promise<ApiResult<ApiVoteTotals>> {
  return apiFetch<ApiVoteTotals>(`/api/posts/${encodeURIComponent(postId)}/vote/`, {
    method: "POST",
    json: { direction },
  });
}

/** Remove a post (soft delete): its author or an admin. */
export async function removePost(postId: string): Promise<ApiResult<null>> {
  return apiFetch<null>(`/api/posts/${encodeURIComponent(postId)}/`, { method: "DELETE" });
}

/** Restore a removed post: admins only. */
export async function restorePost(postId: string): Promise<ApiResult<null>> {
  const result = await apiFetch<ApiPost>(`/api/posts/${encodeURIComponent(postId)}/`, {
    method: "PATCH",
    json: { removed: false },
  });
  return result.error ? result : { data: null, error: null };
}
