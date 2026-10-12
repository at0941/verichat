from rest_framework import serializers

from ..models import User
from ..models.user import hex_colour
from ..services.users import calculate_karma


class PublicUserSerializer(serializers.ModelSerializer):
    """A user as anyone may see them (profile pages, post/comment authors)."""

    displayName = serializers.CharField(source="display_name", read_only=True)
    avatarColor = serializers.CharField(source="avatar_color_hex", read_only=True)
    avatarImage = serializers.ImageField(source="profile_picture", read_only=True)
    karma = serializers.SerializerMethodField()
    isAdmin = serializers.BooleanField(source="is_staff", read_only=True)
    createdAt = serializers.DateTimeField(source="date_joined", read_only=True)

    class Meta:
        model = User
        fields = ["id", "username", "displayName", "bio", "avatarColor", "avatarImage", "karma", "isAdmin", "createdAt"]
        read_only_fields = fields

    def get_karma(self, user) -> int:
        return calculate_karma(user)


class UserSerializer(PublicUserSerializer):
    """The signed-in user's own account; adds private fields such as email."""

    class Meta(PublicUserSerializer.Meta):
        fields = PublicUserSerializer.Meta.fields + ["email"]
        read_only_fields = fields


class ProfileUpdateSerializer(serializers.ModelSerializer):
    """Fields a user may change on their own profile (FR-04)."""

    displayName = serializers.CharField(source="display_name", max_length=30, required=False, allow_blank=True)
    avatarColor = serializers.CharField(
        source="avatar_color_hex", max_length=6, required=False, allow_blank=True, validators=[hex_colour]
    )

    class Meta:
        model = User
        fields = ["displayName", "bio", "avatarColor"]


class ProfilePictureSerializer(serializers.Serializer):
    """Upload payload for a new profile picture (FR-05)."""

    image = serializers.ImageField()
