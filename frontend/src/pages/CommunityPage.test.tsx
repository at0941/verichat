// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import CommunityPage from "./CommunityPage"
import type { Community, ApiMembership } from "../types"

const mocks = vi.hoisted(() => ({
  user: { id: "a" } as { id: string } | null,
  list: vi.fn(),
  join: vi.fn(),
  leave: vi.fn(),
  toast: vi.fn(),
  load: vi.fn(),
  auth: vi.fn(),
  navigate: vi.fn(),
}))
vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: mocks.user }),
}))
vi.mock("../context/PostsContext", () => ({
  usePosts: () => ({ posts: [], loadPosts: mocks.load, loadingPosts: false }),
}))
vi.mock("../services/communities", () => ({
  fetchCommunityList: mocks.list,
  joinCommunity: mocks.join,
  leaveCommunity: mocks.leave,
}))
vi.mock("../components/Toast", () => ({
  useToast: () => ({ show: mocks.toast }),
}))
vi.mock("../components/PostList", () => ({ default: () => null }))
vi.mock("../components/SortBar", () => ({
  default: () => null,
  useSortPreference: () => ["hot", vi.fn()],
}))
// Render sidebar content at every test viewport.
vi.mock("../components/SidebarLayout", () => ({
  default: ({
    children,
    sidebar,
  }: {
    children: React.ReactNode
    sidebar: React.ReactNode
  }) => (
    <>
      {children}
      {sidebar}
    </>
  ),
}))

