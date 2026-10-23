"""The fact-check job queue: a FactCheck row per job, processed by `manage.py process_factchecks`.

Views call enqueue(); only the worker calls claim_next() and process(). The
pipeline in services/factcheck stays Django-free; this module is the glue
between it and the database.
"""

import hashlib
import logging
from datetime import timedelta

from django.db import connection, transaction
from django.db.models import Q
from django.utils import timezone

from ..models import FactCheck
from .factcheck import FactCheckError, FactCheckOutcome, FactCheckUnavailable, run_fact_check

logger = logging.getLogger(__name__)

MAX_ATTEMPTS = 5  # give up (FAILED) after this many temporary failures
DEFAULT_RETRY_SECONDS = 60  # first back-off; doubles with each attempt
MAX_RETRY_SECONDS = 60 * 60  # never wait more than an hour between attempts
# A job makes at most a handful of 20-second requests, so one RUNNING this long has a dead worker
STUCK_AFTER = timedelta(minutes=10)
REUSE_WINDOW = timedelta(days=7)  # identical text checked more recently than this isn't re-checked


@transaction.atomic
def enqueue(title: str, body: str, requested_by=None) -> FactCheck:
    """Return a job for this text: an existing one if possible, else a new PENDING one.

    Identical text reuses a job that is still queued or running, or one that
    finished within REUSE_WINDOW, instead of spending quota checking it again.
    FAILED jobs and older results are never reused, so the text gets a fresh check.
    """
    title, body = title.strip(), body.strip()
    # Serialize identical submissions across communities. Only workers call AI services.
    if connection.vendor == "postgresql":
        key = int.from_bytes(hashlib.sha256(f"{len(title)}:{title}{body}".encode()).digest()[:8], "big", signed=True)
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_xact_lock(%s)", [key])

    reusable = FactCheck.objects.filter(title=title, body=body).filter(
        Q(status__in=[FactCheck.Status.PENDING, FactCheck.Status.RUNNING])
        | Q(status=FactCheck.Status.DONE, checked_at__gte=timezone.now() - REUSE_WINDOW)
    )
    existing = reusable.order_by("-created_at").first()
    if existing:
        return existing

    return FactCheck.objects.create(title=title, body=body, requested_by=requested_by)


def claim_next() -> FactCheck | None:
    """Atomically take the oldest due PENDING job and mark it RUNNING, or return None.

    The row is locked with skip_locked, so two workers never take the same job:
    the second one skips past a locked row instead of waiting for it.
    The attempt is counted here, which process() relies on.
    """
    requeue_stuck_jobs()

    with transaction.atomic():
        job = (
            FactCheck.objects.select_for_update(skip_locked=True)
            .filter(status=FactCheck.Status.PENDING, next_attempt_at__lte=timezone.now())
            .order_by("next_attempt_at", "pk")
            .first()
        )
        if job is None:
            return None
        job.status = FactCheck.Status.RUNNING
        job.attempts += 1
        job.save(update_fields=["status", "attempts", "updated_at"])
    return job


def requeue_stuck_jobs() -> int:
    """Rescue jobs left RUNNING by a worker that died mid-job; returns how many.

    A job only stays RUNNING while process() works on it, which takes well under
    STUCK_AFTER, so an older RUNNING row means its worker crashed or was killed.
    It goes back in the queue, or to FAILED if it has used up its attempts.
    """
    now = timezone.now()
    stuck = FactCheck.objects.filter(status=FactCheck.Status.RUNNING, updated_at__lt=now - STUCK_AFTER)
    # .update() skips auto_now, so updated_at is set by hand
    failed = stuck.filter(attempts__gte=MAX_ATTEMPTS).update(
        status=FactCheck.Status.FAILED, last_error="Worker stopped during the final attempt", updated_at=now
    )
    requeued = stuck.update(
        status=FactCheck.Status.PENDING, next_attempt_at=now, last_error="Worker stopped mid-job; retrying",
        updated_at=now,
    )
    return failed + requeued


def process(job: FactCheck) -> None:
    """Run the pipeline for one claimed (RUNNING) job and record the result on the row.

    Never raises, so one bad job can't stop the worker. claim_next() has already
    counted this attempt in job.attempts.
      - success                -> DONE
      - FactCheckUnavailable   -> back to PENDING with a growing delay, or FAILED
                                  once MAX_ATTEMPTS is reached
      - FactCheckError         -> FAILED straight away (retrying won't help)
      - anything else (a bug)  -> FAILED and logged with its traceback
    """
    try:
        outcome = run_fact_check(job.title, job.body)
    except FactCheckUnavailable as exc:
        if job.attempts >= MAX_ATTEMPTS:
            _fail(job, f"Gave up after {job.attempts} attempts: {exc}")
        else:
            _retry_later(job, exc)
    except FactCheckError as exc:
        _fail(job, str(exc))
    except Exception as exc:
        logger.exception("Fact-check #%s crashed", job.pk)
        _fail(job, f"Unexpected error ({type(exc).__name__})")
    else:
        save_outcome(job, outcome)


def _retry_later(job: FactCheck, exc: FactCheckUnavailable) -> None:
    """Put the job back in the queue, due after the provider's delay or our back-off, whichever is longer."""
    backoff = min(DEFAULT_RETRY_SECONDS * 2 ** (job.attempts - 1), MAX_RETRY_SECONDS)  # 1, 2, 4, 8 min...
    delay = max(exc.retry_after or 0, backoff)
    job.status = FactCheck.Status.PENDING
    job.next_attempt_at = timezone.now() + timedelta(seconds=delay)
    job.last_error = str(exc)[:500]
    job.save(update_fields=["status", "next_attempt_at", "last_error", "updated_at"])


def _fail(job: FactCheck, error: str) -> None:
    job.status = FactCheck.Status.FAILED
    job.last_error = error[:500]
    job.save(update_fields=["status", "last_error", "updated_at"])


def save_outcome(job: FactCheck, outcome: FactCheckOutcome) -> None:
    """Copy a FactCheckOutcome onto the row and mark it DONE."""
    job.verdict = outcome.verdict.value
    job.confidence = outcome.confidence
    job.explanation = outcome.explanation
    job.claims = [claim.text for claim in outcome.claims]
    job.sources = [
        {
            "source": item.source,
            "site": item.site,
            "url": item.url,
            "summary": item.summary,
            "rating": item.rating,
            "reviewDate": item.review_date,
            "claim": item.claim.text,
            "kind": item.kind.value,  # FACT_CHECK or WEB; fact-checks come first
            "excerpt": item.excerpt,  # web results only: the page text the model read
        }
        for item in outcome.sources
    ]
    job.status = FactCheck.Status.DONE
    job.checked_at = timezone.now()
    job.last_error = ""
    job.save()
