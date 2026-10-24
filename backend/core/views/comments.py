from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated, IsAuthenticatedOrReadOnly
from rest_framework.response import Response
from rest_framework.views import APIView

from ..models import Comment, CommentVote, Post
from ..serializers import CommentCreateSerializer, CommentSerializer, CommentVoteSerializer

# Mirrors views/posts.py: reading is public, writing needs a signed-in user,
# and removal is soft so threads keep their shape.


def _thread(request):
    """Comments ready for CommentSerializer, as `request.user` sees them."""
    return Comment.objects.select_related("author").with_feed_fields(request.user)


class PostCommentListView(APIView):
    """A post's comment thread, and commenting on it (FR-09).

    GET /api/posts/<post_id>/comments/
        Every comment on the post, oldest first, flat with parentId so the
        frontend can nest replies. Removed comments stay in the list (with
        `removed` set and their body blanked) so their replies still have a
        parent to hang off. 404 if the post is missing or removed.
    POST /api/posts/<post_id>/comments/  {body, parentId?}
        Comment as the signed-in user, or reply to `parentId`; responds 201
        with the new comment. 404 for a missing or removed post. Throttled by
        the "comment" rate.
    """

    permission_classes = [IsAuthenticatedOrReadOnly]

    def get(self, request, post_id):
        post = get_object_or_404(Post, pk=post_id, removed=False)
        comments = _thread(request).filter(post=post)
        return Response(CommentSerializer(comments, many=True, context={"request": request}).data)

    def get_throttles(self):
        # Only commenting is throttled; reading threads shouldn't use up the allowance
        if self.request.method == "POST":
            self.throttle_scope = "comment"
        return super().get_throttles()

    @transaction.atomic
    def post(self, request, post_id):
        post = get_object_or_404(Post.objects.select_for_update(), pk=post_id, removed=False)
        serializer = CommentCreateSerializer(data=request.data, context={"post": post})
        serializer.is_valid(raise_exception=True)
        comment = serializer.save(post=post, author=request.user)

        # Re-read for the annotated fields CommentSerializer shows (vote totals, own vote)
        comment = _thread(request).get(pk=comment.pk)
        data = CommentSerializer(comment, context={"request": request}).data
        return Response(data, status=status.HTTP_201_CREATED)


class CommentDetailView(APIView):
    """Removing a comment (FR-09, FR-14), and restoring one.

    DELETE /api/comments/<id>/
        Its author or an admin removes it (soft: removed=True, removed_at=now);
        responds 204. Others get 403; an already removed comment 404.
    PATCH /api/comments/<id>/  {removed: false}
        An admin restores a removed comment; responds with the comment.
    """

    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def delete(self, request, pk):
        post_id = get_object_or_404(Comment, pk=pk).post_id
        get_object_or_404(Post.objects.select_for_update(), pk=post_id)
        comment = get_object_or_404(Comment, pk=pk, removed=False)
        if comment.author_id != request.user.id and not request.user.is_staff:
            raise PermissionDenied("Only the comment's author or an admin can remove it.")
        comment.removed = True
        comment.removed_at = timezone.now()
        comment.save(update_fields=["removed", "removed_at", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)

    @transaction.atomic
    def patch(self, request, pk):
        if not request.user.is_staff:
            raise PermissionDenied("Only an admin can restore a comment.")
        if request.data.get("removed") is not False or len(request.data) != 1:
            raise ValidationError({"removed": 'Send {"removed": false} to restore a comment.'})
        post_id = get_object_or_404(Comment, pk=pk).post_id
        get_object_or_404(Post.objects.select_for_update(), pk=post_id)
        comment = get_object_or_404(Comment, pk=pk)
        comment.removed = False
        comment.removed_at = None
        comment.save(update_fields=["removed", "removed_at", "updated_at"])
        comment = _thread(request).get(pk=pk)
        return Response(CommentSerializer(comment, context={"request": request}).data)


class CommentVoteView(APIView):
    """Vote on a comment (FR-11).

    POST /api/comments/<id>/vote/  {direction: 1 | -1 | 0}
        Sets the signed-in user's vote, replacing any earlier one; 0 clears it.
        Responds {upvotes, downvotes, userVote}. 404 for a missing or removed
        comment, or one on a removed post.
    """

    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request, pk):
        serializer = CommentVoteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        direction = serializer.validated_data["direction"]
        post_id = get_object_or_404(Comment, pk=pk).post_id
        get_object_or_404(Post.objects.select_for_update(), pk=post_id, removed=False)
        comment = get_object_or_404(Comment, pk=pk, removed=False)

        if direction == 0:
            CommentVote.objects.filter(user=request.user, comment=comment).delete()
        else:
            CommentVote.objects.update_or_create(user=request.user, comment=comment, defaults={"value": direction})

        totals = Comment.objects.with_feed_fields(request.user).values("upvotes", "downvotes", "user_vote").get(pk=pk)
        return Response(
            {"upvotes": totals["upvotes"], "downvotes": totals["downvotes"], "userVote": totals["user_vote"]}
        )
