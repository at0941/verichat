from collections import defaultdict
import hashlib
import json

from django.db import IntegrityError, transaction
from django.core import signing
from django.db.models import Count, F, Max, Min, OuterRef, Q, Subquery, Window
from django.db.models.functions import RowNumber
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.exceptions import APIException
from rest_framework.utils.urls import replace_query_param

from ..models import Post, Report
from ..serializers import ReportCreateSerializer, ReportGroupSerializer, ReportSerializer, ReportStatusSerializer
from ..serializers.report import ALREADY_REPORTED, REPORTS_PER_GROUP, REPORT_CURSOR_SALT, ReportInGroupSerializer, report_cursor

# Reporting is open to any signed-in user (FR-12). Everything under
# /api/admin/ is restricted to admins (is_staff) by IsAdminUser (FR-18).
# Removing and restoring the reported content itself already exists:
# DELETE / PATCH /api/posts/<id>/ and /api/comments/<id>/.


class ReportCreateView(APIView):
    """Report a post or a comment (FR-12).

    POST /api/reports/  {targetType: "post" | "comment", targetId, reason, detail?}
        Responds 201 with {id}. 400 if the target doesn't exist, is removed, or
        this user has already reported it. Throttled by the "report" rate.
    """

    permission_classes = [IsAuthenticated]
    throttle_scope = "report"

    @transaction.atomic
    def post(self, request):
        serializer = ReportCreateSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data  # validate() has resolved the target into "post" or "comment"

        try:
            # The savepoint keeps a duplicate from breaking the surrounding transaction
            with transaction.atomic():
                report = Report.objects.create(
                    reporter=request.user,
                    post=data.get("post"),
                    comment=data.get("comment"),
                    reason=data["reason"],
                    detail=data["detail"],
                )
        except IntegrityError as exc:
            constraint = getattr(getattr(exc.__cause__, "diag", None), "constraint_name", None)
            if constraint not in ("unique_post_report", "unique_comment_report"):
                raise
            # Two submits at once can both pass validate()'s check; the unique constraint catches the second
            raise ValidationError(ALREADY_REPORTED) from None

        return Response({"id": report.pk}, status=status.HTTP_201_CREATED)