function community(id = "1", isMember = false, memberCount = 2): Community {
  return {
    id,
    name: id === "1" ? "science" : "health",
    description: "Description",
    createdAt: "2026-01-01",
    bannerColor: "#123456",
    isMember,
    memberCount,
  }
}
const ok = <T,>(data: T) => ({ data, error: null })
const failure = (code = "NETWORK_ERROR") => ({
  data: null,
  error: { code, message: "Request failed" },
})
function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
function page(id = "1") {
  return (
    <CommunityPage
      communityId={id}
      onNavigate={mocks.navigate}
      onAuthRequired={mocks.auth}
    />
  )
}
beforeEach(() => {
  mocks.user = { id: "a" }
  mocks.list.mockResolvedValue(ok([community(), community("2")]))
  mocks.join.mockResolvedValue(ok({ isMember: true, memberCount: 7 }))
  mocks.leave.mockResolvedValue(ok({ isMember: false, memberCount: 6 }))
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

it("uses server counts throughout the header, about card and sidebar; repeats join and leave", async () => {
  render(page())
  const join = await screen.findByRole("button", { name: "Join" })
  fireEvent.click(join)
  const joined = await screen.findByRole("button", { name: "Joined" })
  expect(joined.getAttribute("aria-pressed")).toBe("true")
  expect(screen.getAllByText("7 members").length).toBeGreaterThanOrEqual(1)
  expect(screen.getByText("7")).toBeTruthy()
  fireEvent.click(joined)
  await screen.findByRole("button", { name: "Join" })
  expect(screen.getAllByText("6 members").length).toBeGreaterThanOrEqual(1)
  fireEvent.click(screen.getByRole("button", { name: "Join" }))
  await screen.findByRole("button", { name: "Joined" })
  expect(mocks.join).toHaveBeenCalledTimes(2)
})

it("blocks duplicate submissions and preserves confirmed state on failure", async () => {
  const request = deferred<ReturnType<typeof failure>>()
  mocks.join.mockReturnValue(request.promise)
  render(page())
  const join = await screen.findByRole("button", { name: "Join" })
  fireEvent.click(join)
  fireEvent.click(join)
  expect(mocks.join).toHaveBeenCalledTimes(1)
  expect((join as HTMLButtonElement).disabled).toBe(true)
  expect(join.getAttribute("aria-busy")).toBe("true")
  await act(async () => request.resolve(failure()))
  expect((join as HTMLButtonElement).disabled).toBe(false)
  expect(screen.getAllByText("2 members").length).toBeGreaterThanOrEqual(1)
  expect(mocks.toast).toHaveBeenCalledWith("Request failed", "error")
})

it("failed leave preserves joined state", async () => {
  mocks.list.mockResolvedValue(ok([community("1", true)]))
  mocks.leave.mockResolvedValue(failure())
  render(page())
  fireEvent.click(await screen.findByRole("button", { name: "Joined" }))
  await waitFor(() =>
    expect(mocks.toast).toHaveBeenCalledWith("Request failed", "error"),
  )
  expect(
    screen.getByRole("button", { name: "Joined" }).getAttribute("aria-pressed"),
  ).toBe("true")
})

it("anonymous join opens authentication without a write; posting does not require membership", async () => {
  mocks.user = null
  const view = render(page())
  fireEvent.click(await screen.findByRole("button", { name: "Join" }))
  expect(mocks.auth).toHaveBeenCalledTimes(1)
  expect(mocks.join).not.toHaveBeenCalled()
  mocks.user = { id: "a" }
  view.rerender(page())
  fireEvent.click(await screen.findByRole("button", { name: "Post here" }))
  expect(mocks.navigate).toHaveBeenCalledWith({
    name: "submit",
    communityId: "1",
  })
})

it("drops a previous account list response and clears personal state immediately", async () => {
  const old = deferred<ReturnType<typeof ok<Community[]>>>()
  mocks.list.mockReturnValueOnce(old.promise)
  const view = render(page())
  mocks.user = { id: "b" }
  view.rerender(page())
  await screen.findByRole("button", { name: "Join" })
  await act(async () => old.resolve(ok([community("1", true, 99)])))
  expect(screen.queryByRole("button", { name: "Joined" })).toBeNull()
  expect(screen.queryByText("99 members")).toBeNull()
})

it("drops pending writes after logout and account switching", async () => {
  const old = deferred<ReturnType<typeof ok<ApiMembership>>>()
  mocks.join.mockReturnValue(old.promise)
  const view = render(page())
  fireEvent.click(await screen.findByRole("button", { name: "Join" }))
  mocks.user = null
  view.rerender(page())
  expect(screen.queryByRole("button", { name: "Joined" })).toBeNull()
  await screen.findByRole("button", { name: "Join" })
  mocks.user = { id: "b" }
  view.rerender(page())
  await screen.findByRole("button", { name: "Join" })
  await act(async () => old.resolve(ok({ isMember: true, memberCount: 99 })))
  expect(screen.queryByRole("button", { name: "Joined" })).toBeNull()
  expect(mocks.toast).not.toHaveBeenCalled()
})

it("navigation ignores the old write and allows the next community to join", async () => {
  const old = deferred<ReturnType<typeof ok<ApiMembership>>>()
  mocks.join.mockReturnValueOnce(old.promise)
  const view = render(page())
  fireEvent.click(await screen.findByRole("button", { name: "Join" }))
  view.rerender(page("2"))
  fireEvent.click(await screen.findByRole("button", { name: "Join" }))
  await screen.findByRole("button", { name: "Joined" })
  await act(async () => old.resolve(ok({ isMember: true, memberCount: 99 })))
  expect(screen.getAllByText("7 members").length).toBeGreaterThanOrEqual(1)
  expect(mocks.join).toHaveBeenLastCalledWith("2")
})

it("restores membership from the server on remount", async () => {
  const view = render(page())
  await screen.findByRole("button", { name: "Join" })
  view.unmount()
  mocks.list.mockResolvedValue(ok([community("1", true, 3)]))
  render(page())
  await screen.findByRole("button", { name: "Joined" })
  expect(screen.getAllByText("3 members").length).toBeGreaterThanOrEqual(1)
})

it("expired session clears membership and asks for authentication", async () => {
  mocks.list.mockResolvedValue(ok([community("1", true)]))
  mocks.leave.mockResolvedValue(failure("401"))
  render(page())
  fireEvent.click(await screen.findByRole("button", { name: "Joined" }))
  await screen.findByRole("button", { name: "Join" })
  expect(mocks.auth).toHaveBeenCalledTimes(1)
})

it("load failures show retry rather than community not found", async () => {
  mocks.list.mockResolvedValueOnce(failure())
  render(page())
  expect(await screen.findByRole("alert")).toBeTruthy()
  expect(screen.queryByText("Community not found")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Retry communities" }))
  await screen.findByRole("button", { name: "Join" })
})

it("announces community loading until the list arrives", async () => {
  const request = deferred<ReturnType<typeof ok<Community[]>>>()
  mocks.list.mockReturnValue(request.promise)
  render(page())
  expect(screen.getByRole("status").textContent).toContain("Loading community")
  expect(screen.queryByRole("button", { name: "Join" })).toBeNull()
  await act(async () => request.resolve(ok([community()])))
  await screen.findByRole("button", { name: "Join" })
  expect(screen.queryByText("Loading community…")).toBeNull()
})

it("describes leaving and announces pending membership without losing keyboard focus", async () => {
  const request = deferred<ReturnType<typeof ok<ApiMembership>>>()
  mocks.list.mockResolvedValue(ok([community("1", true)]))
  mocks.leave.mockReturnValue(request.promise)
  render(page())
  const joined = await screen.findByRole("button", { name: "Joined" })
  const description = joined.getAttribute("aria-describedby")!
  expect(document.getElementById(description)?.textContent).toContain("Leave this community")
  joined.focus()
  fireEvent.click(joined)
  expect(screen.getByRole("status").textContent).toContain("Updating membership")
  await act(async () => request.resolve(ok({ isMember: false, memberCount: 1 })))
  const join = screen.getByRole("button", { name: "Join" })
  expect(document.activeElement).toBe(join)
  expect(document.getElementById(join.getAttribute("aria-describedby")!)?.textContent).toContain("Join this community")
})

it("does not steal focus when the viewer moves to another control during a request", async () => {
  const request = deferred<ReturnType<typeof ok<ApiMembership>>>()
  mocks.join.mockReturnValue(request.promise)
  render(page())
  const join = await screen.findByRole("button", { name: "Join" })
  join.focus()
  fireEvent.click(join)
  const post = screen.getByRole("button", { name: "Post here" })
  post.focus()
  await act(async () => request.resolve(ok({ isMember: true, memberCount: 3 })))
  expect(document.activeElement).toBe(post)
})
