from django.db import IntegrityError, transaction
from rest_framework import status
from rest_framework.exceptions import ValidationError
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
