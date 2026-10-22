from typing import Any, Protocol

from ..types import Evidence


class LLMProvider(Protocol):
    """What the pipeline needs from a model: prompt in, JSON object out.

    Implementations must:
      - return a dict that matches `schema` (a JSON Schema object)
      - raise FactCheckUnavailable for rate limits (429), timeouts and 5xx errors
      - raise FactCheckError for anything else (bad auth, unparseable output)
    """

    name: str

    def generate_json(self, prompt: str, schema: dict[str, Any]) -> dict[str, Any]: ...

    def generate_grounded_json(self, prompt: str, schema: dict[str, Any]) -> tuple[dict[str, Any], list[Evidence]]:
        """Like generate_json, but the model may search the web first.

        Returns the reply and the web pages it was grounded on, as WEB Evidence
        built from the provider's own metadata, never from the reply's text.
        A provider that can't search (or has search turned off) returns [].
        """
        ...
