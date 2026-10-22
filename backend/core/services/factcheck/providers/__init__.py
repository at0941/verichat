from django.conf import settings

from ..types import FactCheckError
from .base import LLMProvider
from .gemini import GeminiProvider
from .mock import MockProvider

__all__ = ["GeminiProvider", "LLMProvider", "MockProvider", "get_provider"]


def get_provider() -> LLMProvider:
    """Build the provider named by settings.FACT_CHECK_PROVIDER ("mock" or "gemini")."""
    name = settings.FACT_CHECK_PROVIDER
    timeout = settings.FACT_CHECK_TIMEOUT

    if name == "mock":
        return MockProvider()
    if name == "gemini":
        return GeminiProvider(
            _require("GEMINI_API_KEY"), settings.GEMINI_MODEL, timeout, web_search=settings.FACT_CHECK_WEB_SEARCH
        )
    raise FactCheckError(f"Unknown FACT_CHECK_PROVIDER {name!r}; expected mock or gemini.")


def _require(setting: str) -> str:
    value = getattr(settings, setting)
    if not value:
        raise FactCheckError(f"{setting} is not set; add it to backend/.env or use FACT_CHECK_PROVIDER=mock.")
    return value
