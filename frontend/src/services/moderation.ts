/**
 * Moderation service — admin-only content removal.
 * Real backend: DELETE /api/posts/:id, DELETE /api/comments/:id
 * The server should soft-delete (set removed=true) rather than hard-delete
 * so audit trails are preserved.
 */

import { MOCK_POSTS, MOCK_COMMENTS } from "./mockData";

export async function removePost(postId: string): Promise<void> {
  // Real: DELETE /api/posts/:id  (or PATCH with { removed: true })
  await delay(300);
  const post = MOCK_POSTS.find((p) => p.id === postId);
  if (!post) return;
  post.removed = true;
  post.removedAt = new Date().toISOString();
}

export async function removeComment(commentId: string): Promise<void> {
  // Real: DELETE /api/comments/:id
  await delay(300);
  const comment = MOCK_COMMENTS.find((c) => c.id === commentId);
  if (!comment) return;
  comment.removed = true;
  comment.removedAt = new Date().toISOString();
}

export async function restorePost(postId: string): Promise<void> {
  // Real: PATCH /api/posts/:id { removed: false }
  await delay(300);
  const post = MOCK_POSTS.find((p) => p.id === postId);
  if (!post) return;
  post.removed = false;
  post.removedAt = undefined;
}

export async function restoreComment(commentId: string): Promise<void> {
  // Real: PATCH /api/comments/:id { removed: false }
  await delay(300);
  const comment = MOCK_COMMENTS.find((c) => c.id === commentId);
  if (!comment) return;
  comment.removed = false;
  comment.removedAt = undefined;
}

function delay(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
