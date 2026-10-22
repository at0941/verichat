from django.core.management.base import BaseCommand

from core.models import Community

# The communities the frontend's mock data used, so a fresh database has the same ones.
COMMUNITIES = [
    ("science", "Peer-reviewed findings, research, and discussion.", "1d4ed8"),
    ("technology", "Tech news, gadgets, software, and the future of computing.", "7c3aed"),
    ("worldnews", "Global news, geopolitics, and current events.", "0891b2"),
    ("health", "Medicine, wellness, and evidence-based health discussion.", "059669"),
    ("economics", "Markets, policy, macroeconomics, and the dismal science.", "d97706"),
]


class Command(BaseCommand):
    help = "Create the starter communities. Safe to re-run: existing ones (matched by name) are left as they are."

    def handle(self, *args, **options):
        for name, description, color in COMMUNITIES:
            _, created = Community.objects.get_or_create(
                name=name, defaults={"description": description, "banner_color_hex": color}
            )
            self.stdout.write(f"{'Created' if created else 'Exists '} {name}")
