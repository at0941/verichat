/**
 * Fact-check results (backend: core/views/fact_checks.py).
 *
 * Posts only carry a factCheckId; the badges for a whole page of the feed are
 * fetched in one request and attached here. toFactCheckResult() is the single
 * place the API's fact-check shape becomes the frontend's FactCheckResult.
 */

import type { ApiFactCheck, ApiFactCheckSummary, FactCheckResult, FactVerdict, Post } from "../types";
import { apiFetch } from "./http";

const MAX_IDS_PER_REQUEST = 50; // the backend's MAX_SUMMARY_IDS

/** How often to re-ask about checks still running, if the server gives no hint. */
export const DEFAULT_POLL_MS = 3000;

// The backend says DISPUTED; the UI's badge calls the same verdict INCORRECT.
const VERDICTS: Record<string, FactVerdict> = {
  VERIFIED: "VERIFIED",
  DISPUTED: "INCORRECT",
  UNVERIFIABLE: "UNVERIFIABLE",
};

export function toFactCheckResult(api: ApiFactCheckSummary | ApiFactCheck): FactCheckResult {
  let verdict: FactVerdict;
  if (api.status === "PENDING" || api.status === "RUNNING") verdict = "PENDING";
  else if (api.status === "DONE") verdict = VERDICTS[api.verdict] ?? "NONE";
  else verdict = "NONE"; // FAILED: the checker gave up
  return {
    verdict,
    confidence: api.confidence ?? 0,
    explanation: "explanation" in api ? api.explanation : "",
    checkedAt: api.checkedAt ?? "",
  };
}

/** Badge summaries by fact-check id; ids the server doesn't know are left out. */
export async function fetchFactCheckSummaries(ids: string[]): Promise<Map<string, ApiFactCheckSummary>> {
  const unique = [...new Set(ids)];
  const found = new Map<string, ApiFactCheckSummary>();
  for (let i = 0; i < unique.length; i += MAX_IDS_PER_REQUEST) {
    const chunk = unique.slice(i, i + MAX_IDS_PER_REQUEST);
    const result = await apiFetch<ApiFactCheckSummary[]>(`/api/factchecks/?ids=${chunk.join(",")}`);
    for (const summary of result.data ?? []) found.set(String(summary.id), summary);
  }
  return found;
}

/** The full result (with explanation) for a post's own page, or null if it can't be fetched. */
export async function fetchFactCheck(id: string): Promise<ApiFactCheck | null> {
  const result = await apiFetch<ApiFactCheck>(`/api/factchecks/${encodeURIComponent(id)}/`);
  return result.data;
}

/** Fill in `factCheck` on posts from their factCheckId, with one request per 50 posts. */
export async function attachFactChecks(posts: Post[]): Promise<Post[]> {
  const ids = posts.flatMap((p) => (p.factCheckId ? [p.factCheckId] : []));
  if (ids.length === 0) return posts;
  const summaries = await fetchFactCheckSummaries(ids);
  return posts.map((p) => {
    const summary = p.factCheckId ? summaries.get(p.factCheckId) : undefined;
    return summary ? { ...p, factCheck: toFactCheckResult(summary) } : p;
  });
}

/** Whether a post's check is still queued or running, so worth asking about again. */
export function isCheckPending(post: Post): boolean {
  return !post.removed && !!post.factCheckId && (!post.factCheck || post.factCheck.verdict === "PENDING");
}
