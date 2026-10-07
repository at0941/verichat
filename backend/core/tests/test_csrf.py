from django.core.cache import cache
from rest_framework.test import APIClient, APITestCase

from ..models import User

PASSWORD = "Correct-Horse-42"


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
