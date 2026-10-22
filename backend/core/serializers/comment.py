from rest_framework import serializers

from ..models import Comment


class CommentSerializer(serializers.ModelSerializer):
    """A comment in a post's thread, in the shape of the frontend's Comment type.

    Expects the queryset to come from Comment.objects...with_feed_fields(user),
    which annotates the vote totals and the viewer's own vote, and to have
    select_related("author").
    """

    postId = serializers.IntegerField(source="post_id", read_only=True)
    authorId = serializers.IntegerField(source="author_id", read_only=True, allow_null=True)
    authorUsername = serializers.CharField(source="author.username", read_only=True, allow_null=True, default=None)
    parentId = serializers.IntegerField(source="parent_id", read_only=True, allow_null=True)
    upvotes = serializers.IntegerField(read_only=True)
    downvotes = serializers.IntegerField(read_only=True)
    userVote = serializers.IntegerField(source="user_vote", read_only=True)
    createdAt = serializers.DateTimeField(source="created_at", read_only=True)
    removedAt = serializers.DateTimeField(source="removed_at", read_only=True)

    class Meta:
        model = Comment
        fields = [
            "id",
            "postId",
            "authorId",
            "authorUsername",
            "parentId",
            "body",
            "upvotes",
            "downvotes",
            "userVote",
            "createdAt",
            "removed",
            "removedAt",
        ]
        read_only_fields = fields


class CommentCreateSerializer(serializers.ModelSerializer):
    """Payload for commenting (FR-09): {body, parentId?}.

    The post comes from the URL and the author from the request: pass both to
    save(post=post, author=request.user). Respond with CommentSerializer.
    """

    parentId = serializers.PrimaryKeyRelatedField(
        source="parent",
        queryset=Comment.objects.all(),
        required=False,
        allow_null=True,
        error_messages={"does_not_exist": "The comment you're replying to doesn't exist."},
    )

    class Meta:
        model = Comment
        fields = ["body", "parentId"]

    def validate(self, attrs):
        # TODO: a reply must be to a comment on the same post, and not to a
        # removed comment. The post isn't in the payload: have the view pass it
        # in with CommentCreateSerializer(data=..., context={"post": post}) and
        # compare against attrs["parent"].post_id here.
        return attrs


class CommentVoteSerializer(serializers.Serializer):
    """Payload for voting on a comment (FR-11): {direction: 1 | -1 | 0}; 0 clears the vote."""

    direction = serializers.ChoiceField(choices=[1, -1, 0])
