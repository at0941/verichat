from rest_framework.test import APITestCase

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
