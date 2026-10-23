from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, connections
from django.test import TransactionTestCase
from django.utils import timezone

from .test_posts import PostApiTestCase
from .test_comments import CommentApiTestCase
from ..models import Comment, FactCheck, Post, PostVote, PostVoteHistory
from ..models import Community, User
from rest_framework.test import APIClient
from ..serializers.comment import MAX_COMMENT_DEPTH
from ..services.factcheck_queue import enqueue


class PaginationRegressionTests(PostApiTestCase):
    def test_removing_a_previously_shown_post_does_not_skip_the_next_page(self):
        for i in range(3):
            self.make_post(f"post {i}", age=timedelta(hours=3 - i))
        first = self.feed(sort="new", pageSize=1)
        self.client.force_authenticate(self.alice)
        self.client.delete(f"/api/posts/{first['results'][0]['id']}/")
        second = self.client.get(first["next"])
        self.assertEqual(self.titles(second.data), ["post 1"])
        # Re-reading the earlier page must not leak the removed post.
        reread = self.feed(sort="new", pageSize=1, asOf=first["asOf"])
        self.assertEqual(reread["results"], [])
        self.assertIsNotNone(reread["next"])

    def test_vote_changes_clears_and_new_posts_do_not_shift_later_pages(self):
        for sort in ("top", "hot", "rising"):
            for direction in (-1, 0):
                with self.subTest(sort=sort, direction=direction):
                    Post.objects.all().delete()
                    high = self.make_post("high", age=timedelta(hours=2))
                    low = self.make_post("low", age=timedelta(hours=1))
                    self.vote(high, self.alice, 1)
                    first = self.feed(sort=sort, pageSize=1)
                    self.assertEqual(self.titles(first), ["high"])
                    self.client.force_authenticate(self.alice)
                    res = self.client.post(f"/api/posts/{high.pk}/vote/", {"direction": direction}, format="json")
                    self.assertEqual(res.status_code, 200)
                    self.vote(low, self.bob, 1)
                    self.make_post("arrived after page one")
                    second = self.client.get(first["next"])
                    self.assertEqual(second.status_code, 200, second.data)
                    self.assertEqual(self.titles(second.data), ["low"])
                    self.assertEqual(second.data["asOf"], first["asOf"])
                    # Live totals remain current even though ranking is historical.
                    fresh = self.feed(sort=sort)
                    self.assertEqual(fresh["results"][0]["id"], low.pk)

    def test_multiple_vote_revisions_keep_each_browse_score(self):
        post = self.make_post()
        self.client.force_authenticate(self.alice)
        for value in (1, -1, 0, 1):
            self.client.post(f"/api/posts/{post.pk}/vote/", {"direction": value}, format="json")
        self.assertEqual(PostVote.objects.get().value, 1)
        self.assertEqual(list(PostVoteHistory.objects.order_by("ended_at").values_list("value", flat=True)), [1, -1])

    def test_repeating_the_same_vote_does_not_change_its_age(self):
        post = self.make_post()
        self.client.force_authenticate(self.alice)
        url = f"/api/posts/{post.pk}/vote/"
        self.client.post(url, {"direction": 1}, format="json")
        cast_at = PostVote.objects.get().created_at
        self.client.post(url, {"direction": 1}, format="json")
        self.assertEqual(PostVote.objects.get().created_at, cast_at)
        self.assertFalse(PostVoteHistory.objects.exists())

    def test_invalid_timestamps_and_filter_ids_return_400(self):
        for raw in ("nonsense", "2026-02-30T00:00:00Z", "0001-01-01T00:00:00+14:00",
                    (timezone.now() + timedelta(days=1)).isoformat()):
            with self.subTest(asOf=raw):
                self.assertEqual(self.client.get("/api/posts/", {"asOf": raw}).status_code, 400)
        for raw in ("²", "9" * 100, "9223372036854775808"):
            for field in ("author", "community"):
                with self.subTest(field=field, value=raw):
                    self.assertEqual(self.client.get("/api/posts/", {field: raw}).status_code, 400)

    def test_equal_scores_have_deterministic_id_tiebreaks(self):
        first, second = self.make_post("first"), self.make_post("second")
        Post.objects.all().update(created_at=timezone.now() - timedelta(hours=1))
        for sort in ("new", "top", "hot", "rising"):
            self.assertEqual(self.titles(self.feed(sort=sort)), ["second", "first"])

    def test_feed_queries_do_not_grow_per_post(self):
        self.make_post()
        with self.assertNumQueries(2):
            self.feed(sort="top")
        for _ in range(10):
            self.make_post()
        with self.assertNumQueries(2):
            self.feed(sort="top")


