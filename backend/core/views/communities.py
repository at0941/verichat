from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import generics
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from ..models import Community, CommunityMembership
from ..serializers import CommunitySerializer


class CommunityListView(generics.ListAPIView):
    """Every community, by name, for browsing and the post form's picker (FR-06). Public.

    Unpaginated: there are only a handful, and the picker needs them all.
    """

    permission_classes = [AllowAny]
    pagination_class = None
    serializer_class = CommunitySerializer

    def get_queryset(self):
        return Community.objects.with_member_count().with_is_member(self.request.user)


class CommunityDetailView(generics.RetrieveAPIView):
    """One community's name, description and member count (community page). Public."""

    permission_classes = [AllowAny]
    serializer_class = CommunitySerializer

    def get_queryset(self):
        return Community.objects.with_member_count().with_is_member(self.request.user)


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

    @transaction.atomic
    def put(self, request, pk):
        # Serialize writes through the count, including absent memberships.
        community = get_object_or_404(Community.objects.select_for_update(), pk=pk)
        CommunityMembership.objects.get_or_create(user=request.user, community=community)
        return Response({"isMember": True, "memberCount": community.memberships.count()})

    @transaction.atomic
    def delete(self, request, pk):
        # Serialize writes through the count, including absent memberships.
        community = get_object_or_404(Community.objects.select_for_update(), pk=pk)
        CommunityMembership.objects.filter(user=request.user, community=community).delete()
        return Response({"isMember": False, "memberCount": community.memberships.count()})
