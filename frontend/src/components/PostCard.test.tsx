// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import PostCard from "./PostCard"
import type { Post } from "../types"
const mocks = vi.hoisted(() => ({ vote: vi.fn(), toast: vi.fn(), remove: vi.fn() }))
vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "1" } }),
}))
vi.mock("../context/PostsContext", () => ({
  usePosts: () => ({ castVote: mocks.vote, updatePost: vi.fn() }),
}))
vi.mock("./Toast", () => ({ useToast: () => ({ show: mocks.toast }) }))
vi.mock("../services/posts", () => ({ removePost: mocks.remove, restorePost: vi.fn() }))
const post: Post = {
  id: "1",
  title: "A link",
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
  createdAt: "2026-10-23T00:00:00Z",
  removed: false,
}
const props = { onNavigate: vi.fn(), onAuthRequired: vi.fn() }
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})
it("renders HTTP source links but never executable URL schemes", () => {
  const { rerender } = render(
    <PostCard
      post={{ ...post, url: "https://example.com/source" }}
      {...props}
    />,
  )
  const link = screen.getByRole("link")
  expect(link.getAttribute("href")).toBe("https://example.com/source")
  expect(link.getAttribute("rel")).toContain("noopener")
  rerender(
    <PostCard post={{ ...post, url: "javascript:alert(1)" }} {...props} />,
  )
  expect(screen.queryByRole("link")).toBeNull()
})
it("announces failed votes without changing the displayed score", async () => {
  mocks.vote.mockResolvedValue(null)
  render(<PostCard post={post} {...props} />)
  fireEvent.click(screen.getByRole("button", { name: "Upvote" }))
  await waitFor(() =>
    expect(mocks.toast).toHaveBeenCalledWith(
      "Couldn't save your vote. Please try again.",
      "error",
    ),
  )
  expect(screen.getByText("0", { exact: true })).toBeTruthy()
})

it("lets an author delete their own post after confirming inline", async () => {
  mocks.remove.mockResolvedValue({ data: null, error: null })
  const confirm = vi.spyOn(window, "confirm")
  render(<PostCard post={post} {...props} />)

  fireEvent.click(screen.getByTitle("Delete your post"))
  expect(screen.getByText("Delete this post?")).toBeTruthy()
  expect(mocks.remove).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole("button", { name: "cancel" }))
  expect(screen.queryByText("Delete this post?")).toBeNull()

  fireEvent.click(screen.getByTitle("Delete your post"))
  fireEvent.click(screen.getByRole("button", { name: "yes, delete" }))
  await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith("1"))
  expect(confirm).not.toHaveBeenCalled()
})
