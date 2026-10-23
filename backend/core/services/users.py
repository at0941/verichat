"""User profile business logic. Views stay thin and call into here."""

from uuid import uuid4

from django.conf import settings

from ..models import User
from .images import SquareCrop, process_image


def calculate_karma(user: User) -> int:
    """Return the user's karma (FR-10).

    TODO: sum the voteValue of every PostVote and CommentVote cast on content
    authored by `user`, once those models exist. Consider whether this should
    be computed on read or denormalised onto User and updated on each vote.
    """
    return 0


def update_profile(user: User, data: dict) -> User:
    """Apply validated profile changes (display name, bio, avatar colour) to `user` (FR-04)."""
    for field, value in data.items():
        setattr(user, field, value)
    user.save(update_fields=list(data))

    return user


def set_profile_picture(user: User, image, crop: SquareCrop | None = None) -> User:
    """Store `image` as the user's profile picture, replacing any existing one (FR-05).

    Avatars are always square: `crop` is the square the user framed in the
    editor, and without one the largest centred square is used.
    Raises rest_framework ValidationError (-> 400) if the upload isn't an acceptable image.
    """
    content = process_image(
        image,
        max_bytes=settings.AVATAR_MAX_BYTES,
        max_dimension=settings.AVATAR_MAX_DIMENSION,
        allowed_formats=settings.AVATAR_ALLOWED_FORMATS,
        crop=crop or SquareCrop(),
    )

    # Capture the old path as a string: user.profile_picture is mutated in place below.
    old_name = user.profile_picture.name

    # A fresh name per upload, so browsers/CDNs never serve a cached old avatar.
    user.profile_picture.save(f"{user.pk}-{uuid4().hex[:12]}.webp", content, save=False)
    user.save(update_fields=["profile_picture"])

    # Only remove the old file once the new one is safely saved.
    if old_name and old_name != user.profile_picture.name:
        user.profile_picture.storage.delete(old_name)

    return user


def remove_profile_picture(user: User) -> User:
    """Remove the user's profile picture and its stored file (FR-05)."""
    user.profile_picture.delete(save=False)
    user.save(update_fields=["profile_picture"])

    return user


