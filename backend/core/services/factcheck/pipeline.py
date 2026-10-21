"""The fact-check pipeline (FR-15, FR-16): extract claims -> gather evidence -> judge.

Each step is a separate function so it can be tested on its own with the
MockProvider or a fake. Only run_fact_check() is called from outside.
"""

from typing import Any

from .evidence import search_fact_checks
from .prompts import CLAIMS_PROMPT, CLAIMS_SCHEMA, MAX_CLAIMS, VERDICT_PROMPT, VERDICT_SCHEMA
from .providers import LLMProvider, get_provider
from .types import Claim, Evidence, FactCheckError, FactCheckOutcome, Verdict

MAX_EXPLANATION_LENGTH = 600  # a few sentences; longer replies are cut, not rejected
MAX_CLAIM_LENGTH = 300  # claims become search queries; anything longer is the model misbehaving


def run_fact_check(title: str, body: str, provider: LLMProvider | None = None) -> FactCheckOutcome:
    """Fact-check one post. Raises FactCheckUnavailable when the caller should retry later."""
    provider = provider or get_provider()

    claims = extract_claims(provider, title, body)
    if not claims:
        return FactCheckOutcome.unverifiable("No checkable factual claims were found in this post.")

    evidence = gather_evidence(claims)
    return judge(provider, claims, evidence)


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
    evidence = []
    seen_urls = set()
    for claim in claims:
        for item in search_fact_checks(claim):
            # The same article often matches several claims; keep its first match
            if not item.url or item.url in seen_urls:
                continue
            seen_urls.add(item.url)
            evidence.append(item)
    return evidence


def judge(provider: LLMProvider, claims: list[Claim], evidence: list[Evidence]) -> FactCheckOutcome:
    """Ask the model for a verdict on the claims given the evidence.

    With no evidence the answer is UNVERIFIABLE without calling the model: it
    saves quota, and the model would otherwise be judging from memory.
    """
    if not evidence:
        return FactCheckOutcome.unverifiable(
            "No published fact-checks were found for the claims in this post.", claims
        )

    claim_numbers = {claim: number for number, claim in enumerate(claims, start=1)}
    claim_lines = [f"{number}. {_prompt_text(claim.text)}" for claim, number in claim_numbers.items()]
    evidence_lines = [
        f"{number}. {_describe_evidence(item, claim_numbers.get(item.claim))}"
        for number, item in enumerate(evidence, start=1)
    ]

    prompt = VERDICT_PROMPT.format(claims="\n".join(claim_lines), evidence="\n".join(evidence_lines))
    data = provider.generate_json(prompt, VERDICT_SCHEMA)
    return parse_outcome(data, claims, evidence)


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


def _prompt_text(text: str) -> str:
    """Make claim/evidence text safe for one line of VERDICT_PROMPT.

    Strips the prompt's own tags so the text can't close its data block, and
    collapses newlines so it can't start a fake line of the numbered list.
    """
    return " ".join(_strip_tags(text, "claims", "evidence").split())


def parse_outcome(data: dict[str, Any], claims: list[Claim], evidence: list[Evidence]) -> FactCheckOutcome:
    """Turn the model's verdict JSON into a FactCheckOutcome.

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

    # Sources are always the evidence we looked up; the model can't add URLs of its own
    return FactCheckOutcome(verdict, confidence, explanation, sources=list(evidence), claims=list(claims))


def _strip_tags(text: str, *names: str) -> str:
    """Remove <name> and </name> so user text can't close the prompt tag it sits in."""
    for name in names:
        text = text.replace(f"<{name}>", "").replace(f"</{name}>", "")
    return text