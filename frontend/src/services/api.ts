/**
 * API helpers that span several resources: search, and user lookups with a
 * mock fallback. Posts, comments, communities, users and auth each have their
 * own module (./posts, ./comments, ./communities, ./users, ./auth).
 */

import type { Post, Community, User } from "../types";
import { fetchCommunities } from "./communities";
import { MOCK_USERS } from "./mockData";
import { fetchPostPage } from "./posts";
import { fetchUser as fetchApiUser } from "./users";

// --- Search ---

export interface SearchResults {
  communities: Community[];
  posts: Post[];
}

const SEARCH_POST_LIMIT = 50;

/**
 * Case-insensitive search over communities and posts. Every word in the query
 * must match somewhere; title and name matches rank above body matches. The
 * server narrows posts to those matching every word (?q=); ranking is done here.
 */
export async function searchContent(query: string): Promise<SearchResults> {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return { communities: [], posts: [] };

  const [allCommunities, page] = await Promise.all([
    fetchCommunities(),
    fetchPostPage({ sort: "top", query: terms.join(" ") }, 1, undefined, SEARCH_POST_LIMIT),
  ]);
  if (page.error) throw new Error(page.error.message);
  const communities = rank(allCommunities, terms, (c) => [c.name, c.description]);
  const posts = rank(page.data?.posts ?? [], terms, (p) => [
    p.title,
    `${p.body} ${p.communityName} ${p.authorUsername}`,
  ]);
  return { communities, posts };
}

/** Keep items where every term appears in `primary` or `secondary`; primary hits score higher. */
function rank<T>(items: T[], terms: string[], fields: (item: T) => [string, string]): T[] {
  return items
    .map((item) => {
      const [primary, secondary] = fields(item).map((f) => f.toLowerCase());
      let score = 0;
      for (const term of terms) {
        if (primary.includes(term)) score += 3;
        else if (secondary.includes(term)) score += 1;
        else return null;
      }
      return { item, score };
    })
    .filter((r): r is { item: T; score: number } => r !== null)
    .sort((a, b) => b.score - a.score)
    .map((r) => r.item);
}

// --- Users ---

export async function fetchUser(userId: string): Promise<User | null> {
  const result = await fetchApiUser(userId);
  if (result.data) return result.data;
  // TODO: remove once the admin panel's reports come from the API. Its mock
  // reports name mock users ("u1", ...) who don't exist in the database.
  return MOCK_USERS.find((u) => u.id === userId) ?? null;
}
