"""Evidence retrieval from Google's Fact Check Tools API (free with an API key).

It searches published reviews by professional fact-checkers (ClaimReview data),
which gives FR-15 real, citable sources instead of the model's memory.

Docs:  https://developers.google.com/fact-check/tools/api/reference/rest/v1alpha1/claims/search
Setup: Google Cloud Console -> enable "Fact Check Tools API" -> create an API key
"""

from typing import Any

import httpx
from django.conf import settings

from .types import Claim, Evidence, FactCheckError, FactCheckUnavailable

SEARCH_URL = "https://factchecktools.googleapis.com/v1alpha1/claims:search"
MAX_RESULTS_PER_CLAIM = 3


def search_fact_checks(claim: Claim, client: httpx.Client | None = None) -> list[Evidence]:
    """Return published fact-checks relevant to `claim` (possibly none).

    Without FACT_CHECK_TOOLS_API_KEY this returns [] and checks run with no
    evidence. Rate limits, timeouts and server errors raise FactCheckUnavailable
    (retry later); anything else, such as a bad key, raises FactCheckError.
    """
    api_key = settings.FACT_CHECK_TOOLS_API_KEY
    if not api_key:
        return []

    params = {"query": claim.text, "languageCode": "en", "pageSize": MAX_RESULTS_PER_CLAIM}
    # The key goes in a header rather than ?key=, so it never appears in a URL or a log
    headers = {"x-goog-api-key": api_key}

    try:
        if client is None:
            with httpx.Client(timeout=settings.FACT_CHECK_TIMEOUT) as own_client:
                response = own_client.get(SEARCH_URL, params=params, headers=headers)
        else:
            response = client.get(SEARCH_URL, params=params, headers=headers)
    except httpx.TimeoutException:
        raise FactCheckUnavailable("Fact Check Tools API timed out") from None
    except httpx.TransportError as exc:  # DNS failure, connection refused, ...
        raise FactCheckUnavailable(f"Could not reach the Fact Check Tools API ({type(exc).__name__})") from None

    if response.status_code == 429 or response.status_code >= 500:
        raise FactCheckUnavailable(
            f"Fact Check Tools API returned HTTP {response.status_code}",
            retry_after=_retry_after(response),
        )
    if response.status_code != 200:
        # 400/403 usually mean a bad key or the API isn't enabled for the project
        raise FactCheckError(f"Fact Check Tools API returned HTTP {response.status_code}")

    try:
        data = response.json()
    except ValueError:
        raise FactCheckError("Fact Check Tools API returned invalid JSON") from None
    if not isinstance(data, dict):
        raise FactCheckError("Fact Check Tools API returned an unexpected response")

    return _to_evidence(claim, data)[:MAX_RESULTS_PER_CLAIM]


def _to_evidence(claim: Claim, data: dict[str, Any]) -> list[Evidence]:
    """Map every claimReview in the response to Evidence. Every field is optional."""
    evidence = []
    for matched in _dicts(data.get("claims")):  # "claims" is missing when nothing matches
        for review in _dicts(matched.get("claimReview")):
            url = _text(review.get("url"))
            if not url:
                continue  # nothing to cite
            publisher = review.get("publisher") if isinstance(review.get("publisher"), dict) else {}
            site = _text(publisher.get("site"))
            rating = _text(review.get("textualRating"))
            evidence.append(
                Evidence(
                    claim=claim,
                    source=_text(publisher.get("name")) or site or "Unknown fact-checker",
                    url=url,
                    summary=_text(review.get("title")) or rating,
                    rating=rating,
                    site=site,
                    review_date=_text(review.get("reviewDate")),
                )
            )
    return evidence


def _dicts(value: Any) -> list[dict[str, Any]]:
    """The dict items of `value` if it is a list, else []."""
    return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []


def _text(value: Any) -> str:
    """`value` stripped if it is a string, else ""."""
    return value.strip() if isinstance(value, str) else ""


def _retry_after(response: httpx.Response) -> float | None:
    """Seconds from a Retry-After header, if present and numeric."""
    try:
        return float(response.headers["retry-after"])
    except (KeyError, ValueError):
        return None
