from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from unittest import skipUnless
from unittest.mock import patch

from django.core.cache import cache
from django.db import IntegrityError, connection, connections, transaction
from django.test import TransactionTestCase
from rest_framework.test import APIClient, APITestCase

from ..models import Community, CommunityMembership, User


class MembershipTests(APITestCase):
    def setUp(self):
        self.alice = User.objects.create_user("alice", "alice@example.com", "pw")
        self.bob = User.objects.create_user("bob", "bob@example.com", "pw")
        self.science = Community.objects.create(name="science")
        self.health = Community.objects.create(name="health")

    def url(self, community):
        return f"/api/communities/{community.pk}/membership/"

    def join(self, community, user=None):
        self.client.force_authenticate(user or self.alice)
        return self.client.put(self.url(community))

    def leave(self, community, user=None):
        self.client.force_authenticate(user or self.alice)
        return self.client.delete(self.url(community))

    def test_joining_adds_a_member(self):
        res = self.join(self.science)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data, {"isMember": True, "memberCount": 1})
        self.assertTrue(CommunityMembership.objects.filter(user=self.alice, community=self.science).exists())

    def test_joining_twice_changes_nothing(self):
        self.join(self.science)
        res = self.join(self.science)
        self.assertEqual((res.status_code, res.data), (200, {"isMember": True, "memberCount": 1}))
        self.assertEqual(CommunityMembership.objects.count(), 1)

    def test_member_count_includes_everyone(self):
        self.join(self.science, user=self.bob)
        self.assertEqual(self.join(self.science).data["memberCount"], 2)

    def test_leaving_removes_the_member(self):
        self.join(self.science)
        self.join(self.science, user=self.bob)
        res = self.leave(self.science)
        self.assertEqual((res.status_code, res.data), (200, {"isMember": False, "memberCount": 1}))
        self.assertFalse(CommunityMembership.objects.filter(user=self.alice).exists())

    def test_leaving_when_not_a_member_succeeds(self):
        res = self.leave(self.science)
        self.assertEqual((res.status_code, res.data), (200, {"isMember": False, "memberCount": 0}))

    def test_missing_community_is_404(self):
        self.client.force_authenticate(self.alice)
        self.assertEqual(self.client.put("/api/communities/99999/membership/").status_code, 404)
        self.assertEqual(self.client.delete("/api/communities/99999/membership/").status_code, 404)

    def test_signed_out_users_cannot_join_or_leave(self):
        self.assertEqual(self.client.put(self.url(self.science)).status_code, 401)
        self.assertEqual(self.client.delete(self.url(self.science)).status_code, 401)
        self.assertFalse(CommunityMembership.objects.exists())


class IsMemberTests(APITestCase):
    def setUp(self):
        self.alice = User.objects.create_user("alice", "alice@example.com", "pw")
        self.bob = User.objects.create_user("bob", "bob@example.com", "pw")
        self.science = Community.objects.create(name="science")
        self.health = Community.objects.create(name="health")
        CommunityMembership.objects.create(user=self.alice, community=self.science)
        CommunityMembership.objects.create(user=self.bob, community=self.science)

    def listed(self):
        return {c["name"]: (c["isMember"], c["memberCount"]) for c in self.client.get("/api/communities/").data}

    def test_list_shows_the_viewers_memberships(self):
        self.client.force_authenticate(self.alice)
        self.assertEqual(self.listed(), {"science": (True, 2), "health": (False, 0)})

    def test_detail_shows_the_viewers_membership(self):
        self.client.force_authenticate(self.alice)
        self.assertTrue(self.client.get(f"/api/communities/{self.science.pk}/").data["isMember"])
        self.assertFalse(self.client.get(f"/api/communities/{self.health.pk}/").data["isMember"])

    def test_another_users_membership_does_not_count(self):
        carol = User.objects.create_user("carol", "carol@example.com", "pw")
        self.client.force_authenticate(carol)
        self.assertEqual(self.listed(), {"science": (False, 2), "health": (False, 0)})

    def test_signed_out_visitors_are_never_members(self):
        self.assertEqual(self.listed(), {"science": (False, 2), "health": (False, 0)})
        res = self.client.get(f"/api/communities/{self.science.pk}/")
        self.assertEqual((res.status_code, res.data["isMember"]), (200, False))


    def test_list_and_detail_use_one_query_and_agree(self):
        self.client.force_authenticate(self.alice)
        for i in range(12):
            community = Community.objects.create(name=f"topic{i:02}")
            CommunityMembership.objects.create(user=self.alice, community=community)
        with self.assertNumQueries(1):
            listing = self.client.get("/api/communities/")
        self.assertEqual([c["name"] for c in listing.data], sorted(c["name"] for c in listing.data))
        for item in listing.data:
            with self.assertNumQueries(1):
                detail = self.client.get(f"/api/communities/{item['id']}/")
            self.assertEqual(detail.data, item)

    def test_account_changes_do_not_reuse_annotations(self):
        self.client.force_authenticate(self.alice)
        self.assertTrue(self.listed()["science"][0])
        self.client.force_authenticate(None)
        self.assertFalse(self.listed()["science"][0])
        self.client.force_authenticate(self.bob)
        self.assertTrue(self.listed()["science"][0])


