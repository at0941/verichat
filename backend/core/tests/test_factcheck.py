from unittest import skip

from django.test import SimpleTestCase, override_settings

from ..services.factcheck import FactCheckError, Verdict
from ..services.factcheck.prompts import CLAIMS_SCHEMA, VERDICT_SCHEMA
from ..services.factcheck.providers import GeminiProvider, GroqProvider, MockProvider, get_provider

# No test here may call a real API: free-tier quota is precious and tests must
# be deterministic. Fake HTTP with httpx.MockTransport, e.g.
#   httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(429)))
# and assign it to provider.client.


class ProviderFactoryTests(SimpleTestCase):
    @override_settings(FACT_CHECK_PROVIDER="mock")
    def test_mock_is_selected(self):
        self.assertIsInstance(get_provider(), MockProvider)

    @override_settings(FACT_CHECK_PROVIDER="gemini", GEMINI_API_KEY="test-key")
    def test_gemini_is_selected_with_key(self):
        self.assertIsInstance(get_provider(), GeminiProvider)

    @override_settings(FACT_CHECK_PROVIDER="groq", GROQ_API_KEY="test-key")
    def test_groq_is_selected_with_key(self):
        self.assertIsInstance(get_provider(), GroqProvider)

    @override_settings(FACT_CHECK_PROVIDER="gemini", GEMINI_API_KEY="")
    def test_missing_key_is_a_clear_error(self):
        with self.assertRaisesMessage(FactCheckError, "GEMINI_API_KEY"):
            get_provider()

    @override_settings(FACT_CHECK_PROVIDER="chatgpt")
    def test_unknown_provider_is_rejected(self):
        with self.assertRaises(FactCheckError):
            get_provider()


class MockProviderTests(SimpleTestCase):
    def test_claims_response_matches_schema(self):
        data = MockProvider().generate_json("post text", CLAIMS_SCHEMA)
        self.assertIsInstance(data["claims"], list)
        self.assertTrue(all(isinstance(c, str) for c in data["claims"]))

    def test_verdict_response_matches_schema(self):
        data = MockProvider().generate_json("claims and evidence", VERDICT_SCHEMA)
        self.assertIn(data["verdict"], [v.value for v in Verdict])
        self.assertTrue(0 <= data["confidence"] <= 100)
        self.assertIsInstance(data["explanation"], str)

    def test_is_deterministic(self):
        mock = MockProvider()
        self.assertEqual(mock.generate_json("same", VERDICT_SCHEMA), mock.generate_json("same", VERDICT_SCHEMA))


class SchemaTests(SimpleTestCase):
    def test_verdict_enum_matches_verdict_type(self):
        self.assertEqual(VERDICT_SCHEMA["properties"]["verdict"]["enum"], ["VERIFIED", "DISPUTED", "UNVERIFIABLE"])


class PipelineTests(SimpleTestCase):
    @skip("TODO: enable once pipeline.extract_claims is implemented")
    def test_extract_claims_dedupes_and_caps_at_max_claims(self):
        pass

    @skip("TODO: enable once pipeline.extract_claims is implemented")
    def test_post_without_claims_is_unverifiable_without_judging(self):
        pass

    @skip("TODO: enable once pipeline.gather_evidence is implemented")
    def test_gather_evidence_dedupes_by_url(self):
        pass

    @skip("TODO: enable once pipeline.parse_outcome is implemented")
    def test_parse_outcome_clamps_confidence_and_rejects_unknown_verdicts(self):
        pass

    @skip("TODO: enable once pipeline.parse_outcome is implemented")
    def test_sources_come_from_evidence_not_the_model(self):
        pass


class ProviderHttpTests(SimpleTestCase):
    @skip("TODO: enable once GeminiProvider.generate_json is implemented")
    def test_gemini_parses_json_reply(self):
        pass

    @skip("TODO: enable once GeminiProvider.generate_json is implemented")
    def test_gemini_429_raises_unavailable_with_retry_after(self):
        pass

    @skip("TODO: enable once GroqProvider.generate_json is implemented")
    def test_groq_parses_json_reply(self):
        pass

    @skip("TODO: enable once evidence.search_fact_checks is implemented")
    def test_fact_check_tools_response_maps_to_evidence(self):
        pass

    @skip("TODO: enable once evidence.search_fact_checks is implemented")
    def test_no_api_key_returns_no_evidence(self):
        pass
