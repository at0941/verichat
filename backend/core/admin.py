from django.contrib import admin
from django.contrib.auth.admin import UserAdmin

from .models import (
    AuthToken,
    Comment,
    CommentVote,
    Community,
    CommunityMembership,
    FactCheck,
    Post,
    PostVote,
    Report,
    User,
)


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


@admin.register(FactCheck)
class FactCheckAdmin(admin.ModelAdmin):
    list_display = ["id", "title", "status", "verdict", "confidence", "attempts", "created_at", "checked_at"]
    list_filter = ["status", "verdict"]
    search_fields = ["title", "requested_by__username"]
    list_select_related = ["requested_by"]
    readonly_fields = ["created_at", "updated_at", "checked_at"]


class CommunityMembershipInline(admin.TabularInline):
    model = CommunityMembership
    extra = 0
    autocomplete_fields = ["user"]
    readonly_fields = ["joined_at"]


@admin.register(Community)
class CommunityAdmin(admin.ModelAdmin):
    list_display = ["name", "member_count", "created_at"]
    search_fields = ["name", "description"]
    readonly_fields = ["created_at"]
    inlines = [CommunityMembershipInline]

    def get_queryset(self, request):
        return super().get_queryset(request).with_member_count()

    @admin.display(ordering="member_count")
    def member_count(self, obj):
        return obj.member_count


@admin.register(Post)
class PostAdmin(admin.ModelAdmin):
    list_display = ["id", "title", "community", "author", "is_pinned", "removed", "created_at"]
    list_filter = ["is_pinned", "removed", "community"]
    search_fields = ["title", "body", "author__username"]
    list_select_related = ["community", "author"]
    autocomplete_fields = ["community", "author"]
    readonly_fields = ["created_at", "updated_at"]


@admin.register(PostVote)
class PostVoteAdmin(admin.ModelAdmin):
    list_display = ["post", "user", "value", "created_at"]
    list_filter = ["value"]
    list_select_related = ["post", "user"]
    autocomplete_fields = ["post", "user"]
    readonly_fields = ["created_at"]


@admin.register(Comment)
class CommentAdmin(admin.ModelAdmin):
    list_display = ["id", "post", "author", "parent", "removed", "created_at"]
    list_filter = ["removed"]
    search_fields = ["body", "author__username"]
    list_select_related = ["post", "author"]
    autocomplete_fields = ["post", "author", "parent"]
    readonly_fields = ["created_at", "updated_at"]


@admin.register(CommentVote)
class CommentVoteAdmin(admin.ModelAdmin):
    list_display = ["comment", "user", "value", "created_at"]
    list_filter = ["value"]
    list_select_related = ["comment", "user"]
    autocomplete_fields = ["comment", "user"]
    readonly_fields = ["created_at"]


@admin.register(Report)
class ReportAdmin(admin.ModelAdmin):
    list_display = ["id", "target_type", "post", "comment", "reason", "status", "reporter", "created_at"]
    list_filter = ["status", "reason"]
    search_fields = ["detail", "reporter__username"]
    list_select_related = ["post", "comment", "reporter"]
    autocomplete_fields = ["post", "comment", "reporter", "resolved_by"]
    readonly_fields = ["created_at", "resolved_at"]
