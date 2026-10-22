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
        return _target_snapshot(report)


def _target_snapshot(report: Report) -> dict:
    """What the reported post or comment says, for showing alongside its reports."""
    item = report.post or report.comment
    return {
        "postId": report.post_id or report.comment.post_id,
        "title": report.post.title if report.post else None,
        "body": item.body,
        "authorUsername": item.author.username if item.author else None,
        "removed": item.removed,
    }


class ReportInGroupSerializer(ReportSerializer):
    """One report inside a ReportGroupSerializer entry: the target is on the group, so it isn't repeated."""

    class Meta(ReportSerializer.Meta):
        fields = ["id", "reason", "detail", "reportedBy", "status", "createdAt", "resolvedAt", "resolvedBy"]
        read_only_fields = fields


class ReportGroupSerializer(serializers.Serializer):
    """One reported post or comment with all of its reports: an entry in the moderation queue (FR-13, FR-14).

    The instance is the list of Report objects for one target, newest first,
    each with the select_related ReportSerializer expects. Grouping happens
    server-side so a page of the queue never splits an item's reports.

    `status` sums the reports up the way the admin panel does: PENDING if any
    report is pending, else ACTIONED if any was actioned, else DISMISSED.
    `resolvedAt` / `resolvedBy` are the latest decision on the item, for the
    history tab; both are null while nothing has been decided.
    """

    targetType = serializers.SerializerMethodField()
    targetId = serializers.SerializerMethodField()
    target = serializers.SerializerMethodField()
    status = serializers.SerializerMethodField()
    reportCount = serializers.SerializerMethodField()
    latestReportAt = serializers.SerializerMethodField()
    resolvedAt = serializers.SerializerMethodField()
    resolvedBy = serializers.SerializerMethodField()
    reports = serializers.SerializerMethodField()

    def get_targetType(self, reports) -> str:
        return reports[0].target_type

    def get_targetId(self, reports) -> int:
        return reports[0].post_id or reports[0].comment_id

    def get_target(self, reports) -> dict:
        return _target_snapshot(reports[0])

    def get_status(self, reports) -> str:
        statuses = {report.status for report in reports}
        for status in (Report.Status.PENDING, Report.Status.ACTIONED):
            if status in statuses:
                return status
        return Report.Status.DISMISSED

    def get_reportCount(self, reports) -> int:
        return len(reports)

    def get_latestReportAt(self, reports) -> str:
        return serializers.DateTimeField().to_representation(max(report.created_at for report in reports))

    def _latest_decision(self, reports) -> Report | None:
        decided = [report for report in reports if report.resolved_at]
        return max(decided, key=lambda report: report.resolved_at) if decided else None

    def get_resolvedAt(self, reports) -> str | None:
        decision = self._latest_decision(reports)
        return serializers.DateTimeField().to_representation(decision.resolved_at) if decision else None

    def get_resolvedBy(self, reports) -> str | None:
        decision = self._latest_decision(reports)
        return decision.resolved_by.username if decision and decision.resolved_by else None

    def get_reports(self, reports) -> list:
        return ReportInGroupSerializer(reports, many=True).data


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
