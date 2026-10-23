"""Web search, the second evidence tier (FR-15): pages about a claim from the wider web.

Published fact-checks (evidence.py) are the strongest evidence; these results
cover the claims no fact-checker has reviewed. Each claim is searched with:

  - Tavily, when TAVILY_API_KEY is set: a search API built for feeding results
    to a model, returning a relevant excerpt per page. Free plan: about 1,000
    searches a month. https://docs.tavily.com/documentation/api-reference/endpoint/search
  - Wikipedia otherwise, or when Tavily can't be used (bad key, monthly
    credits used up): free and keyless, good for stable general facts but not
    news. https://www.mediawiki.org/wiki/API:Search

Gemini's own Google Search grounding isn't used: on the free tier it's only
offered on the Gemini 2.5 models, which new API keys can no longer use.
"""

import logging
from typing import Any
from urllib.parse import urlsplit

import httpx
from django.conf import settings

from .types import Claim, Evidence, EvidenceKind, FactCheckError, FactCheckUnavailable

logger = logging.getLogger(__name__)

TAVILY_URL = "https://api.tavily.com/search"
WIKIPEDIA_URL = "https://en.wikipedia.org/w/api.php"
MAX_RESULTS_PER_CLAIM = 3  # each result goes into the verdict prompt; keep it short
MAX_EXCERPT_LENGTH = 500  # characters of page text kept per result
# Wikimedia requires API clients to identify themselves with a way to contact them, and answers
# 403 without one: https://meta.wikimedia.org/wiki/User-Agent_policy
USER_AGENT = "VeriChat/1.0 (https://github.sydney.edu.au/2026S2-INTERNET-SOFTWARE-PLATFORM/Fri-13-16-01)"
# Tavily: 401 bad key, 432 plan/key limit used up, 433 pay-as-you-go limit. Retrying won't fix
# these before the key or the month changes, so search Wikipedia instead.
TAVILY_FALLBACK_STATUSES = {401, 432, 433}


class _TavilyUnusable(FactCheckError):
    """Tavily refused the key or has no credits left; fall back to Wikipedia."""


def search_web(claim: Claim, client: httpx.Client | None = None) -> list[Evidence]:
    """Return web pages about `claim` (possibly none), as WEB Evidence.

    With FACT_CHECK_WEB_SEARCH off this returns []. Rate limits, timeouts and
    server errors raise FactCheckUnavailable (retry later); anything else, such
    as a malformed request, raises FactCheckError.
    """
    if not settings.FACT_CHECK_WEB_SEARCH:
        return []
    if settings.TAVILY_API_KEY:
        try:
            return search_tavily(claim, settings.TAVILY_API_KEY, client)
        except _TavilyUnusable as exc:
            logger.warning("%s; searching Wikipedia instead", exc)
    return search_wikipedia(claim, client)


def search_tavily(claim: Claim, api_key: str, client: httpx.Client | None = None) -> list[Evidence]:
    """Search Tavily for `claim`. Raises _TavilyUnusable for a bad key or used-up credits."""
    body = {
        "query": claim.text,
        "search_depth": "basic",  # 1 credit; "advanced" costs 2
        "max_results": MAX_RESULTS_PER_CLAIM,
        "topic": "general",
    }
    # The key goes in a header, so it never appears in a URL or a log
    headers = {"Authorization": f"Bearer {api_key}"}
    response = _send(client, "Tavily", "POST", TAVILY_URL, json=body, headers=headers)
    if response.status_code in TAVILY_FALLBACK_STATUSES:
        raise _TavilyUnusable(f"Tavily returned HTTP {response.status_code}")
    data = _json(response, "Tavily")

    evidence = []
    for result in _dicts(data.get("results")):
        url = _text(result.get("url"))
        if not url.startswith(("https://", "http://")):
            continue  # nothing safe to link to
        site = _site(url)
        evidence.append(
            Evidence(
                claim=claim,
                source=site,
                url=url,
                summary=_text(result.get("title")) or site,
                site=site,
                kind=EvidenceKind.WEB,
                excerpt=_text(result.get("content"))[:MAX_EXCERPT_LENGTH],
            )
        )
    return evidence[:MAX_RESULTS_PER_CLAIM]


