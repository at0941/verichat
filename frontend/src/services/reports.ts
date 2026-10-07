/**
 * Report service
 * Real backend: POST /api/reports, GET /api/reports (admin), PATCH /api/reports/:id
 */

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

export interface Report {
  id: string;
  targetType: "post" | "comment";
  targetId: string;
  reason: ReportReason;
  detail: string;
  reportedBy: string;
  status: ReportStatus;
  createdAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

// Seeded reports so the admin panel has content out of the box
export const REPORTS: Report[] = [
  {
    id: "r1",
    targetType: "post",
    targetId: "p2",
    reason: "misinformation",
    detail: "94% stock prediction accuracy is an extraordinary claim with no peer review.",
    reportedBy: "u3",
    status: "pending",
    createdAt: "2025-08-14T10:00:00Z",
  },
  {
    id: "r2",
    targetType: "post",
    targetId: "p2",
    reason: "spam",
    detail: "This reads like a promotional post for the startup.",
    reportedBy: "u1",
    status: "pending",
    createdAt: "2025-08-14T11:30:00Z",
  },
  {
    id: "r3",
    targetType: "comment",
    targetId: "cm4",
    reason: "harassment",
    detail: "The tone is condescending and dismissive.",
    reportedBy: "u2",
    status: "pending",
    createdAt: "2025-08-14T12:00:00Z",
  },
  {
    id: "r4",
    targetType: "post",
    targetId: "p6",
    reason: "misinformation",
    detail: "Framing is misleading — doesn't account for individual variation.",
    reportedBy: "u4",
    status: "pending",
    createdAt: "2025-08-10T15:00:00Z",
  },
  {
    id: "r5",
    targetType: "post",
    targetId: "p3",
    reason: "other",
    detail: "Title is framed as a question but body presents it as fact.",
    reportedBy: "u2",
    status: "dismissed",
    createdAt: "2025-08-13T20:00:00Z",
    resolvedAt: "2025-08-13T21:00:00Z",
    resolvedBy: "admin",
  },
];

export async function submitReport(
  targetType: "post" | "comment",
  targetId: string,
  reason: ReportReason,
  detail: string,
  userId: string
): Promise<void> {
  // Real: POST /api/reports
  await delay(400);
  REPORTS.push({
    id: Math.random().toString(36).slice(2),
    targetType,
    targetId,
    reason,
    detail,
    reportedBy: userId,
    status: "pending",
    createdAt: new Date().toISOString(),
  });
}

export function hasReported(targetId: string, userId: string): boolean {
  return REPORTS.some((r) => r.targetId === targetId && r.reportedBy === userId);
}

// --- Admin actions ---

export async function fetchReports(): Promise<Report[]> {
  // Real: GET /api/reports (admin-only endpoint)
  await delay(250);
  return [...REPORTS].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function dismissReport(reportId: string, adminId: string): Promise<void> {
  // Real: PATCH /api/reports/:id { status: "dismissed" }
  await delay(200);
  const r = REPORTS.find((x) => x.id === reportId);
  if (!r) return;
  r.status = "dismissed";
  r.resolvedAt = new Date().toISOString();
  r.resolvedBy = adminId;
}

export async function actionReport(reportId: string, adminId: string): Promise<void> {
  // Real: PATCH /api/reports/:id { status: "actioned" }
  // Also marks all sibling reports on the same target as actioned
  await delay(200);
  const r = REPORTS.find((x) => x.id === reportId);
  if (!r) return;
  const now = new Date().toISOString();
  REPORTS
    .filter((x) => x.targetId === r.targetId && x.targetType === r.targetType)
    .forEach((x) => {
      x.status = "actioned";
      x.resolvedAt = now;
      x.resolvedBy = adminId;
    });
}

function delay(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
