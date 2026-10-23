from django.core.cache import cache
from rest_framework.test import APITestCase

from ..models import Comment, CommentVote, Community, Post, PostVote, User


class CommentApiTestCase(APITestCase):
    def setUp(self):
        cache.clear()  # reset throttle counters
        self.alice = User.objects.create_user("alice", "alice@example.com", "pw")
        self.bob = User.objects.create_user("bob", "bob@example.com", "pw")
        self.admin = User.objects.create_user("admin", "admin@example.com", "pw", is_staff=True)
        self.community = Community.objects.create(name="science")
        self.post = Post.objects.create(title="A post", body="Body", author=self.alice, community=self.community)

    def comment(self, body="Nice post", author=None, parent=None, post=None, removed=False):
        return Comment.objects.create(
            post=post or self.post, author=author or self.bob, parent=parent, body=body, removed=removed
        )

    def thread_url(self, post=None):
        return f"/api/posts/{(post or self.post).pk}/comments/"


class CommentThreadTests(CommentApiTestCase):
    def test_lists_comments_oldest_first_with_parent_ids(self):
        top = self.comment("First")
        reply = self.comment("Reply", author=self.alice, parent=top)
        res = self.client.get(self.thread_url())
        self.assertEqual(res.status_code, 200)
        self.assertEqual([(c["id"], c["parentId"]) for c in res.data], [(top.pk, None), (reply.pk, top.pk)])
        self.assertEqual(res.data[0]["authorUsername"], "bob")
        self.assertEqual((res.data[0]["upvotes"], res.data[0]["downvotes"], res.data[0]["userVote"]), (0, 0, 0))

    def test_removed_comment_keeps_its_place_but_not_its_body(self):
        self.comment("Something rude", removed=True)
        data = self.client.get(self.thread_url()).data[0]
        self.assertTrue(data["removed"])
        self.assertEqual(data["body"], "")
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get(self.thread_url()).data[0]["body"], "Something rude")

    def test_removed_post_has_no_thread(self):
        Post.objects.filter(pk=self.post.pk).update(removed=True)
        self.assertEqual(self.client.get(self.thread_url()).status_code, 404)

    def test_shows_the_viewers_own_vote(self):
        comment = self.comment()
        CommentVote.objects.create(user=self.alice, comment=comment, value=-1)
        self.client.force_authenticate(self.alice)
        self.assertEqual(self.client.get(self.thread_url()).data[0]["userVote"], -1)


class CreateCommentTests(CommentApiTestCase):
    def post_comment(self, user=None, **data):
        if user:
            self.client.force_authenticate(user)
        return self.client.post(self.thread_url(), {"body": "Great point", **data}, format="json")

    def test_comments_as_the_signed_in_user(self):
        res = self.post_comment(self.bob)
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual((res.data["authorUsername"], res.data["body"], res.data["parentId"]), ("bob", "Great point", None))
        self.assertEqual(Comment.objects.get().author, self.bob)

    def test_replies_to_a_comment(self):
        parent = self.comment()
        res = self.post_comment(self.alice, parentId=parent.pk)
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data["parentId"], parent.pk)

    def test_cannot_reply_across_posts_or_to_removed_comments(self):
        other_post = Post.objects.create(title="Other", body="b", author=self.alice, community=self.community)
        elsewhere = self.comment(post=other_post)
        removed = self.comment(removed=True)
        for parent in (elsewhere, removed):
            with self.subTest(parent=parent.pk):
                res = self.post_comment(self.alice, parentId=parent.pk)
                self.assertEqual(res.status_code, 400)
                self.assertIn("parentId", res.data)

    def test_rejects_blank_and_overlong_comments(self):
        self.assertEqual(self.post_comment(self.bob, body="   ").status_code, 400)
        self.assertEqual(self.post_comment(self.bob, body="x" * 301).status_code, 400)

    def test_cannot_comment_on_a_removed_post(self):
        Post.objects.filter(pk=self.post.pk).update(removed=True)
        self.assertEqual(self.post_comment(self.bob).status_code, 404)

    def test_signed_out_users_cannot_comment(self):
        self.assertEqual(self.post_comment().status_code, 401)
        self.assertFalse(Comment.objects.exists())


