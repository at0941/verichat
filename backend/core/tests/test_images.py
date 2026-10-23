from io import BytesIO

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase
from PIL import Image
from rest_framework.exceptions import ValidationError

from ..services.images import MAX_ZOOM, SquareCrop, process_image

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


def make_split_upload(size=(200, 100)) -> SimpleUploadedFile:
    """Left half blue, right half red, so a crop's position shows in its colour."""
    img = Image.new("RGB", size, "red")
    img.paste("blue", (0, 0, size[0] // 2, size[1]))
    buffer = BytesIO()
    img.save(buffer, format="PNG")
    return SimpleUploadedFile("split.png", buffer.getvalue())


class SquareCropTests(SimpleTestCase):
    def test_default_is_the_largest_centred_square(self):
        self.assertEqual(SquareCrop().box(200, 100), (50, 0, 150, 100))
        self.assertEqual(SquareCrop().box(100, 300), (0, 100, 100, 200))

    def test_zoom_shrinks_the_square_around_the_centre(self):
        self.assertEqual(SquareCrop(zoom=2).box(200, 100), (75, 25, 125, 75))

    def test_square_is_kept_inside_the_image(self):
        self.assertEqual(SquareCrop(center_x=0, center_y=0).box(200, 100), (0, 0, 100, 100))
        self.assertEqual(SquareCrop(center_x=1, center_y=1, zoom=2).box(200, 100), (150, 50, 200, 100))

    def test_zoom_is_capped(self):
        self.assertEqual(SquareCrop(zoom=100).box(400, 400), SquareCrop(zoom=MAX_ZOOM).box(400, 400))

    def test_tiny_and_odd_images_use_integer_source_pixels(self):
        self.assertEqual(SquareCrop(zoom=4).box(1, 1), (0, 0, 1, 1))
        self.assertEqual(SquareCrop(zoom=2).box(9, 5), (4, 2, 6, 4))

    def test_crop_boxes_remain_square_and_inside_all_image_shapes(self):
        for width, height in ((1, 1), (2, 100), (100, 2), (101, 101), (60000, 200)):
            for zoom in (1, 1.01, 2, 4):
                for x, y in ((0, 0), (1, 1), (0.5, 0.5)):
                    with self.subTest(size=(width, height), zoom=zoom, center=(x, y)):
                        left, top, right, bottom = SquareCrop(x, y, zoom).box(width, height)
                        self.assertTrue(0 <= left < right <= width)
                        self.assertTrue(0 <= top < bottom <= height)
                        self.assertEqual(right - left, bottom - top)


class CroppedProcessImageTests(SimpleTestCase):
    def assertColor(self, actual, expected, tolerance=8):
        self.assertTrue(all(abs(a - e) <= tolerance for a, e in zip(actual, expected)), f"{actual} != {expected}")

    def test_crop_keeps_the_chosen_square(self):
        left = open_result(process_image(make_split_upload(), **LIMITS, crop=SquareCrop(center_x=0.25)))
        right = open_result(process_image(make_split_upload(), **LIMITS, crop=SquareCrop(center_x=0.75)))
        self.assertEqual(left.size, (100, 100))
        # WEBP is lossy, so colours come back a shade off: compare with a tolerance
        self.assertColor(left.convert("RGB").getpixel((50, 50)), (0, 0, 255))
        self.assertColor(right.convert("RGB").getpixel((50, 50)), (255, 0, 0))

    def test_cropped_square_is_still_shrunk_to_the_limit(self):
        out = open_result(process_image(make_upload((3000, 2000)), **LIMITS, crop=SquareCrop()))
        self.assertEqual(out.size, (512, 512))

    def test_crop_applies_after_exif_rotation(self):
        # Stored 200x100 but tagged "rotate 90", so it displays 100x200: the crop must fit that
        exif = Image.Exif()
        exif[ORIENTATION] = 6
        upload = make_upload((200, 100), fmt="JPEG", exif=exif.tobytes())
        out = open_result(process_image(upload, **LIMITS, crop=SquareCrop(center_y=0)))
        self.assertEqual(out.size, (100, 100))
