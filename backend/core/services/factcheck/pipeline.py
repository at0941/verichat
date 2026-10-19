"""The fact-check pipeline (FR-15, FR-16): extract claims -> gather evidence -> judge.

Each step is a separate function so it can be tested on its own with the
MockProvider or a fake. Only run_fact_check() is called from outside.
"""

from typing import Any

from .evidence import search_fact_checks
from .prompts import CLAIMS_PROMPT, CLAIMS_SCHEMA, MAX_CLAIMS, VERDICT_PROMPT, VERDICT_SCHEMA
from .providers import LLMProvider, get_provider
from .types import Claim, Evidence, FactCheckOutcome


def run_fact_check(title: str, body: str, provider: LLMProvider | None = None) -> FactCheckOutcome:
    """Fact-check one post. Raises FactCheckUnavailable when the caller should retry later."""
    provider = provider or get_provider()

    claims = extract_claims(provider, title, body)
    if not claims:
        return FactCheckOutcome.unverifiable("No checkable factual claims were found in this post.")

    evidence = gather_evidence(claims)
    return judge(provider, claims, evidence)


def extract_claims(provider: LLMProvider, title: str, body: str) -> list[Claim]:
    """Ask the model for the post's checkable claims.

    TODO: implement:
      - prompt = CLAIMS_PROMPT.format(max_claims=MAX_CLAIMS, title=title, body=body)
      - data = provider.generate_json(prompt, CLAIMS_SCHEMA)
      - strip and de-duplicate the strings, drop empty ones, keep at most MAX_CLAIMS
      - return [Claim(text) ...]
    """
    raise NotImplementedError


def gather_evidence(claims: list[Claim]) -> list[Evidence]:
    """Look up published fact-checks for every claim.

    TODO: implement:
      - call search_fact_checks(claim) for each claim and concatenate the results
      - de-duplicate by URL (the same article often matches several claims)
      - decide what happens if one lookup raises FactCheckUnavailable: fail the whole
        check (retry later) or carry on with the evidence you have?
    """
    raise NotImplementedError


def judge(provider: LLMProvider, claims: list[Claim], evidence: list[Evidence]) -> FactCheckOutcome:
    """Ask the model for a verdict on the claims given the evidence.

    TODO: implement:
      - if there is no evidence at all, consider returning FactCheckOutcome.unverifiable(...)
        without calling the model (saves quota, and stops the model guessing from memory)
      - prompt = VERDICT_PROMPT.format(claims=<numbered claims>, evidence=<numbered evidence
        with source, rating and URL>)
      - data = provider.generate_json(prompt, VERDICT_SCHEMA)
      - return parse_outcome(data, claims, evidence)
    """
    raise NotImplementedError


def parse_outcome(data: dict[str, Any], claims: list[Claim], evidence: list[Evidence]) -> FactCheckOutcome:
    """Turn the model's JSON into a FactCheckOutcome, never trusting it blindly.

    TODO: implement:
      - Verdict(data["verdict"]); an unknown value -> raise FactCheckError
      - clamp confidence to 0-100 (int); trim the explanation
      - sources = the evidence list (the model must not add URLs of its own)
    """
    raise NotImplementedError
