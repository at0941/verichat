// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import AvatarCropper, { croppedBackground, DEFAULT_CROP } from "./AvatarCropper"

class PendingImage {
  static instances: PendingImage[] = []
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  src = ""
  naturalWidth = 200
  naturalHeight = 100
  constructor() {
    PendingImage.instances.push(this)
  }
}

beforeEach(() => {
  PendingImage.instances = []
  vi.stubGlobal("Image", PendingImage)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("avatar framing", () => {
  it("uses the saved source pixel square, including tiny images and half-to-even rounding", () => {
    expect(
      croppedBackground("tiny", 200, { width: 1, height: 1 }, {
        ...DEFAULT_CROP,
        zoom: 4,
      }),
    ).toMatchObject({
      backgroundSize: "200px 200px",
      backgroundPosition: "0px 0px",
    })
    expect(
      croppedBackground("odd", 200, { width: 9, height: 5 }, {
        ...DEFAULT_CROP,
        zoom: 2,
      }),
    ).toMatchObject({
      backgroundSize: "900px 500px",
      backgroundPosition: "-400px -200px",
    })
    expect(
      croppedBackground("edge", 200, { width: 200, height: 100 }, {
        cropX: 1,
        cropY: 1,
        zoom: 2,
      }),
    ).toMatchObject({
      backgroundPosition: "-600px -200px",
    })
  })

  it("cleans up replaced loads and only publishes dimensions for the current image", () => {
    const onImageSize = vi.fn()
    const props = { crop: DEFAULT_CROP, onChange: vi.fn(), onImageSize }
    const { rerender, unmount } = render(
      <AvatarCropper src="first" {...props} />,
    )
    const first = PendingImage.instances[0]
    rerender(<AvatarCropper src="second" {...props} />)
    expect(first.onload).toBeNull()
    expect(first.onerror).toBeNull()
    expect(screen.queryByRole("application")).toBeNull()
    const second = PendingImage.instances[1]
    act(() => second.onload?.())
    expect(onImageSize).toHaveBeenCalledExactlyOnceWith({
      width: 200,
      height: 100,
    })
    // The frame's content box must equal the 200px used in crop calculations.
    expect(screen.getByRole("application").style.borderWidth).toBe("")
    expect(screen.getByRole("application").style.width).toBe("200px")
    unmount()
    expect(second.onload).toBeNull()
  })

  it("reports decoding errors instead of leaving an endless loading indicator", () => {
    const onImageError = vi.fn()
    render(
      <AvatarCropper
        src="corrupt"
        crop={DEFAULT_CROP}
        onChange={vi.fn()}
        onImageError={onImageError}
      />,
    )
    act(() => PendingImage.instances[0].onerror?.())
    expect(screen.getByRole("alert").textContent).toContain(
      "could not be loaded",
    )
    expect(onImageError).toHaveBeenCalledOnce()
  })

  it("clamps keyboard movement and zoom at image boundaries", () => {
    const onChange = vi.fn()
    render(
      <AvatarCropper
        src="image"
        crop={{ cropX: 0.25, cropY: 0.5, zoom: 1 }}
        onChange={onChange}
      />,
    )
    act(() => PendingImage.instances[0].onload?.())
    fireEvent.keyDown(screen.getByRole("application"), { key: "ArrowLeft" })
    expect(onChange).toHaveBeenLastCalledWith({
      cropX: 0.25,
      cropY: 0.5,
      zoom: 1,
    })
    fireEvent.change(screen.getByRole("slider"), { target: { value: "4" } })
    expect(onChange).toHaveBeenLastCalledWith({
      cropX: 0.25,
      cropY: 0.5,
      zoom: 4,
    })
  })
})
