from rest_framework import generics, status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticatedOrReadOnly
from rest_framework.response import Response
from rest_framework.views import APIView

from ..models import FactCheck
from ..serializers import FactCheckRequestSerializer, FactCheckSerializer, FactCheckSummarySerializer
from ..services import factcheck_queue

MAX_SUMMARY_IDS = 50  # two pages of the feed


class FactCheckListView(APIView):
    """GET: verdict badges for many posts at once. POST: queue a new check (FR-15).

    GET /api/factchecks/?ids=4,9,12 returns one summary per id that exists, in
    the order asked for, so a page of the feed needs a single request. Unknown
    ids are left out rather than failing the whole batch.

    POST is temporary: once posts are stored server-side, creating a post
    enqueues the check and this becomes a (still throttled) "re-check" action.
    """

    permission_classes = [IsAuthenticatedOrReadOnly]

    def get_throttles(self):
        # Only creating checks spends quota; reading badges while scrolling is never limited
        self.throttle_scope = "factcheck" if self.request.method == "POST" else None
        return super().get_throttles()

    def get(self, request):
        ids = _parse_ids(request.query_params.get("ids", ""))
        jobs = FactCheck.objects.in_bulk(ids)
        return Response(FactCheckSummarySerializer([jobs[pk] for pk in ids if pk in jobs], many=True).data)

    def post(self, request):
        serializer = FactCheckRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        job = factcheck_queue.enqueue(requested_by=request.user, **serializer.validated_data)
        return Response(FactCheckSerializer(job).data, status=status.HTTP_202_ACCEPTED)


class FactCheckDetailView(generics.RetrieveAPIView):
    """Everything about one fact-check, for a post's own page (FR-17). Public, like the post.

    While the job is queued or running, `pollAfter` says how many seconds to
    wait before asking again.
    """

    permission_classes = [AllowAny]
    queryset = FactCheck.objects.all()
    serializer_class = FactCheckSerializer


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
