from django.conf import settings
from django.db import models
from django.db.models import Count, OuterRef, Q, Subquery, Value
from django.db.models.functions import Coalesce


class PostQuerySet(models.QuerySet):
    def with_feed_fields(self, user):
        """Annotate what PostSerializer shows beyond the post's own columns.

        `upvotes`/`downvotes` are live totals, `user_vote` is `user`'s own vote
        (1, -1 or 0; always 0 when signed out) and `comment_count` counts the
        comments that haven't been removed.
        """
        from .comment import Comment
        from .vote import PostVote

        if user.is_authenticated:
            own_vote = PostVote.objects.filter(post=OuterRef("pk"), user=user).values("value")[:1]
            user_vote = Coalesce(Subquery(own_vote), 0)
        else:
            user_vote = Value(0)
        # A subquery, not Count("comments"): a second join next to the votes one
        # would multiply every vote total (and the sorters' Sum) by the comment count.
        comments = (
            Comment.objects.filter(post=OuterRef("pk"), removed=False)
            .values("post")
            .annotate(count=Count("pk"))
            .values("count")
        )

        return self.annotate(
            upvotes=Count("votes", filter=Q(votes__value=1)),
            downvotes=Count("votes", filter=Q(votes__value=-1)),
            user_vote=user_vote,
            comment_count=Coalesce(Subquery(comments), 0),
        )


class Post(models.Model):
    """A post within a community (FR-07, FR-08).

    Vote totals and comment counts are not stored here, unlike the data
    model's upvotes/downvotes/commentCount columns: like Community's
    member_count they are annotated from the PostVote and Comment tables
    (see PostQuerySet.with_feed_fields), so they cannot drift.

    Removal is soft (FR-14): moderators set `removed` so the thread and its
    reports survive, and listings filter removed posts out.
    """

    community = models.ForeignKey("core.Community", on_delete=models.CASCADE, related_name="posts")
    # SET_NULL keeps the thread and its comments when an account is deleted.
    author = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="posts")

    title = models.CharField(max_length=150)
    body = models.CharField(max_length=800, blank=True)  # may be empty for a link post
    url = models.URLField(blank=True)  # optional external link from the post creation wireframe

    # The post's fact-check (FR-15 to FR-17). Several posts with identical text
    # can share one, since enqueue() reuses jobs. Null until one is queued.
    fact_check = models.ForeignKey(
        "core.FactCheck", null=True, blank=True, on_delete=models.SET_NULL, related_name="posts"
    )

    is_pinned = models.BooleanField(default=False)
    removed = models.BooleanField(default=False)
    removed_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = PostQuerySet.as_manager()

    class Meta:
        indexes = [models.Index(fields=["community", "-created_at"], name="post_community_feed_idx")]
        ordering = ["-created_at"]

    def __str__(self):
        return f"Post #{self.pk} {self.title[:40]}"
