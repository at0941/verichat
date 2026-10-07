from datetime import timedelta

from django.conf import settings
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from .models import AuthToken, User, hash_token

PASSWORD = "Correct-Horse-42"


class AuthTests(APITestCase):
    def setUp(self):
        cache.clear()  # reset throttle counters
        self.user = User.objects.create_user("alice", "alice@example.com", PASSWORD)

    def login(self, client=None, email="alice@example.com", password=PASSWORD):
        return (client or self.client).post("/api/auth/login/", {"email": email, "password": password})

    def test_register_creates_user_and_logs_in(self):
        res = self.client.post(
            "/api/auth/register/", {"username": "bob_1", "email": "Bob@Example.com", "password": PASSWORD}
        )
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data["email"], "bob@example.com")
        self.assertIn(settings.AUTH_COOKIE_NAME, res.cookies)
        self.assertEqual(self.client.get("/api/auth/me/").data["username"], "bob_1")

    def test_register_rejects_duplicates_case_insensitively(self):
        res = self.client.post(
            "/api/auth/register/", {"username": "ALICE", "email": "ALICE@example.com", "password": PASSWORD}
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("username", res.data)
        self.assertIn("email", res.data)

    def test_register_rejects_weak_password(self):
        res = self.client.post("/api/auth/register/", {"username": "bob", "email": "b@x.com", "password": "password"})
        self.assertEqual(res.status_code, 400)

    def test_password_is_hashed_with_argon2(self):
        self.assertTrue(self.user.password.startswith("argon2"))

    def test_login_sets_httponly_cookie_and_stores_only_hash(self):
        res = self.login()
        self.assertEqual(res.status_code, 200)
        cookie = res.cookies[settings.AUTH_COOKIE_NAME]
        self.assertTrue(cookie["httponly"])
        self.assertEqual(cookie["samesite"], "Lax")
        self.assertNotIn("token", res.data)

        raw = cookie.value
        self.assertFalse(AuthToken.objects.filter(token_hash=raw).exists())
        self.assertTrue(AuthToken.objects.filter(token_hash=hash_token(raw)).exists())

    def test_login_failures_are_indistinguishable(self):
        wrong_pw = self.login(password="nope")
        no_user = self.login(email="nobody@example.com")
        self.assertEqual(wrong_pw.status_code, 401)
        self.assertEqual(wrong_pw.data, no_user.data)

    def test_inactive_user_cannot_log_in(self):
        self.user.is_active = False
        self.user.save()
        self.assertEqual(self.login().status_code, 401)

    def test_me_requires_auth(self):
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

    def test_forged_token_rejected(self):
        self.client.cookies[settings.AUTH_COOKIE_NAME] = "not-a-real-token"
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

    def test_expired_token_rejected_and_deleted(self):
        self.login()
        AuthToken.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        self.assertFalse(AuthToken.objects.exists())

    def test_logout_revokes_token_server_side(self):
        raw = self.login().cookies[settings.AUTH_COOKIE_NAME].value
        self.assertEqual(self.client.post("/api/auth/logout/").status_code, 204)
        self.assertFalse(AuthToken.objects.exists())

        # Replaying the old cookie value no longer works.
        replay = APIClient()
        replay.cookies[settings.AUTH_COOKIE_NAME] = raw
        self.assertEqual(replay.get("/api/auth/me/").status_code, 401)

    def test_logout_all_revokes_every_device(self):
        other_device = APIClient()
        self.login()
        self.login(other_device)
        self.assertEqual(AuthToken.objects.count(), 2)
        self.client.post("/api/auth/logout-all/")
        self.assertEqual(other_device.get("/api/auth/me/").status_code, 401)

    def test_login_is_rate_limited(self):
        for _ in range(5):
            self.login(password="nope")
        self.assertEqual(self.login().status_code, 429)


class CsrfTests(APITestCase):
    """The test client skips CSRF by default; these enable real checks."""

    def setUp(self):
        cache.clear()
        User.objects.create_user("alice", "alice@example.com", PASSWORD)
        self.client = APIClient(enforce_csrf_checks=True)

    def test_login_without_csrf_token_rejected(self):
        res = self.client.post("/api/auth/login/", {"email": "alice@example.com", "password": PASSWORD})
        self.assertEqual(res.status_code, 403)

    def test_authenticated_unsafe_request_requires_csrf(self):
        csrf = self.client.get("/api/auth/csrf/").cookies["csrftoken"].value
        res = self.client.post(
            "/api/auth/login/", {"email": "alice@example.com", "password": PASSWORD}, HTTP_X_CSRFTOKEN=csrf
        )
        self.assertEqual(res.status_code, 200)

        # Cookie alone (what a cross-site attacker can cause) is not enough.
        self.assertEqual(self.client.post("/api/auth/logout/").status_code, 403)
        self.assertEqual(self.client.post("/api/auth/logout/", HTTP_X_CSRFTOKEN=csrf).status_code, 204)
