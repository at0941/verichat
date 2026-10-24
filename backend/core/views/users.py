from rest_framework import generics, status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from ..models import User
from ..serializers import ProfilePictureSerializer, PublicUserSerializer, UserSerializer
from ..services import users as user_service


class UserDetailView(generics.RetrieveAPIView):
    """Public profile for any active user (profile page, FR-04)."""

    permission_classes = [AllowAny]
    queryset = User.objects.filter(is_active=True)
    serializer_class = PublicUserSerializer


class ProfilePictureView(APIView):
    """Upload/replace (PUT) or remove (DELETE) the signed-in user's profile picture (FR-05).

    PUT is multipart: `image`, plus optional `cropX`, `cropY` and `zoom` from
    the crop editor (see ProfilePictureSerializer). The stored picture is
    always that square of the image.
    """

    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def put(self, request):
        serializer = ProfilePictureSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = user_service.set_profile_picture(request.user, serializer.validated_data["image"], serializer.to_crop())
        return Response(UserSerializer(user, context={"request": request}).data)

    def delete(self, request):
        user_service.remove_profile_picture(request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)
