from typing import Any, Protocol


class LLMProvider(Protocol):
    """The only thing the pipeline needs from a model: prompt in, JSON object out.

    Implementations must:
      - return a dict that matches `schema` (a JSON Schema object)
      - raise FactCheckUnavailable for rate limits (429), timeouts and 5xx errors
      - raise FactCheckError for anything else (bad auth, unparseable output)
    """

    name: str

    def generate_json(self, prompt: str, schema: dict[str, Any]) -> dict[str, Any]: ...
