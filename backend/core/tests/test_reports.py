from datetime import timedelta
from unittest.mock import patch

from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APITestCase

from ..models import Comment, Community, Post, Report, User
from ..serializers import ReportGroupSerializer

URL = "/api/reports/"


class CreateReportTests(APITestCase):
    def setUp(self):
        cache.clear()  # reset throttle counters
        self.alice = User.objects.create_user("alice", "alice@example.com", "pw")
        self.bob = User.objects.create_user("bob", "bob@example.com", "pw")
        community = Community.objects.create(name="science")
        self.post = Post.objects.create(title="A post", body="Body", author=self.alice, community=community)
        self.comment = Comment.objects.create(post=self.post, author=self.alice, body="A comment")

    def report(self, user=None, **data):
        if user:
            self.client.force_authenticate(user)
        payload = {"targetType": "post", "targetId": self.post.pk, "reason": "misinformation", "detail": "Not true."}
        return self.client.post(URL, {**payload, **data}, format="json")

    def test_reports_a_post(self):
        res = self.report(self.bob)
        self.assertEqual(res.status_code, 201, res.data)
        report = Report.objects.get(pk=res.data["id"])
        self.assertEqual((report.reporter, report.post, report.comment), (self.bob, self.post, None))
        self.assertEqual((report.reason, report.detail, report.status), ("misinformation", "Not true.", "PENDING"))

    def test_reports_a_comment(self):
        res = self.report(self.bob, targetType="comment", targetId=self.comment.pk, reason="harassment")
        self.assertEqual(res.status_code, 201, res.data)
        report = Report.objects.get(pk=res.data["id"])
        self.assertEqual((report.post, report.comment, report.target_type), (None, self.comment, "comment"))

    def test_detail_is_optional(self):
        res = self.client.post(URL, {"targetType": "post", "targetId": self.post.pk, "reason": "spam"}, format="json")
        self.assertEqual(res.status_code, 401)  # signed out first
        self.client.force_authenticate(self.bob)
        res = self.client.post(URL, {"targetType": "post", "targetId": self.post.pk, "reason": "spam"}, format="json")
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(Report.objects.get().detail, "")

    def test_missing_or_removed_targets_are_rejected(self):
        removed_post = Post.objects.create(
            title="Gone", body="b", author=self.alice, community=self.post.community, removed=True
        )
        removed_comment = Comment.objects.create(post=self.post, author=self.alice, body="Gone", removed=True)
        cases = [
            ("post", 99999),
            ("post", removed_post.pk),
            ("comment", 99999),
            ("comment", removed_comment.pk),
        ]
        for target_type, target_id in cases:
            with self.subTest(target_type=target_type, target_id=target_id):
                res = self.report(self.bob, targetType=target_type, targetId=target_id)
                self.assertEqual(res.status_code, 400)
                self.assertIn("targetId", res.data)
        self.assertFalse(Report.objects.exists())

    def test_comment_on_a_removed_post_is_rejected(self):
        Post.objects.filter(pk=self.post.pk).update(removed=True)
        res = self.report(self.bob, targetType="comment", targetId=self.comment.pk)
        self.assertEqual(res.status_code, 400)

    def test_reporting_the_same_item_twice_is_rejected(self):
        self.assertEqual(self.report(self.bob).status_code, 201)
        res = self.report(self.bob, reason="spam")
        self.assertEqual(res.status_code, 400)
        self.assertIn("already reported", str(res.data))
        self.assertEqual(Report.objects.count(), 1)
        self.assertEqual(self.report(self.alice).status_code, 201)  # someone else still can

    def test_a_post_and_comment_with_the_same_id_are_different_items(self):
        clash, _ = Comment.objects.get_or_create(
            pk=self.post.pk, defaults={"post": self.post, "author": self.alice, "body": "Same id"}
        )
        self.assertEqual(self.report(self.bob).status_code, 201)
        self.assertEqual(self.report(self.bob, targetType="comment", targetId=clash.pk).status_code, 201)

    def test_simultaneous_duplicate_gets_the_same_error(self):
        self.report(self.bob)
        # Simulate a second request that passed validate() before the first was saved
        with patch("core.serializers.report.Report.objects.filter") as existing:
            existing.return_value.exists.return_value = False
            res = self.report(self.bob)
        self.assertEqual(res.status_code, 400)
        self.assertIn("already reported", str(res.data))
        self.assertEqual(Report.objects.count(), 1)

    def test_rejects_bad_payloads(self):
        bad = [
            {"targetType": "user"},
            {"targetId": 0},
            {"targetId": "abc"},
            {"reason": "boring"},
            {"detail": "x" * 201},
        ]
        for fields in bad:
            with self.subTest(fields=fields):
                self.assertEqual(self.report(self.bob, **fields).status_code, 400)


