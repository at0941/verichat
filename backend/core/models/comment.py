from django.conf import settings
from django.db import models
from django.db.models import Count, OuterRef, Q, Subquery, Value
from django.db.models.functions import Coalesce


class CommentQuerySet(models.QuerySet):
    def with_feed_fields(self, user):
        """Annotate what CommentSerializer shows beyond the comment's own columns.

        `upvotes`/`downvotes` are live totals and `user_vote` is `user`'s own
        vote (1, -1 or 0; always 0 when signed out). Mirrors PostQuerySet.
        """
        if user.is_authenticated:
            own_vote = CommentVote.objects.filter(comment=OuterRef("pk"), user=user).values("value")[:1]
            user_vote = Coalesce(Subquery(own_vote), 0)
        else:
            user_vote = Value(0)

        return self.annotate(
            upvotes=Count("votes", filter=Q(votes__value=1)),
            downvotes=Count("votes", filter=Q(votes__value=-1)),
            user_vote=user_vote,
        )


class Comment(models.Model):
    """A comment on a post, or a reply to another comment (FR-09).

    Replies nest through `parent`, the data model's parentId; top-level
    comments have none. Removal is soft (FR-14), like posts, so a removed
    comment's replies keep their place in the thread.
    """

    post = models.ForeignKey("core.Post", on_delete=models.CASCADE, related_name="comments")
    # SET_NULL keeps the thread readable when an account is deleted.
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="comments"
    )
    parent = models.ForeignKey("self", null=True, blank=True, on_delete=models.CASCADE, related_name="replies")

    body = models.CharField(max_length=300)  # varchar(300) in the data model

    removed = models.BooleanField(default=False)
    removed_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = CommentQuerySet.as_manager()

    class Meta:
        indexes = [models.Index(fields=["post", "created_at"], name="comment_thread_idx")]
        ordering = ["created_at"]  # oldest first, so a thread reads top to bottom

    def __str__(self):
        return f"Comment #{self.pk} on post #{self.post_id}"


class CommentVote(models.Model):
    """One user's up or down vote on a comment (FR-11). Mirrors PostVote."""

    class Value(models.IntegerChoices):
        UP = 1
        DOWN = -1

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="comment_votes")
    comment = models.ForeignKey(Comment, on_delete=models.CASCADE, related_name="votes")
    value = models.SmallIntegerField(choices=Value.choices)
    created_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "comment"], name="unique_comment_vote"),
            models.CheckConstraint(condition=models.Q(value__in=[1, -1]), name="comment_vote_value_up_or_down"),
        ]

    def __str__(self):
        return f"{self.user} {'+' if self.value > 0 else '-'}1 on comment #{self.comment_id}"
