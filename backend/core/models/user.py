from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    """Custom user model.

    Declared before the first migration so profile fields (display name, bio,
    avatar, karma) can be added later without swapping AUTH_USER_MODEL, which
    Django does not support after the initial migration.
    """

    email = models.EmailField(unique=True)
