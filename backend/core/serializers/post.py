from django.core.validators import URLValidator
from rest_framework import serializers

from ..models import Community, Post


class PostSerializer(serializers.ModelSerializer):
    """A post in the feed or on its own page, in the shape of the frontend's Post type.

    Expects the queryset to come from Post.objects...with_feed_fields(user),
    which annotates the vote totals and the viewer's own vote, and to have
    select_related("community", "author").
    """

    communityId = serializers.IntegerField(source="community_id", read_only=True)
    communityName = serializers.CharField(source="community.name", read_only=True)
    authorId = serializers.IntegerField(source="author_id", read_only=True, allow_null=True)
    authorUsername = serializers.CharField(source="author.username", read_only=True, allow_null=True, default=None)
    upvotes = serializers.IntegerField(read_only=True)
    downvotes = serializers.IntegerField(read_only=True)
    userVote = serializers.IntegerField(source="user_vote", read_only=True)
    commentCount = serializers.SerializerMethodField()
    # The feed fetches verdict badges for a whole page at once through
    # GET /api/factchecks/?ids=..., so only the id is sent here.
    factCheckId = serializers.IntegerField(source="fact_check_id", read_only=True, allow_null=True)
    createdAt = serializers.DateTimeField(source="created_at", read_only=True)
    isPinned = serializers.BooleanField(source="is_pinned", read_only=True)
    removedAt = serializers.DateTimeField(source="removed_at", read_only=True)

    class Meta:
        model = Post
        fields = [
            "id",
            "title",
            "body",
            "url",
            "communityId",
            "communityName",
            "authorId",
            "authorUsername",
            "upvotes",
            "downvotes",
            "userVote",
            "commentCount",
            "factCheckId",
            "createdAt",
            "isPinned",
            "removed",
            "removedAt",
        ]
        read_only_fields = fields

    def get_commentCount(self, post) -> int:
        # TODO: annotate a comment count in with_feed_fields once Comment exists.
        return 0


class PostCreateSerializer(serializers.ModelSerializer):
    """Payload for creating a post (FR-07): {title, body, url?, communityId}.

    The author comes from the request, not the payload: pass it to
    save(author=request.user). Title and body are trimmed, so a whitespace-only
    title is rejected as blank. The body may be left out for a link post, but a
    post needs text or a link. Respond with PostSerializer, not this.
    """

    communityId = serializers.PrimaryKeyRelatedField(
        source="community",
        queryset=Community.objects.all(),
        error_messages={"does_not_exist": "That community doesn't exist."},
    )
    # Only web links: the URL is rendered as a clickable link in the feed. A
    # CharField, since URLField would add its own validator and report errors twice.
    url = serializers.CharField(
        max_length=200, required=False, allow_blank=True, validators=[URLValidator(schemes=["http", "https"])]
    )

    class Meta:
        model = Post
        fields = ["title", "body", "url", "communityId"]
        extra_kwargs = {"body": {"required": False, "allow_blank": True}}

    def validate(self, attrs):
        if not attrs.get("body") and not attrs.get("url"):
            raise serializers.ValidationError({"body": "A post needs some text or a link."})
        return attrs


class PostVoteSerializer(serializers.Serializer):
    """Payload for voting on a post (FR-11): {direction: 1 | -1 | 0}; 0 clears the vote."""

    direction = serializers.ChoiceField(choices=[1, -1, 0])
