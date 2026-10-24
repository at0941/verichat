"""Feed sort orders (Strategy pattern). Views stay thin and call into here.

Each sorter takes a Post QuerySet and returns it ordered, so sorting runs in
the database and the result can still be paginated. Get one with
get_sorter(sort, t); SORTERS' keys are the sort orders the API accepts.

Every sort is computed as of a fixed moment, `as_of`, rather than "now". The
feed is paginated (page numbers or infinite scroll both just request the next
page), and hot/rising scores change by the minute; anchoring every page of one
browse to the same `as_of` keeps the order stable between pages, so posts are
not skipped or shown twice. The window slides forward when the client starts a
new browse (refresh, new sort) with a fresh `as_of`.
"""

from abc import ABC, abstractmethod
from datetime import datetime, timedelta
from datetime import timezone as dt_timezone

from django.db.models import FloatField, IntegerField, OuterRef, QuerySet, Subquery, Sum, Value
from django.db.models.functions import Cast, Coalesce, Extract, Power


class PostSorter(ABC):
    """Base sorter: applies the time window, then defers ordering to `order`."""

    window: timedelta | None = None  # only posts created within this long before as_of; None = all

    def sort(self, posts: QuerySet, as_of: datetime) -> QuerySet:
        """Return `posts` windowed and ordered as of `as_of`.

        Posts created after `as_of` are left out: they belong to the next
        browse, and would shift every page down.
        """
        posts = posts.filter(created_at__lte=as_of)
        if self.window is not None:
            posts = posts.filter(created_at__gte=as_of - self.window)
        return self.order(posts, as_of)

    @abstractmethod
    def order(self, posts: QuerySet, as_of: datetime) -> QuerySet:
        """Return the already-windowed `posts` ordered for this feed.

        End every ordering with "-id" so ties break the same way on every page.
        """

    @staticmethod
    def with_score(posts: QuerySet, as_of: datetime) -> QuerySet:
        """Annotate each post with `score`, its net vote total (upvotes - downvotes).

        Only votes cast up to `as_of` count, so voting during a browse doesn't
        reshuffle its later pages. Shared by the vote-based sorters so the
        annotation is built in one place.
        """
        return posts.annotate(score=PostSorter.vote_score(as_of))

    @staticmethod
    def vote_score(as_of: datetime, since: datetime | None = None):
        from ..models import PostVote, PostVoteHistory

        current = PostVote.objects.filter(post=OuterRef("pk"), created_at__lte=as_of)
        history = PostVoteHistory.objects.filter(
            post=OuterRef("pk"), created_at__lte=as_of, ended_at__gt=as_of
        )
        if since is not None:
            current = current.filter(created_at__gt=since)
            history = history.filter(created_at__gt=since)

        def total(votes):
            return Coalesce(Subquery(
                votes.order_by().values("post").annotate(total=Sum("value")).values("total"),
                output_field=IntegerField(),
            ), 0)

        return total(current) + total(history)

    @staticmethod
    def age_hours(as_of: datetime):
        """Expression for a post's age in hours at `as_of`.

        Measured in UTC: extracting the epoch in the project's local time zone
        would offset every age by the UTC offset.
        """
        created = Cast(Extract("created_at", "epoch", tzinfo=dt_timezone.utc), FloatField())
        return (Value(as_of.timestamp()) - created) / Value(3600.0)


class NewSorter(PostSorter):
    """Newest first. No window: the created_at index keeps this cheap."""

    def order(self, posts: QuerySet, as_of: datetime) -> QuerySet:
        return posts.order_by("-created_at", "-id")


class TopSorter(PostSorter):
    """Highest net score first, within the window the user picked (?t=)."""

    def __init__(self, window: timedelta | None = None):
        self.window = window

    def order(self, posts: QuerySet, as_of: datetime) -> QuerySet:
        return self.with_score(posts, as_of).order_by("-score", "-created_at", "-id")


class HotSorter(PostSorter):
    """Score weighted down by age, so popular recent posts rise to the top."""

    # Older posts have decayed to the bottom anyway; the cutoff stops every
    # request scoring the whole table, since a computed score can't use an index.
    window = timedelta(days=7)

    def __init__(self, gravity: float = 1.5):
        self.gravity = gravity  # higher = older posts sink faster

    def order(self, posts: QuerySet, as_of: datetime) -> QuerySet:
        # hot = score / (age_hours + 2) ^ gravity; the +2 keeps brand-new posts
        # from dividing by ~0.
        posts = self.with_score(posts, as_of).annotate(
            hot=Cast("score", FloatField()) / Power(self.age_hours(as_of) + Value(2.0), Value(self.gravity))
        )
        return posts.order_by("-hot", "-created_at", "-id")


class RisingSorter(PostSorter):
    """Posts gaining votes fastest recently.

    Windows the votes, not the posts: `vote_window` is how far back from
    `as_of` a vote counts. Uses PostVote.created_at, which the original data
    model's POST_VOTE lacked.
    """

    window = timedelta(days=2)  # posts older than this aren't "rising"

    def __init__(self, vote_window: timedelta = timedelta(hours=24)):
        self.vote_window = vote_window

    def order(self, posts: QuerySet, as_of: datetime) -> QuerySet:
        # Net recent votes per hour of the post's life, so new posts aren't buried.
        posts = posts.annotate(recent_score=self.vote_score(as_of, as_of - self.vote_window)).annotate(
            rising=Cast("recent_score", FloatField()) / (self.age_hours(as_of) + Value(2.0))
        )
        return posts.order_by("-rising", "-created_at", "-id")


DEFAULT_SORT = "hot"

SORTERS: dict[str, PostSorter] = {
    "hot": HotSorter(),
    "new": NewSorter(),
    "top": TopSorter(),
    "rising": RisingSorter(),
}

# Values of ?t= for the top sort, like Reddit's "top of today/this week/...".
DEFAULT_TOP_WINDOW = "all"

TOP_WINDOWS: dict[str, timedelta | None] = {
    "day": timedelta(days=1),
    "week": timedelta(weeks=1),
    "month": timedelta(days=30),
    "year": timedelta(days=365),
    "all": None,
}


def get_sorter(sort: str, t: str | None = None) -> PostSorter | None:
    """Return the sorter for `sort`, or None if `sort` (or, for top, `t`) isn't valid.

    `t` picks the top sort's window from TOP_WINDOWS and is ignored otherwise.
    """
    if sort == "top":
        window_key = t or DEFAULT_TOP_WINDOW
        if window_key not in TOP_WINDOWS:
            return None
        return TopSorter(TOP_WINDOWS[window_key])
    return SORTERS.get(sort)
