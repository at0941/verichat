/**
 * Comments API (backend: core/views/comments.py).
 *
 * toComment() is the single place the API's comment shape is converted to the
 * frontend `Comment` type.
 */

import type { ApiComment, ApiResult, ApiVoteTotals, Comment } from "../types";
import { apiFetch } from "./http";

const DELETED_AUTHOR = "[deleted]";

/** The backend's limit on a comment's length (core/models/comment.py). */
export const COMMENT_MAX_LENGTH = 300;

export function toComment(api: ApiComment): Comment {
  return {
    id: String(api.id),
    postId: String(api.postId),
    authorId: api.authorId === null ? "" : String(api.authorId),
    authorUsername: api.authorUsername ?? DELETED_AUTHOR,
    body: api.body,
    upvotes: api.upvotes,
    downvotes: api.downvotes,
    userVote: api.userVote,
    createdAt: api.createdAt,
    parentId: api.parentId === null ? null : String(api.parentId),
    removed: api.removed,
    removedAt: api.removedAt ?? undefined,
  };
}

/** A post's whole thread, oldest first. Empty if it can't be fetched. */
export async function fetchComments(postId: string): Promise<Comment[]> {
  const result = await apiFetch<ApiComment[]>(`/api/posts/${encodeURIComponent(postId)}/comments/`);
  if (result.error) throw new Error(result.error.message);
  return result.data.map(toComment);
}

/** Comment on a post as the signed-in user, or reply to `parentId`. */
export async function createComment(
  postId: string,
  body: string,
  parentId: string | null = null
): Promise<ApiResult<Comment>> {
  const result = await apiFetch<ApiComment>(`/api/posts/${encodeURIComponent(postId)}/comments/`, {
    method: "POST",
    json: { body, parentId: parentId === null ? null : Number(parentId) },
  });
  return result.error ? result : { data: toComment(result.data), error: null };
}

/** Set the signed-in user's vote on a comment (0 clears it); returns its new totals. */
export async function voteComment(commentId: string, direction: 1 | -1 | 0): Promise<ApiResult<ApiVoteTotals>> {
  return apiFetch<ApiVoteTotals>(`/api/comments/${encodeURIComponent(commentId)}/vote/`, {
    method: "POST",
    json: { direction },
  });
}

/** Remove a comment (soft delete): its author or an admin. */
export async function removeComment(commentId: string): Promise<ApiResult<null>> {
  return apiFetch<null>(`/api/comments/${encodeURIComponent(commentId)}/`, { method: "DELETE" });
}

/** Restore a removed comment: admins only. Returns it with its body back. */
export async function restoreComment(commentId: string): Promise<ApiResult<Comment>> {
  const result = await apiFetch<ApiComment>(`/api/comments/${encodeURIComponent(commentId)}/`, {
    method: "PATCH",
    json: { removed: false },
  });
  return result.error ? result : { data: toComment(result.data), error: null };
}
