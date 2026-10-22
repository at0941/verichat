from rest_framework.permissions import IsAuthenticated, IsAuthenticatedOrReadOnly
from rest_framework.views import APIView

# Mirrors views/posts.py: reading is public, writing needs a signed-in user,
# and removal is soft so threads keep their shape.


class PostCommentListView(APIView):
    """A post's comment thread, and commenting on it (FR-09).

    GET /api/posts/<post_id>/comments/
        Every comment on the post, oldest first, flat with parentId so the
        frontend can nest replies. Removed comments stay in the list (with
        `removed` set and their body blanked) so their replies still have a
        parent to hang off. 404 if the post is missing or removed.
    POST /api/posts/<post_id>/comments/  {body, parentId?}
        Comment as the signed-in user, or reply to `parentId`; responds 201
        with the new comment. 404 for a missing or removed post.
    """

    permission_classes = [IsAuthenticatedOrReadOnly]

    def get(self, request, post_id):
        # TODO: get_object_or_404(Post, pk=post_id, removed=False).
        # TODO: post.comments.select_related("author").with_feed_fields(request.user),
        # serialized with CommentSerializer(many=True). Decide how a removed
        # comment's body is hidden: blank it in the serializer, or here.
        raise NotImplementedError

    def get_throttles(self):
        # TODO: throttle creating only, like PostListView: set
        # self.throttle_scope = "comment" for POST and add a "comment" rate to
        # DEFAULT_THROTTLE_RATES in settings.
        return super().get_throttles()

    def post(self, request, post_id):
        # TODO: get the post (404 if missing or removed), validate with
        # CommentCreateSerializer(data=request.data, context={"post": post}),
        # save(post=post, author=request.user), re-read it through
        # with_feed_fields for the serializer, and return it with status 201.
        raise NotImplementedError


class CommentDetailView(APIView):
    """Removing a comment (FR-09, FR-14), and restoring one.

    DELETE /api/comments/<id>/
        Its author or an admin removes it (soft: removed=True, removed_at=now);
        responds 204. Others get 403; an already removed comment 404.
    PATCH /api/comments/<id>/  {removed: false}
        An admin restores a removed comment; responds with the comment.
    """

    permission_classes = [IsAuthenticated]

    def delete(self, request, pk):
        # TODO: mirror PostDetailView.delete.
        raise NotImplementedError

    def patch(self, request, pk):
        # TODO: mirror PostDetailView.patch (admins only, {"removed": false} only).
        raise NotImplementedError


class CommentVoteView(APIView):
    """Vote on a comment (FR-11).

    POST /api/comments/<id>/vote/  {direction: 1 | -1 | 0}
        Sets the signed-in user's vote, replacing any earlier one; 0 clears it.
        Responds {upvotes, downvotes, userVote}. 404 for a missing or removed comment.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        # TODO: mirror PostVoteView.post, with CommentVoteSerializer and CommentVote.
        raise NotImplementedError
