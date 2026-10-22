from rest_framework.permissions import IsAdminUser, IsAuthenticated
from rest_framework.views import APIView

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
        # TODO: validate with ReportCreateSerializer(data=request.data, context={"request": request}),
        # create the Report with reporter=request.user and the post or comment
        # validate() resolved, and return {"id": report.pk} with status 201.
        # TODO: add a "report" rate to DEFAULT_THROTTLE_RATES in settings.
        raise NotImplementedError


class MyReportsView(APIView):
    """What the signed-in user has already reported, so the UI can show "Reported" (frontend hasReported).

    GET /api/reports/mine/
        [{targetType, targetId}, ...] for every report this user has made.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        # TODO: request.user.reports, as {"targetType", "targetId"} pairs.
        raise NotImplementedError


class AdminReportListView(APIView):
    """The moderation queue (FR-13, FR-14). Admins only.

    GET /api/admin/reports/?status=PENDING
        Reports newest first, optionally filtered by status, each with a
        snapshot of its target (see ReportSerializer). The admin panel groups
        them by target itself.
    """

    permission_classes = [IsAdminUser]

    def get(self, request):
        # TODO: Report.objects.select_related("reporter", "resolved_by", "post__author",
        # "comment__author"), filtered by ?status= if given (400 if it isn't one of
        # Report.Status), serialized with ReportSerializer(many=True).
        # TODO: decide whether this needs paginating once there are many reports.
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
