import { describe, expect, it } from "vitest"
import { hashForPage, pageFromHash } from "./routing"
import type { Page } from "./types"

describe("shared and browser-history routes", () => {
  it("opens the exact format produced by post sharing", () => {
    expect(pageFromHash("#/post/42")).toEqual({ name: "post", postId: "42" })
  })
  it("round-trips navigation routes, including encoded search terms", () => {
    const pages: Page[] = [
      { name: "feed" },
      { name: "post", postId: "7" },
      { name: "profile", userId: "1" },
      { name: "community", communityId: "3" },
      { name: "search", query: "a/b & science" },
      { name: "submit", communityId: "3" },
      { name: "auth", mode: "register" },
      { name: "admin" },
    ]
    for (const page of pages)
      expect(pageFromHash(hashForPage(page))).toEqual(page)
  })
  it("handles missing and malformed routes safely", () => {
    for (const hash of ["", "#/post/", "#/unknown", "#/post/%invalid"])
      expect(pageFromHash(hash)).toEqual({ name: "feed" })
  })
})
