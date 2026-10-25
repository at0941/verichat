/**
 * Communities API (backend: core/views/communities.py).
 *
 * toCommunity() is the single place the API's community shape is converted to
 * the frontend `Community` type.
 */

import type { ApiCommunity, ApiMembership, ApiResult, Community } from "../types";
import { apiFetch } from "./http";

// Shown when a community has no banner colour set.
const DEFAULT_BANNER_COLOR = "#6b6b78";

export function toCommunity(api: ApiCommunity): Community {
  return {
    id: String(api.id),
    name: api.name,
    description: api.description,
    memberCount: api.memberCount,
    createdAt: api.createdAt,
    // API stores "1d4ed8"; the UI uses CSS colours ("#1d4ed8").
    bannerColor: api.bannerColor ? `#${api.bannerColor}` : DEFAULT_BANNER_COLOR,
    isMember: api.isMember ?? false,
  };
}

/** Every community, by name. Empty if they can't be fetched, so sidebars and pickers just show none. */
export async function fetchCommunities(): Promise<Community[]> {
  const result = await fetchCommunityList();
  return result.data ?? [];
}

/** Preserve errors for pages that distinguish failure from an empty list. */
export async function fetchCommunityList(): Promise<ApiResult<Community[]>> {
  const result = await apiFetch<ApiCommunity[]>("/api/communities/");
  return result.error ? result : { data: result.data.map(toCommunity), error: null };
}


/** Join a community as the signed-in user; responds with the new member count. Joining twice is harmless. */
export async function joinCommunity(communityId: string): Promise<ApiResult<ApiMembership>> {
  return apiFetch<ApiMembership>(`/api/communities/${encodeURIComponent(communityId)}/membership/`, { method: "PUT" });
}

/** Leave a community; responds with the new member count. Leaving one you're not in is harmless. */
export async function leaveCommunity(communityId: string): Promise<ApiResult<ApiMembership>> {
  return apiFetch<ApiMembership>(`/api/communities/${encodeURIComponent(communityId)}/membership/`, {
    method: "DELETE",
  });
}
