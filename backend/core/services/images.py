"""Generic image processing for uploads. Knows nothing about users or models;
callers pass in their own limits (e.g. settings.AVATAR_*)."""

import warnings
from dataclasses import dataclass
from io import BytesIO

from django.core.files.base import ContentFile
from django.core.files.uploadedfile import UploadedFile
from PIL import Image, ImageOps, UnidentifiedImageError
from rest_framework.exceptions import ValidationError

INVALID_IMAGE = {"image": "Upload a valid image file."}

# How far a crop may zoom in: at 1 the square is as large as the image allows; at 4 it's a quarter of that
MAX_ZOOM = 4.0


@dataclass(frozen=True)
class SquareCrop:
    """A square to cut from an image, chosen in the browser's crop editor.

    `center_x` / `center_y` are the square's centre as a fraction of the
    image's width and height (0.5, 0.5 is the middle). `zoom` 1 is the largest
    square that fits; 2 is half that size, and so on up to MAX_ZOOM. Fractions
    rather than pixels, so the crop doesn't depend on the size the browser
    displayed the image at.
    """

    center_x: float = 0.5
    center_y: float = 0.5
    zoom: float = 1.0

    def box(self, width: int, height: int) -> tuple[int, int, int, int]:
        """The (left, top, right, bottom) pixel box in a width x height image, kept inside the image."""
        side = max(1, round(min(width, height) / max(1.0, min(self.zoom, MAX_ZOOM))))
        # Clamp the centre so the square never hangs off an edge
        left = round(self.center_x * width - side / 2)
        top = round(self.center_y * height - side / 2)
        left = min(max(left, 0), width - side)
        top = min(max(top, 0), height - side)
        return left, top, left + side, top + side


def process_image(
    image: UploadedFile,
    *,
    max_bytes: int,
    max_dimension: int,
    allowed_formats: set[str],
    output_format: str = "WEBP",
    crop: SquareCrop | None = None,
) -> ContentFile:
    """Validate, optionally crop, resize and re-encode an uploaded image, ready to be saved to storage.

    `allowed_formats` and `output_format` use Pillow format names ("JPEG", "PNG", "WEBP").
    With `crop`, the result is that square of the image; without, the whole image.
    The returned ContentFile has no name; the caller supplies one with a matching extension.
    Raises rest_framework ValidationError (-> 400) for anything that isn't an acceptable image.
    """
    if image.size > max_bytes:
        raise ValidationError({"image": f"Image must be {max_bytes // (1024 * 1024)} MB or smaller."})

    try:
        # Treat Pillow's "suspiciously many pixels" warning as an error: a small,
        # highly compressed file can still decode to gigabytes of memory.
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)

            image.seek(0)
            with Image.open(image) as img:  # lazy: reads only the header
                if img.format not in allowed_formats:
                    allowed = ", ".join(sorted(allowed_formats))
                    raise ValidationError({"image": f"Unsupported image type. Allowed: {allowed}."})
                img.load()  # full decode; corrupt data fails here

                # Phones store rotation as EXIF metadata; bake it into the pixels
                # before re-encoding discards the metadata.
                img = ImageOps.exif_transpose(img)

                # Crop after rotating, so the box matches the image the user saw in the editor
                if crop is not None:
                    img = img.crop(crop.box(*img.size))

                # Shrinks in place, keeps aspect ratio, never enlarges.
                img.thumbnail((max_dimension, max_dimension), Image.Resampling.LANCZOS)

                # Normalise odd modes (palette, greyscale+alpha, CMYK, 16-bit...);
                # JPEG has no alpha channel at all.
                if img.mode not in ("RGB", "RGBA"):
                    img = img.convert("RGBA")
                if output_format == "JPEG":
                    img = img.convert("RGB")

                # Re-encoding writes only pixel data, so EXIF (GPS, camera, etc.) is dropped.
                buffer = BytesIO()
                img.save(buffer, format=output_format, quality=85)
    except (UnidentifiedImageError, Image.DecompressionBombError, Image.DecompressionBombWarning, OSError) as exc:
        raise ValidationError(INVALID_IMAGE) from exc

    return ContentFile(buffer.getvalue())
