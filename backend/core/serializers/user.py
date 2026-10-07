from rest_framework import serializers

from ..models import User


class UserSerializer(serializers.ModelSerializer):
    isAdmin = serializers.BooleanField(source="is_staff", read_only=True)
    createdAt = serializers.DateTimeField(source="date_joined", read_only=True)

    class Meta:
        model = User
        fields = ["id", "username", "email", "isAdmin", "createdAt"]
        read_only_fields = fields