class MyReportsTests(APITestCase):
    def setUp(self):
        self.alice = User.objects.create_user("alice", "alice@example.com", "pw")
        self.bob = User.objects.create_user("bob", "bob@example.com", "pw")
        community = Community.objects.create(name="science")
        self.post = Post.objects.create(title="A post", body="Body", author=self.alice, community=community)
        self.comment = Comment.objects.create(post=self.post, author=self.alice, body="A comment")
        Report.objects.create(reporter=self.bob, post=self.post, reason="spam")

    def check(self, target_type, target_id, user=None):
        self.client.force_authenticate(user or self.bob)
        return self.client.get("/api/reports/mine/", {"targetType": target_type, "targetId": target_id})

    def test_says_whether_this_user_reported_the_item(self):
        self.assertEqual(self.check("post", self.post.pk).data, {"reported": True})
        self.assertEqual(self.check("comment", self.comment.pk).data, {"reported": False})
        self.assertEqual(self.check("post", self.post.pk, user=self.alice).data, {"reported": False})

    def test_type_is_part_of_the_check(self):
        clash, _ = Comment.objects.get_or_create(
            pk=self.post.pk, defaults={"post": self.post, "author": self.alice, "body": "Same id"}
        )
        self.assertEqual(self.check("comment", clash.pk).data, {"reported": False})

    def test_an_item_that_does_not_exist_is_not_reported(self):
        res = self.check("post", 99999)
        self.assertEqual((res.status_code, res.data), (200, {"reported": False}))

    def test_rejects_bad_parameters(self):
        self.client.force_authenticate(self.bob)
        cases = [
            {},
            {"targetType": "post"},
            {"targetId": self.post.pk},
            {"targetType": "user", "targetId": self.post.pk},
            {"targetType": "post", "targetId": "abc"},
            {"targetType": "post", "targetId": "0"},
            {"targetType": "post", "targetId": "-3"},
        ]
        for params in cases:
            with self.subTest(params=params):
                self.assertEqual(self.client.get("/api/reports/mine/", params).status_code, 400)

    def test_signed_out_users_get_401(self):
        res = self.client.get("/api/reports/mine/", {"targetType": "post", "targetId": self.post.pk})
        self.assertEqual(res.status_code, 401)


class ReportGroupSerializerTests(APITestCase):
    def setUp(self):
        self.alice = User.objects.create_user("alice", "alice@example.com", "pw")
        self.bob = User.objects.create_user("bob", "bob@example.com", "pw")
        self.carol = User.objects.create_user("carol", "carol@example.com", "pw")
        community = Community.objects.create(name="science")
        self.post = Post.objects.create(title="A post", body="Body", author=self.alice, community=community)

    def group(self, *statuses):
        reports = [
            Report.objects.create(reporter=user, post=self.post, reason="spam", status=status,
                                  **({"resolved_by": self.carol, "resolved_at": timezone.now()} if status != "PENDING" else {}))
            for user, status in zip([self.alice, self.bob, self.carol], statuses)
        ]
        return ReportGroupSerializer(list(reversed(reports))).data

    def test_one_entry_per_item_with_its_reports(self):
        data = self.group("PENDING", "DISMISSED")
        self.assertEqual((data["targetType"], data["targetId"], data["reportCount"]), ("post", self.post.pk, 2))
        self.assertEqual(data["target"]["title"], "A post")
        self.assertEqual([r["reportedBy"] for r in data["reports"]], ["bob", "alice"])
        self.assertNotIn("target", data["reports"][0])

    def test_status_sums_up_the_reports(self):
        cases = [
            (("PENDING", "ACTIONED", "DISMISSED"), "PENDING"),
            (("ACTIONED", "DISMISSED"), "ACTIONED"),
            (("DISMISSED", "DISMISSED"), "DISMISSED"),
        ]
        for statuses, expected in cases:
            with self.subTest(statuses=statuses):
                Report.objects.all().delete()
                self.assertEqual(self.group(*statuses)["status"], expected)

    def test_latest_decision_is_shown_for_history(self):
        now = timezone.now()
        Report.objects.create(reporter=self.alice, post=self.post, reason="spam", status="DISMISSED",
                              resolved_by=self.bob, resolved_at=now - timedelta(days=2))
        Report.objects.create(reporter=self.bob, post=self.post, reason="spam", status="ACTIONED",
                              resolved_by=self.carol, resolved_at=now)
        data = ReportGroupSerializer(list(Report.objects.all())).data
        self.assertEqual(data["resolvedBy"], "carol")
        self.assertIsNotNone(data["resolvedAt"])

    def test_nothing_decided_has_no_resolution(self):
        data = self.group("PENDING")
        self.assertEqual((data["resolvedAt"], data["resolvedBy"]), (None, None))


