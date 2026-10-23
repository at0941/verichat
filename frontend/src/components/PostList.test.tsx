// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import PostList from "./PostList"
import type { Post } from "../types"
vi.mock("./PostCard", () => ({ default: () => <div>Post</div> }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it("re-arms infinite scroll after a duplicate-only page, and requires retry after errors", () => {
  const callbacks: IntersectionObserverCallback[] = []
  const disconnect = vi.fn()
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: IntersectionObserverCallback) {
        callbacks.push(callback)
      }
      observe = vi.fn()
      disconnect = disconnect
    },
  )
  const onLoadMore = vi.fn()
  const props = {
    posts: [{ id: "1" } as Post],
    loading: false,
    hasMore: true,
    onLoadMore,
    onNavigate: vi.fn(),
    onAuthRequired: vi.fn(),
    emptyMessage: "Empty",
  }
  const { rerender } = render(<PostList {...props} />)
  expect(callbacks).toHaveLength(1)
  rerender(<PostList {...props} loadingMore />)
  expect(disconnect).toHaveBeenCalledOnce()
  rerender(<PostList {...props} />)
  expect(callbacks).toHaveLength(2)
  rerender(<PostList {...props} error="offline" />)
  expect(callbacks).toHaveLength(2)
  fireEvent.click(screen.getByRole("button", { name: "Retry loading posts" }))
  expect(onLoadMore).toHaveBeenCalledOnce()
})
