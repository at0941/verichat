from typing import Any

import httpx

API_URL = "https://api.groq.com/openai/v1/chat/completions"


class GroqProvider:
    """Groq (OpenAI-compatible API, free tier). A fallback if Gemini's quota runs out.

    Docs:
      - chat completions: https://console.groq.com/docs/api-reference#chat-create
      - JSON mode:        https://console.groq.com/docs/structured-outputs
      - rate limits:      https://console.groq.com/docs/rate-limits
    """

    name = "groq"

    def __init__(self, api_key: str, model: str, timeout: float):
        self.api_key = api_key
        self.model = model
        self.client = httpx.Client(timeout=timeout)

    def generate_json(self, prompt: str, schema: dict[str, Any]) -> dict[str, Any]:
        """Send `prompt` and return the model's JSON reply as a dict.

        TODO: implement:
          - POST to API_URL with header "Authorization: Bearer <api_key>"
          - body: {"model": self.model, "temperature": 0,
                   "messages": [{"role": "user", "content": prompt}],
                   "response_format": {"type": "json_schema",
                                       "json_schema": {"name": "result", "schema": schema}}}
            (if the chosen model doesn't support json_schema, fall back to
             {"type": "json_object"} and include the schema in the prompt)
          - 429, 5xx or httpx.TimeoutException -> raise FactCheckUnavailable
            (Groq sends "retry-after" on 429)
          - other 4xx -> raise FactCheckError
          - parse choices[0].message.content with json.loads;
            raise FactCheckError if it's not valid JSON
        """
        raise NotImplementedError
