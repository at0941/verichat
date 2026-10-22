from django.conf import settings
from django.db import models


class PostVote(models.Model):
    """One user's up or down vote on a post (FR-11).

    The data model's POST_VOTE used (userId, postId) as a composite key; here
    that is a unique constraint over an ordinary id. `created_at` is extra: the
    feed counts only votes cast up to the browse's `as_of`, and rising needs to
    know which votes are recent. Changing a vote moves its `created_at` too, so
    a flipped vote counts as cast at the time it was flipped.
    """

    class Value(models.IntegerChoices):
        UP = 1
        DOWN = -1

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="post_votes")
    post = models.ForeignKey("core.Post", on_delete=models.CASCADE, related_name="votes")
    value = models.SmallIntegerField(choices=Value.choices)
    created_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "post"], name="unique_post_vote"),
            models.CheckConstraint(condition=models.Q(value__in=[1, -1]), name="post_vote_value_up_or_down"),
        ]
        indexes = [models.Index(fields=["post", "created_at"], name="post_vote_recent_idx")]

    def __str__(self):
        return f"{self.user} {'+' if self.value > 0 else '-'}1 on post #{self.post_id}"
