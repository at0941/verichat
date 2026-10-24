import time

from django.core.management.base import BaseCommand

from core.services import factcheck_queue


class Command(BaseCommand):
    help = "Process queued fact-checks. Run alongside the web server (one worker keeps free-tier usage in check)."

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true", help="Process every due job, then exit (for cron/tests).")
        parser.add_argument("--sleep", type=float, default=2.0, help="Seconds to wait when the queue is empty.")

    def handle(self, *args, once=False, sleep=2.0, **options):
        self.stdout.write("Fact-check worker started. Ctrl+C to stop.")
        try:
            while True:
                job = factcheck_queue.claim_next()
                if job is None:
                    if once:
                        return
                    time.sleep(sleep)
                    continue
                # No pause between jobs: a job that hits the provider's rate limit goes
                # back in the queue until its Retry-After or back-off has passed (process()).
                factcheck_queue.process(job)
                job.refresh_from_db()
                self.stdout.write(f"#{job.pk}: {job.status} {job.verdict}".rstrip())
        except KeyboardInterrupt:
            self.stdout.write("Stopped.")
