from django.conf import settings
from django.db import models
from django.db.models.signals import post_save, pre_delete, pre_save
from django.dispatch import receiver
from django.utils import timezone


class PostVote(models.Model):
    """One user's up or down vote on a post (FR-11).

    The data model's POST_VOTE used (userId, postId) as a composite key; here
    that is a unique constraint over an ordinary id. `created_at` is extra: the
    feed counts only votes cast up to the browse's `as_of`, and rising needs to
    know which votes are recent. Changing a vote moves its `created_at` too, so
    a flipped vote counts as cast at the time it was flipped.
    Its previous interval is retained in PostVoteHistory for existing browses.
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


class PostVoteHistory(models.Model):
    """Previous vote intervals, retained so an asOf browse can reconstruct its scores.

    Current votes remain in PostVote, preserving its uniqueness and live-total API.
    History needs no voter identity: feed sorting only sums values per post.
    """

    post = models.ForeignKey("core.Post", on_delete=models.CASCADE, related_name="vote_history")
    value = models.SmallIntegerField(choices=PostVote.Value.choices)
    created_at = models.DateTimeField()
    ended_at = models.DateTimeField()

    class Meta:
        indexes = [models.Index(fields=["post", "ended_at"], name="post_vote_history_idx")]


@receiver(pre_save, sender=PostVote)
def remember_previous_vote(sender, instance, **kwargs):
    instance._previous_vote = sender.objects.filter(pk=instance.pk).first() if instance.pk else None


@receiver(post_save, sender=PostVote)
def archive_changed_vote(sender, instance, **kwargs):
    previous = getattr(instance, "_previous_vote", None)
    if previous is not None:
        PostVoteHistory.objects.create(
            post_id=previous.post_id, value=previous.value,
            created_at=previous.created_at, ended_at=instance.created_at,
        )


@receiver(pre_delete, sender=PostVote)
def archive_cleared_vote(sender, instance, origin, **kwargs):
    # A cascading post deletion also deletes history; don't insert a new FK to it.
    origin_model = getattr(origin, "model", type(origin))
    if origin_model is sender or origin_model._meta.label_lower == settings.AUTH_USER_MODEL.lower():
        PostVoteHistory.objects.create(
            post_id=instance.post_id, value=instance.value,
            created_at=instance.created_at, ended_at=timezone.now(),
        )
