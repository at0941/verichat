"""Data types shared across the fact-check pipeline. Plain dataclasses, no Django."""

from dataclasses import dataclass, field
from enum import StrEnum


class Verdict(StrEnum):
    """The supported verdicts (FR-16)."""

    VERIFIED = "VERIFIED"
    DISPUTED = "DISPUTED"
    UNVERIFIABLE = "UNVERIFIABLE"


@dataclass(frozen=True)
class Claim:
    """One checkable factual statement extracted from a post."""

    text: str


class EvidenceKind(StrEnum):
    """Where a piece of evidence came from. Published fact-checks outweigh web results."""

    FACT_CHECK = "FACT_CHECK"  # a ClaimReview from the Fact Check Tools API
    WEB = "WEB"  # a page the model found through Google Search grounding


@dataclass(frozen=True)
class Evidence:
    """A source behind a verdict: a published fact-check, or a web page the model searched.

    Only ever built from API data, never from model output: fact-checks from
    the Fact Check Tools API response, web results from Gemini's grounding
    metadata. So every URL shown to users is one an API returned, not one the
    model wrote.
    """

    claim: Claim | None  # the claim a fact-check matched; None for web results, which aren't tied to one
    source: str  # publisher.name, e.g. "AAP FactCheck"; for web results the site's name
    url: str  # the fact-check article, or the web result's link
    summary: str  # the review's title, or the rating if there is no title; the page title for web results
    rating: str = ""  # textualRating as published ("False", "Mostly true", ...), free text, not an enum
    site: str = ""  # publisher.site, e.g. "aap.com.au"
    review_date: str = ""  # reviewDate as returned (RFC 3339 timestamp), "" if missing
    kind: EvidenceKind = EvidenceKind.FACT_CHECK


@dataclass(frozen=True)
class FactCheckOutcome:
    """Everything the UI shows alongside a post (FR-17)."""

    verdict: Verdict
    confidence: int  # 0-100
    explanation: str
    sources: list[Evidence] = field(default_factory=list)  # published fact-checks first, then web results
    claims: list[Claim] = field(default_factory=list)

    @classmethod
    def unverifiable(cls, explanation: str, claims: list[Claim] | None = None) -> "FactCheckOutcome":
        """No claims, or not enough evidence to decide either way."""
        return cls(Verdict.UNVERIFIABLE, 0, explanation, [], claims or [])


class FactCheckError(Exception):
    """The check failed in a way retrying won't fix (bad response, invalid JSON, misconfiguration)."""


class FactCheckUnavailable(FactCheckError):
    """A temporary failure: rate limited (HTTP 429), timeout or provider outage. Retry later."""

    def __init__(self, message: str, retry_after: float | None = None):
        super().__init__(message)
        self.retry_after = retry_after  # seconds, if the provider said
