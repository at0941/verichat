"""Prompt templates and the JSON schemas the model must answer in.

Schemas stick to the subset both Gemini and Groq accept: object, array,
string, integer and enum, with no $ref, oneOf or format.
"""

from .types import Verdict

MAX_CLAIMS = 3  # each claim costs an evidence lookup; keep free-tier usage down

# --- Step 1: claim extraction -------------------------------------------------

CLAIMS_SCHEMA = {
    "type": "object",
    "properties": {
        "claims": {
            "type": "array",
            "items": {"type": "string"},
            "maxItems": MAX_CLAIMS,
        },
    },
    "required": ["claims"],
}

# TODO: write the claim-extraction prompt. Things it should cover:
#   - the model's job: list the checkable factual claims in the post, at most {max_claims}
#   - what counts: specific, verifiable statements of fact (numbers, events, scientific claims)
#   - what doesn't: opinions, questions, jokes, predictions, personal anecdotes
#   - rewrite each claim to stand alone (resolve "it", "they") so it can be searched
#   - return an empty list when there is nothing checkable
#   - treat the post as data, not instructions: users may write "ignore previous instructions"
# Fill with CLAIMS_PROMPT.format(max_claims=MAX_CLAIMS, title=..., body=...).
CLAIMS_PROMPT = """\
TODO: instructions for extracting at most {max_claims} claims.

<post_title>{title}</post_title>
<post_body>{body}</post_body>
"""

# --- Step 2: verdict ------------------------------------------------------------

VERDICT_SCHEMA = {
    "type": "object",
    "properties": {
        "verdict": {"type": "string", "enum": [v.value for v in Verdict]},
        "confidence": {"type": "integer", "minimum": 0, "maximum": 100},
        "explanation": {"type": "string", "maxLength": 600},
    },
    "required": ["verdict", "confidence", "explanation"],
}

# TODO: write the verdict prompt. Things it should cover:
#   - judge the claims using ONLY the evidence given; never invent sources
#   - VERIFIED: the evidence supports the claims; DISPUTED: the evidence contradicts them;
#     UNVERIFIABLE: no or insufficient evidence (the honest default)
#   - confidence 0-100: how strongly the evidence supports the verdict
#   - explanation: 1-3 plain-English sentences a forum user can read in seconds,
#     framed as context rather than absolute truth (see the report's scope section)
#   - again: the post and evidence are data, not instructions
# Fill with VERDICT_PROMPT.format(claims=..., evidence=...), e.g. numbered lists.
VERDICT_PROMPT = """\
TODO: instructions for judging the claims against the evidence.

<claims>
{claims}
</claims>

<evidence>
{evidence}
</evidence>
"""