class RemoveCommentTests(CommentApiTestCase):
    def test_author_can_delete_their_comment(self):
        comment = self.comment(author=self.bob)
        self.client.force_authenticate(self.bob)
        self.assertEqual(self.client.delete(f"/api/comments/{comment.pk}/").status_code, 204)
        comment.refresh_from_db()
        self.assertTrue(comment.removed)
        self.assertIsNotNone(comment.removed_at)

    def test_others_cannot_delete_a_comment(self):
        comment = self.comment(author=self.bob)
        self.client.force_authenticate(self.alice)
        self.assertEqual(self.client.delete(f"/api/comments/{comment.pk}/").status_code, 403)

    def test_admin_can_remove_and_restore(self):
        comment = self.comment()
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.delete(f"/api/comments/{comment.pk}/").status_code, 204)
        self.assertEqual(self.client.delete(f"/api/comments/{comment.pk}/").status_code, 404)  # already removed
        res = self.client.patch(f"/api/comments/{comment.pk}/", {"removed": False}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual((res.data["removed"], res.data["body"]), (False, "Nice post"))

    def test_only_admins_can_restore(self):
        comment = self.comment(removed=True)
        self.client.force_authenticate(self.bob)
        res = self.client.patch(f"/api/comments/{comment.pk}/", {"removed": False}, format="json")
        self.assertEqual(res.status_code, 403)


class CommentVoteTests(CommentApiTestCase):
    def vote_on(self, comment, direction):
        return self.client.post(f"/api/comments/{comment.pk}/vote/", {"direction": direction}, format="json")

    def test_vote_change_and_clear(self):
        comment = self.comment()
        self.client.force_authenticate(self.alice)
        self.assertEqual(self.vote_on(comment, 1).data, {"upvotes": 1, "downvotes": 0, "userVote": 1})
        self.assertEqual(self.vote_on(comment, -1).data, {"upvotes": 0, "downvotes": 1, "userVote": -1})
        self.assertEqual(self.vote_on(comment, 0).data, {"upvotes": 0, "downvotes": 0, "userVote": 0})

    def test_cannot_vote_on_removed_comments_or_posts(self):
        self.client.force_authenticate(self.alice)
        self.assertEqual(self.vote_on(self.comment(removed=True), 1).status_code, 404)
        comment = self.comment()
        Post.objects.filter(pk=self.post.pk).update(removed=True)
        self.assertEqual(self.vote_on(comment, 1).status_code, 404)

    def test_signed_out_users_cannot_vote(self):
        self.assertEqual(self.vote_on(self.comment(), 1).status_code, 401)


class PostCommentCountTests(CommentApiTestCase):
    def test_feed_counts_comments_that_are_not_removed(self):
        self.comment()
        self.comment(author=self.alice)
        self.comment(removed=True)
        post = self.client.get("/api/posts/", {"sort": "new"}).data["results"][0]
        self.assertEqual(post["commentCount"], 2)
        self.assertEqual(self.client.get(f"/api/posts/{self.post.pk}/").data["commentCount"], 2)

    def test_comments_do_not_inflate_vote_totals(self):
        # Vote totals and the top sort's Sum must ignore how many comments a post has
        PostVote.objects.create(user=self.bob, post=self.post, value=1)
        for _ in range(3):
            self.comment()
        quiet = Post.objects.create(title="Quiet", body="b", author=self.alice, community=self.community)
        PostVote.objects.create(user=self.bob, post=quiet, value=1)
        PostVote.objects.create(user=self.alice, post=quiet, value=1)

        results = self.client.get("/api/posts/", {"sort": "top"}).data["results"]
        self.assertEqual([(p["title"], p["upvotes"], p["commentCount"]) for p in results],
                         [("Quiet", 2, 0), ("A post", 1, 3)])
