/**
 * User/profile API (backend: core/views/users.py and MeView).
 *
 * toUser() is the single place the API's user shape is converted to the
 * frontend `User` type, so pages never deal with raw API fields.
 */

import type { ApiResult, ApiUser, User } from "../types";
import type { AvatarCrop } from "../components/AvatarCropper";
import { apiFetch } from "./http";

// Shown when a user hasn't picked an avatar colour yet.
const DEFAULT_AVATAR_COLOR = "#6b6b78";

export function toUser(api: ApiUser): User {
  return {
    id: String(api.id),
    username: api.username,
    email: api.email ?? "",
    displayName: api.displayName || undefined,
    bio: api.bio || undefined,
    // API stores "ff0000"; the UI uses CSS colours ("#ff0000").
    avatarColor: api.avatarColor ? `#${api.avatarColor}` : DEFAULT_AVATAR_COLOR,
    avatarImage: api.avatarImage ?? undefined,
    karma: api.karma,
    isAdmin: api.isAdmin,
    createdAt: api.createdAt,
  };
}

/** Strip the "#" the UI uses before sending a colour to the API. */
export function toApiColor(color: string): string {
  return color.replace(/^#/, "");
}

export interface ProfileUpdate {
  displayName?: string;
  bio?: string;
  avatarColor?: string; // CSS colour, e.g. "#ff0000"
}

export async function fetchUser(userId: string): Promise<ApiResult<User>> {
  return mapUser(await apiFetch<ApiUser>(`/api/users/${encodeURIComponent(userId)}/`));
}

export async function updateProfile(changes: ProfileUpdate): Promise<ApiResult<User>> {
  const json = {
    ...changes,
    ...(changes.avatarColor !== undefined && { avatarColor: toApiColor(changes.avatarColor) }),
  };
  return mapUser(await apiFetch<ApiUser>("/api/auth/me/", { method: "PATCH", json }));
}

/** Upload a new profile picture, framed by `crop` (see AvatarCropper); without one the server centres it. */
export async function uploadProfilePicture(file: File, crop?: AvatarCrop): Promise<ApiResult<User>> {
  const form = new FormData();
  form.append("image", file);
  if (crop) {
    form.append("cropX", String(crop.cropX));
    form.append("cropY", String(crop.cropY));
    form.append("zoom", String(crop.zoom));
  }
  return mapUser(await apiFetch<ApiUser>("/api/auth/me/picture/", { method: "PUT", form }));
}

export async function removeProfilePicture(): Promise<ApiResult<null>> {
  return apiFetch<null>("/api/auth/me/picture/", { method: "DELETE" });
}

export function mapUser(result: ApiResult<ApiUser>): ApiResult<User> {
  return result.error ? result : { data: toUser(result.data), error: null };
}
