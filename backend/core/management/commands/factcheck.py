from django.core.management.base import BaseCommand
from django.db.models import F

from core.models import FactCheck
from core.services import factcheck_queue


class Command(BaseCommand):
    help = (
        "Development helper: queue a fact-check for some text, as creating a post will. "
        "With --run, process it straight away and print the result."
    )

    def add_arguments(self, parser):
        parser.add_argument("title")
        parser.add_argument("body", nargs="?", default="")
        parser.add_argument("--run", action="store_true", help="Process the job now instead of waiting for the worker.")

    def handle(self, *args, title, body, run=False, **options):
        job = factcheck_queue.enqueue(title, body)
        self.stdout.write(f"Fact-check #{job.pk}: {job.status}")
        if not run:
            return

        # Claim this job the way claim_next() would; matches nothing if it isn't
        # PENDING (an existing result was reused, or a worker already took it)
        claimed = FactCheck.objects.filter(pk=job.pk, status=FactCheck.Status.PENDING).update(
            status=FactCheck.Status.RUNNING, attempts=F("attempts") + 1
        )
        if claimed:
            job.refresh_from_db()
            factcheck_queue.process(job)
        job.refresh_from_db()

        self.stdout.write(f"#{job.pk}: {job.status} {job.verdict} {job.confidence or ''}".rstrip())
        if job.explanation:
            self.stdout.write(job.explanation)
        for source in job.sources:
            # Web results have no rating
            label = "web" if source.get("kind") == "WEB" else source["rating"] or "fact-check"
            self.stdout.write(f"  - {source['source']} ({label}): {source['url']}")
        if job.last_error:
            self.stdout.write(self.style.WARNING(job.last_error))
