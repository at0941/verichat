"""Generic image processing for uploads. Knows nothing about users or models;
callers pass in their own limits (e.g. settings.AVATAR_*)."""

import warnings
from io import BytesIO

from django.core.files.base import ContentFile
from django.core.files.uploadedfile import UploadedFile
from PIL import Image, ImageOps, UnidentifiedImageError
from rest_framework.exceptions import ValidationError

INVALID_IMAGE = {"image": "Upload a valid image file."}


def process_image(
    image: UploadedFile,
    *,
    max_bytes: int,
    max_dimension: int,
    allowed_formats: set[str],
    output_format: str = "WEBP",
) -> ContentFile:
    """Validate, resize and re-encode an uploaded image, ready to be saved to storage.

    `allowed_formats` and `output_format` use Pillow format names ("JPEG", "PNG", "WEBP").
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
