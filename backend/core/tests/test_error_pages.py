import logging

from django.test import Client, SimpleTestCase, override_settings
from django.urls import path

SECRET = "database password from the exception"


def crash(request):
    raise RuntimeError(SECRET)


urlpatterns = [path("crash/", crash)]


@override_settings(DEBUG=False, ROOT_URLCONF=__name__, SECURE_SSL_REDIRECT=False)
class ErrorPageTests(SimpleTestCase):
    """What a visitor gets, and what we keep, when something goes wrong in production."""

    def setUp(self):
        # By default the test client re-raises the exception instead of serving the 500 page
        self.client = Client(raise_request_exception=False)

    def test_unknown_url_gets_the_404_page(self):
        res = self.client.get("/no-such-page/")
        self.assertEqual(res.status_code, 404)
        self.assertTemplateUsed(res, "404.html")

    def test_crash_gets_the_500_page_and_no_details(self):
        with self.assertLogs("django.request", "ERROR"):
            res = self.client.get("/crash/")
        self.assertEqual(res.status_code, 500)
        self.assertTemplateUsed(res, "500.html")
        for detail in (SECRET, "Traceback", "RuntimeError"):
            self.assertNotContains(res, detail, status_code=500)

    def test_crash_is_logged_with_its_traceback(self):
        with self.assertLogs("django.request", "ERROR") as logs:
            self.client.get("/crash/")
        self.assertIn("Traceback", logs.output[0])
        self.assertIn(SECRET, logs.output[0])

    def test_errors_reach_a_log_handler_with_debug_off(self):
        """Django's default console handler is filtered out once DEBUG is off, so the traceback would be lost."""
        record = logging.LogRecord("django.request", logging.ERROR, __file__, 0, "crash", None, None)
        handlers = [
            handler
            for handler in logging.getLogger("django").handlers
            if isinstance(handler, logging.StreamHandler) and handler.filter(record)
        ]
        self.assertTrue(handlers)
