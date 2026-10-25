from django.urls import path

from . import views

urlpatterns = [
    path("auth/csrf/", views.CsrfView.as_view()),
    path("auth/register/", views.RegisterView.as_view()),
    path("auth/login/", views.LoginView.as_view()),
    path("auth/logout/", views.LogoutView.as_view()),
    path("auth/logout-all/", views.LogoutAllView.as_view()),
    path("auth/me/", views.MeView.as_view()),
    path("auth/me/picture/", views.ProfilePictureView.as_view()),
    path("users/<int:pk>/", views.UserDetailView.as_view()),
    path("factchecks/", views.FactCheckListView.as_view()),
    path("factchecks/<int:pk>/", views.FactCheckDetailView.as_view()),
    path("posts/", views.PostListView.as_view()),
    path("posts/<int:pk>/", views.PostDetailView.as_view()),
    path("posts/<int:pk>/vote/", views.PostVoteView.as_view()),
    path("posts/<int:post_id>/comments/", views.PostCommentListView.as_view()),
    path("comments/<int:pk>/", views.CommentDetailView.as_view()),
    path("comments/<int:pk>/vote/", views.CommentVoteView.as_view()),
    path("communities/", views.CommunityListView.as_view()),
    path("reports/", views.ReportCreateView.as_view()),
    path("reports/mine/", views.MyReportsView.as_view()),
    path("admin/reports/", views.AdminReportListView.as_view()),
    path("admin/reports/<int:pk>/", views.AdminReportDetailView.as_view()),
    path("communities/<int:pk>/", views.CommunityDetailView.as_view()),
    path("communities/<int:pk>/membership/", views.CommunityMembershipView.as_view()),
]
