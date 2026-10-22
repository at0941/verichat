import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

/**
 * Framing for a profile picture, in the shape PUT /api/auth/me/picture/ takes:
 * the centre of the square to keep, as fractions of the image's width and
 * height, and a zoom from 1 (the largest square that fits) to MAX_ZOOM.
 */
export interface AvatarCrop {
  cropX: number;
  cropY: number;
  zoom: number;
}

export interface ImageSize {
  width: number;
  height: number;
}

export const DEFAULT_CROP: AvatarCrop = { cropX: 0.5, cropY: 0.5, zoom: 1 };
export const MAX_ZOOM = 4; // matches core/services/images.py

const KEYBOARD_STEP = 0.02; // fraction of the image an arrow key moves the frame

/** Keep the crop square inside the image, as the backend does. */
function clampCrop(crop: AvatarCrop, size: ImageSize): AvatarCrop {
  const zoom = Math.min(Math.max(crop.zoom, 1), MAX_ZOOM);
  const side = Math.min(size.width, size.height) / zoom;
  const halfX = side / 2 / size.width;
  const halfY = side / 2 / size.height;
  return {
    zoom,
    cropX: Math.min(Math.max(crop.cropX, halfX), 1 - halfX),
    cropY: Math.min(Math.max(crop.cropY, halfY), 1 - halfY),
  };
}

/** Where to draw the image so that the crop square exactly fills a `box`-pixel circle. */
function layout(box: number, size: ImageSize, crop: AvatarCrop) {
  const side = Math.min(size.width, size.height) / crop.zoom;
  const scale = box / side; // screen pixels per image pixel
  return {
    scale,
    width: size.width * scale,
    height: size.height * scale,
    left: box / 2 - crop.cropX * size.width * scale,
    top: box / 2 - crop.cropY * size.height * scale,
  };
}

/** Background styles that show `src` framed by `crop` in a `box`-pixel square, for small previews. */
export function croppedBackground(src: string, box: number, size: ImageSize, crop: AvatarCrop): CSSProperties {
  const l = layout(box, size, crop);
  return {
    backgroundImage: `url(${src})`,
    backgroundSize: `${l.width}px ${l.height}px`,
    backgroundPosition: `${l.left}px ${l.top}px`,
    backgroundRepeat: "no-repeat",
  };
}

interface Props {
  src: string;
  crop: AvatarCrop;
  onChange: (crop: AvatarCrop) => void;
  /** Called once the image's real size is known, for previews elsewhere. */
  onImageSize?: (size: ImageSize) => void;
  size?: number;
}

/**
 * Drag to position, slide to zoom. The circle shows exactly what the saved
 * avatar will contain; arrow keys move the frame too. (No scroll-wheel zoom:
 * React's wheel listener can't stop the page scrolling at the same time.)
 */
export default function AvatarCropper({ src, crop, onChange, onImageSize, size = 200 }: Props) {
  const [imageSize, setImageSize] = useState<ImageSize | null>(null);
  const drag = useRef<{ x: number; y: number; crop: AvatarCrop } | null>(null);

  useEffect(() => {
    setImageSize(null);
    const img = new Image();
    img.onload = () => {
      const measured = { width: img.naturalWidth, height: img.naturalHeight };
      setImageSize(measured);
      onImageSize?.(measured);
    };
    img.src = src;
    // onImageSize is a callback from the parent; re-measure only when the image changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  if (!imageSize) {
    return <div style={{ ...frameStyle(size), background: "var(--secondary)" }} aria-busy="true" />;
  }

  const l = layout(size, imageSize, crop);
  const update = (next: AvatarCrop) => onChange(clampCrop(next, imageSize));

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, crop };
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current || !imageSize) return;
    const start = drag.current;
    // Dragging the picture right moves the frame left over it
    update({
      ...start.crop,
      cropX: start.crop.cropX - (e.clientX - start.x) / (l.scale * imageSize.width),
      cropY: start.crop.cropY - (e.clientY - start.y) / (l.scale * imageSize.height),
    });
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const move = moves[e.key];
    if (!move) return;
    e.preventDefault();
    update({ ...crop, cropX: crop.cropX + move[0] * KEYBOARD_STEP, cropY: crop.cropY + move[1] * KEYBOARD_STEP });
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "10px" }}>
      <div
        role="application"
        aria-label="Profile picture framing. Drag or use the arrow keys to move the picture."
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onKeyDown={onKeyDown}
        style={{ ...frameStyle(size), cursor: "grab", touchAction: "none" }}
      >
        <img
          src={src}
          alt=""
          draggable={false}
          style={{
            position: "absolute",
            left: `${l.left}px`,
            top: `${l.top}px`,
            width: `${l.width}px`,
            height: `${l.height}px`,
            maxWidth: "none",
            userSelect: "none",
            pointerEvents: "none",
          }}
        />
      </div>

      <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "11px", color: "#6b6b78", width: `${size}px` }}>
        <span aria-hidden="true">−</span>
        <input
          type="range"
          aria-label="Zoom"
          min={1}
          max={MAX_ZOOM}
          step={0.01}
          value={crop.zoom}
          onChange={(e) => update({ ...crop, zoom: Number(e.target.value) })}
          style={{ flex: 1, accentColor: "#f59e0b" }}
        />
        <span aria-hidden="true">+</span>
      </label>
    </div>
  );
}

function frameStyle(size: number): CSSProperties {
  return {
    position: "relative",
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: "50%",
    overflow: "hidden",
    border: "2px solid var(--border)",
    flexShrink: 0,
  };
}
