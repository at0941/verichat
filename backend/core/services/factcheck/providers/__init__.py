from django.conf import settings

from ..types import FactCheckError
from .base import LLMProvider
from .gemini import GeminiProvider
from .groq import GroqProvider
from .mock import MockProvider

__all__ = ["GeminiProvider", "GroqProvider", "LLMProvider", "MockProvider", "get_provider"]


def get_provider() -> LLMProvider:
    """Build the provider named by settings.FACT_CHECK_PROVIDER ("mock", "gemini" or "groq")."""
    name = settings.FACT_CHECK_PROVIDER
    timeout = settings.FACT_CHECK_TIMEOUT

    if name == "mock":
        return MockProvider()
    if name == "gemini":
        return GeminiProvider(_require("GEMINI_API_KEY"), settings.GEMINI_MODEL, timeout)
    if name == "groq":
        return GroqProvider(_require("GROQ_API_KEY"), settings.GROQ_MODEL, timeout)
    raise FactCheckError(f"Unknown FACT_CHECK_PROVIDER {name!r}; expected mock, gemini or groq.")


def _require(setting: str) -> str:
    value = getattr(settings, setting)
    if not value:
        raise FactCheckError(f"{setting} is not set; add it to backend/.env or use FACT_CHECK_PROVIDER=mock.")
    return value
