from rest_framework import serializers

from ..models import Comment

MAX_COMMENT_DEPTH = 32


class CommentSerializer(serializers.ModelSerializer):
    """A comment in a post's thread, in the shape of the frontend's Comment type.

    Expects the queryset to come from Comment.objects...with_feed_fields(user),
    which annotates the vote totals and the viewer's own vote, and to have
    select_related("author").

    A removed comment keeps its place in the thread so its replies still have
    a parent, but its body is blanked for everyone except admins. Pass
    context={"request": request} so admins can be told apart.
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

    def to_representation(self, comment):
        data = super().to_representation(comment)
        request = self.context.get("request")
        if comment.removed and not (request and request.user.is_staff):
            data["body"] = ""
        return data


class CommentCreateSerializer(serializers.ModelSerializer):
    """Payload for commenting (FR-09): {body, parentId?}.

    The post comes from the URL and the author from the request: pass the post
    in as context={"post": post}, then save(post=post, author=request.user).
    The body is trimmed, so a whitespace-only comment is rejected as blank.
    Respond with CommentSerializer.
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
        parent = attrs.get("parent")
        if parent is not None:
            # A reply must stay in its own thread, and a removed comment can't gather new replies
            if parent.post_id != self.context["post"].pk or parent.removed:
                raise serializers.ValidationError({"parentId": "The comment you're replying to doesn't exist."})
            ancestor = parent
            depth = 1
            while ancestor.parent_id is not None:
                depth += 1
                if depth >= MAX_COMMENT_DEPTH:
                    raise serializers.ValidationError({"parentId": "This thread has reached its maximum reply depth."})
                ancestor = ancestor.parent
        return attrs


class CommentVoteSerializer(serializers.Serializer):
    """Payload for voting on a comment (FR-11): {direction: 1 | -1 | 0}; 0 clears the vote."""

    direction = serializers.ChoiceField(choices=[1, -1, 0])
