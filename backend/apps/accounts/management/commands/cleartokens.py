from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.accounts.models import AuthToken


class Command(BaseCommand):
    help = "Delete expired auth tokens. Run periodically (e.g. daily cron)."

    def handle(self, *args, **options):
        deleted, _ = AuthToken.objects.filter(expires_at__lte=timezone.now()).delete()
        self.stdout.write(f"Deleted {deleted} expired token(s).")
