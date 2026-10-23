// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import PostDetailPage from "./PostDetailPage"
const mocks = vi.hoisted(() => ({ getPost: vi.fn(), getComments: vi.fn() }))
vi.mock("../context/PostsContext", () => ({ usePosts: () => mocks }))
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: null }) }))
vi.mock("../components/PostCard", () => ({
  default: ({ post }: { post: { title: string } }) => <div>{post.title}</div>,
}))
vi.mock("../services/communities", () => ({ fetchCommunities: async () => [] }))
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})
const props = { onNavigate: vi.fn(), onAuthRequired: vi.fn() }
it("shows thread loading failures instead of no comments", async () => {
  mocks.getPost.mockResolvedValue({ id: "1", title: "Post", communityId: "1" })
  mocks.getComments.mockRejectedValue(new Error("Server unavailable"))
  render(<PostDetailPage postId="1" {...props} />)
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Server unavailable",
  )
  expect(
    screen.getByRole("button", { name: "Retry loading thread" }),
  ).toBeTruthy()
})
it("ignores the old thread when navigating to a different post", async () => {
  let finish: (value: unknown) => void
  mocks.getPost.mockImplementation((id: string) =>
    id === "1"
      ? new Promise((resolve) => {
          finish = resolve
        })
      : Promise.resolve({ id, title: "Current post", commentCount: 0 }),
  )
  mocks.getComments.mockResolvedValue([])
  const { rerender } = render(<PostDetailPage postId="1" {...props} />)
  rerender(<PostDetailPage postId="2" {...props} />)
  await screen.findByText("Current post")
  await act(async () => finish({ id: "1", title: "Stale post" }))
  expect(screen.queryByText("Stale post")).toBeNull()
  expect(screen.getByText("Current post")).toBeTruthy()
})
