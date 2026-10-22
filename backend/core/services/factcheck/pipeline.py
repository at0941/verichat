"""The fact-check pipeline (FR-15, FR-16): extract claims -> gather evidence -> judge.

Evidence comes in two tiers, both searched for every claim. Published
fact-checks (Fact Check Tools API) outweigh everything else; web search
results (Tavily, or Wikipedia without a Tavily key) cover the claims no
fact-checker has reviewed.

Each step is a separate function so it can be tested on its own with the
MockProvider or a fake. Only run_fact_check() is called from outside.
"""

from collections.abc import Callable
from dataclasses import replace
from typing import Any

from .evidence import search_fact_checks
from .prompts import CLAIMS_PROMPT, CLAIMS_SCHEMA, MAX_CLAIMS, NONE_FOUND, VERDICT_PROMPT, VERDICT_SCHEMA
from .providers import LLMProvider, get_provider
from .types import Claim, Evidence, FactCheckError, FactCheckOutcome, Verdict
from .web_search import search_web

# Tags of VERDICT_PROMPT's data blocks; stripped from the text that goes inside them
VERDICT_TAGS = ("claims", "evidence", "web_results")

MAX_EXPLANATION_LENGTH = 600  # a few sentences; longer replies are cut, not rejected
MAX_CLAIM_LENGTH = 300  # claims become search queries; anything longer is the model misbehaving
# A verdict resting only on web results can't claim the certainty a published fact-check gives
WEB_ONLY_MAX_CONFIDENCE = 70


def run_fact_check(title: str, body: str, provider: LLMProvider | None = None) -> FactCheckOutcome:
    """Fact-check one post. Raises FactCheckUnavailable when the caller should retry later."""
    provider = provider or get_provider()

    claims = extract_claims(provider, title, body)
    if not claims:
        return FactCheckOutcome.unverifiable("No checkable factual claims were found in this post.")

    evidence = gather_evidence(claims)
    web_results = gather_web_results(claims)
    return judge(provider, claims, evidence, web_results)


def extract_claims(provider: LLMProvider, title: str, body: str) -> list[Claim]:
    """Ask the model for the post's checkable claims (possibly none).

    The reply is cleaned rather than trusted: non-strings and blanks are dropped,
    whitespace is normalised, near-duplicates are merged and the count is capped.
    """
    tags = ("post_title", "post_body")
    prompt = CLAIMS_PROMPT.format(
        max_claims=MAX_CLAIMS, title=_strip_tags(title, *tags), body=_strip_tags(body, *tags)
    )
    data = provider.generate_json(prompt, CLAIMS_SCHEMA)

    raw = data.get("claims")
    if not isinstance(raw, list):
        raise FactCheckError(f"Claims reply has no claims list: {str(data)[:100]!r}")

    seen = set()
    cleaned = []
    for item in raw:
        if not isinstance(item, str):
            continue
        text = " ".join(item.split())[:MAX_CLAIM_LENGTH]
        key = text.casefold().rstrip(".")  # "The bridge opened." == "the bridge opened"
        if not key or key in seen:
            continue
        seen.add(key)
        cleaned.append(text)

    # Cap after de-duplicating so a repeat can't take a real claim's slot
    return [Claim(text) for text in cleaned[:MAX_CLAIMS]]


def gather_evidence(claims: list[Claim]) -> list[Evidence]:
    """Look up published fact-checks for every claim, one list with each article once.

    FactCheckUnavailable from any lookup is deliberately not caught: the whole
    job is retried later rather than saved as DONE with only part of the evidence.
    """
    return _search_each(claims, search_fact_checks)


def gather_web_results(claims: list[Claim]) -> list[Evidence]:
    """Search the web for every claim, one list with each page once. Same retry rule as gather_evidence."""
    return _search_each(claims, search_web)


def _search_each(claims: list[Claim], search: Callable[[Claim], list[Evidence]]) -> list[Evidence]:
    found = []
    seen_urls = set()
    for claim in claims:
        for item in search(claim):
            # The same page often matches several claims; keep its first match
            if not item.url or item.url in seen_urls:
                continue
            seen_urls.add(item.url)
            found.append(item)
    return found


