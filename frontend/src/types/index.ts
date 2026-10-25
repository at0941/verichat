export type FactVerdict = "VERIFIED" | "INCORRECT" | "UNVERIFIABLE" | "PENDING" | "NONE";

export interface FactCheckResult {
  verdict: FactVerdict;
  confidence: number; // 0-100
  explanation: string;
  checkedAt: string; // ISO date
}

export interface User {
  id: string;
  username: string;
  email: string;
  avatarColor: string;
  avatarEmoji?: string;
  avatarImage?: string; // data URL (later compressed + persisted as binary in JSON storage)
  bio?: string;
  displayName?: string;
  karma: number;
  createdAt: string;
  isAdmin?: boolean;
}

export interface AuthCredentials {
  email: string;
  password: string;
  username?: string;
}

export interface AuthToken {
  token: string;
  userId: string;
  expiresAt: string;
}

export interface Comment {
  id: string;
  postId: string;
  authorId: string;
  authorUsername: string;
  body: string;
  upvotes: number;
  downvotes: number;
  userVote: 1 | -1 | 0;
  createdAt: string;
  parentId: string | null;
  removed?: boolean;
  removedAt?: string;
}

export interface Post {
  id: string;
  title: string;
  body: string;
  url?: string;
  communityId: string;
  communityName: string;
  authorId: string;
  authorUsername: string;
  upvotes: number;
  downvotes: number;
  userVote: 1 | -1 | 0;
  commentCount: number;
  factCheck: FactCheckResult | null;
  /** The backend fact-check this post's `factCheck` comes from; absent on mock posts. */
  factCheckId?: string | null;
  createdAt: string;
  isPinned?: boolean;
  removed?: boolean;
  removedAt?: string;
}

export interface Community {
  id: string;
  name: string;
  description: string;
  memberCount: number;
  createdAt: string;
  bannerColor: string;
  /** Whether the signed-in user has joined; false (or absent) when signed out. */
  isMember?: boolean;
}

export type SortOrder = "hot" | "new" | "top" | "rising";

export type Page =
  | { name: "feed" }
  | { name: "post"; postId: string }
  | { name: "submit"; communityId?: string }
  | { name: "auth"; mode: "login" | "register" }
  | { name: "community"; communityId: string }
  | { name: "profile"; userId: string }
  | { name: "search"; query: string }
  | { name: "admin" };

// API response shapes — mirrors what a real backend would return
export interface ApiResponse<T> {
  data: T;
  error: null;
}
export interface ApiError {
  data: null;
  // `fields` holds per-field validation messages from DRF, keyed by request field name.
  error: { code: string; message: string; fields?: Record<string, string> };
}

/** A user exactly as the Django API returns it (core.serializers.UserSerializer). */
export interface ApiUser {
  id: number;
  username: string;
  email?: string; // only present for the signed-in user
  displayName: string;
  bio: string;
  avatarColor: string; // 6 hex digits without "#", or "" if unset
  avatarImage: string | null;
  karma: number;
  isAdmin: boolean;
  createdAt: string;
}
export type ApiResult<T> = ApiResponse<T> | ApiError;

/** A post exactly as the Django API returns it (core.serializers.PostSerializer). */
export interface ApiPost {
  id: number;
  title: string;
  body: string;
  url: string; // "" if none
  communityId: number;
  communityName: string;
  authorId: number | null; // null once the author's account is deleted
  authorUsername: string | null;
  upvotes: number;
  downvotes: number;
  userVote: 1 | -1 | 0;
  commentCount: number;
  factCheckId: number | null;
  createdAt: string;
  isPinned: boolean;
  removed: boolean;
  removedAt: string | null;
}

/** A comment exactly as the Django API returns it (core.serializers.CommentSerializer). */
export interface ApiComment {
  id: number;
  postId: number;
  authorId: number | null; // null once the author's account is deleted
  authorUsername: string | null;
  parentId: number | null;
  body: string; // "" for a removed comment, except to admins
  upvotes: number;
  downvotes: number;
  userVote: 1 | -1 | 0;
  createdAt: string;
  removed: boolean;
  removedAt: string | null;
}

/** One report inside a reported item (core.serializers.ReportInGroupSerializer). */
export interface ApiReport {
  id: number;
  reason: string;
  detail: string;
  reportedBy: string | null; // null once the reporter's account is deleted
  status: "PENDING" | "DISMISSED" | "ACTIONED";
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

/** One reported post or comment with all its reports (core.serializers.ReportGroupSerializer). */
export interface ApiReportGroup {
  pendingReportId?: number | null;
  nextReportCursor?: string | null;
  targetType: "post" | "comment";
  targetId: number;
  target: {
    postId: number; // the post itself, or the comment's post
    title: string | null; // posts only
    body: string;
    authorUsername: string | null;
    removed: boolean;
  };
  status: "PENDING" | "DISMISSED" | "ACTIONED";
  reportCount: number;
  latestReportAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  reports: ApiReport[];
}

/** One page of the admin report queue (GET /api/admin/reports/). */
export interface ApiReportQueuePage {
  revision?: string;
  count: number; // reported items, not reports
  next: string | null;
  previous: string | null;
  results: ApiReportGroup[];
}

/** One page of the feed (GET /api/posts/). */
export interface ApiPostPage {
  count: number;
  next: string | null;
  previous: string | null;
  asOf: string; // send back on later pages of the same browse
  results: ApiPost[];
}

/** The vote totals POST /api/posts/:id/vote/ responds with. */
export interface ApiVoteTotals {
  upvotes: number;
  downvotes: number;
  userVote: 1 | -1 | 0;
}

/** A community exactly as the Django API returns it (core.serializers.CommunitySerializer). */
export interface ApiCommunity {
  id: number;
  name: string;
  description: string;
  memberCount: number;
  bannerColor: string; // 6 hex digits without "#", or "" if unset
  createdAt: string;
  isMember: boolean; // false until the backend annotates it (with_is_member)
}

/** What PUT / DELETE /api/communities/:id/membership/ respond with. */
export interface ApiMembership {
  isMember: boolean;
  memberCount: number;
}

/** A fact-check badge as GET /api/factchecks/?ids= returns it (FactCheckSummarySerializer). */
export interface ApiFactCheckSummary {
  id: number;
  status: "PENDING" | "RUNNING" | "DONE" | "FAILED";
  verdict: "VERIFIED" | "DISPUTED" | "UNVERIFIABLE" | ""; // "" until DONE
  confidence: number | null;
  sourceCount: number;
  checkedAt: string | null;
  pollAfter: number | null; // seconds until worth asking again; null once finished
}

/** A full fact-check as GET /api/factchecks/:id/ returns it (FactCheckSerializer). */
export interface ApiFactCheck extends ApiFactCheckSummary {
  explanation: string;
  claims: string[];
  /** Published fact-checks first ("FACT_CHECK"), then web search results ("WEB": Tavily or Wikipedia). */
  sources: {
    source: string;
    site: string;
    url: string;
    summary: string;
    rating: string; // fact-checks only
    reviewDate: string; // fact-checks only
    claim: string; // the claim whose search found it
    kind: "FACT_CHECK" | "WEB";
    excerpt: string; // web results only: the page text the model read
  }[];
  createdAt: string;
}
