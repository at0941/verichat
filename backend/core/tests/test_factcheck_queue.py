from datetime import timedelta
from io import StringIO
from unittest.mock import patch

from django.core.cache import cache
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APITestCase

from ..models import FactCheck, User
from ..services import factcheck_queue
from ..services.factcheck import (
    Claim,
    Evidence,
    EvidenceKind,
    FactCheckError,
    FactCheckOutcome,
    FactCheckUnavailable,
    Verdict,
)

PASSWORD = "Correct-Horse-42"

# The queue never calls a real API in tests: patch run_fact_check. The mock
# provider only replaces the model; evidence lookups would still use whatever
# keys and web search settings are in backend/.env.


class FactCheckEndpointTests(APITestCase):
    def setUp(self):
        cache.clear()  # reset throttle counters
        self.user = User.objects.create_user("alice", "alice@example.com", PASSWORD)

    def test_pending_job_reports_its_status(self):
        job = FactCheck.objects.create(title="The moon is made of cheese")
        response = self.client.get(f"/api/factchecks/{job.pk}/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], "PENDING")
        self.assertEqual(response.data["verdict"], "")

    def test_unknown_job_is_404(self):
        self.assertEqual(self.client.get("/api/factchecks/999/").status_code, 404)

    def test_clients_cannot_create_or_change_checks(self):
        # Checks only start from a post action, never from a client request
        self.client.force_authenticate(self.user)
        job = FactCheck.objects.create(title="Existing")
        requests = [
            ("post", "/api/factchecks/"),
            ("put", f"/api/factchecks/{job.pk}/"),
            ("patch", f"/api/factchecks/{job.pk}/"),
            ("delete", f"/api/factchecks/{job.pk}/"),
        ]
        for method, url in requests:
            with self.subTest(method=method):
                response = getattr(self.client, method)(url, {"title": "x", "verdict": "VERIFIED"})
                self.assertEqual(response.status_code, 405)
        self.assertEqual(list(FactCheck.objects.values_list("title", "verdict")), [("Existing", "")])


SOURCE = {"source": "AAP FactCheck", "site": "aap.com.au", "url": "https://aap.example/wall",
          "summary": "No, you can't", "rating": "False", "reviewDate": "", "claim": "The Wall is visible."}


class FactCheckReadEndpointTests(APITestCase):
    def setUp(self):
        cache.clear()  # reset throttle counters
        self.done = FactCheck.objects.create(
            title="The Wall", status="DONE", verdict="DISPUTED", confidence=90, explanation="Rated false.",
            claims=["The Wall is visible."], sources=[SOURCE], checked_at=timezone.now(),
        )
        self.pending = FactCheck.objects.create(title="Still checking")

    def summaries(self, ids):
        return self.client.get(f"/api/factchecks/?ids={ids}")

    def test_summaries_are_compact_and_in_the_order_asked(self):
        response = self.summaries(f"{self.pending.pk},{self.done.pk}")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([item["id"] for item in response.data], [self.pending.pk, self.done.pk])
        done = response.data[1]
        self.assertEqual(
            set(done), {"id", "status", "verdict", "confidence", "sourceCount", "checkedAt", "pollAfter"}
        )
        self.assertEqual((done["verdict"], done["confidence"], done["sourceCount"]), ("DISPUTED", 90, 1))

    def test_summaries_skip_unknown_ids_and_repeats(self):
        response = self.summaries(f"{self.done.pk},999,{self.done.pk}")
        self.assertEqual([item["id"] for item in response.data], [self.done.pk])

    def test_summaries_reject_bad_ids(self):
        too_many = ",".join(str(i) for i in range(1, 52))
        for ids in ["", "abc", "1,,x", too_many]:
            with self.subTest(ids=ids[:20]):
                self.assertEqual(self.summaries(ids).status_code, 400)

    def test_summaries_need_no_login(self):
        statuses = [self.summaries(self.done.pk).status_code for _ in range(15)]
        self.assertEqual(statuses, [200] * 15)

    def test_detail_has_the_full_result(self):
        response = self.client.get(f"/api/factchecks/{self.done.pk}/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["explanation"], "Rated false.")
        self.assertEqual(response.data["claims"], ["The Wall is visible."])
        self.assertEqual(response.data["sources"], [SOURCE])
        self.assertIsNone(response.data["pollAfter"])  # finished: no need to poll

    def test_poll_after_while_unfinished(self):
        self.assertEqual(self.client.get(f"/api/factchecks/{self.pending.pk}/").data["pollAfter"], 3)

        # Waiting out a rate limit: poll when the retry is due, but at most a minute apart
        FactCheck.objects.filter(pk=self.pending.pk).update(next_attempt_at=timezone.now() + timedelta(seconds=20))
        self.assertIn(self.client.get(f"/api/factchecks/{self.pending.pk}/").data["pollAfter"], (19, 20))
        FactCheck.objects.filter(pk=self.pending.pk).update(next_attempt_at=timezone.now() + timedelta(hours=1))
        self.assertEqual(self.client.get(f"/api/factchecks/{self.pending.pk}/").data["pollAfter"], 60)


class EnqueueTests(APITestCase):
    def enqueue(self, title="The moon is cheese", body="Fact."):
        return factcheck_queue.enqueue(title, body)

    def test_creates_a_pending_job_with_trimmed_text(self):
        job = self.enqueue("  Title  ", "\n Body \n")
        self.assertEqual((job.status, job.title, job.body), (FactCheck.Status.PENDING, "Title", "Body"))

    def test_reuses_a_queued_or_running_job(self):
        for status in [FactCheck.Status.PENDING, FactCheck.Status.RUNNING]:
            with self.subTest(status=status):
                FactCheck.objects.all().delete()
                job = self.enqueue()
                FactCheck.objects.filter(pk=job.pk).update(status=status)
                self.assertEqual(self.enqueue(" The moon is cheese ").pk, job.pk)

    def test_reuses_a_recent_result(self):
        job = self.enqueue()
        FactCheck.objects.filter(pk=job.pk).update(status=FactCheck.Status.DONE, checked_at=timezone.now())
        self.assertEqual(self.enqueue().pk, job.pk)

    def test_rechecks_old_results_and_failures(self):
        old = timezone.now() - factcheck_queue.REUSE_WINDOW - timedelta(hours=1)
        for update in [{"status": FactCheck.Status.DONE, "checked_at": old}, {"status": FactCheck.Status.FAILED}]:
            with self.subTest(update=update):
                FactCheck.objects.all().delete()
                job = self.enqueue()
                FactCheck.objects.filter(pk=job.pk).update(**update)
                self.assertNotEqual(self.enqueue().pk, job.pk)

    def test_different_text_gets_its_own_job(self):
        self.assertNotEqual(self.enqueue(body="One.").pk, self.enqueue(body="Two.").pk)


class ClaimNextTests(APITestCase):
    def job(self, title, due_in=timedelta(0), **fields):
        return FactCheck.objects.create(title=title, next_attempt_at=timezone.now() + due_in, **fields)

    def make_stuck(self, job, age=factcheck_queue.STUCK_AFTER + timedelta(minutes=1)):
        # .update() so auto_now doesn't overwrite the old timestamp
        FactCheck.objects.filter(pk=job.pk).update(status="RUNNING", updated_at=timezone.now() - age)

    def test_takes_oldest_due_job_and_marks_running(self):
        self.job("newer", due_in=-timedelta(minutes=1))
        oldest = self.job("oldest", due_in=-timedelta(minutes=5))

        claimed = factcheck_queue.claim_next()

        self.assertEqual(claimed.pk, oldest.pk)
        oldest.refresh_from_db()
        self.assertEqual((oldest.status, oldest.attempts), (FactCheck.Status.RUNNING, 1))

    def test_skips_jobs_not_yet_due(self):
        self.job("later", due_in=timedelta(minutes=5))
        self.assertIsNone(factcheck_queue.claim_next())

    def test_skips_jobs_that_are_not_pending(self):
        for status in ["RUNNING", "DONE", "FAILED"]:
            self.job(status, status=status)
        self.assertIsNone(factcheck_queue.claim_next())

    def test_each_job_is_claimed_once(self):
        self.job("only one")
        self.assertIsNotNone(factcheck_queue.claim_next())
        self.assertIsNone(factcheck_queue.claim_next())

    def test_counts_every_attempt(self):
        job = self.job("retried", attempts=2)
        factcheck_queue.claim_next()
        job.refresh_from_db()
        self.assertEqual(job.attempts, 3)

    def test_stuck_running_job_is_requeued_and_claimed(self):
        job = self.job("stuck", attempts=1)
        self.make_stuck(job)

        claimed = factcheck_queue.claim_next()

        self.assertEqual(claimed.pk, job.pk)
        self.assertEqual(claimed.attempts, 2)

    def test_stuck_job_on_its_last_attempt_fails(self):
        job = self.job("stuck", attempts=factcheck_queue.MAX_ATTEMPTS)
        self.make_stuck(job)

        self.assertIsNone(factcheck_queue.claim_next())
        job.refresh_from_db()
        self.assertEqual(job.status, FactCheck.Status.FAILED)

    def test_recently_started_job_is_left_running(self):
        job = self.job("in progress")
        self.make_stuck(job, age=timedelta(minutes=1))
        self.assertEqual(factcheck_queue.requeue_stuck_jobs(), 0)
        job.refresh_from_db()
        self.assertEqual(job.status, FactCheck.Status.RUNNING)



RUN = "core.services.factcheck_queue.run_fact_check"  # patch target: no real pipeline in queue tests


class ProcessTests(APITestCase):
    def running_job(self, attempts=1):
        """A job as claim_next() leaves it: RUNNING, with this attempt already counted."""
        return FactCheck.objects.create(title="The Wall", body="Visible from space.", status="RUNNING", attempts=attempts)

    def process(self, job, **patch_kwargs):
        with patch(RUN, **patch_kwargs):
            factcheck_queue.process(job)
        job.refresh_from_db()
        return job

    def test_success_saves_outcome_and_marks_done(self):
        claim = Claim("The Great Wall of China is visible from space.")
        evidence = Evidence(claim, "AAP FactCheck", "https://aap.example/wall", "No, you can't", "False",
                            site="aap.com.au", review_date="2024-03-01T00:00:00Z")
        outcome = FactCheckOutcome(Verdict.DISPUTED, 90, "Rated false.", [evidence], [claim])

        job = self.process(self.running_job(), return_value=outcome)

        self.assertEqual(job.status, FactCheck.Status.DONE)
        self.assertEqual((job.verdict, job.confidence, job.explanation), ("DISPUTED", 90, "Rated false."))
        self.assertEqual(job.claims, [claim.text])
        self.assertEqual(job.sources, [{
            "source": "AAP FactCheck", "site": "aap.com.au", "url": "https://aap.example/wall",
            "summary": "No, you can't", "rating": "False", "reviewDate": "2024-03-01T00:00:00Z", "claim": claim.text,
            "kind": "FACT_CHECK", "excerpt": "",
        }])
        self.assertIsNotNone(job.checked_at)
        self.assertEqual(job.last_error, "")

    def test_web_results_are_saved_after_fact_checks_with_their_excerpt(self):
        claim = Claim("The Great Wall of China is visible from space.")
        fact_check = Evidence(claim, "AAP FactCheck", "https://aap.example/wall", "No, you can't", "False")
        web = Evidence(claim, "Wikipedia", "https://en.wikipedia.org/wiki/Great_Wall_of_China", "Great Wall of China",
                       site="en.wikipedia.org", kind=EvidenceKind.WEB, excerpt="The Great Wall is a series of walls.")
        outcome = FactCheckOutcome(Verdict.DISPUTED, 90, "Rated false.", [fact_check, web], [claim])

        job = self.process(self.running_job(), return_value=outcome)

        self.assertEqual(
            [(s["kind"], s["claim"], s["excerpt"]) for s in job.sources],
            [("FACT_CHECK", claim.text, ""), ("WEB", claim.text, "The Great Wall is a series of walls.")],
        )

    def test_unavailable_reschedules_with_retry_after(self):
        before = timezone.now()
        job = self.process(self.running_job(), side_effect=FactCheckUnavailable("rate limited", retry_after=300))
        self.assertEqual(job.status, FactCheck.Status.PENDING)
        self.assertGreaterEqual(job.next_attempt_at, before + timedelta(seconds=300))
        self.assertEqual(job.last_error, "rate limited")

    def test_backoff_grows_with_attempts_when_no_retry_after(self):
        before = timezone.now()
        job = self.process(self.running_job(attempts=3), side_effect=FactCheckUnavailable("503"))
        expected = factcheck_queue.DEFAULT_RETRY_SECONDS * 4  # 1 min, 2 min, then 4 min
        self.assertGreaterEqual(job.next_attempt_at, before + timedelta(seconds=expected))
        self.assertLess(job.next_attempt_at, before + timedelta(seconds=expected * 2))

    def test_gives_up_after_max_attempts(self):
        job = self.running_job(attempts=factcheck_queue.MAX_ATTEMPTS)
        job = self.process(job, side_effect=FactCheckUnavailable("rate limited"))
        self.assertEqual(job.status, FactCheck.Status.FAILED)
        self.assertIn("Gave up after", job.last_error)

    def test_permanent_error_fails_immediately(self):
        job = self.process(self.running_job(), side_effect=FactCheckError("API key not valid"))
        self.assertEqual((job.status, job.last_error), (FactCheck.Status.FAILED, "API key not valid"))

    def test_unexpected_error_fails_and_does_not_escape(self):
        with self.assertLogs("core.services.factcheck_queue", level="ERROR"):
            job = self.process(self.running_job(), side_effect=KeyError("bug"))
        self.assertEqual(job.status, FactCheck.Status.FAILED)
        self.assertIn("KeyError", job.last_error)


class FactcheckCommandTests(APITestCase):
    def call(self, *args):
        out = StringIO()
        call_command("factcheck", *args, stdout=out)
        return out.getvalue()

    def test_queues_a_pending_job(self):
        output = self.call("The Wall", "Visible from space.")
        job = FactCheck.objects.get()
        self.assertEqual((job.title, job.body, job.status), ("The Wall", "Visible from space.", "PENDING"))
        self.assertIn(f"#{job.pk}: PENDING", output)

    def test_body_is_optional(self):
        self.call("Link post")
        self.assertEqual(FactCheck.objects.get().body, "")

    def test_run_processes_it_straight_away(self):
        claim = Claim("The Wall is visible from space.")
        outcome = FactCheckOutcome(Verdict.DISPUTED, 80, "Rated false.", [], [claim])
        with patch(RUN, return_value=outcome):
            output = self.call("The Wall", "Visible from space.", "--run")
        job = FactCheck.objects.get()
        self.assertEqual((job.status, job.verdict, job.attempts), ("DONE", "DISPUTED", 1))
        self.assertIn("DONE DISPUTED 80", output)

    def test_run_prints_each_source_with_its_rating_or_as_web(self):
        claim = Claim("The Wall is visible from space.")
        sources = [
            Evidence(claim, "Snopes", "https://snopes.example/wall", "Visible from space?", "False"),
            Evidence(claim, "nasa.gov", "https://nasa.gov/wall", "The Wall", kind=EvidenceKind.WEB),
        ]
        outcome = FactCheckOutcome(Verdict.DISPUTED, 80, "Rated false.", sources, [claim])
        with patch(RUN, return_value=outcome):
            output = self.call("The Wall", "Visible from space.", "--run")
        self.assertIn("  - Snopes (False): https://snopes.example/wall", output)
        self.assertIn("  - nasa.gov (web): https://nasa.gov/wall", output)

    def test_run_reuses_a_recent_result_without_rechecking(self):
        self.call("The Wall", "Visible.")
        FactCheck.objects.update(status="DONE", verdict="DISPUTED", checked_at=timezone.now())
        with patch(RUN, side_effect=AssertionError("should not re-check")):
            self.call("The Wall", "Visible.", "--run")
        self.assertEqual(FactCheck.objects.count(), 1)
