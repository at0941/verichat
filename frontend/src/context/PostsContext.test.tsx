// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PostsProvider, usePosts } from "./PostsContext"
import type { Post } from "../types"

const mocks = vi.hoisted(() => ({ page: vi.fn(), summaries: vi.fn() }))
vi.mock("../services/posts", () => ({
  fetchPostPage: mocks.page,
  fetchPost: vi.fn(),
  createPost: vi.fn(),
  votePost: vi.fn(),
}))
vi.mock("../services/factChecks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/factChecks")>()),
  fetchFactCheckSummaries: mocks.summaries,
}))

function post(id: string): Post {
  return {
    id,
    title: id,
    body: "body",
    communityId: "1",
    communityName: "science",
    authorId: "1",
    authorUsername: "alice",
    upvotes: 0,
    downvotes: 0,
    userVote: 0,
    commentCount: 0,
    factCheck: null,
    createdAt: "2026-10-01T00:00:00Z",
    removed: false,
  }
}
const page = (posts: Post[], hasMore = false) => ({
  data: { posts, hasMore, asOf: "2026-10-23T00:00:00Z" },
  error: null,
})
function deferred<T>() {
  let resolve: (value: T) => void = () => {
    throw new Error("Promise not initialized")
  }
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.resetAllMocks()
})

describe("feed requests", () => {
  it("discards stale sort responses and clears a previous feed on failure", async () => {
    const old = deferred<ReturnType<typeof page>>()
    mocks.page
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce(page([post("new")]))
    const { result } = renderHook(usePosts, { wrapper: PostsProvider })
    let pending: Promise<void>
    act(() => {
      pending = result.current.loadPosts("hot")
    })
    await act(async () => {
      await result.current.loadPosts("new")
    })
    await act(async () => {
      old.resolve(page([post("old")]))
      await pending
    })
    expect(result.current.posts.map((p) => p.id)).toEqual(["new"])
    mocks.page.mockResolvedValueOnce({
      data: null,
      error: { message: "server failed" },
    })
    await act(async () => {
      await result.current.loadPosts("top")
    })
    expect(result.current.posts).toEqual([])
    expect(result.current.postsError).toBe("server failed")
  })

  it("deduplicates load-more calls and stops at the last page", async () => {
    mocks.page.mockResolvedValueOnce(page([post("one")], true))
    const { result } = renderHook(usePosts, { wrapper: PostsProvider })
    await act(async () => {
      await result.current.loadPosts("new")
    })
    const next = deferred<ReturnType<typeof page>>()
    mocks.page.mockReturnValueOnce(next.promise)
    let request: Promise<void>
    act(() => {
      request = result.current.loadMore()
      void result.current.loadMore()
    })
    expect(mocks.page).toHaveBeenCalledTimes(2)
    await act(async () => {
      next.resolve(page([post("one"), post("two")]))
      await request
    })
    expect(result.current.posts.map((p) => p.id)).toEqual(["one", "two"])
    await act(async () => {
      await result.current.loadMore()
    })
    expect(mocks.page).toHaveBeenCalledTimes(2)
  })

  it("retries a failed page without skipping it and clears its error", async () => {
    mocks.page
      .mockResolvedValueOnce(page([post("one")], true))
      .mockResolvedValueOnce({ data: null, error: { message: "offline" } })
      .mockResolvedValueOnce(page([post("two")]))
    const { result } = renderHook(usePosts, { wrapper: PostsProvider })
    await act(async () => {
      await result.current.loadPosts()
    })
    await act(async () => {
      await result.current.loadMore()
    })
    expect(result.current.postsError).toBe("offline")
    await act(async () => {
      await result.current.loadMore()
    })
    expect(mocks.page.mock.calls[1]).toEqual(mocks.page.mock.calls[2])
    expect(result.current.postsError).toBeNull()
    expect(result.current.posts.map((p) => p.id)).toEqual(["one", "two"])
  })

  it("does not append a previous community's in-flight next page", async () => {
    mocks.page.mockResolvedValueOnce(page([post("old")], true))
    const { result } = renderHook(usePosts, { wrapper: PostsProvider })
    await act(async () => {
      await result.current.loadPosts("new", "1")
    })
    const next = deferred<ReturnType<typeof page>>()
    mocks.page
      .mockReturnValueOnce(next.promise)
      .mockResolvedValueOnce(page([post("current")]))
    let request: Promise<void>
    act(() => {
      request = result.current.loadMore()
    })
    await act(async () => {
      await result.current.loadPosts("new", "2")
    })
    await act(async () => {
      next.resolve(page([post("wrong")]))
      await request
    })
    expect(result.current.posts.map((p) => p.id)).toEqual(["current"])
    expect(result.current.loadingMore).toBe(false)
  })

  it("recovers missing fact-check summaries, stops on completion, and cancels on unmount", async () => {
    vi.useFakeTimers()
    mocks.page.mockResolvedValue(page([{ ...post("one"), factCheckId: "5" }]))
    mocks.summaries.mockResolvedValue(
      new Map([["5", { id: 5, status: "DONE", verdict: "VERIFIED" }]]),
    )
    const { result, unmount } = renderHook(usePosts, { wrapper: PostsProvider })
    await act(async () => {
      await result.current.loadPosts()
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000)
    })
    expect(result.current.posts[0].factCheck?.verdict).toBe("VERIFIED")
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9000)
    })
    expect(mocks.summaries).toHaveBeenCalledTimes(1)
    await act(async () => {
      await result.current.loadPosts()
    })
    unmount()
    await vi.advanceTimersByTimeAsync(3000)
    expect(mocks.summaries).toHaveBeenCalledTimes(1)
  })
})
