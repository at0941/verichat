from rest_framework import serializers

from ..models import Report


class ReportSerializer(serializers.ModelSerializer):
    """A report as the admin panel sees it, in the shape of the frontend's Report type (FR-13).

    Expects select_related("reporter", "resolved_by", "post__author", "comment__author").
    `target` is a snapshot of the reported post or comment, so the panel can
    show what was reported without a second request.
    """

    targetType = serializers.CharField(source="target_type", read_only=True)
    targetId = serializers.SerializerMethodField()
    reportedBy = serializers.CharField(source="reporter.username", read_only=True, allow_null=True, default=None)
    resolvedBy = serializers.CharField(source="resolved_by.username", read_only=True, allow_null=True, default=None)
    createdAt = serializers.DateTimeField(source="created_at", read_only=True)
    resolvedAt = serializers.DateTimeField(source="resolved_at", read_only=True)
    target = serializers.SerializerMethodField()

    class Meta:
        model = Report
        fields = [
            "id",
            "targetType",
            "targetId",
            "reason",
            "detail",
            "reportedBy",
            "status",
            "createdAt",
            "resolvedAt",
            "resolvedBy",
            "target",
        ]
        read_only_fields = fields

    def get_targetId(self, report) -> int:
        return report.post_id or report.comment_id

    def get_target(self, report) -> dict:
        item = report.post or report.comment
        return {
            "postId": report.post_id or report.comment.post_id,
            "title": report.post.title if report.post else None,
            "body": item.body,
            "authorUsername": item.author.username if item.author else None,
            "removed": item.removed,
        }


class ReportCreateSerializer(serializers.Serializer):
    """Payload for reporting a post or comment (FR-12): {targetType, targetId, reason, detail?}.

    The reporter comes from the request: the view passes it in as
    context={"request": request}. validate() resolves the target into
    attrs["post"] or attrs["comment"] for the view to save.
    """

    targetType = serializers.ChoiceField(choices=["post", "comment"])
    targetId = serializers.IntegerField(min_value=1)
    reason = serializers.ChoiceField(choices=Report.Reason.choices)
    detail = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")

    def validate(self, attrs):
        # TODO: look up the Post or Comment named by targetType/targetId; raise
        # ValidationError({"targetId": ...}) if it doesn't exist or is already removed.
        # TODO: raise ValidationError if request.user has already reported it (the
        # unique constraints would otherwise surface as an IntegrityError).
        # TODO: put the object in attrs["post"] or attrs["comment"] and drop targetType/targetId.
        return attrs


class ReportStatusSerializer(serializers.Serializer):
    """Payload for an admin resolving a report (FR-13): {status: "DISMISSED" | "ACTIONED"}."""

    status = serializers.ChoiceField(choices=[Report.Status.DISMISSED, Report.Status.ACTIONED])
