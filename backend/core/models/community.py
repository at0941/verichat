from django.conf import settings
from django.db import models
from django.db.models import Count, Exists, OuterRef, Value

from .user import hex_colour


class CommunityQuerySet(models.QuerySet):
    def with_member_count(self):
        """Annotate each community with `member_count`, counted from its memberships.

        Replaces the data model's stored memberCount column, which nothing kept
        in sync with who had actually joined.
        """
        return self.annotate(member_count=Count("memberships")).order_by("name", "id")

    def with_is_member(self, user):
        """Annotate each community with `is_member`: whether `user` has joined it.

        Always False when signed out. Exists keeps it one query alongside
        with_member_count(), with no extra join to multiply the member count.
        """
        if user.is_authenticated:  # AnonymousUser is truthy, so `if user` isn't enough
            is_member = Exists(CommunityMembership.objects.filter(community=OuterRef("pk"), user=user))
        else:
            is_member = Value(False)
        return self.annotate(is_member=is_member)


class Community(models.Model):
    """A topic-based discussion space that posts belong to (FR-06, FR-07)."""

    name = models.CharField(max_length=30, unique=True)
    description = models.CharField(max_length=300, blank=True)
    banner_color_hex = models.CharField(max_length=6, blank=True, validators=[hex_colour])
    created_at = models.DateTimeField(auto_now_add=True)

    members = models.ManyToManyField(
        settings.AUTH_USER_MODEL, through="CommunityMembership", related_name="communities", blank=True
    )

    objects = CommunityQuerySet.as_manager()

    class Meta:
        verbose_name_plural = "communities"
        ordering = ["name"]

    def __str__(self):
        return self.name


class CommunityMembership(models.Model):
    """A user having joined a community.

    Not in the original data model, which had a memberCount but nothing to
    count; added so membership can be joined, left and listed per user.
    """

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="community_memberships")
    community = models.ForeignKey(Community, on_delete=models.CASCADE, related_name="memberships")
    joined_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "community"], name="unique_community_membership")]
        ordering = ["-joined_at"]

    def __str__(self):
        return f"{self.user} in {self.community}"
