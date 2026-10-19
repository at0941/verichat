from typing import Any

import httpx

API_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"


class GeminiProvider:
    """Google Gemini via the REST API (free tier from Google AI Studio).

    Docs:
      - generateContent:   https://ai.google.dev/api/generate-content
      - structured output: https://ai.google.dev/gemini-api/docs/structured-output
      - rate limits:       https://ai.google.dev/gemini-api/docs/rate-limits
      - search grounding:  https://ai.google.dev/gemini-api/docs/google-search
    """

    name = "gemini"

    def __init__(self, api_key: str, model: str, timeout: float):
        self.api_key = api_key
        self.model = model
        self.client = httpx.Client(timeout=timeout)

    def generate_json(self, prompt: str, schema: dict[str, Any]) -> dict[str, Any]:
        """Send `prompt` and return the model's JSON reply as a dict.

        TODO: implement:
          - POST to API_URL.format(model=self.model) with the key in the
            "x-goog-api-key" header (not the URL, so it never ends up in logs)
          - body: {"contents": [{"parts": [{"text": prompt}]}],
                   "generationConfig": {"responseMimeType": "application/json",
                                        "responseSchema": schema,
                                        "temperature": 0}}
            (Gemini's responseSchema supports a subset of JSON Schema; keep the
             schemas in prompts.py simple: object / array / string / integer / enum)
          - 429, 5xx or httpx.TimeoutException -> raise FactCheckUnavailable
            (pass the Retry-After header as retry_after if present)
          - other 4xx -> raise FactCheckError (bad key, bad request)
          - parse candidates[0].content.parts[0].text with json.loads;
            raise FactCheckError if it's missing or not valid JSON
          - optional: add {"tools": [{"google_search": {}}]} for search grounding
            and return groundingMetadata sources too (check your free-tier quota first;
            grounding may not combine with responseSchema on every model)
        """
        raise NotImplementedError
