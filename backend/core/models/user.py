from django.contrib.auth.models import AbstractUser
from django.core.validators import RegexValidator
from django.db import models

hex_colour = RegexValidator(r"^[0-9A-Fa-f]{6}$", "Enter a 6-digit hex colour without the leading #.")


class User(AbstractUser):
    """Custom user model.

    Declared before the first migration so profile fields (display name, bio,
    avatar, karma) can be added later without swapping AUTH_USER_MODEL, which
    Django does not support after the initial migration.

    `is_staff` is the data model's isAdmin and `date_joined` its createdAt.
    """

    email = models.EmailField(unique=True)

    # Profile (FR-04, FR-05)
    display_name = models.CharField(max_length=30, blank=True)
    bio = models.CharField(max_length=200, blank=True)
    avatar_color_hex = models.CharField(max_length=6, blank=True, validators=[hex_colour])
    profile_picture = models.ImageField(upload_to="avatars/", blank=True, null=True)
