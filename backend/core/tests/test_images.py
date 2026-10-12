from io import BytesIO

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase
from PIL import Image
from rest_framework.exceptions import ValidationError

from ..services.images import process_image

# Pure image processing: no database needed, hence SimpleTestCase.

LIMITS = {"max_bytes": 2 * 1024 * 1024, "max_dimension": 512, "allowed_formats": {"JPEG", "PNG", "WEBP"}}
ORIENTATION = 0x0112  # EXIF tag


def make_upload(size=(100, 100), fmt="PNG", mode="RGB", **save_kwargs) -> SimpleUploadedFile:
    buffer = BytesIO()
    Image.new(mode, size, "red").save(buffer, format=fmt, **save_kwargs)
    return SimpleUploadedFile(f"upload.{fmt.lower()}", buffer.getvalue())


def open_result(result) -> Image.Image:
    return Image.open(BytesIO(result.read()))


class ProcessImageTests(SimpleTestCase):
    def test_shrinks_longest_side_and_keeps_aspect_ratio(self):
        out = open_result(process_image(make_upload((2000, 1000)), **LIMITS))
        self.assertEqual(out.size, (512, 256))
        self.assertEqual(out.format, "WEBP")

    def test_does_not_enlarge_small_images(self):
        out = open_result(process_image(make_upload((100, 50)), **LIMITS))
        self.assertEqual(out.size, (100, 50))

    def test_rejects_oversized_upload(self):
        with self.assertRaises(ValidationError):
            process_image(make_upload(), **{**LIMITS, "max_bytes": 10})

    def test_rejects_disallowed_format(self):
        with self.assertRaises(ValidationError):
            process_image(make_upload(fmt="GIF", mode="P"), **LIMITS)

    def test_rejects_corrupt_image(self):
        with self.assertRaises(ValidationError):
            process_image(SimpleUploadedFile("fake.png", b"not an image"), **LIMITS)

    def test_output_is_reencoded_and_exif_stripped(self):
        exif = Image.Exif()
        exif[ORIENTATION] = 6  # "rotate 90° clockwise to display"
        upload = make_upload((200, 100), fmt="JPEG", exif=exif.tobytes())

        out = open_result(process_image(upload, **LIMITS))

        self.assertEqual(out.size, (100, 200))  # rotation applied to the pixels
        self.assertNotIn(ORIENTATION, out.getexif())

    def test_transparent_image_converts_to_jpeg(self):
        upload = make_upload(fmt="PNG", mode="RGBA")
        out = open_result(process_image(upload, **LIMITS, output_format="JPEG"))
        self.assertEqual((out.format, out.mode), ("JPEG", "RGB"))