class MyReportsView(APIView):
    """Whether the signed-in user has already reported one item (frontend hasReported).

    The report modal asks when it opens, and skips straight to its "already
    reported" step instead of letting the user fill in a report the server
    would refuse.

    GET /api/reports/mine/?targetType=post&targetId=3
        {"reported": true | false}. 400 if targetType isn't "post" or "comment"
        or targetId isn't a positive whole number. An item that doesn't exist
        is simply not reported.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        params = request.query_params
        target_type = params.get("targetType")
        target_id = params.get("targetId")

        if not target_type or not target_id:
            raise ValidationError({"detail": "Missing parameters: give targetType and targetId."})

        if target_type not in ("post", "comment"):
            raise ValidationError({"targetType": "Choose 'post' or 'comment'."})

        if not target_id.isascii() or not target_id.isdecimal() or len(target_id) > 19 or not 0 < int(target_id) <= 2**63 - 1:
            raise ValidationError({"targetId": "Give the item's id, e.g. ?targetId=3."})

        # Only this user's reports are searched, so the item itself needn't be looked up:
        # one that doesn't exist simply hasn't been reported. The type decides the column,
        # since post 3 and comment 3 are different items.
        reported = request.user.reports.filter(**{f"{target_type}_id": int(target_id)}).exists()
        return Response({"reported": reported})


class AdminReportPagination(PageNumberPagination):
    """20 reported items per page by default; the panel may ask for ?pageSize=x, up to 50."""

    page_size = 20
    page_size_query_param = "pageSize"
    max_page_size = 50


# Values of the queue's ?status= filter, applied to each item's summed-up status
# (see ReportGroupSerializer). RESOLVED is the history tab: ACTIONED or DISMISSED.
QUEUE_STATUSES = ("PENDING", "RESOLVED", "ACTIONED", "DISMISSED")


class QueueChanged(APIException):
    status_code = 409
    default_detail = "The moderation queue changed. Refresh it before loading more."


def queue_revision():
    state = Report.objects.aggregate(
        count=Count("pk"), newest=Max("pk"), created=Max("created_at"), decided=Max("resolved_at"),
        pending=Count("pk", filter=Q(status="PENDING")), actioned=Count("pk", filter=Q(status="ACTIONED")),
    )
    return hashlib.sha256(json.dumps(state, sort_keys=True, default=str).encode()).hexdigest()


class AdminReportListView(APIView):
    """The moderation queue and its history (FR-13, FR-14), one page of reported items at a time. Admins only.

    GET /api/admin/reports/?status=PENDING&page=2&pageSize=20
        Responds {count, next, previous, results}, where each result is one
        reported post or comment with all of its reports (ReportGroupSerializer)
        and `count` is the number of items, not reports.

        Pages hold whole items rather than single reports, so an item's
        reports are never split across pages (the panel used to group them
        itself, which paging per report would break).

        `status` picks which items, by their summed-up status:
          - PENDING: the active queue, items with at least one pending report,
            ordered by their latest report, newest first
          - RESOLVED: the history tab, items whose reports have all been
            actioned or dismissed, ordered by their latest decision, newest first
          - ACTIONED / DISMISSED: just one kind of history, ordered the same way
          - left out: every item, ordered by its latest report
        An item is in either the active queue or the history, never both: one
        that was dismissed and then reported again is back in the queue. Each
        item comes with all its reports, earlier resolved ones included, for
        context. 400 for any other value.

        With ?status=PENDING, resolving an item takes it off the list and
        moves later items up a page, so after acting the panel should reload
        the page it's on rather than step to the next.
    """

    permission_classes = [IsAdminUser]
    pagination_class = AdminReportPagination

    def get(self, request):
        status_filter = request.query_params.get("status")
        if status_filter is not None and status_filter not in QUEUE_STATUSES:
            raise ValidationError({"status": f"Choose one of: {', '.join(QUEUE_STATUSES)}."})
        if request.query_params.get("summaryOnly") == "true":
            groups = Report.objects.values("post_id", "comment_id").annotate(
                pending=Count("pk", filter=Q(status="PENDING")),
                actioned=Count("pk", filter=Q(status="ACTIONED")),
            )
            counts = groups.aggregate(
                pending_count=Count("pending", filter=Q(pending__gt=0)),
                actioned_count=Count("actioned", filter=Q(pending=0, actioned__gt=0)),
                dismissed_count=Count("actioned", filter=Q(pending=0, actioned=0)),
            )
            return Response({name: counts[f"{name}_count"] for name in ("pending", "actioned", "dismissed")})
        revision = queue_revision()
        if request.query_params.get("revision", revision) != revision:
            raise QueueChanged()

        # One row per reported item, with what's needed to filter and order it
        items = Report.objects.values("post_id", "comment_id").annotate(
            latest=Max("created_at"),
            latest_decision=Max("resolved_at"),
            pending=Count("pk", filter=Q(status=Report.Status.PENDING)),
            actioned=Count("pk", filter=Q(status=Report.Status.ACTIONED)),
            report_count=Count("pk"),
            pending_id=Min("pk", filter=Q(status=Report.Status.PENDING)),
            decision_id=Subquery(Report.objects.filter(
                Q(post_id=OuterRef("post_id")) | Q(comment_id=OuterRef("comment_id")), resolved_at__isnull=False
            ).order_by("-resolved_at", "-id").values("pk")[:1]),
        )
        if status_filter == "PENDING":
            items = items.filter(pending__gt=0)
        elif status_filter == "RESOLVED":
            items = items.filter(pending=0)
        elif status_filter == "ACTIONED":
            items = items.filter(pending=0, actioned__gt=0)
        elif status_filter == "DISMISSED":
            items = items.filter(pending=0, actioned=0)

        # The queue by latest report, history by latest decision; the ids keep ties in a fixed order
        newest_first = "-latest" if status_filter in (None, "PENDING") else "-latest_decision"
        items = items.order_by(newest_first, "-post_id", "-comment_id")

        paginator = self.pagination_class()
        page = paginator.paginate_queryset(items, request, view=self)

        # All reports for just this page's items, in one query
        post_ids = [item["post_id"] for item in page if item["post_id"]]
        comment_ids = [item["comment_id"] for item in page if item["comment_id"]]
        reports = Report.objects.filter(Q(post_id__in=post_ids) | Q(comment_id__in=comment_ids)).select_related(
            "reporter", "resolved_by", "post__author", "comment__author"
        ).annotate(report_rank=Window(
            expression=RowNumber(), partition_by=[F("post_id"), F("comment_id")],
            order_by=[F("created_at").desc(), F("pk").desc()],
        )).filter(Q(report_rank__lte=REPORTS_PER_GROUP) | Q(pk__in=[item["decision_id"] for item in page if item["decision_id"]]))
        grouped = defaultdict(list)
        for report in reports:  # newest first, from Report.Meta.ordering
            grouped[(report.post_id, report.comment_id)].append(report)
        groups = [grouped[(item["post_id"], item["comment_id"])] for item in page]
        if queue_revision() != revision:
            raise QueueChanged()
        response = paginator.get_paginated_response(ReportGroupSerializer(groups, many=True, context={
            "items": {(item["post_id"], item["comment_id"]): item for item in page}
        }).data)
        response.data["revision"] = revision
        for link in ("next", "previous"):
            if response.data[link]:
                response.data[link] = replace_query_param(response.data[link], "revision", revision)
        return response


class AdminReportDetailView(APIView):
    """Resolving one report (FR-13). Admins only.

    PATCH /api/admin/reports/<id>/  {status: "DISMISSED" | "ACTIONED"}
        Records the decision with resolved_by / resolved_at and responds with
        the report. ACTIONED resolves every pending report on the same post or
        comment too, as the admin panel expects; DISMISSED only this one.
        Removing the content is a separate call (DELETE on the post or comment).
    """

    permission_classes = [IsAdminUser]

    def get(self, request, pk):
        pivot = get_object_or_404(Report, pk=pk)
        reports = Report.objects.filter(post_id=pivot.post_id, comment_id=pivot.comment_id)
        cursor = request.query_params.get("cursor")
        if cursor:
            try:
                data = signing.loads(cursor, salt=REPORT_CURSOR_SALT, max_age=3600)
                if (data["post"], data["comment"]) != (pivot.post_id, pivot.comment_id):
                    raise ValueError()
                timestamp = ReportSerializer().fields["createdAt"].to_internal_value(data["createdAt"])
                reports = reports.filter(Q(created_at__lt=timestamp) | Q(created_at=timestamp, pk__lt=data["id"]))
            except (signing.BadSignature, KeyError, ValueError, TypeError):
                raise ValidationError({"cursor": "Invalid or expired report cursor. Reload this item."}) from None
        rows = list(reports.select_related("reporter", "resolved_by").order_by("-created_at", "-id")[:REPORTS_PER_GROUP + 1])
        visible = rows[:REPORTS_PER_GROUP]
        return Response({"results": ReportInGroupSerializer(visible, many=True).data,
                         "nextCursor": report_cursor(visible[-1]) if len(rows) > REPORTS_PER_GROUP else None})

    @transaction.atomic
    def patch(self, request, pk):
        report = get_object_or_404(Report, pk=pk)
        post_id = report.post_id or report.comment.post_id
        get_object_or_404(Post.objects.select_for_update(), pk=post_id)
        report = get_object_or_404(Report.objects.select_for_update(), pk=pk)
        serializer = ReportStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        decision = serializer.validated_data["status"]

        # Actioning settles every pending report on the item; dismissing is just this one.
        # The report itself is always updated, so a past decision can be changed.
        to_resolve = Q(pk=report.pk) & ~Q(status=decision)
        if decision == Report.Status.ACTIONED or serializer.validated_data["allPending"]:
            to_resolve |= Q(post_id=report.post_id, comment_id=report.comment_id, status=Report.Status.PENDING)
        Report.objects.filter(to_resolve).update(status=decision, resolved_by=request.user, resolved_at=timezone.now())

        report = Report.objects.select_related("reporter", "resolved_by", "post__author", "comment__author").get(pk=pk)
        return Response(ReportSerializer(report).data)