class MembershipSecurityTests(APITestCase):
    setUp = MembershipTests.setUp
    url = MembershipTests.url

    def test_only_the_requesting_user_is_modified(self):
        self.client.force_authenticate(self.alice)
        response = self.client.put(self.url(self.science), {"user": self.bob.pk}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(list(CommunityMembership.objects.values_list("user_id", flat=True)), [self.alice.pk])
        self.client.delete(self.url(self.science), {"user": self.bob.pk}, format="json")
        self.assertFalse(CommunityMembership.objects.exists())

    def test_invalid_ids_and_methods(self):
        self.client.force_authenticate(self.alice)
        for value in ("-1", "abc", "99999999999999999999999999999999999999"):
            for method in (self.client.put, self.client.delete):
                self.assertEqual(method(f"/api/communities/{value}/membership/").status_code, 404)
        for method in (self.client.get, self.client.post, self.client.patch):
            self.assertEqual(method(self.url(self.science)).status_code, 405)

    def test_uniqueness_is_enforced_by_database(self):
        CommunityMembership.objects.create(user=self.alice, community=self.science)
        with self.assertRaises(IntegrityError), transaction.atomic():
            CommunityMembership.objects.create(user=self.alice, community=self.science)

    def test_unexpected_database_errors_are_not_reported_as_success(self):
        self.client.force_authenticate(self.alice)
        with patch("core.views.communities.CommunityMembership.objects.get_or_create", side_effect=IntegrityError("unexpected")):
            with self.assertRaises(IntegrityError):
                self.client.put(self.url(self.science))
        self.assertFalse(CommunityMembership.objects.exists())

    def test_cookie_auth_requires_csrf(self):
        client = APIClient(enforce_csrf_checks=True)
        client.get("/api/auth/csrf/")
        token = client.cookies["csrftoken"].value
        login = client.post("/api/auth/login/", {"email": self.alice.email, "password": "pw"}, format="json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(login.status_code, 200)
        self.assertEqual(client.put(self.url(self.science)).status_code, 403)
        self.assertEqual(client.delete(self.url(self.science)).status_code, 403)


@skipUnless(connection.vendor == "postgresql", "Membership row locks require PostgreSQL")
class ConcurrentMembershipTests(TransactionTestCase):
    def setUp(self):
        cache.clear()
        self.alice = User.objects.create_user("alice", "alice@example.com", "pw")
        self.bob = User.objects.create_user("bob", "bob@example.com", "pw")
        self.community = Community.objects.create(name="science")

    def request(self, user, method):
        client = APIClient()
        client.force_authenticate(user)
        response = getattr(client, method)(f"/api/communities/{self.community.pk}/membership/")
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def pair(self, actions):
        barrier = Barrier(2)
        def run(action):
            try:
                barrier.wait(timeout=10)
                return action()
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=2) as pool:
            return list(pool.map(run, actions))

    def test_two_joins_are_idempotent(self):
        results = self.pair([lambda: self.request(self.alice, "put")] * 2)
        self.assertEqual(results, [{"isMember": True, "memberCount": 1}] * 2)
        self.assertEqual(CommunityMembership.objects.count(), 1)

    def test_two_leaves_are_idempotent(self):
        CommunityMembership.objects.create(user=self.alice, community=self.community)
        results = self.pair([lambda: self.request(self.alice, "delete")] * 2)
        self.assertEqual(results, [{"isMember": False, "memberCount": 0}] * 2)
        self.assertFalse(CommunityMembership.objects.exists())

    def test_join_and_leave_have_a_serial_outcome(self):
        results = self.pair([lambda: self.request(self.alice, "put"), lambda: self.request(self.alice, "delete")])
        self.assertEqual(results, [{"isMember": True, "memberCount": 1}, {"isMember": False, "memberCount": 0}])
        self.assertIn(CommunityMembership.objects.count(), (0, 1))

    def test_multiple_users_counts_include_prior_commits(self):
        results = self.pair([lambda: self.request(self.alice, "put"), lambda: self.request(self.bob, "put")])
        self.assertEqual(sorted(r["memberCount"] for r in results), [1, 2])
        results = self.pair([lambda: self.request(self.alice, "delete"), lambda: self.request(self.bob, "delete")])
        self.assertEqual(sorted(r["memberCount"] for r in results), [0, 1])
        self.assertFalse(CommunityMembership.objects.exists())

    def test_leave_cannot_overtake_join_before_response_count(self):
        joined = Event()
        leave_started = Event()
        leave_finished = Event()
        create = CommunityMembership.objects.get_or_create

        def pause_join(**kwargs):
            result = create(**kwargs)
            joined.set()
            self.assertTrue(leave_started.wait(5))
            # Without the parent lock, DELETE commits while PUT is paused here.
            self.assertFalse(leave_finished.wait(0.3))
            return result

        def leave():
            try:
                self.assertTrue(joined.wait(5))
                leave_started.set()
                return self.request(self.alice, "delete")
            finally:
                leave_finished.set()
                connections.close_all()

        def join():
            try:
                return self.request(self.alice, "put")
            finally:
                connections.close_all()

        with patch("core.views.communities.CommunityMembership.objects.get_or_create", side_effect=pause_join):
            with ThreadPoolExecutor(max_workers=2) as pool:
                first = pool.submit(join)
                second = pool.submit(leave)
                self.assertEqual(first.result(timeout=10), {"isMember": True, "memberCount": 1})
                self.assertEqual(second.result(timeout=10), {"isMember": False, "memberCount": 0})
        self.assertFalse(CommunityMembership.objects.exists())