class FactCheckIntegrationTests(PostApiTestCase):
    def test_community_listing_has_explicit_name_order(self):
        self.assertEqual([row["name"] for row in self.client.get("/api/communities/").data], ["health", "science"])

    def create(self, url):
        self.client.force_authenticate(self.alice)
        return self.client.post("/api/posts/", {
            "title": "A linked claim", "body": "", "url": url, "communityId": self.science.pk,
        }, format="json")

    def test_link_destinations_are_part_of_the_checked_content_and_reuse_key(self):
        first = self.create("https://example.com/one")
        second = self.create("https://example.com/two")
        self.assertEqual(first.status_code, 201, first.data)
        self.assertNotEqual(first.data["factCheckId"], second.data["factCheckId"])
        self.assertIn("https://example.com/one", FactCheck.objects.get(pk=first.data["factCheckId"]).body)
        self.assertEqual(self.create("https://example.com/one").data["factCheckId"], first.data["factCheckId"])

    def test_removed_post_text_is_not_leaked_through_its_factcheck(self):
        result = self.create("https://example.com/source").data
        Post.objects.filter(pk=result["id"]).update(removed=True)
        check_id = result["factCheckId"]
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(f"/api/factchecks/{check_id}/").status_code, 404)
        self.assertEqual(self.client.get("/api/factchecks/", {"ids": check_id}).data, [])
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get(f"/api/factchecks/{check_id}/").status_code, 200)
        self.client.force_authenticate(None)
        # A visible duplicate may still publish the shared result.
        Post.objects.create(title="duplicate", body="b", community=self.science, fact_check_id=check_id)
        self.assertEqual(self.client.get(f"/api/factchecks/{check_id}/").status_code, 200)

    def test_post_creation_only_enqueues_and_never_calls_external_ai(self):
        with patch("core.services.factcheck_queue.run_fact_check") as run:
            self.assertEqual(self.create("https://example.com/source").status_code, 201)
            run.assert_not_called()


class CommentDepthTests(CommentApiTestCase):
    def test_overly_deep_replies_are_rejected(self):
        parent = None
        for _ in range(MAX_COMMENT_DEPTH):
            parent = Comment.objects.create(post=self.post, author=self.alice, body="nested", parent=parent)
        self.client.force_authenticate(self.alice)
        res = self.client.post(self.thread_url(), {"body": "too deep", "parentId": parent.pk}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("parentId", res.data)


@skipUnless(connection.vendor == "postgresql", "PostgreSQL advisory locks require PostgreSQL")
class ConcurrentFactCheckTests(TransactionTestCase):
    def test_identical_submissions_share_one_job(self):
        barrier = Barrier(2)
        def submit():
            close_old_connections()
            try:
                barrier.wait(timeout=5)
                return enqueue("Concurrent claim", "Same body").pk
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=2) as pool:
            ids = list(pool.map(lambda _: submit(), range(2)))
        self.assertEqual(ids[0], ids[1])
        self.assertEqual(FactCheck.objects.count(), 1)

    def test_concurrent_vote_changes_keep_one_current_vote_and_consistent_totals(self):
        user = User.objects.create_user("voter", "voter@example.test", "pw")
        community = Community.objects.create(name="concurrent")
        post = Post.objects.create(community=community, author=user, title="Vote", body="body")
        barrier = Barrier(2)
        def vote(direction):
            close_old_connections()
            try:
                client = APIClient()
                client.force_authenticate(user)
                barrier.wait(timeout=5)
                response = client.post(f"/api/posts/{post.pk}/vote/", {"direction": direction}, format="json")
                return response.status_code
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(list(pool.map(vote, (1, -1))), [200, 200])
        self.assertEqual(PostVote.objects.count(), 1)
        self.assertEqual(PostVoteHistory.objects.count(), 1)
        client = APIClient()
        client.force_authenticate(user)
        totals = client.get(f"/api/posts/{post.pk}/").data
        self.assertEqual(totals["upvotes"] - totals["downvotes"], PostVote.objects.get().value)
