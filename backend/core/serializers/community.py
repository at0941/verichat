from rest_framework import serializers

from ..models import Community


class CommunitySerializer(serializers.ModelSerializer):
    """A community for browsing (FR-06), in the shape of the frontend's Community type.

    Expects the queryset to come from Community.objects.with_member_count().
    """

    memberCount = serializers.IntegerField(source="member_count", read_only=True)
    bannerColor = serializers.CharField(source="banner_color_hex", read_only=True)
    createdAt = serializers.DateTimeField(source="created_at", read_only=True)

    class Meta:
        model = Community
        fields = ["id", "name", "description", "memberCount", "bannerColor", "createdAt"]
        read_only_fields = fields