class AdminReportTestCase(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user("admin", "admin@example.com", "pw", is_staff=True)
        self.users = [User.objects.create_user(f"user{i}", f"user{i}@example.com", "pw") for i in range(3)]
        community = Community.objects.create(name="science")
        self.author = self.users[0]
        self.post_a = Post.objects.create(title="Post A", body="a", author=self.author, community=community)
        self.post_b = Post.objects.create(title="Post B", body="b", author=self.author, community=community)
        self.comment = Comment.objects.create(post=self.post_a, author=self.author, body="A comment")

    def report(self, user, status="PENDING", age=timedelta(0), decided_age=None, **target):
        report = Report.objects.create(reporter=user, reason="spam", status=status, **target,
                                       **({"resolved_by": self.admin, "resolved_at": timezone.now()} if status != "PENDING" else {}))
        updates = {"created_at": timezone.now() - age}
        if decided_age is not None:
            updates.update(resolved_by=self.admin, resolved_at=timezone.now() - decided_age)
        Report.objects.filter(pk=report.pk).update(**updates)
        return report


class AdminReportListTests(AdminReportTestCase):
    URL = "/api/admin/reports/"

    def queue(self, **params):
        self.client.force_authenticate(self.admin)
        res = self.client.get(self.URL, params)
        self.assertEqual(res.status_code, 200, res.data)
        return res.data

    def items(self, data):
        return [(group["targetType"], group["targetId"]) for group in data["results"]]

    def test_only_admins_can_see_the_queue(self):
        self.assertEqual(self.client.get(self.URL).status_code, 401)
        self.client.force_authenticate(self.users[1])
        self.assertEqual(self.client.get(self.URL).status_code, 403)

    def test_groups_reports_by_item_newest_first(self):
        self.report(self.users[1], post=self.post_a, age=timedelta(hours=3))
        self.report(self.users[2], post=self.post_a, age=timedelta(hours=1))
        self.report(self.users[1], comment=self.comment, age=timedelta(hours=2))
        data = self.queue()
        self.assertEqual(data["count"], 2)  # items, not reports
        self.assertEqual(self.items(data), [("post", self.post_a.pk), ("comment", self.comment.pk)])
        self.assertEqual(data["results"][0]["reportCount"], 2)
        self.assertEqual([r["reportedBy"] for r in data["results"][0]["reports"]], ["user2", "user1"])

    def test_pages_hold_whole_items(self):
        self.report(self.users[1], post=self.post_a, age=timedelta(hours=1))
        self.report(self.users[2], post=self.post_a, age=timedelta(hours=1))
        self.report(self.users[1], post=self.post_b, age=timedelta(hours=2))
        first = self.queue(pageSize=1)
        self.assertEqual((self.items(first), first["results"][0]["reportCount"]), ([("post", self.post_a.pk)], 2))
        self.assertIsNotNone(first["next"])
        second = self.queue(pageSize=1, page=2)
        self.assertEqual(self.items(second), [("post", self.post_b.pk)])

    def test_active_and_history_filters(self):
        self.report(self.users[1], post=self.post_a)  # pending
        self.report(self.users[1], post=self.post_b, status="ACTIONED", decided_age=timedelta(hours=1))
        self.report(self.users[1], comment=self.comment, status="DISMISSED", decided_age=timedelta(hours=2))
        self.assertEqual(self.items(self.queue(status="PENDING")), [("post", self.post_a.pk)])
        self.assertEqual(
            self.items(self.queue(status="RESOLVED")), [("post", self.post_b.pk), ("comment", self.comment.pk)]
        )
        self.assertEqual(self.items(self.queue(status="ACTIONED")), [("post", self.post_b.pk)])
        self.assertEqual(self.items(self.queue(status="DISMISSED")), [("comment", self.comment.pk)])
        self.assertEqual(self.queue()["count"], 3)

    def test_reported_again_after_a_decision_is_back_in_the_queue_only(self):
        self.report(self.users[1], post=self.post_a, status="DISMISSED", decided_age=timedelta(days=1))
        self.report(self.users[2], post=self.post_a)
        self.assertEqual(self.items(self.queue(status="PENDING")), [("post", self.post_a.pk)])
        self.assertEqual(self.queue(status="RESOLVED")["results"], [])
        self.assertEqual(self.queue(status="PENDING")["results"][0]["reportCount"], 2)  # with its history

    def test_history_is_ordered_by_latest_decision(self):
        # Post A was reported more recently, but post B was decided more recently
        self.report(self.users[1], post=self.post_a, status="DISMISSED", age=timedelta(hours=1),
                    decided_age=timedelta(hours=1))
        self.report(self.users[1], post=self.post_b, status="DISMISSED", age=timedelta(days=2),
                    decided_age=timedelta(minutes=5))
        self.assertEqual(
            self.items(self.queue(status="RESOLVED")), [("post", self.post_b.pk), ("post", self.post_a.pk)]
        )

    def test_unknown_status_is_rejected(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get(self.URL, {"status": "OPEN"}).status_code, 400)

    def test_a_page_costs_a_fixed_number_of_queries(self):
        for user in self.users:
            self.report(user, post=self.post_a)
            self.report(user, post=self.post_b)
            self.report(user, comment=self.comment)
        self.client.force_authenticate(self.admin)
        with self.assertNumQueries(5):  # original 3 plus queue revision checks before and after reading
            self.client.get(self.URL)


class AdminReportDetailTests(AdminReportTestCase):
    def resolve(self, report, decision, user=None):
        self.client.force_authenticate(user or self.admin)
        return self.client.patch(f"/api/admin/reports/{report.pk}/", {"status": decision}, format="json")

    def test_dismissing_resolves_just_that_report(self):
        first = self.report(self.users[1], post=self.post_a)
        second = self.report(self.users[2], post=self.post_a)
        res = self.resolve(first, "DISMISSED")
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual((res.data["status"], res.data["resolvedBy"]), ("DISMISSED", "admin"))
        self.assertIsNotNone(res.data["resolvedAt"])
        second.refresh_from_db()
        self.assertEqual(second.status, "PENDING")

    def test_actioning_resolves_every_pending_report_on_the_item(self):
        first = self.report(self.users[1], post=self.post_a)
        second = self.report(self.users[2], post=self.post_a)
        earlier = self.report(self.users[0], post=self.post_a, status="DISMISSED", decided_age=timedelta(days=1))
        elsewhere = self.report(self.users[1], post=self.post_b)
        on_comment = self.report(self.users[1], comment=self.comment)
        self.assertEqual(self.resolve(first, "ACTIONED").status_code, 200)
        expected = [(second, "ACTIONED"), (earlier, "DISMISSED"), (elsewhere, "PENDING"), (on_comment, "PENDING")]
        for report, status in expected:
            report.refresh_from_db()
            self.assertEqual(report.status, status, report)
        second.refresh_from_db()
        self.assertEqual(second.resolved_by, self.admin)

    def test_a_past_decision_can_be_changed(self):
        report = self.report(self.users[1], post=self.post_a, status="DISMISSED", decided_age=timedelta(days=1))
        self.assertEqual(self.resolve(report, "ACTIONED").data["status"], "ACTIONED")

    def test_rejects_bad_requests(self):
        report = self.report(self.users[1], post=self.post_a)
        self.assertEqual(self.resolve(report, "PENDING").status_code, 400)
        self.assertEqual(self.resolve(report, "DISMISSED", user=self.users[1]).status_code, 403)
        self.client.force_authenticate(self.admin)
        res = self.client.patch("/api/admin/reports/99999/", {"status": "DISMISSED"}, format="json")
        self.assertEqual(res.status_code, 404)
