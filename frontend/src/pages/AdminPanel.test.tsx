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
import AdminPanel from "./AdminPanel"
import type { ReportGroup } from "../services/reports"

const mocks = vi.hoisted(() => ({
  queue: vi.fn(),
  counts: vi.fn(),
  resolve: vi.fn(),
  remove: vi.fn(),
  restore: vi.fn(),
  older: vi.fn(),
}))
vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "1", username: "admin", isAdmin: true } }),
}))
vi.mock("../services/reports", () => ({
  REPORT_QUEUE_PAGE_SIZE: 20,
  fetchReportQueue: mocks.queue,
  fetchReportCounts: mocks.counts,
  resolveReport: mocks.resolve,
  fetchOlderReports: mocks.older,
}))
vi.mock("../services/posts", () => ({
  removePost: mocks.remove,
  restorePost: mocks.restore,
}))
vi.mock("../services/comments", () => ({
  removeComment: mocks.remove,
  restoreComment: mocks.restore,
}))

function group(id = "1"): ReportGroup {
  return {
    targetType: "post",
    targetId: id,
    target: {
      postId: id,
      title: `Reported post ${id}`,
      body: "body",
      authorUsername: "author",
      removed: false,
    },
    status: "pending",
    reportCount: 1,
    latestReportAt: "2026-10-24T00:00:00Z",
    reports: [
      {
        id,
        reason: "spam",
        detail: "Review this",
        reportedBy: "reporter",
        status: "pending",
        createdAt: "2026-10-24T00:00:00Z",
      },
    ],
  }
}
const page = (groups: ReportGroup[], hasMore = false) => ({
  data: { groups, count: groups.length, hasMore, revision: "rev1" },
  error: null,
})
function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
beforeEach(() => {
  mocks.queue.mockResolvedValue(page([group()]))
  mocks.counts.mockResolvedValue({
    data: { pending: 1, actioned: 0, dismissed: 0 },
    error: null,
  })
  mocks.resolve.mockResolvedValue({ data: null, error: null })
  mocks.remove.mockResolvedValue({ data: null, error: null })
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

it("ignores stale tab responses and removes old content when a new filter fails", async () => {
  const old = deferred<ReturnType<typeof page>>()
  mocks.queue
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce(page([group("history")]))
  render(<AdminPanel onNavigate={vi.fn()} />)
  fireEvent.click(screen.getByRole("button", { name: "History" }))
  await screen.findByText("Reported post history")
  await act(async () => old.resolve(page([group("old")])))
  expect(screen.queryByText("Reported post old")).toBeNull()
  mocks.queue.mockResolvedValueOnce({
    data: null,
    error: { message: "Queue unavailable" },
  })
  fireEvent.click(screen.getByRole("button", { name: "All" }))
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Queue unavailable",
  )
  expect(screen.queryByText("Reported post history")).toBeNull()
})

it("preserves action errors after reloading the list and prevents duplicate actions", async () => {
  const failed = deferred<unknown>()
  mocks.remove.mockReturnValueOnce(failed.promise)
  render(<AdminPanel onNavigate={vi.fn()} />)
  const remove = await screen.findByRole("button", { name: "Remove post" })
  fireEvent.click(remove)
  fireEvent.click(remove)
  expect(mocks.remove).toHaveBeenCalledOnce()
  await act(async () =>
    failed.resolve({
      data: null,
      error: { message: "Removal failed", code: "503" },
    }),
  )
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Removal failed",
  )
})

it("guards load-more requests and passes the revision from page one", async () => {
  mocks.queue.mockResolvedValueOnce(page([group()], true))
  const next = deferred<ReturnType<typeof page>>()
  mocks.queue.mockReturnValueOnce(next.promise)
  render(<AdminPanel onNavigate={vi.fn()} />)
  const more = await screen.findByRole("button", { name: "Load more" })
  fireEvent.click(more)
  fireEvent.click(more)
  expect(mocks.queue).toHaveBeenCalledTimes(2)
  expect(mocks.queue.mock.calls[1]).toEqual(["pending", 2, 20, "rev1"])
  await act(async () => next.resolve(page([group("2")])))
  expect(screen.getByText("Reported post 2")).toBeTruthy()
})

it("refreshes instead of appending a changed queue", async () => {
  mocks.queue
    .mockResolvedValueOnce(page([group()], true))
    .mockResolvedValueOnce({
      data: null,
      error: { code: "409", message: "Changed" },
    })
    .mockResolvedValueOnce(page([group("fresh")]))
  render(<AdminPanel onNavigate={vi.fn()} />)
  fireEvent.click(await screen.findByRole("button", { name: "Load more" }))
  await screen.findByText("Reported post fresh")
  expect(screen.queryByText("Reported post 1")).toBeNull()
})

it("dismisses a whole group atomically, including reports outside its preview", async () => {
  mocks.queue.mockResolvedValue(
    page([
      {
        ...group(),
        reportCount: 105,
        pendingReportId: "99",
        nextReportCursor: "older",
      },
    ]),
  )
  render(<AdminPanel onNavigate={vi.fn()} />)
  fireEvent.click(await screen.findByRole("button", { name: "Dismiss all" }))
  await waitFor(() =>
    expect(mocks.resolve).toHaveBeenCalledExactlyOnceWith(
      "99",
      "dismissed",
      true,
    ),
  )
})

it("loads older reports without duplicating the queue item", async () => {
  mocks.queue.mockResolvedValue(
    page([{ ...group(), reportCount: 2, nextReportCursor: "older" }]),
  )
  mocks.older.mockResolvedValue({
    data: {
      reports: [
        { ...group().reports[0], id: "older", detail: "Older report detail" },
      ],
      nextCursor: null,
    },
    error: null,
  })
  render(<AdminPanel onNavigate={vi.fn()} />)
  fireEvent.click(
    await screen.findByRole("button", { name: "Show reports (2)" }),
  )
  fireEvent.click(screen.getByRole("button", { name: /Load older reports/ }))
  await screen.findByText('"Older report detail"')
  expect(screen.getAllByText("Reported post 1")).toHaveLength(1)
})
