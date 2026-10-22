from rest_framework import serializers

from ..models import Comment, Post, Report

ALREADY_REPORTED = "You've already reported this."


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
        target_type = attrs.pop("targetType")
        target_id = attrs.pop("targetId")

        # Removed content can't be reported again; neither can a comment whose post is gone
        if target_type == "post":
            target = Post.objects.filter(pk=target_id, removed=False).first()
        else:
            target = Comment.objects.filter(pk=target_id, removed=False, post__removed=False).first()
        if target is None:
            raise serializers.ValidationError({"targetId": f"That {target_type} doesn't exist."})

        reporter = self.context["request"].user
        if Report.objects.filter(reporter=reporter, **{target_type: target}).exists():
            raise serializers.ValidationError(ALREADY_REPORTED)

        attrs[target_type] = target
        return attrs


class ReportStatusSerializer(serializers.Serializer):
    """Payload for an admin resolving a report (FR-13): {status: "DISMISSED" | "ACTIONED"}."""

    status = serializers.ChoiceField(choices=[Report.Status.DISMISSED, Report.Status.ACTIONED])
