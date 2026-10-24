from datetime import datetime
from datetime import timezone as dt_timezone

from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated, IsAuthenticatedOrReadOnly
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.utils.urls import replace_query_param

from ..models import Post, PostVote
from ..serializers import PostCreateSerializer, PostSerializer, PostVoteSerializer
from ..services import factcheck_queue
from ..services.post_sorting import DEFAULT_SORT, SORTERS, TOP_WINDOWS, get_sorter

# Comments (/api/posts/<id>/comments/) get their own views once the Comment
# model exists.

MAX_SEARCH_TERMS = 8  # each word adds a filter; cap them so one query can't get expensive


class FeedPagination(PageNumberPagination):
    """PAGE_SIZE posts per page by default; the client may ask for ?pageSize=x.

    Keep x the same for every page of one browse: pages are counted in steps
    of x, so changing it midway skips or repeats posts.
    """

    page_size_query_param = "pageSize"
    max_page_size = 50


class PostListView(APIView):
    """The feed (FR-06) and post creation (FR-07). Reading is public, like the posts.

    GET /api/posts/?sort=hot&t=week&community=<id>&author=<id>&page=2&pageSize=25&asOf=<ISO time>
        One page (see FeedPagination) of posts across all communities, or
        only one if `community` is given, in the requested sort order;
        `author` narrows it to one user's posts (profile page), and `q` to
        posts whose title, body, community or author contain every word. Removed
        posts are left out. `t` is the top sort's window (day/week/month/year/all).
        Responds {count, next, previous, asOf, results}.

        Page numbers and infinite scroll work the same way: the client asks for
        the next page. The first request omits `asOf`; the server uses the
        current time and returns it, and the client sends it back on every
        later page of that browse so the order doesn't shift between pages.
        The `next` and `previous` links carry the same `asOf` automatically.
    POST /api/posts/  {title, body, url?, communityId}
        Create a post in a community as the signed-in user and queue a
        fact-check for it (FR-15); responds 201 with the new post. It starts
        with no votes: karma (FR-10) comes from other users' votes only. Any
        signed-in user may post in any community (FR-07), member or not.
        Throttled by the "post" rate.
    """

    permission_classes = [IsAuthenticatedOrReadOnly]
    pagination_class = FeedPagination

    def get(self, request):
        params = request.query_params
        sort = params.get("sort", DEFAULT_SORT)
        sorter = get_sorter(sort, params.get("t"))
        if sorter is None:
            if sort == "top":
                raise ValidationError({"t": f"Choose one of: {', '.join(TOP_WINDOWS)}."})
            raise ValidationError({"sort": f"Choose one of: {', '.join(SORTERS)}."})
        as_of = _parse_as_of(params.get("asOf"))

        # Keep a mid-browse removal's position in the page offsets, but never
        # serialize its content. A fresh browse excludes it altogether.
        posts = Post.objects.filter(
            Q(removed=False) | Q(removed=True, removed_at__gt=as_of)
        ).select_related("community", "author")
        for param, field in (("community", "community_id"), ("author", "author_id")):
            value = params.get(param)
            if value:
                if not value.isascii() or not value.isdecimal() or len(value) > 19 or not 0 < int(value) <= 2**63 - 1:
                    raise ValidationError({param: f"Give a {param} id, e.g. ?{param}=3."})
                posts = posts.filter(**{field: int(value)})
        for term in params.get("q", "").split()[:MAX_SEARCH_TERMS]:
            posts = posts.filter(
                Q(title__icontains=term)
                | Q(body__icontains=term)
                | Q(community__name__icontains=term)
                | Q(author__username__icontains=term)
            )
        posts = sorter.sort(posts, as_of).with_feed_fields(request.user)

        paginator = self.pagination_class()
        page = paginator.paginate_queryset(posts, request, view=self)
        response = paginator.get_paginated_response(PostSerializer([post for post in page if not post.removed], many=True).data)
        response.data["asOf"] = as_of.astimezone(dt_timezone.utc).isoformat().replace("+00:00", "Z")
        for link in ("next", "previous"):
            if response.data[link]:
                response.data[link] = replace_query_param(response.data[link], "asOf", response.data["asOf"])
        return response

    def get_throttles(self):
        # Only creating is throttled: every post costs fact-check API quota, but
        # scrolling the feed shouldn't use up the posting allowance.
        if self.request.method == "POST":
            self.throttle_scope = "post"
        return super().get_throttles()

    def post(self, request):
        serializer = PostCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        # All or nothing: a post never exists without its queued check.
        with transaction.atomic():
            post = serializer.save(author=request.user)
            check_body = "\n\n".join(part for part in (post.body, post.url) if part)
            post.fact_check = factcheck_queue.enqueue(post.title, check_body, requested_by=request.user)
            post.save(update_fields=["fact_check"])

        # Re-read for the annotated fields PostSerializer shows (vote totals, own vote).
        post = Post.objects.select_related("community", "author").with_feed_fields(request.user).get(pk=post.pk)
        return Response(PostSerializer(post).data, status=status.HTTP_201_CREATED)


