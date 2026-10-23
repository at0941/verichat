"""AI fact-checking (FR-15 to FR-17). Use run_fact_check(); everything else is internal."""

from .pipeline import run_fact_check
from .types import Claim, Evidence, EvidenceKind, FactCheckError, FactCheckOutcome, FactCheckUnavailable, Verdict

__all__ = [
    "Claim",
    "Evidence",
    "EvidenceKind",
    "FactCheckError",
    "FactCheckOutcome",
    "FactCheckUnavailable",
    "Verdict",
    "run_fact_check",
]
