from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest import skipUnless
from unittest.mock import patch

from django.core.cache import cache
from django.db import IntegrityError, connection, connections, transaction
from django.test import TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework.throttling import ScopedRateThrottle

from .test_reports import AdminReportTestCase
from ..models import Comment, Community, Post, Report, User


class ReportIntegrityTests(AdminReportTestCase):
    def setUp(self):
        super().setUp()
        cache.clear()

    def test_database_rejects_invalid_targets_reasons_and_resolution_states(self):
        cases = [
            {"post": None}, {"comment": self.comment}, {"reason": "invalid"},
            {"status": "INVALID"}, {"status": "ACTIONED"},
            {"resolved_by": self.admin}, {"resolved_at": timezone.now()},
        ]
        for fields in cases:
            with self.subTest(fields=fields), self.assertRaises(IntegrityError), transaction.atomic():
                Report.objects.create(**{"post": self.post_a, "reason": "spam", **fields})

    def test_deleted_resolver_preserves_the_decision_timestamp(self):
        report = self.report(self.users[1], post=self.post_a, status="ACTIONED", decided_age=timezone.timedelta(0))
        self.admin.delete()
        report.refresh_from_db()
        self.assertIsNone(report.resolved_by)
        self.assertIsNotNone(report.resolved_at)
        self.assertEqual(report.status, "ACTIONED")

    def test_same_user_cannot_report_again_after_resolution(self):
        report = self.report(self.users[1], post=self.post_a, status="DISMISSED")
        self.client.force_authenticate(self.users[1])
        res = self.client.post("/api/reports/", {"targetType": "post", "targetId": self.post_a.pk, "reason": "spam"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(Report.objects.count(), 1)
        report.refresh_from_db()
        self.assertEqual(report.status, "DISMISSED")

    def test_reporting_own_content_remains_allowed(self):
        self.client.force_authenticate(self.author)
        res = self.client.post("/api/reports/", {"targetType": "post", "targetId": self.post_a.pk, "reason": "spam"}, format="json")
        self.assertEqual(res.status_code, 201)

    def test_bad_numeric_ids_return_400_without_database_errors(self):
        self.client.force_authenticate(self.users[1])
        for raw in ("²", "9" * 5000, "9223372036854775808"):
            with self.subTest(raw=raw[:20]):
                self.assertEqual(self.client.get("/api/reports/mine/", {"targetType": "post", "targetId": raw}).status_code, 400)
                self.assertEqual(self.client.post("/api/reports/", {"targetType": "post", "targetId": raw, "reason": "spam"}, format="json").status_code, 400)

    def test_report_creation_is_throttled(self):
        self.client.force_authenticate(self.users[1])
        third = Post.objects.create(author=self.author, community=self.post_a.community, title="Third", body="body")
        with patch.dict(ScopedRateThrottle.THROTTLE_RATES, {"report": "2/min"}):
            statuses = [self.client.post("/api/reports/", {"targetType": "post", "targetId": post.pk, "reason": "spam"}, format="json").status_code
                        for post in (self.post_a, self.post_b, third)]
        self.assertEqual(statuses, [201, 201, 429])

    def test_queue_detects_mutations_between_pages(self):
        first = self.report(self.users[1], post=self.post_a)
        self.report(self.users[1], post=self.post_b)
        self.client.force_authenticate(self.admin)
        page = self.client.get("/api/admin/reports/", {"status": "PENDING", "pageSize": 1}).data
        self.client.patch(f"/api/admin/reports/{first.pk}/", {"status": "ACTIONED"}, format="json")
        self.assertEqual(self.client.get(page["next"]).status_code, 409)
        self.assertEqual(self.client.get("/api/admin/reports/", {"status": "PENDING"}).data["count"], 1)

    def test_summary_counts_are_grouped_consistent_and_one_query(self):
        self.report(self.users[1], post=self.post_a)
        self.report(self.users[2], post=self.post_a, status="DISMISSED")
        self.report(self.users[1], post=self.post_b, status="ACTIONED")
        self.report(self.users[1], comment=self.comment, status="DISMISSED")
        self.client.force_authenticate(self.admin)
        with self.assertNumQueries(1):
            res = self.client.get("/api/admin/reports/", {"summaryOnly": "true"})
        self.assertEqual(res.data, {"pending": 1, "actioned": 1, "dismissed": 1})

    def test_repeated_actions_do_not_reassign_the_original_decision(self):
        report = self.report(self.users[1], post=self.post_a)
        self.client.force_authenticate(self.admin)
        first = self.client.patch(f"/api/admin/reports/{report.pk}/", {"status": "ACTIONED"}, format="json").data
        self.client.force_authenticate(self.users[0])
        self.assertEqual(self.client.patch(f"/api/admin/reports/{report.pk}/", {"status": "DISMISSED"}, format="json").status_code, 403)
        self.client.force_authenticate(self.admin)
        again = self.client.patch(f"/api/admin/reports/{report.pk}/", {"status": "ACTIONED"}, format="json").data
        self.assertEqual(first["resolvedAt"], again["resolvedAt"])

    def test_large_groups_are_bounded_without_losing_history_or_decision_metadata(self):
        oldest = self.report(self.users[1], post=self.post_a, status="ACTIONED")
        Report.objects.bulk_create([Report(post=self.post_a, reason="spam") for _ in range(204)])
        self.client.force_authenticate(self.admin)
        with self.assertNumQueries(5):
            page = self.client.get("/api/admin/reports/").data
        group = page["results"][0]
        self.assertEqual(group["reportCount"], 205)
        self.assertEqual(len(group["reports"]), 100)
        self.assertEqual(group["status"], "PENDING")
        self.assertEqual(group["resolvedBy"], "admin")
        ids = [row["id"] for row in group["reports"]]
        cursor = group["nextReportCursor"]
        while cursor:
            response = self.client.get(f"/api/admin/reports/{ids[0]}/", {"cursor": cursor})
            self.assertEqual(response.status_code, 200, response.data)
            self.assertLessEqual(len(response.data["results"]), 100)
            ids.extend(row["id"] for row in response.data["results"])
            cursor = response.data["nextCursor"]
        self.assertEqual(len(set(ids)), 205)
        self.assertIn(oldest.pk, ids)
        response = self.client.patch(f"/api/admin/reports/{group['pendingReportId']}/", {"status": "DISMISSED", "allPending": True}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertFalse(Report.objects.filter(status="PENDING").exists())
        oldest.refresh_from_db()
        self.assertEqual(oldest.status, "ACTIONED")

    def test_older_report_history_is_admin_only_and_cursors_are_scoped(self):
        report = self.report(self.users[1], post=self.post_a)
        self.assertEqual(self.client.get(f"/api/admin/reports/{report.pk}/").status_code, 401)
        self.client.force_authenticate(self.users[1])
        self.assertEqual(self.client.get(f"/api/admin/reports/{report.pk}/").status_code, 403)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get(f"/api/admin/reports/{report.pk}/", {"cursor": "tampered"}).status_code, 400)

    def test_inactive_admin_cookie_cannot_access_queue_or_actions(self):
        report = self.report(self.users[1], post=self.post_a)
        self.client.post("/api/auth/login/", {"email": "admin@example.com", "password": "pw"}, format="json")
        self.admin.is_active = False
        self.admin.save(update_fields=["is_active"])
        self.assertEqual(self.client.get("/api/admin/reports/").status_code, 401)
        self.assertEqual(self.client.patch(f"/api/admin/reports/{report.pk}/", {"status": "ACTIONED"}, format="json").status_code, 401)


@skipUnless(connection.vendor == "postgresql", "Row lock concurrency is tested on PostgreSQL")
class ConcurrentModerationTests(TransactionTestCase):
    def setUp(self):
        cache.clear()
        self.users = [User.objects.create_user(f"u{i}", f"u{i}@example.test", "pw", is_staff=i < 2) for i in range(4)]
        community = Community.objects.create(name="concurrent")
        self.post = Post.objects.create(community=community, author=self.users[2], title="Post", body="Body")

    def run_pair(self, actions):
        barrier = Barrier(2)
        def run(action):
            try:
                barrier.wait(timeout=10)
                return action()
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=2) as pool:
            return list(pool.map(run, actions))

    def resolve(self, user, report, status):
        client = APIClient()
        client.force_authenticate(user)
        return client.patch(f"/api/admin/reports/{report.pk}/", {"status": status}, format="json").status_code

    def submit(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client.post("/api/reports/", {"targetType": "post", "targetId": self.post.pk, "reason": "spam"}, format="json").status_code

    def test_two_admins_action_one_item_consistently(self):
        first = Report.objects.create(post=self.post, reporter=self.users[2], reason="spam")
        Report.objects.create(post=self.post, reporter=self.users[3], reason="spam")
        self.assertEqual(self.run_pair([lambda: self.resolve(self.users[0], first, "ACTIONED"),
                                        lambda: self.resolve(self.users[1], first, "ACTIONED")]), [200, 200])
        self.assertEqual(set(Report.objects.values_list("status", flat=True)), {"ACTIONED"})
        self.assertEqual(Report.objects.values("resolved_by", "resolved_at").distinct().count(), 1)

    def test_dismiss_and_action_have_serial_outcomes(self):
        first = Report.objects.create(post=self.post, reporter=self.users[2], reason="spam")
        second = Report.objects.create(post=self.post, reporter=self.users[3], reason="spam")
        self.assertEqual(self.run_pair([lambda: self.resolve(self.users[0], first, "ACTIONED"),
                                        lambda: self.resolve(self.users[1], first, "DISMISSED")]), [200, 200])
        first.refresh_from_db(); second.refresh_from_db()
        self.assertEqual(second.status, "ACTIONED")
        self.assertEqual(first.resolved_by, self.users[0] if first.status == "ACTIONED" else self.users[1])

    def test_new_report_and_moderation_do_not_lose_the_new_report(self):
        first = Report.objects.create(post=self.post, reporter=self.users[2], reason="spam")
        self.assertEqual(self.run_pair([lambda: self.resolve(self.users[0], first, "ACTIONED"),
                                        lambda: self.submit(self.users[3])]), [200, 201])
        first.refresh_from_db()
        self.assertEqual(first.status, "ACTIONED")
        newest = Report.objects.get(reporter=self.users[3])
        self.assertIn(newest.status, ("PENDING", "ACTIONED"))
        self.assertEqual(newest.resolved_at is None, newest.status == "PENDING")

    def test_identical_concurrent_reports_create_one_record(self):
        self.assertEqual(sorted(self.run_pair([lambda: self.submit(self.users[2]), lambda: self.submit(self.users[2])])), [201, 400])
        self.assertEqual(Report.objects.count(), 1)
