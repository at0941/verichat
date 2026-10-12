from django.conf import settings
from django.views.decorators.csrf import ensure_csrf_cookie
from django.utils.decorators import method_decorator
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from ..authentication import enforce_csrf
from ..models import AuthToken, User
from ..serializers import LoginSerializer, ProfileUpdateSerializer, RegisterSerializer, UserSerializer
from ..services import users as user_service

INVALID_LOGIN = {"detail": "Invalid email or password."}


def _start_session(request, user) -> Response:
    raw, _ = AuthToken.issue(user, request.META.get("HTTP_USER_AGENT", ""))
    response = Response(UserSerializer(user, context={"request": request}).data)
    response.set_cookie(
        settings.AUTH_COOKIE_NAME,
        raw,
        max_age=settings.AUTH_TOKEN_TTL,
        httponly=True,
        secure=not settings.DEBUG,
        samesite="Lax",
    )
    return response


def _end_session(response: Response) -> Response:
    response.delete_cookie(settings.AUTH_COOKIE_NAME, samesite="Lax")
    return response


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CsrfView(APIView):
    """GET once on app load so the SPA has a csrftoken cookie to echo back."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        return Response(status=status.HTTP_204_NO_CONTENT)


class RegisterView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_scope = "register"

    def post(self, request):
        enforce_csrf(request)
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        response = _start_session(request, user)
        response.status_code = status.HTTP_201_CREATED
        return response


class LoginView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_scope = "login"

    def post(self, request):
        enforce_csrf(request)
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]
        password = serializer.validated_data["password"]

        user = User.objects.filter(email__iexact=email).first()
        if user is None:
            # Hash anyway so response time doesn't reveal which emails exist.
            User().set_password(password)
            return Response(INVALID_LOGIN, status=status.HTTP_401_UNAUTHORIZED)
        if not user.check_password(password) or not user.is_active:
            return Response(INVALID_LOGIN, status=status.HTTP_401_UNAUTHORIZED)

        return _start_session(request, user)


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        request.auth.delete()
        return _end_session(Response(status=status.HTTP_204_NO_CONTENT))


class LogoutAllView(APIView):
    """Revoke every session for this user (e.g. after a suspected compromise)."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        request.user.auth_tokens.all().delete()
        return _end_session(Response(status=status.HTTP_204_NO_CONTENT))


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(UserSerializer(request.user, context={"request": request}).data)

    def patch(self, request):
        """Update the signed-in user's own profile (FR-04)."""
        serializer = ProfileUpdateSerializer(request.user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        user = user_service.update_profile(request.user, serializer.validated_data)
        return Response(UserSerializer(user, context={"request": request}).data)
