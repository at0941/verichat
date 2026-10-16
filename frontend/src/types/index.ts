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
