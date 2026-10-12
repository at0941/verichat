from unittest import skip

from django.core.cache import cache
from rest_framework.test import APITestCase

from ..models import User

PASSWORD = "Correct-Horse-42"


class UserProfileTests(APITestCase):
    def setUp(self):
        cache.clear()  # reset throttle counters
        self.user = User.objects.create_user("alice", "alice@example.com", PASSWORD)

    def login(self):
        return self.client.post("/api/auth/login/", {"email": "alice@example.com", "password": PASSWORD})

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

    @skip("TODO: enable once services.users.update_profile is implemented")
    def test_update_own_profile(self):
        pass

    @skip("TODO: enable once services.users.update_profile is implemented")
    def test_update_rejects_invalid_avatar_colour(self):
        pass

    @skip("TODO: enable once services.users.set_profile_picture is implemented")
    def test_upload_and_replace_profile_picture(self):
        pass

    @skip("TODO: enable once services.users.remove_profile_picture is implemented")
    def test_remove_profile_picture(self):
        pass

    @skip("TODO: enable once services.users.calculate_karma is implemented")
    def test_karma_reflects_votes(self):
        pass
