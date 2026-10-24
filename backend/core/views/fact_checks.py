from django.db.models import Q
from rest_framework import generics
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from ..models import FactCheck
from ..serializers import FactCheckSerializer, FactCheckSummarySerializer

MAX_SUMMARY_IDS = 50  # two pages of the feed


def visible_checks(user):
    checks = FactCheck.objects.all()
    if not user.is_staff:
        # A shared result remains public while at least one linked post is public.
        checks = checks.filter(Q(posts__removed=False) | Q(posts__isnull=True)).distinct()
    return checks

# Read-only on purpose: checks are only ever started by a post action
# (factcheck_queue.enqueue), never by clients directly. For development,
# `manage.py factcheck "title" "body"` queues one by hand.


class FactCheckListView(APIView):
    """Verdict badges for many posts at once (FR-17). Public, like the posts.

    GET /api/factchecks/?ids=4,9,12 returns one summary per id that exists, in
    the order asked for, so a page of the feed needs a single request. Unknown
    ids are left out rather than failing the whole batch.
    """

    permission_classes = [AllowAny]

    def get(self, request):
        ids = _parse_ids(request.query_params.get("ids", ""))
        jobs = visible_checks(request.user).in_bulk(ids)
        return Response(FactCheckSummarySerializer([jobs[pk] for pk in ids if pk in jobs], many=True).data)


class FactCheckDetailView(generics.RetrieveAPIView):
    """Everything about one fact-check, for a post's own page (FR-17). Public, like the post.

    While the job is queued or running, `pollAfter` says how many seconds to
    wait before asking again.
    """

    permission_classes = [AllowAny]
    serializer_class = FactCheckSerializer

    def get_queryset(self):
        return visible_checks(self.request.user)


def _parse_ids(raw: str) -> list[int]:
    """'4,9,12' -> [4, 9, 12], without duplicates; 400 if malformed or too many."""
    try:
        ids = [int(part) for part in raw.split(",") if part.strip()]
    except ValueError:
        raise ValidationError({"ids": "Give a comma-separated list of fact-check ids, e.g. ?ids=4,9,12."}) from None
    if not ids:
        raise ValidationError({"ids": "Give at least one fact-check id, e.g. ?ids=4,9,12."})
    ids = list(dict.fromkeys(ids))  # drop repeats, keep order
    if len(ids) > MAX_SUMMARY_IDS:
        raise ValidationError({"ids": f"Ask for at most {MAX_SUMMARY_IDS} fact-checks at a time."})
    return ids
