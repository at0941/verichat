import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.models import AbstractUser
from django.db import models
from django.utils import timezone


class User(AbstractUser):
    """Custom user model.

    Declared before the first migration so profile fields (display name, bio,
    avatar, karma) can be added later without swapping AUTH_USER_MODEL, which
    Django does not support after the initial migration.
    """

    email = models.EmailField(unique=True)


def hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


class AuthToken(models.Model):
    """A login session for one device.

    Only the SHA-256 of the token is stored, so a leaked database or backup
    cannot be replayed as a login. The raw token exists only in the client's
    HttpOnly cookie.
    """

    token_hash = models.CharField(max_length=64, primary_key=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="auth_tokens")
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(db_index=True)
    last_used_at = models.DateTimeField(default=timezone.now)
    user_agent = models.CharField(max_length=255, blank=True)

    @classmethod
    def issue(cls, user, user_agent: str = "") -> tuple[str, "AuthToken"]:
        """Create a token for `user`. Returns (raw_token, row); the raw token is never persisted."""
        raw = secrets.token_urlsafe(32)
        row = cls.objects.create(
            token_hash=hash_token(raw),
            user=user,
            expires_at=timezone.now() + timedelta(seconds=settings.AUTH_TOKEN_TTL),
            user_agent=user_agent[:255],
        )
        return raw, row

    @property
    def is_expired(self) -> bool:
        return timezone.now() >= self.expires_at

    def __str__(self):
        return f"{self.user} ({self.token_hash[:8]}…)"
