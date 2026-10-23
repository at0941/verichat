from datetime import timedelta

from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APITestCase

from ..models import Community, CommunityMembership, FactCheck, Post, PostVote, User


class PostApiTestCase(APITestCase):
    def setUp(self):
        cache.clear()  # reset throttle counters
        self.alice = User.objects.create_user("alice", "alice@example.com", "pw")
        self.bob = User.objects.create_user("bob", "bob@example.com", "pw")
        self.admin = User.objects.create_user("admin", "admin@example.com", "pw", is_staff=True)
        self.science = Community.objects.create(name="science", banner_color_hex="1d4ed8")
        self.health = Community.objects.create(name="health")

    def make_post(self, title="A post", author=None, community=None, age=timedelta(0), body="Body"):
        post = Post.objects.create(
            title=title, body=body, author=author or self.alice, community=community or self.science
        )
        # created_at is auto_now_add, so backdate it with an update
        Post.objects.filter(pk=post.pk).update(created_at=timezone.now() - age)
        post.refresh_from_db()
        return post

    def vote(self, post, user, value):
        PostVote.objects.create(post=post, user=user, value=value)

    def feed(self, **params):
        res = self.client.get("/api/posts/", params)
        self.assertEqual(res.status_code, 200, res.data)
        return res.data

    def titles(self, data):
        return [p["title"] for p in data["results"]]


class CreatePostTests(PostApiTestCase):
    def create(self, user=None, **data):
        if user:
            self.client.force_authenticate(user)
        payload = {"title": "Water boils at 100C", "body": "At sea level.", "communityId": self.science.pk}
        return self.client.post("/api/posts/", {**payload, **data}, format="json")

    def test_creates_post_with_no_votes_and_queued_check(self):
        res = self.create(self.alice)
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data["authorUsername"], "alice")
        self.assertEqual(res.data["communityName"], "science")
        self.assertEqual((res.data["upvotes"], res.data["downvotes"], res.data["userVote"]), (0, 0, 0))
        self.assertFalse(PostVote.objects.exists())
        check = FactCheck.objects.get(pk=res.data["factCheckId"])
        self.assertEqual(check.status, FactCheck.Status.PENDING)
        self.assertEqual(check.requested_by, self.alice)

    def test_identical_posts_share_one_check(self):
        first = self.create(self.alice).data
        second = self.create(self.bob).data
        self.assertEqual(first["factCheckId"], second["factCheckId"])
        self.assertEqual(FactCheck.objects.count(), 1)

    def test_link_post_needs_no_body(self):
        res = self.create(self.alice, body="", url="https://example.com/source")
        self.assertEqual(res.status_code, 201, res.data)

    def test_post_needs_text_or_link(self):
        res = self.create(self.alice, body="", url="")
        self.assertEqual(res.status_code, 400)
        self.assertIn("body", res.data)

    def test_rejects_non_web_links(self):
        res = self.create(self.alice, url="javascript:alert(1)")
        self.assertEqual(res.status_code, 400)
        self.assertIn("url", res.data)

    def test_unknown_community_is_rejected(self):
        res = self.create(self.alice, communityId=99999)
        self.assertEqual(res.status_code, 400)
        self.assertIn("communityId", res.data)

    def test_signed_out_users_cannot_post(self):
        self.assertEqual(self.create().status_code, 401)
        self.assertFalse(Post.objects.exists())


class FeedTests(PostApiTestCase):
    def test_new_sorts_newest_first(self):
        self.make_post("old", age=timedelta(hours=5))
        self.make_post("new", age=timedelta(hours=1))
        self.assertEqual(self.titles(self.feed(sort="new")), ["new", "old"])

    def test_top_sorts_by_net_score(self):
        low = self.make_post("low")
        high = self.make_post("high")
        self.vote(high, self.alice, 1)
        self.vote(high, self.bob, 1)
        self.vote(low, self.bob, -1)
        self.assertEqual(self.titles(self.feed(sort="top")), ["high", "low"])

    def test_top_window_leaves_out_older_posts(self):
        self.make_post("today", age=timedelta(hours=2))
        self.make_post("last month", age=timedelta(days=20))
        self.assertEqual(self.titles(self.feed(sort="top", t="day")), ["today"])
        self.assertEqual(len(self.feed(sort="top", t="all")["results"]), 2)

    def test_hot_prefers_newer_posts_with_the_same_score(self):
        older = self.make_post("older", age=timedelta(hours=30))
        newer = self.make_post("newer", age=timedelta(hours=2))
        self.vote(older, self.bob, 1)
        self.vote(newer, self.bob, 1)
        self.assertEqual(self.titles(self.feed(sort="hot")), ["newer", "older"])

    def test_hot_leaves_out_posts_older_than_a_week(self):
        self.make_post("ancient", age=timedelta(days=10))
        self.assertEqual(self.feed(sort="hot")["results"], [])

    def test_rising_counts_only_recent_votes(self):
        quiet = self.make_post("quiet", age=timedelta(hours=10))
        busy = self.make_post("busy", age=timedelta(hours=10))
        self.vote(busy, self.alice, 1)
        self.vote(busy, self.bob, 1)
        self.vote(quiet, self.alice, 1)
        # quiet's vote is old, so it doesn't count towards rising
        PostVote.objects.filter(post=quiet).update(created_at=timezone.now() - timedelta(days=3))
        self.assertEqual(self.titles(self.feed(sort="rising")), ["busy", "quiet"])

    def test_unknown_sort_or_window_is_rejected(self):
        self.assertEqual(self.client.get("/api/posts/", {"sort": "random"}).status_code, 400)
        self.assertEqual(self.client.get("/api/posts/", {"sort": "top", "t": "decade"}).status_code, 400)

    def test_pages_stay_stable_with_as_of(self):
        for i in range(3):
            self.make_post(f"post {i}", age=timedelta(hours=3 - i))
        first = self.feed(sort="new", pageSize=2)
        self.assertEqual(self.titles(first), ["post 2", "post 1"])
        self.assertIsNotNone(first["next"])

        # A post created mid-browse must not push "post 1" onto page 2 again
        self.make_post("brand new")
        second = self.feed(sort="new", pageSize=2, page=2, asOf=first["asOf"])
        self.assertEqual(self.titles(second), ["post 0"])
        self.assertIsNone(second["next"])

    def test_filters_by_community_author_and_search(self):
        self.make_post("Vaccines and immunity", community=self.health)
        self.make_post("Black holes", author=self.bob)
        self.assertEqual(self.titles(self.feed(sort="new", community=self.health.pk)), ["Vaccines and immunity"])
        self.assertEqual(self.titles(self.feed(sort="new", author=self.bob.pk)), ["Black holes"])
        self.assertEqual(self.titles(self.feed(sort="new", q="black HOLES")), ["Black holes"])
        self.assertEqual(self.titles(self.feed(sort="new", q="health")), ["Vaccines and immunity"])

    def test_removed_posts_are_left_out(self):
        post = self.make_post("gone")
        Post.objects.filter(pk=post.pk).update(removed=True)
        self.assertEqual(self.feed(sort="new")["results"], [])

    def test_shows_the_viewers_own_vote(self):
        post = self.make_post()
        self.vote(post, self.bob, -1)
        self.assertEqual(self.feed(sort="new")["results"][0]["userVote"], 0)
        self.client.force_authenticate(self.bob)
        self.assertEqual(self.feed(sort="new")["results"][0]["userVote"], -1)