class PostDetailView(APIView):
    """One post (post detail page), and deleting it (FR-08, FR-14).

    GET /api/posts/<id>/
        The post, 404 if it doesn't exist or has been removed. Admins still
        see removed posts (with `removed`/`removedAt` set), so moderation
        links to them keep working.
    DELETE /api/posts/<id>/
        Its author (FR-08) or an admin (FR-14) removes it; responds 204.
        Others get 403, and an already removed post 404. Removal is soft, so
        its comments, votes and reports survive.
    PATCH /api/posts/<id>/  {removed: false}
        An admin restores a removed post (FR-14); responds with the post.
        Restoring is the only change allowed: posts aren't editable yet.
    """

    permission_classes = [IsAuthenticatedOrReadOnly]

    def get(self, request, pk):
        posts = Post.objects.select_related("community", "author").with_feed_fields(request.user)
        if not request.user.is_staff:
            posts = posts.filter(removed=False)
        post = get_object_or_404(posts, pk=pk)
        return Response(PostSerializer(post).data)

    @transaction.atomic
    def delete(self, request, pk):
        post = get_object_or_404(Post.objects.select_for_update(), pk=pk, removed=False)
        if post.author_id != request.user.id and not request.user.is_staff:
            raise PermissionDenied("Only the post's author or an admin can remove it.")
        post.removed = True
        post.removed_at = timezone.now()
        post.save(update_fields=["removed", "removed_at", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)

    @transaction.atomic
    def patch(self, request, pk):
        if not request.user.is_staff:
            raise PermissionDenied("Only an admin can restore a post.")
        if request.data.get("removed") is not False or len(request.data) != 1:
            raise ValidationError({"removed": "Send {\"removed\": false} to restore a post."})
        post = get_object_or_404(Post.objects.select_for_update(), pk=pk)
        post.removed = False
        post.removed_at = None
        post.save(update_fields=["removed", "removed_at", "updated_at"])
        post = Post.objects.select_related("community", "author").with_feed_fields(request.user).get(pk=pk)
        return Response(PostSerializer(post).data)


class PostVoteView(APIView):
    """Vote on a post (FR-11).

    POST /api/posts/<id>/vote/  {direction: 1 | -1 | 0}
        Sets the signed-in user's vote, replacing any earlier one; 0 clears it.
        Responds {upvotes, downvotes, userVote} with the post's new totals.
        404 for a missing or removed post.
    """

    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request, pk):
        serializer = PostVoteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        direction = serializer.validated_data["direction"]
        post = get_object_or_404(Post.objects.select_for_update(), pk=pk, removed=False)

        if direction == 0:
            PostVote.objects.filter(user=request.user, post=post).delete()
        else:
            previous = PostVote.objects.filter(user=request.user, post=post).first()
            if previous is None or previous.value != direction:
                PostVote.objects.update_or_create(user=request.user, post=post, defaults={"value": direction})

        totals = Post.objects.with_feed_fields(request.user).values("upvotes", "downvotes", "user_vote").get(pk=pk)
        return Response(
            {"upvotes": totals["upvotes"], "downvotes": totals["downvotes"], "userVote": totals["user_vote"]}
        )


def _parse_as_of(raw: str | None) -> datetime:
    """The browse's fixed moment: `asOf` if given (assumed UTC without an offset), else now."""
    if not raw:
        return timezone.now()
    # An unencoded "+00:00" offset arrives as " 00:00", since "+" means space in a query string.
    try:
        as_of = parse_datetime(raw.replace(" ", "+"))
    except (ValueError, OverflowError):
        as_of = None
    if as_of is None:
        raise ValidationError({"asOf": "Send back the asOf value from the first page, e.g. 2026-10-22T03:03:11Z."})
    if timezone.is_naive(as_of):
        as_of = timezone.make_aware(as_of, dt_timezone.utc)
    try:
        as_of = as_of.astimezone(dt_timezone.utc)
    except (ValueError, OverflowError):
        raise ValidationError({"asOf": "Send a valid UTC timestamp."}) from None
    if as_of > timezone.now():
        raise ValidationError({"asOf": "asOf must not be in the future."})
    return as_of
