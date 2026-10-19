"""Evidence retrieval from Google's Fact Check Tools API (free with an API key).

It searches published reviews by professional fact-checkers (ClaimReview data),
which gives FR-15 real, citable sources instead of the model's memory.

Docs:  https://developers.google.com/fact-check/tools/api/reference/rest/v1alpha1/claims/search
Setup: Google Cloud Console -> enable "Fact Check Tools API" -> create an API key
"""

import httpx
from django.conf import settings

from .types import Claim, Evidence

SEARCH_URL = "https://factchecktools.googleapis.com/v1alpha1/claims:search"
MAX_RESULTS_PER_CLAIM = 3


def search_fact_checks(claim: Claim, client: httpx.Client | None = None) -> list[Evidence]:
    """Return published fact-checks relevant to `claim` (possibly none).

    TODO: implement:
      - if settings.FACT_CHECK_TOOLS_API_KEY is empty, return [] (evidence is optional)
      - GET SEARCH_URL with params:
          query=claim.text, languageCode="en", pageSize=MAX_RESULTS_PER_CLAIM,
          key=settings.FACT_CHECK_TOOLS_API_KEY
        (this API only takes the key as a query param; never log the full URL)
      - response shape: {"claims": [{"text", "claimant", "claimReview": [
            {"publisher": {"name", "site"}, "url", "title", "textualRating", "reviewDate"}]}]}
        "claims" is missing entirely when nothing matches
      - map each claimReview to Evidence(claim=claim, source=publisher.name, url=url,
        summary=title or textualRating, rating=textualRating)
      - 429 / 5xx / timeout -> raise FactCheckUnavailable; other errors -> FactCheckError
    """
    raise NotImplementedError