class PostDetailTests(PostApiTestCase):
    def test_gets_a_post(self):
        post = self.make_post("Hello")
        res = self.client.get(f"/api/posts/{post.pk}/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["title"], "Hello")

    def test_removed_post_is_hidden_except_from_admins(self):
        post = self.make_post()
        Post.objects.filter(pk=post.pk).update(removed=True)
        self.assertEqual(self.client.get(f"/api/posts/{post.pk}/").status_code, 404)
        self.client.force_authenticate(self.admin)
        res = self.client.get(f"/api/posts/{post.pk}/")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data["removed"])

    def test_author_can_delete_their_post(self):
        post = self.make_post()
        self.client.force_authenticate(self.alice)
        self.assertEqual(self.client.delete(f"/api/posts/{post.pk}/").status_code, 204)
        post.refresh_from_db()
        self.assertTrue(post.removed)
        self.assertIsNotNone(post.removed_at)

    def test_others_cannot_delete_a_post(self):
        post = self.make_post()
        self.client.force_authenticate(self.bob)
        self.assertEqual(self.client.delete(f"/api/posts/{post.pk}/").status_code, 403)
        post.refresh_from_db()
        self.assertFalse(post.removed)

    def test_admin_can_remove_and_restore(self):
        post = self.make_post()
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.delete(f"/api/posts/{post.pk}/").status_code, 204)
        res = self.client.patch(f"/api/posts/{post.pk}/", {"removed": False}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.assertFalse(res.data["removed"])

    def test_only_admins_can_restore(self):
        post = self.make_post()
        Post.objects.filter(pk=post.pk).update(removed=True)
        self.client.force_authenticate(self.alice)
        res = self.client.patch(f"/api/posts/{post.pk}/", {"removed": False}, format="json")
        self.assertEqual(res.status_code, 403)


class VoteTests(PostApiTestCase):
    def vote_on(self, post, direction):
        return self.client.post(f"/api/posts/{post.pk}/vote/", {"direction": direction}, format="json")

    def test_vote_change_and_clear(self):
        post = self.make_post()
        self.client.force_authenticate(self.bob)
        self.assertEqual(self.vote_on(post, 1).data, {"upvotes": 1, "downvotes": 0, "userVote": 1})
        self.assertEqual(self.vote_on(post, -1).data, {"upvotes": 0, "downvotes": 1, "userVote": -1})
        self.assertEqual(self.vote_on(post, 0).data, {"upvotes": 0, "downvotes": 0, "userVote": 0})
        self.assertFalse(PostVote.objects.exists())

    def test_rejects_other_values(self):
        post = self.make_post()
        self.client.force_authenticate(self.bob)
        self.assertEqual(self.vote_on(post, 5).status_code, 400)

    def test_cannot_vote_on_removed_post(self):
        post = self.make_post()
        Post.objects.filter(pk=post.pk).update(removed=True)
        self.client.force_authenticate(self.bob)
        self.assertEqual(self.vote_on(post, 1).status_code, 404)

    def test_signed_out_users_cannot_vote(self):
        self.assertEqual(self.vote_on(self.make_post(), 1).status_code, 401)


class CommunityTests(PostApiTestCase):
    def test_lists_communities_with_member_counts(self):
        CommunityMembership.objects.create(user=self.alice, community=self.science)
        CommunityMembership.objects.create(user=self.bob, community=self.science)
        res = self.client.get("/api/communities/")
        self.assertEqual(res.status_code, 200)
        by_name = {c["name"]: c for c in res.data}
        self.assertEqual(by_name["science"]["memberCount"], 2)
        self.assertEqual(by_name["science"]["bannerColor"], "1d4ed8")
        self.assertEqual(by_name["health"]["memberCount"], 0)

    def test_gets_one_community(self):
        res = self.client.get(f"/api/communities/{self.health.pk}/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["name"], "health")
