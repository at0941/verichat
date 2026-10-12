from django.contrib import admin
from django.contrib.auth.admin import UserAdmin

from .models import AuthToken, User

@admin.register(User)
class VeriChatUserAdmin(UserAdmin):
    fieldsets = UserAdmin.fieldsets + (
        ("Profile", {"fields": ["display_name", "bio", "avatar_color_hex", "profile_picture"]}),
    )


@admin.register(AuthToken)
class AuthTokenAdmin(admin.ModelAdmin):
    list_display = ["user", "created_at", "last_used_at", "expires_at", "user_agent"]
    list_select_related = ["user"]
    search_fields = ["user__username", "user__email"]
    readonly_fields = ["token_hash", "user", "created_at", "expires_at", "last_used_at", "user_agent"]

    def has_add_permission(self, request):
        # Tokens are only issued by login; admins may view or revoke (delete) them.
        return False
