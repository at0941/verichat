import tempfile
from io import BytesIO
from pathlib import Path
from unittest import skip

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image
from rest_framework.test import APITestCase

from ..models import User

PASSWORD = "Correct-Horse-42"
MEDIA = tempfile.mkdtemp()  # throwaway folder so test uploads never touch backend/media/


@override_settings(MEDIA_ROOT=MEDIA)
class UserProfileTests(APITestCase):
    def setUp(self):
        cache.clear()  # reset throttle counters
        self.user = User.objects.create_user("alice", "alice@example.com", PASSWORD)

    def login(self):
        return self.client.post("/api/auth/login/", {"email": "alice@example.com", "password": PASSWORD})

    def make_image(self, size=(100, 100)):
        buffer = BytesIO()
        Image.new("RGB", size, "red").save(buffer, format="PNG")
        return SimpleUploadedFile("test.png", buffer.getvalue())

    def test_public_profile_hides_email(self):
        res = self.client.get(f"/api/users/{self.user.pk}/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["username"], "alice")
        self.assertNotIn("email", res.data)

    def test_inactive_user_profile_is_not_found(self):
        self.user.is_active = False
        self.user.save()
        self.assertEqual(self.client.get(f"/api/users/{self.user.pk}/").status_code, 404)

    def test_profile_update_requires_login(self):
        self.assertEqual(self.client.patch("/api/auth/me/", {"bio": "hi"}).status_code, 401)

    def test_update_own_profile(self):
        self.login()
        res = self.client.patch("/api/auth/me/", {"displayName": "Alice A", "bio": "test", "avatarColor": "ff0000"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["displayName"], "Alice A")
        self.assertEqual(res.data["bio"], "test")
        self.assertEqual(res.data["avatarColor"], "ff0000")

        self.user.refresh_from_db()

        self.assertEqual(self.user.display_name, "Alice A")
        self.assertEqual(self.user.bio, "test")
        self.assertEqual(self.user.avatar_color_hex, "ff0000")

    def test_update_ignores_protected_fields(self):
        self.login()
        res = self.client.patch("/api/auth/me/", {"email": "hacker@example.com", "username": "hacker", "isAdmin": True})
        self.user.refresh_from_db()

        self.assertEqual(res.status_code, 200)
        self.assertEqual(self.user.email, "alice@example.com")
        self.assertEqual(self.user.username, "alice")
        self.assertEqual(self.user.is_staff, False)

    def test_update_rejects_invalid_avatar_colour(self):
        self.login()
        res1 = self.client.patch("/api/auth/me/", {"avatarColor": "zzzzzz"})
        res2 = self.client.patch("/api/auth/me/", {"avatarColor": "#ff0000"})

        self.assertEqual(res1.status_code, 400)
        self.assertIn("avatarColor", res1.data)

        self.assertEqual(res2.status_code, 400)
        self.assertIn("avatarColor", res2.data)

        self.user.refresh_from_db()
        self.assertEqual(self.user.avatar_color_hex, "")

    def test_upload_and_replace_profile_picture(self):
        self.login()
        res = self.client.put("/api/auth/me/picture/", {"image": self.make_image((2000, 1000))}, format="multipart")

        self.assertEqual(res.status_code, 200)
        self.assertIn("/media/avatars/", res.data["avatarImage"])

        self.user.refresh_from_db()
        first = Path(MEDIA, self.user.profile_picture.name)
        self.assertTrue(first.exists())
        self.assertEqual(Image.open(first).size, (512, 512))  # avatars are always square

        res2 = self.client.put("/api/auth/me/picture/", {"image": self.make_image((1024, 512))}, format="multipart")
        self.assertEqual(res2.status_code, 200)
        self.user.refresh_from_db()

        self.assertFalse(first.exists())
        self.assertTrue(Path(MEDIA, self.user.profile_picture.name).exists())

    def test_upload_keeps_the_framed_square(self):
        self.login()
        img = Image.new("RGB", (400, 200), "red")
        img.paste("blue", (0, 0, 200, 200))  # left half blue
        buffer = BytesIO()
        img.save(buffer, format="PNG")
        upload = SimpleUploadedFile("split.png", buffer.getvalue())

        res = self.client.put(
            "/api/auth/me/picture/", {"image": upload, "cropX": "0.25", "cropY": "0.5", "zoom": "2"}, format="multipart"
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.user.refresh_from_db()
        saved = Image.open(Path(MEDIA, self.user.profile_picture.name)).convert("RGB")
        self.assertEqual(saved.size, (100, 100))  # 200 / zoom 2
        red, green, blue = saved.getpixel((50, 50))
        self.assertTrue(blue > 240 and red < 15 and green < 15)  # blue, give or take WEBP's lossiness

    def test_out_of_range_crop_is_rejected(self):
        self.login()
        for fields in ({"cropX": "1.5"}, {"cropY": "-0.1"}, {"zoom": "0.5"}, {"zoom": "10"}, {"cropX": "left"}):
            with self.subTest(fields=fields):
                res = self.client.put("/api/auth/me/picture/", {"image": self.make_image(), **fields}, format="multipart")
                self.assertEqual(res.status_code, 400)

    def test_remove_profile_picture(self):
        self.login()
        self.client.put("/api/auth/me/picture/", {"image": self.make_image()}, format="multipart")
        self.user.refresh_from_db()
        path = Path(MEDIA, self.user.profile_picture.name)
        self.assertTrue(path.is_file())

        res = self.client.delete("/api/auth/me/picture/")
        self.assertEqual(res.status_code, 204)

        self.user.refresh_from_db()
        self.assertFalse(self.user.profile_picture)
        self.assertFalse(path.exists())

        # Removing again when there is no picture is still a success.
        self.assertEqual(self.client.delete("/api/auth/me/picture/").status_code, 204)

    def test_invalid_upload_preserves_existing_picture(self):
        self.login()
        self.client.put("/api/auth/me/picture/", {"image": self.make_image()}, format="multipart")
        self.user.refresh_from_db()
        original_name = self.user.profile_picture.name
        original = Path(MEDIA, original_name).read_bytes()
        cases = [
            {"image": SimpleUploadedFile("bad.png", b"not an image")},
            *({"image": self.make_image(), field: value}
              for field in ("cropX", "cropY", "zoom")
              for value in ("NaN", "Infinity", "-Infinity", "", "wrong")),
        ]
        for fields in cases:
            with self.subTest(fields={key: value for key, value in fields.items() if key != "image"}):
                res = self.client.put("/api/auth/me/picture/", fields, format="multipart")
                self.assertEqual(res.status_code, 400)
                self.user.refresh_from_db()
                self.assertEqual(self.user.profile_picture.name, original_name)
                self.assertEqual(Path(MEDIA, original_name).read_bytes(), original)

    def test_picture_changes_require_authentication(self):
        self.assertEqual(self.client.put(
            "/api/auth/me/picture/", {"image": self.make_image()}, format="multipart"
        ).status_code, 401)
        self.assertEqual(self.client.delete("/api/auth/me/picture/").status_code, 401)

    @skip("TODO: enable once services.users.calculate_karma is implemented")
    def test_karma_reflects_votes(self):
        pass
