from django.utils import timezone
from rest_framework import serializers

from ..models import FactCheck

POLL_SECONDS = 3  # how often to re-check a job that's queued or running
MAX_POLL_SECONDS = 60  # a job waiting out a rate limit is polled at least this often


class FactCheckSummarySerializer(serializers.ModelSerializer):
    """Just enough for the verdict badge on a post in the feed (FR-17)."""

    sourceCount = serializers.SerializerMethodField()
    checkedAt = serializers.DateTimeField(source="checked_at", read_only=True)
    pollAfter = serializers.SerializerMethodField()

    class Meta:
        model = FactCheck
        fields = ["id", "status", "verdict", "confidence", "sourceCount", "checkedAt", "pollAfter"]
        read_only_fields = fields

    def get_sourceCount(self, job) -> int:
        return len(job.sources)

    def get_pollAfter(self, job) -> int | None:
        """Seconds until it's worth asking again, or None once the job is finished."""
        if job.status not in (FactCheck.Status.PENDING, FactCheck.Status.RUNNING):
            return None
        # A job waiting to retry after a rate limit won't change before its next attempt
        wait = (job.next_attempt_at - timezone.now()).total_seconds()
        return int(min(max(wait, POLL_SECONDS), MAX_POLL_SECONDS))


class FactCheckSerializer(FactCheckSummarySerializer):
    """The full result for a post's own page: explanation, claims and sources (FR-17)."""

    createdAt = serializers.DateTimeField(source="created_at", read_only=True)

    class Meta(FactCheckSummarySerializer.Meta):
        fields = FactCheckSummarySerializer.Meta.fields + ["explanation", "claims", "sources", "createdAt"]
        read_only_fields = fields


class FactCheckRequestSerializer(serializers.Serializer):
    """Text to fact-check. Goes away once checks are triggered by creating a Post."""

    title = serializers.CharField(max_length=300)
    # A default (not just required=False) so an omitted body still reaches enqueue() as ""
    body = serializers.CharField(default="", allow_blank=True, max_length=40000)
