from django.db import IntegrityError, transaction
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from ..models import Report
from ..serializers import ReportCreateSerializer
from ..serializers.report import ALREADY_REPORTED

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
        except IntegrityError:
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

        if not target_id.isdigit() or int(target_id) < 1:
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
        # TODO: validate ?status= against QUEUE_STATUSES (400 otherwise).
        # TODO: build the list of reported items:
        #   Report.objects.values("post_id", "comment_id")
        #       .annotate(latest=Max("created_at"),
        #                 latest_decision=Max("resolved_at"),
        #                 pending=Count("pk", filter=Q(status=Report.Status.PENDING)),
        #                 actioned=Count("pk", filter=Q(status=Report.Status.ACTIONED)))
        #   then filter it by status using those counts:
        #     PENDING -> pending > 0; RESOLVED -> pending == 0;
        #     ACTIONED -> pending == 0 and actioned > 0; DISMISSED -> pending == 0 and actioned == 0.
        # TODO: order the active queue (and no filter) by ("-latest", "-post_id", "-comment_id"), and the
        #   history statuses by ("-latest_decision", "-post_id", "-comment_id"); the ids keep ties in a
        #   fixed order so pages don't overlap.
        # TODO: paginator = self.pagination_class(); page = paginator.paginate_queryset(items, request, view=self)
        # TODO: fetch the Reports for just that page's targets in one query (Q(post_id__in=...) |
        #   Q(comment_id__in=...)), with select_related("reporter", "resolved_by", "post__author",
        #   "comment__author"), newest first; group them per target, keeping the page's order.
        # TODO: return paginator.get_paginated_response(ReportGroupSerializer(groups, many=True).data).
        raise NotImplementedError


class AdminReportDetailView(APIView):
    """Resolving one report (FR-13). Admins only.

    PATCH /api/admin/reports/<id>/  {status: "DISMISSED" | "ACTIONED"}
        Records the decision with resolved_by / resolved_at and responds with
        the report. ACTIONED resolves every pending report on the same post or
        comment too, as the admin panel expects; DISMISSED only this one.
        Removing the content is a separate call (DELETE on the post or comment).
    """

    permission_classes = [IsAdminUser]

    def patch(self, request, pk):
        # TODO: get the report (404 if missing), validate with ReportStatusSerializer.
        # TODO: for ACTIONED, update every PENDING report with the same post or comment;
        # for DISMISSED, just this one. Set status, resolved_by=request.user, resolved_at=now.
        # TODO: return the updated report serialized with ReportSerializer.
        raise NotImplementedError
