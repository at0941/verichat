import { afterEach, expect, it, vi } from "vitest"
import { fetchPost } from "./posts"
import { fetchComments } from "./comments"
import { isCheckPending } from "./factChecks"
import type { Post } from "../types"
import { searchContent } from "./api"
const mocks = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock("./http", () => ({ apiFetch: mocks.fetch }))
afterEach(() => vi.resetAllMocks())

it("stops polling removed posts even when their checks are still pending", () => {
  const post = { removed: true, factCheckId: "1", factCheck: null } as Post
  expect(isCheckPending(post)).toBe(false)
})

it("distinguishes missing posts from server failures", async () => {
  mocks.fetch.mockResolvedValueOnce({
    data: null,
    error: { code: "404", message: "Not found" },
  })
  expect(await fetchPost("1")).toBeNull()
  mocks.fetch.mockResolvedValueOnce({
    data: null,
    error: { code: "503", message: "Unavailable" },
  })
  await expect(fetchPost("1")).rejects.toThrow("Unavailable")
})
it("does not present failed comment loads as an empty thread", async () => {
  mocks.fetch.mockResolvedValue({
    data: null,
    error: { code: "503", message: "Unavailable" },
  })
  await expect(fetchComments("1")).rejects.toThrow("Unavailable")
})
it("does not present failed searches as no matching posts", async () => {
  mocks.fetch.mockResolvedValue({
    data: null,
    error: { code: "503", message: "Unavailable" },
  })
  await expect(searchContent("science")).rejects.toThrow("Unavailable")
})
