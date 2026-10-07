from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from rest_framework import exceptions
from rest_framework.authentication import BaseAuthentication, CSRFCheck

from .models import AuthToken, hash_token

# Avoid a DB write on every request; refresh last_used_at at most this often.
LAST_USED_RESOLUTION = timedelta(minutes=5)


def enforce_csrf(request):
    """Apply Django's CSRF check to a DRF request (DRF views are csrf_exempt by default)."""
    check = CSRFCheck(lambda req: None)
    check.process_request(request)
    reason = check.process_view(request, None, (), {})
    if reason:
        raise exceptions.PermissionDenied(f"CSRF Failed: {reason}")


class CookieTokenAuthentication(BaseAuthentication):
    """Authenticates using the DB-backed token in the HttpOnly auth cookie.

    Because the browser attaches cookies automatically, every authenticated
    request is CSRF-checked, as Django's own session auth does.
    """

    def authenticate(self, request):
        raw = request.COOKIES.get(settings.AUTH_COOKIE_NAME)
        if not raw:
            return None

        try:
            token = AuthToken.objects.select_related("user").get(token_hash=hash_token(raw))
        except AuthToken.DoesNotExist:
            raise exceptions.AuthenticationFailed("Invalid or expired session.")

        if token.is_expired:
            token.delete()
            raise exceptions.AuthenticationFailed("Invalid or expired session.")
        if not token.user.is_active:
            raise exceptions.AuthenticationFailed("Account disabled.")

        enforce_csrf(request)

        now = timezone.now()
        if now - token.last_used_at > LAST_USED_RESOLUTION:
            AuthToken.objects.filter(pk=token.pk).update(last_used_at=now)

        return token.user, token

    def authenticate_header(self, request):
        # Makes DRF answer 401 (not 403) when credentials are missing/invalid.
        return "Cookie"
