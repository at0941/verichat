import hashlib
from typing import Any

from ..types import Evidence


class MockProvider:
    """Offline, deterministic stand-in for a real model.

    Used in development and tests so they never spend free-tier quota. The same
    prompt always gives the same answer. It returns minimal objects with the
    right shape for the two schemas in prompts.py, not real fact-checks.
    """

    name = "mock"

    def generate_json(self, prompt: str, schema: dict[str, Any]) -> dict[str, Any]:
        properties = schema.get("properties", {})
        digest = int(hashlib.sha256(prompt.encode()).hexdigest(), 16)

        if "claims" in properties:  # claim extraction
            return {"claims": ["Mock claim extracted from the post."]}

        if "verdict" in properties:  # verdict / judging
            verdicts = ["VERIFIED", "DISPUTED", "UNVERIFIABLE"]
            return {
                "verdict": verdicts[digest % 3],
                "confidence": 40 + digest % 50,
                "explanation": "Mock fact-check: no real model was called.",
            }

        return {}

    def generate_grounded_json(self, prompt: str, schema: dict[str, Any]) -> tuple[dict[str, Any], list[Evidence]]:
        # No web search offline: inventing pages would put fake links in front of users
        return self.generate_json(prompt, schema), []
