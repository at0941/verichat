from django.conf import settings
from django.db import models
from django.db.models import Q


class Report(models.Model):
    """A user's report against a post or a comment, and its moderation status (FR-12, FR-13).

    Exactly one of `post` and `comment` is set, as in the data model's REPORT
    (postId / commentId). The data model's reason varchar(200) is split into
    `reason`, one of the frontend's fixed categories, and the reporter's
    optional `detail`. `resolved_by` / `resolved_at` record which admin
    dismissed or actioned it and when, for the admin panel (FR-14).
    """

    class Reason(models.TextChoices):
        # Values match the frontend's ReportReason
        MISINFORMATION = "misinformation"
        SPAM = "spam"
        HARASSMENT = "harassment"
        HATE_SPEECH = "hate_speech"
        VIOLENCE = "violence"
        NSFW = "nsfw"
        COPYRIGHT = "copyright"
        OTHER = "other"

    class Status(models.TextChoices):
        PENDING = "PENDING"  # waiting for an admin
        DISMISSED = "DISMISSED"  # an admin decided no action was needed
        ACTIONED = "ACTIONED"  # an admin removed the content (or otherwise acted)

    reporter = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="reports"
    )
    post = models.ForeignKey("core.Post", null=True, blank=True, on_delete=models.CASCADE, related_name="reports")
    comment = models.ForeignKey(
        "core.Comment", null=True, blank=True, on_delete=models.CASCADE, related_name="reports"
    )

    reason = models.CharField(max_length=20, choices=Reason.choices)
    detail = models.CharField(max_length=200, blank=True)

    status = models.CharField(max_length=15, choices=Status.choices, default=Status.PENDING)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="resolved_reports"
    )
    resolved_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(Q(post__isnull=False) & Q(comment__isnull=True))
                | (Q(post__isnull=True) & Q(comment__isnull=False)),
                name="report_targets_post_or_comment",
            ),
            # One report per user per item; the frontend's hasReported() relies on this
            models.UniqueConstraint(
                fields=["reporter", "post"], condition=Q(post__isnull=False), name="unique_post_report"
            ),
            models.UniqueConstraint(
                fields=["reporter", "comment"], condition=Q(comment__isnull=False), name="unique_comment_report"
            ),
            models.CheckConstraint(
                condition=Q(reason__in=["misinformation", "spam", "harassment", "hate_speech", "violence", "nsfw", "copyright", "other"]),
                name="report_valid_reason",
            ),
            models.CheckConstraint(
                condition=Q(status="PENDING", resolved_by__isnull=True, resolved_at__isnull=True)
                | Q(status__in=["DISMISSED", "ACTIONED"], resolved_at__isnull=False),
                name="report_consistent_resolution",
            ),
        ]
        indexes = [models.Index(fields=["status", "-created_at"], name="report_queue_idx")]
        ordering = ["-created_at", "-id"]

    @property
    def target_type(self) -> str:
        return "post" if self.post_id else "comment"

    def __str__(self):
        target = f"post #{self.post_id}" if self.post_id else f"comment #{self.comment_id}"
        return f"Report #{self.pk} on {target} ({self.status})"
