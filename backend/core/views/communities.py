from rest_framework import generics
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.views import APIView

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

    # TODO: override get_queryset() to add .with_is_member(self.request.user), so the
    # sidebar and picker can show which communities the viewer has joined.


class CommunityDetailView(generics.RetrieveAPIView):
    """One community's name, description and member count (community page). Public."""

    permission_classes = [AllowAny]
    queryset = Community.objects.with_member_count()
    serializer_class = CommunitySerializer

    # TODO: override get_queryset() to add .with_is_member(self.request.user) for the
    # community page's Join / Joined button.


class CommunityMembershipView(APIView):
    """Joining and leaving a community. Signed-in users only.

    PUT /api/communities/<id>/membership/
        Join. Responds {isMember: true, memberCount}. Joining again changes
        nothing and responds the same, so a double click is harmless.
    DELETE /api/communities/<id>/membership/
        Leave. Responds {isMember: false, memberCount}. Leaving a community
        you're not in also succeeds, for the same reason.
    Both 404 if the community doesn't exist.
    """

    permission_classes = [IsAuthenticated]

    def put(self, request, pk):
        # TODO: get the community (404 if missing).
        # TODO: CommunityMembership.objects.get_or_create(user=request.user, community=community);
        # get_or_create plus the unique constraint makes joining twice a no-op.
        # TODO: return {"isMember": True, "memberCount": <fresh count of community.memberships>}.
        raise NotImplementedError

    def delete(self, request, pk):
        # TODO: get the community (404 if missing).
        # TODO: delete request.user's membership of it if there is one.
        # TODO: return {"isMember": False, "memberCount": <fresh count>}.
        raise NotImplementedError