def search_wikipedia(claim: Claim, client: httpx.Client | None = None) -> list[Evidence]:
    """Search English Wikipedia for `claim`, returning each match's opening paragraph."""
    params = {
        "action": "query",
        "format": "json",
        "formatversion": "2",
        "generator": "search",  # search, then fetch the pages it found in the same request
        "gsrsearch": claim.text,
        "gsrlimit": MAX_RESULTS_PER_CLAIM,
        "gsrnamespace": "0",  # articles only
        "prop": "extracts|info",
        "exintro": "1",  # just the lead section
        "explaintext": "1",
        "exlimit": "max",
        "inprop": "url",
    }
    response = _send(client, "Wikipedia", "GET", WIKIPEDIA_URL, params=params, headers={"User-Agent": USER_AGENT})
    data = _json(response, "Wikipedia")

    query = data.get("query") if isinstance(data.get("query"), dict) else {}  # missing when nothing matches
    # Pages come back unordered; "index" is their search rank
    pages = sorted(_dicts(query.get("pages")), key=lambda page: page.get("index", 0) if isinstance(page.get("index"), int) else 0)
    evidence = []
    for page in pages:
        url = _text(page.get("fullurl"))
        title = _text(page.get("title"))
        if not url.startswith("https://") or not title:
            continue
        evidence.append(
            Evidence(
                claim=claim,
                source="Wikipedia",
                url=url,
                summary=title,
                site="en.wikipedia.org",
                kind=EvidenceKind.WEB,
                excerpt=_text(page.get("extract"))[:MAX_EXCERPT_LENGTH],
            )
        )
    return evidence[:MAX_RESULTS_PER_CLAIM]


def _send(client: httpx.Client | None, name: str, method: str, url: str, **kwargs: Any) -> httpx.Response:
    """Make the request, mapping network trouble, rate limits and 5xx to FactCheckUnavailable.

    Other non-200 statuses are returned for the caller to handle, except
    anything it doesn't expect, which _json() turns into FactCheckError.
    """
    try:
        if client is None:
            with httpx.Client(timeout=settings.FACT_CHECK_TIMEOUT) as own_client:
                response = own_client.request(method, url, **kwargs)
        else:
            response = client.request(method, url, **kwargs)
    except httpx.TimeoutException:
        raise FactCheckUnavailable(f"{name} timed out") from None
    except httpx.TransportError as exc:  # DNS failure, connection refused, ...
        raise FactCheckUnavailable(f"Could not reach {name} ({type(exc).__name__})") from None

    if response.status_code == 429 or response.status_code >= 500:
        raise FactCheckUnavailable(f"{name} returned HTTP {response.status_code}", retry_after=_retry_after(response))
    return response


def _json(response: httpx.Response, name: str) -> dict[str, Any]:
    """The response body as a dict; any status other than 200 is a FactCheckError."""
    if response.status_code != 200:
        raise FactCheckError(f"{name} returned HTTP {response.status_code}")
    try:
        data = response.json()
    except ValueError:
        raise FactCheckError(f"{name} returned invalid JSON") from None
    if not isinstance(data, dict):
        raise FactCheckError(f"{name} returned an unexpected response")
    return data


def _site(url: str) -> str:
    """"https://www.abc.net.au/news/..." -> "abc.net.au"."""
    host = urlsplit(url).hostname or ""
    return host.removeprefix("www.")


def _dicts(value: Any) -> list[dict[str, Any]]:
    """The dict items of `value` if it is a list, else []."""
    return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []


def _text(value: Any) -> str:
    """`value` with whitespace collapsed if it is a string, else ""."""
    return " ".join(value.split()) if isinstance(value, str) else ""


def _retry_after(response: httpx.Response) -> float | None:
    """Seconds from a Retry-After header, if present and numeric."""
    try:
        return float(response.headers["retry-after"])
    except (KeyError, ValueError):
        return None
