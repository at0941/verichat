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


@dataclass(frozen=True)
class Evidence:
    """A piece of supporting or contradicting evidence for a claim."""

    claim: Claim
    source: str  # publisher / site name, e.g. "Reuters Fact Check"
    url: str
    summary: str  # e.g. the fact-checker's textual rating, or a snippet
    rating: str = ""  # raw rating from the source ("False", "Mostly true", ...), if any


@dataclass(frozen=True)
class FactCheckOutcome:
    """Everything the UI shows alongside a post (FR-17)."""

    verdict: Verdict
    confidence: int  # 0-100
    explanation: str
    sources: list[Evidence] = field(default_factory=list)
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
