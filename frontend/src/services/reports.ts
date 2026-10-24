/**
 * Reports API (backend: core/views/reports.py).
 *
 * Anyone signed in can report a post or comment; the admin panel reads the
 * queue of reported items and records decisions. toReportGroup() is the single
 * place the API's shapes become the frontend's: statuses arrive upper-case
 * ("PENDING") and are used lower-case here ("pending").
 */

import type { ApiReport, ApiReportGroup, ApiReportQueuePage, ApiResult } from "../types";
import { apiFetch } from "./http";

export type ReportReason =
  | "misinformation"
  | "spam"
  | "harassment"
  | "hate_speech"
  | "violence"
  | "nsfw"
  | "copyright"
  | "other";

export type ReportStatus = "pending" | "dismissed" | "actioned";

/** The backend's limit on a report's detail (core/models/report.py). */
export const REPORT_DETAIL_MAX_LENGTH = 200;

const DELETED_USER = "[deleted]";

export interface Report {
  id: string;
  reason: ReportReason;
  detail: string;
  reportedBy: string; // username
  status: ReportStatus;
  createdAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

/** One reported post or comment with all of its reports: an entry in the admin queue. */
export interface ReportGroup {
  pendingReportId?: string;
  nextReportCursor?: string | null;
  targetType: "post" | "comment";
  targetId: string;
  target: {
    postId: string; // the post itself, or the comment's post
    title: string | null; // posts only
    body: string;
    authorUsername: string;
    removed: boolean;
  };
  status: ReportStatus; // pending if any report is, else actioned if any was, else dismissed
  reportCount: number;
  latestReportAt: string;
  resolvedAt?: string; // the latest decision, for the history tab
  resolvedBy?: string;
  reports: Report[]; // newest first
}

/** Which items the admin queue shows; "resolved" is the history tab. */
export type QueueFilter = "pending" | "resolved" | "actioned" | "dismissed" | "all";

function toStatus(status: ApiReport["status"]): ReportStatus {
  return status.toLowerCase() as ReportStatus;
}

function toReport(api: ApiReport): Report {
  return {
    id: String(api.id),
    reason: api.reason as ReportReason,
    detail: api.detail,
    reportedBy: api.reportedBy ?? DELETED_USER,
    status: toStatus(api.status),
    createdAt: api.createdAt,
    resolvedAt: api.resolvedAt ?? undefined,
    resolvedBy: api.resolvedBy ?? undefined,
  };
}

export function toReportGroup(api: ApiReportGroup): ReportGroup {
  return {
    pendingReportId: api.pendingReportId == null ? undefined : String(api.pendingReportId),
    nextReportCursor: api.nextReportCursor,
    targetType: api.targetType,
    targetId: String(api.targetId),
    target: {
      postId: String(api.target.postId),
      title: api.target.title,
      body: api.target.body,
      authorUsername: api.target.authorUsername ?? DELETED_USER,
      removed: api.target.removed,
    },
    status: toStatus(api.status),
    reportCount: api.reportCount,
    latestReportAt: api.latestReportAt,
    resolvedAt: api.resolvedAt ?? undefined,
    resolvedBy: api.resolvedBy ?? undefined,
    reports: api.reports.map(toReport),
  };
}

// --- Reporting ---

/** Report a post or comment as the signed-in user. A repeat report fails with "You've already reported this." */
export async function submitReport(
  targetType: "post" | "comment",
  targetId: string,
  reason: ReportReason,
  detail: string
): Promise<ApiResult<{ id: number }>> {
  return apiFetch<{ id: number }>("/api/reports/", {
    method: "POST",
    json: { targetType, targetId: Number(targetId), reason, detail },
  });
}

/** Whether this user reported the item; rejects when the check is unavailable. */
export async function hasReported(targetType: "post" | "comment", targetId: string): Promise<boolean> {
  const params = new URLSearchParams({ targetType, targetId });
  const result = await apiFetch<{ reported: boolean }>(`/api/reports/mine/?${params}`);
  if (result.error) throw new Error(result.error.message);
  return result.data.reported;
}

// --- Admin queue ---

export interface ReportQueuePage {
  revision?: string;
  groups: ReportGroup[];
  count: number; // reported items matching the filter
  hasMore: boolean;
}

export const REPORT_QUEUE_PAGE_SIZE = 20;

/** One page of reported items. Admins only. */
export async function fetchReportQueue(
  filter: QueueFilter,
  page = 1,
  pageSize = REPORT_QUEUE_PAGE_SIZE,
  revision?: string
): Promise<ApiResult<ReportQueuePage>> {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (filter !== "all") params.set("status", filter.toUpperCase());
  if (revision) params.set("revision", revision);
  const result = await apiFetch<ApiReportQueuePage>(`/api/admin/reports/?${params}`);
  if (result.error) return result;
  return {
    data: { groups: result.data.results.map(toReportGroup), count: result.data.count, hasMore: result.data.next !== null, revision: result.data.revision },
    error: null,
  };
}

/** How many reported items match a filter, for the panel's summary cards. 0 if it can't be fetched. */
export async function fetchReportCount(filter: QueueFilter): Promise<number> {
  const result = await fetchReportQueue(filter, 1, 1);
  return result.data?.count ?? 0;
}

export async function fetchReportCounts(): Promise<ApiResult<Record<ReportStatus, number>>> {
  return apiFetch<Record<ReportStatus, number>>("/api/admin/reports/?summaryOnly=true");
}

export async function fetchOlderReports(reportId: string, cursor: string): Promise<ApiResult<{ reports: Report[]; nextCursor: string | null }>> {
  const params = new URLSearchParams({ cursor });
  const result = await apiFetch<{ results: ApiReport[]; nextCursor: string | null }>(`/api/admin/reports/${encodeURIComponent(reportId)}/?${params}`);
  return result.error ? result : { data: { reports: result.data.results.map(toReport), nextCursor: result.data.nextCursor }, error: null };
}

/**
 * Record an admin's decision on one report. Actioning also settles every
 * pending report on the same item; dismissing is just this one.
 */
export async function resolveReport(reportId: string, decision: "dismissed" | "actioned", allPending = false): Promise<ApiResult<null>> {
  const result = await apiFetch<unknown>(`/api/admin/reports/${encodeURIComponent(reportId)}/`, {
    method: "PATCH",
    json: { status: decision.toUpperCase(), allPending },
  });
  return result.error ? result : { data: null, error: null };
}
