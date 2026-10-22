/**
 * Communities API (backend: core/views/communities.py).
 *
 * toCommunity() is the single place the API's community shape is converted to
 * the frontend `Community` type.
 */

import type { ApiCommunity, Community } from "../types";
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
  };
}

/** Every community, by name. Empty if they can't be fetched, so sidebars and pickers just show none. */
export async function fetchCommunities(): Promise<Community[]> {
  const result = await apiFetch<ApiCommunity[]>("/api/communities/");
  return result.data ? result.data.map(toCommunity) : [];
}
