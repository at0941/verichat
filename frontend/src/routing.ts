import type { Page } from "./types"

export function pageFromHash(hash: string): Page {
  try {
    const [name, raw = ""] = hash.replace(/^#\/?/, "").split("/")
    const value = decodeURIComponent(raw)
    if (name === "post" && value) return { name, postId: value }
    if (name === "community" && value) return { name, communityId: value }
    if (name === "profile" && value) return { name, userId: value }
    if (name === "search") return { name, query: value }
    if (name === "submit") return { name, communityId: value || undefined }
    if (name === "auth")
      return { name, mode: value === "register" ? "register" : "login" }
    if (name === "admin") return { name }
  } catch {
    /* An invalid URL escape falls back to the feed. */
  }
  return { name: "feed" }
}

export function hashForPage(page: Page): string {
  const encode = encodeURIComponent
  switch (page.name) {
    case "post":
      return `#/post/${encode(page.postId)}`
    case "community":
      return `#/community/${encode(page.communityId)}`
    case "profile":
      return `#/profile/${encode(page.userId)}`
    case "search":
      return `#/search/${encode(page.query)}`
    case "submit":
      return `#/submit/${encode(page.communityId ?? "")}`
    case "auth":
      return `#/auth/${page.mode}`
    default:
      return `#/${page.name}`
  }
}
