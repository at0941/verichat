import json
from typing import Any
from urllib.parse import urlsplit

import httpx

from ..types import Evidence, EvidenceKind, FactCheckError, FactCheckUnavailable

API_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
MAX_WEB_SOURCES = 5  # web results kept per check; fact-checks are the main sources


class GeminiProvider:
    """Google Gemini via the REST API (free tier from Google AI Studio).

    Docs:
      - generateContent:   https://ai.google.dev/api/generate-content
      - structured output: https://ai.google.dev/gemini-api/docs/structured-output
      - rate limits:       https://ai.google.dev/gemini-api/docs/rate-limits
      - search grounding:  https://ai.google.dev/gemini-api/docs/google-search
    """

    name = "gemini"

    def __init__(self, api_key: str, model: str, timeout: float, web_search: bool = True):
        self.api_key = api_key
        self.model = model
        self.web_search = web_search
        self.client = httpx.Client(timeout=timeout)

    def generate_json(self, prompt: str, schema: dict[str, Any]) -> dict[str, Any]:
        """Send `prompt` and return the model's JSON reply as a dict.

        Rate limits (429), server errors (5xx), timeouts and connection failures
        raise FactCheckUnavailable; anything else (bad key, bad request, blocked
        or unparseable reply) raises FactCheckError.

        Temperature is left at the model's default: Google recommends 1.0 for
        Gemini 3 and warns that lower values can cause looping. The pipeline
        validates every reply, so the small run-to-run variation is harmless.
        """
        result, _ = self._generate(prompt, schema, search=False)
        return result

    def generate_grounded_json(self, prompt: str, schema: dict[str, Any]) -> tuple[dict[str, Any], list[Evidence]]:
        """Like generate_json, with Google Search grounding: the model searches before answering.

        The web results come from the response's groundingMetadata, not the
        model's text. With web_search off this is plain generate_json and [].
        Grounded requests count against a separate free-tier quota.
        """
        if not self.web_search:
            return self.generate_json(prompt, schema), []
        result, candidate = self._generate(prompt, schema, search=True)
        return result, _web_sources(candidate)

    def _generate(self, prompt: str, schema: dict[str, Any], search: bool) -> tuple[dict[str, Any], dict[str, Any]]:
        """One generateContent call; returns the parsed JSON and the candidate it came from."""
        body: dict[str, Any] = {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {
                "responseMimeType": "application/json",
                "responseSchema": _to_gemini_schema(schema),
            },
        }
        if search:
            body["tools"] = [{"google_search": {}}]
        # The key goes in a header, not the URL, so it never ends up in logs
        headers = {"x-goog-api-key": self.api_key}

        try:
            response = self.client.post(API_URL.format(model=self.model), json=body, headers=headers)
        except httpx.TimeoutException:
            raise FactCheckUnavailable("Gemini timed out") from None
        except httpx.TransportError as exc:  # DNS failure, connection refused, ...
            raise FactCheckUnavailable(f"Could not reach Gemini ({type(exc).__name__})") from None

        if response.status_code == 429 or response.status_code >= 500:
            raise FactCheckUnavailable(
                f"Gemini returned HTTP {response.status_code}: {_error_message(response)}",
                retry_after=_retry_after(response),
            )
        if response.status_code != 200:
            # 400 = bad request or schema, 403 = bad key or API not enabled, 404 = unknown model
            raise FactCheckError(f"Gemini returned HTTP {response.status_code}: {_error_message(response)}")

        return _parse_reply(response)


def _web_sources(candidate: dict[str, Any]) -> list[Evidence]:
    """WEB Evidence for each page in groundingMetadata.groundingChunks, deduplicated and capped.

    Each chunk is {"web": {"uri": ..., "title": ...}}; the uri is usually a
    Google redirect to the page and the title its site name. Malformed chunks
    are skipped rather than failing a check that otherwise succeeded.
    """
    metadata = candidate.get("groundingMetadata")
    chunks = metadata.get("groundingChunks") if isinstance(metadata, dict) else None
    sources: list[Evidence] = []
    seen = set()
    for chunk in chunks if isinstance(chunks, list) else []:
        web = chunk.get("web") if isinstance(chunk, dict) else None
        if not isinstance(web, dict):
            continue
        url = web.get("uri").strip() if isinstance(web.get("uri"), str) else ""
        if not url.startswith(("https://", "http://")) or url in seen:
            continue
        seen.add(url)
        title = web.get("title").strip() if isinstance(web.get("title"), str) else ""
        site = title if "." in title and " " not in title else urlsplit(url).hostname or ""
        sources.append(
            Evidence(claim=None, source=title or site, url=url, summary=title, site=site, kind=EvidenceKind.WEB)
        )
        if len(sources) == MAX_WEB_SOURCES:
            break
    return sources


def _parse_reply(response: httpx.Response) -> tuple[dict[str, Any], dict[str, Any]]:
    """Pull the JSON object out of candidates[0].content.parts; returns it and that candidate."""
    try:
        data = response.json()
    except ValueError:
        raise FactCheckError("Gemini returned invalid JSON") from None

    candidates = data.get("candidates") if isinstance(data, dict) else None
    if not candidates:
        reason = (data.get("promptFeedback") or {}).get("blockReason", "no candidates") if isinstance(data, dict) else "no candidates"
        raise FactCheckError(f"Gemini returned no answer ({reason})")

    candidate = candidates[0] if isinstance(candidates[0], dict) else {}
    parts = (candidate.get("content") or {}).get("parts") or []
    # Skip "thought" parts in case the model returns its reasoning alongside the answer
    text = "".join(
        part["text"] for part in parts if isinstance(part, dict) and isinstance(part.get("text"), str) and not part.get("thought")
    )
    if not text.strip():
        raise FactCheckError(f"Gemini returned an empty answer (finishReason {candidate.get('finishReason')})")

    try:
        result = json.loads(text)
    except ValueError:
        # Usually finishReason MAX_TOKENS: the JSON was cut off part-way
        raise FactCheckError(f"Gemini's answer was not valid JSON (finishReason {candidate.get('finishReason')})") from None
    if not isinstance(result, dict):
        raise FactCheckError("Gemini's answer was not a JSON object")
    return result, candidate


def _to_gemini_schema(schema: Any) -> Any:
    """Copy of `schema` with "type" values upper-cased ("object" -> "OBJECT").

    responseSchema uses Gemini's own Schema format, whose types are an
    upper-case enum; prompts.py keeps the usual lower-case JSON Schema spelling.
    """
    if isinstance(schema, dict):
        return {
            key: value.upper() if key == "type" and isinstance(value, str) else _to_gemini_schema(value)
            for key, value in schema.items()
        }
    if isinstance(schema, list):
        return [_to_gemini_schema(item) for item in schema]
    return schema


def _error_message(response: httpx.Response) -> str:
    """The API's own error message, shortened. It never contains the key (that's in a header)."""
    try:
        message = response.json()["error"]["message"]
    except (ValueError, KeyError, TypeError):
        return "no details"
    return str(message)[:200]


def _retry_after(response: httpx.Response) -> float | None:
    """Seconds to wait, from a Retry-After header or the error body's RetryInfo ("27s")."""
    try:
        return float(response.headers["retry-after"])
    except (KeyError, ValueError):
        pass
    try:
        details = response.json()["error"]["details"]
        for detail in details:
            if str(detail.get("@type", "")).endswith("google.rpc.RetryInfo"):
                return float(str(detail["retryDelay"]).removesuffix("s"))
    except (ValueError, KeyError, TypeError, AttributeError):
        pass
    return None