def judge(
    provider: LLMProvider, claims: list[Claim], evidence: list[Evidence], web_results: list[Evidence] = ()
) -> FactCheckOutcome:
    """Ask the model for a verdict on the claims, given the published fact-checks and web results.

    Two rules keep fact-checks weighted above web results whatever the model says:
      - with nothing from either tier the answer is UNVERIFIABLE without
        calling the model: it saves quota, and the model would otherwise be
        judging from memory
      - with web results but no fact-checks, confidence is capped at
        WEB_ONLY_MAX_CONFIDENCE
    """
    if not evidence and not web_results:
        return FactCheckOutcome.unverifiable(
            "No published fact-checks or other sources were found for the claims in this post.", claims
        )

    claim_numbers = {claim: number for number, claim in enumerate(claims, start=1)}
    claim_lines = [f"{number}. {_prompt_text(claim.text)}" for claim, number in claim_numbers.items()]
    evidence_lines = [
        f"{number}. {_describe_evidence(item, claim_numbers.get(item.claim))}"
        for number, item in enumerate(evidence, start=1)
    ]
    web_lines = [
        f"{number}. {_describe_web_result(item, claim_numbers.get(item.claim))}"
        for number, item in enumerate(web_results, start=1)
    ]

    prompt = VERDICT_PROMPT.format(
        claims="\n".join(claim_lines),
        evidence="\n".join(evidence_lines) or NONE_FOUND,
        web_results="\n".join(web_lines) or NONE_FOUND,
    )
    data = provider.generate_json(prompt, VERDICT_SCHEMA)
    outcome = parse_outcome(data, claims, evidence, web_results)

    if not evidence and outcome.confidence > WEB_ONLY_MAX_CONFIDENCE:
        outcome = replace(outcome, confidence=WEB_ONLY_MAX_CONFIDENCE)
    return outcome


def _describe_evidence(item: Evidence, claim_number: int | None) -> str:
    """One evidence line, e.g. '(claim 1) AAP FactCheck (aap.com.au), 2024-03-01, rated "False": Title'.

    URLs are left out: the model doesn't need them to judge, and they are shown
    to users from the evidence itself.
    """
    source = _prompt_text(item.source)
    if item.site:
        source += f" ({_prompt_text(item.site)})"
    parts = [f"(claim {claim_number}) {source}" if claim_number else source]
    if item.review_date:
        parts.append(_prompt_text(item.review_date)[:10])  # just the date part of the timestamp
    line = ", ".join(parts)
    if item.rating:
        line += f', rated "{_prompt_text(item.rating)}"'
    return f"{line}: {_prompt_text(item.summary)}"


def _describe_web_result(item: Evidence, claim_number: int | None) -> str:
    """One web result line, e.g. '(claim 2) Wikipedia: Sydney Opera House: The Sydney Opera House is ...'.

    URLs are left out, as for fact-checks.
    """
    source = _prompt_text(item.source)
    line = f"(claim {claim_number}) {source}" if claim_number else source
    line += f": {_prompt_text(item.summary)}"
    if item.excerpt:
        line += f": {_prompt_text(item.excerpt)}"
    return line


def _prompt_text(text: str) -> str:
    """Make claim/evidence text safe for one line of VERDICT_PROMPT.

    Strips the prompt's own tags so the text can't close its data block, and
    collapses newlines so it can't start a fake line of the numbered list.
    """
    return " ".join(_strip_tags(text, *VERDICT_TAGS).split())


def parse_outcome(
    data: dict[str, Any], claims: list[Claim], evidence: list[Evidence], web_results: list[Evidence] = ()
) -> FactCheckOutcome:
    """Turn the model's verdict JSON into a FactCheckOutcome.

    Sources are the published fact-checks first, then the web results, both
    straight from API data.

    VERDICT_SCHEMA should already guarantee the shape, but never trust it
    blindly: a prompt injection that got through can only change these three
    fields, and validating them again keeps them within bounds. Anything
    malformed raises FactCheckError rather than guessing.
    """
    raw_verdict = data.get("verdict")
    try:
        verdict = Verdict(raw_verdict.strip().upper())
    except (AttributeError, ValueError):  # not a string, or not one of the three
        raise FactCheckError(f"Unknown verdict {str(raw_verdict)[:30]!r}") from None

    confidence = data.get("confidence")
    # bool is a subclass of int in Python, so rule it out explicitly
    if not isinstance(confidence, int) or isinstance(confidence, bool):
        raise FactCheckError(f"Confidence is not a whole number: {str(confidence)[:30]!r}")
    confidence = max(0, min(100, confidence))

    explanation = data.get("explanation")
    if not isinstance(explanation, str) or not explanation.strip():
        raise FactCheckError("Verdict reply has no explanation")
    explanation = explanation.strip()[:MAX_EXPLANATION_LENGTH]

    # Sources only ever come from API data; URLs in the model's reply are never used
    fact_check_urls = {item.url for item in evidence}
    web = [item for item in web_results if item.url not in fact_check_urls]
    return FactCheckOutcome(verdict, confidence, explanation, sources=[*evidence, *web], claims=list(claims))


def _strip_tags(text: str, *names: str) -> str:
    """Remove <name> and </name> so user text can't close the prompt tag it sits in."""
    for name in names:
        text = text.replace(f"<{name}>", "").replace(f"</{name}>", "")
    return text