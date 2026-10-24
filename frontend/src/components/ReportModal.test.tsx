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
import ReportModal from "./ReportModal"
const mocks = vi.hoisted(() => ({
  check: vi.fn(),
  submit: vi.fn(),
  user: { id: "1" },
}))
vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: mocks.user }),
}))
vi.mock("../services/reports", () => ({
  REPORT_DETAIL_MAX_LENGTH: 200,
  hasReported: mocks.check,
  submitReport: mocks.submit,
}))
const props = {
  targetType: "post" as const,
  targetId: "1",
  targetSnippet: "A post",
  onClose: vi.fn(),
  onAuthRequired: vi.fn(),
}
beforeEach(() => {
  mocks.check.mockResolvedValue(false)
  mocks.submit.mockResolvedValue({ data: { id: 1 }, error: null })
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

it("submits once, enforces detail length, and announces success", async () => {
  let finish: (value: unknown) => void = () => {}
  mocks.submit.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const { container } = render(<ReportModal {...props} />)
  await waitFor(() =>
    expect(container.querySelector("fieldset")?.disabled).toBe(false),
  )
  fireEvent.click(screen.getByRole("radio", { name: /Spam/ }))
  const detail = screen.getByLabelText(/Additional detail/)
  expect(detail.getAttribute("maxlength")).toBe("200")
  fireEvent.change(detail, { target: { value: "x".repeat(201) } })
  fireEvent.submit(container.querySelector("form")!)
  fireEvent.submit(container.querySelector("form")!)
  expect(mocks.submit).toHaveBeenCalledExactlyOnceWith(
    "post",
    "1",
    "spam",
    "x".repeat(200),
  )
  await act(async () => finish({ data: { id: 1 }, error: null }))
  expect(screen.getByRole("status").textContent).toContain("Report submitted")
})

it("does not pretend a failed status check means the content is unreported", async () => {
  mocks.check
    .mockRejectedValueOnce(new Error("Status unavailable"))
    .mockResolvedValueOnce(true)
  render(<ReportModal {...props} />)
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Status unavailable",
  )
  expect(
    (screen.getByRole("button", { name: "Submit report" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true)
  fireEvent.click(screen.getByRole("button", { name: "Retry status check" }))
  expect(
    await screen.findByRole("heading", { name: "Already reported" }),
  ).toBeTruthy()
  expect(mocks.submit).not.toHaveBeenCalled()
})

it("ignores an earlier target's delayed already-reported response", async () => {
  let finish: (value: boolean) => void = () => {}
  mocks.check
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    .mockResolvedValueOnce(false)
  const { rerender, container } = render(<ReportModal {...props} />)
  rerender(<ReportModal {...props} targetId="2" />)
  await waitFor(() =>
    expect(container.querySelector("fieldset")?.disabled).toBe(false),
  )
  await act(async () => finish(true))
  expect(screen.queryByRole("heading", { name: "Already reported" })).toBeNull()
})

it("names the modal, traps focus, and restores the opener without resetting focus on rerender", async () => {
  const opener = document.createElement("button")
  document.body.append(opener)
  opener.focus()
  const { rerender, unmount } = render(<ReportModal {...props} />)
  const dialog = screen.getByRole("dialog", { name: "Report post" })
  expect(document.activeElement).toBe(dialog)
  await screen.findByRole("radio", { name: /Spam/ })
  const close = screen.getByRole("button", { name: "Close report dialog" })
  close.focus()
  rerender(<ReportModal {...props} onClose={() => {}} />)
  expect(document.activeElement).toBe(close)
  fireEvent.keyDown(document, { key: "Tab", shiftKey: true })
  expect(dialog.contains(document.activeElement)).toBe(true)
  unmount()
  expect(document.activeElement).toBe(opener)
  opener.remove()
})

it("shows submission failures and allows a retry", async () => {
  mocks.submit.mockResolvedValueOnce({
    data: null,
    error: { message: "Try again later" },
  })
  const { container } = render(<ReportModal {...props} />)
  await waitFor(() =>
    expect(container.querySelector("fieldset")?.disabled).toBe(false),
  )
  fireEvent.click(screen.getByRole("radio", { name: /Spam/ }))
  fireEvent.click(screen.getByRole("button", { name: "Submit report" }))
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Try again later",
  )
  expect(
    (screen.getByRole("button", { name: "Submit report" }) as HTMLButtonElement)
      .disabled,
  ).toBe(false)
})
