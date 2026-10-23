from rest_framework import generics
from rest_framework.permissions import AllowAny

from ..models import Community
from ..serializers import CommunitySerializer


class CommunityListView(generics.ListAPIView):
    """Every community, by name, for browsing and the post form's picker (FR-06). Public.

    Unpaginated: there are only a handful, and the picker needs them all.
    """

    permission_classes = [AllowAny]
    pagination_class = None
    queryset = Community.objects.with_member_count()
    serializer_class = CommunitySerializer


class CommunityDetailView(generics.RetrieveAPIView):
    """One community's name, description and member count (community page). Public."""

    permission_classes = [AllowAny]
    queryset = Community.objects.with_member_count()
    serializer_class = CommunitySerializer
