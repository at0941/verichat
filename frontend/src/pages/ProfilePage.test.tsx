// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import ProfilePage from "./ProfilePage"

const mocks = vi.hoisted(() => ({
  update: vi.fn(),
  upload: vi.fn(),
  setUser: vi.fn(),
  page: vi.fn(),
}))
const user = {
  id: "1",
  username: "alice",
  avatarColor: "#f59e0b",
  bio: "",
  karma: 0,
  createdAt: "2026-10-01",
}
vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user, setUser: mocks.setUser }),
}))
vi.mock("../services/api", () => ({
  fetchUser: async () => user,
}))
vi.mock("../services/posts", () => ({ fetchPostPage: mocks.page }))
vi.mock("../services/users", () => ({
  updateProfile: mocks.update,
  uploadProfilePicture: mocks.upload,
  removeProfilePicture: vi.fn(),
}))

beforeEach(() => {
  mocks.page.mockResolvedValue({ data: { posts: [] }, error: null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe("profile picture saving", () => {
  it("reports profile post loading errors instead of claiming there are no posts", async () => {
    mocks.page.mockResolvedValue({
      data: null,
      error: { message: "Posts unavailable" },
    })
    render(
      <ProfilePage userId="1" onNavigate={vi.fn()} onAuthRequired={vi.fn()} />,
    )
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Posts unavailable",
    )
    expect(screen.queryByText("No posts yet.")).toBeNull()
  })
  it("prevents submission before decoding and lets the user cancel a failed image", async () => {
    let image: { onerror?: () => void }
    vi.stubGlobal(
      "Image",
      class {
        constructor() {
          image = this
        }
      },
    )
    vi.stubGlobal("URL", {
      createObjectURL: () => "blob:test",
      revokeObjectURL: vi.fn(),
    })
    const { container } = render(
      <ProfilePage userId="1" onNavigate={vi.fn()} onAuthRequired={vi.fn()} />,
    )
    fireEvent.click(await screen.findByRole("button", { name: "Edit profile" }))
    const input = container.querySelector('input[type="file"]')!
    fireEvent.change(input, {
      target: { files: [new File(["bad"], "bad.png", { type: "image/png" })] },
    })
    expect(
      (screen.getByRole("button", {
        name: "Save changes",
      }) as HTMLButtonElement).disabled,
    ).toBe(true)
    fireEvent.submit(container.querySelector("form")!)
    expect(mocks.upload).not.toHaveBeenCalled()
    act(() => image.onerror?.())
    expect(screen.getByRole("alert").textContent).toContain(
      "could not be loaded",
    )
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("freezes form edits during submission and prevents duplicate requests", async () => {
    let finish: (value: unknown) => void
    mocks.update.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    const { container } = render(
      <ProfilePage userId="1" onNavigate={vi.fn()} onAuthRequired={vi.fn()} />,
    )
    fireEvent.click(await screen.findByRole("button", { name: "Edit profile" }))
    fireEvent.change(container.querySelector('input[type="text"]')!, {
      target: { value: "Alice" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
    expect(container.querySelector("fieldset")?.disabled).toBe(true)
    expect(container.querySelector("fieldset")?.hasAttribute("inert")).toBe(
      true,
    )
    fireEvent.submit(container.querySelector("form")!)
    expect(mocks.update).toHaveBeenCalledOnce()
    await act(async () => finish({ data: { ...user, displayName: "Alice" } }))
    expect(screen.getByRole("button", { name: "Edit profile" })).toBeTruthy()
  })
})
