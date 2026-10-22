from django.conf import settings
from django.db import models
from django.utils import timezone

from ..services.factcheck.types import Verdict


class FactCheck(models.Model):
    """One fact-check job and, once finished, its result (FR-15 to FR-17).

    The table doubles as the job queue: rows start PENDING, the
    `process_factchecks` worker claims them one at a time and moves them to
    DONE or FAILED. The UI polls the row's status until it is no longer
    PENDING/RUNNING, so the "Checking…" badge survives refreshes and is the
    same for every viewer.

    TODO: once the Post model exists, add
        post = models.ForeignKey("core.Post", on_delete=models.CASCADE, related_name="fact_checks")
    and have creating/editing a post enqueue a check. Until then the title and
    body are snapshotted here, which is worth keeping anyway: a check judges the
    text as it was when checked, not after later edits.
    """

    class Status(models.TextChoices):
        PENDING = "PENDING"  # waiting in the queue (or waiting to retry)
        RUNNING = "RUNNING"  # claimed by a worker
        DONE = "DONE"  # verdict available
        FAILED = "FAILED"  # gave up; see last_error

    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="fact_checks"
    )
    title = models.CharField(max_length=300)
    body = models.TextField(blank=True)

    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    attempts = models.PositiveSmallIntegerField(default=0)
    # The worker only picks up PENDING rows whose time has come; rate-limited
    # jobs are pushed back by the provider's Retry-After.
    next_attempt_at = models.DateTimeField(default=timezone.now)
    last_error = models.CharField(max_length=500, blank=True)  # never store API keys or full URLs here

    # Result, filled in when status becomes DONE
    verdict = models.CharField(max_length=12, choices=[(v.value, v.value) for v in Verdict], blank=True)
    confidence = models.PositiveSmallIntegerField(null=True, blank=True)  # 0-100
    explanation = models.TextField(blank=True)
    claims = models.JSONField(default=list, blank=True)  # ["claim text", ...]
    # Copied from API data, never from the model's reply: published fact-checks
    # (Fact Check Tools API) first, then web search results (Tavily or Wikipedia).
    # [{"source", "site", "url", "summary", "rating", "reviewDate", "claim", "kind", "excerpt"}, ...]
    # kind is "FACT_CHECK" or "WEB"; only fact-checks have rating and reviewDate, only web results excerpt.
    sources = models.JSONField(default=list, blank=True)
    checked_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [models.Index(fields=["status", "next_attempt_at"], name="factcheck_queue_idx")]
        ordering = ["-created_at"]

    def __str__(self):
        return f"FactCheck #{self.pk} ({self.status}) {self.title[:40]}"
