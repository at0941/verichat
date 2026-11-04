"""
Django settings for the VeriChat backend.

All environment-specific and secret values come from environment variables
(or a local, git-ignored `.env` file). See `.env.example` for the full list.
"""

from pathlib import Path

import environ

BASE_DIR = Path(__file__).resolve().parent.parent

env = environ.Env(
    DJANGO_DEBUG=(bool, False),
    DJANGO_ALLOWED_HOSTS=(list, ["localhost", "127.0.0.1"]),
    DJANGO_CSRF_TRUSTED_ORIGINS=(list, ["http://localhost:5173"]),
)
environ.Env.read_env(BASE_DIR / ".env")

# --- Core -------------------------------------------------------------------

# No default: the app refuses to start without a secret key.
SECRET_KEY = env("DJANGO_SECRET_KEY")
DEBUG = env("DJANGO_DEBUG")
ALLOWED_HOSTS = env("DJANGO_ALLOWED_HOSTS")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "core",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

# --- Database ---------------------------------------------------------------

# e.g. postgres://verichat:verichat@localhost:5432/verichat
DATABASES = {"default": env.db("DATABASE_URL")}
DATABASES["default"]["CONN_MAX_AGE"] = 60

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# --- Auth -------------------------------------------------------------------

AUTH_USER_MODEL = "core.User"

# Argon2 first; requires the argon2-cffi package (pulled in by django[argon2]).
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
]

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 8}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# API login tokens (core.models.AuthToken). Django's own session
# cookie is only used by the /admin site.
AUTH_COOKIE_NAME = "vc_auth"
AUTH_TOKEN_TTL = 60 * 60 * 24 * 7  # 7 days, in seconds

# --- REST framework ---------------------------------------------------------

REST_FRAMEWORK = {
    # DB-backed token in an HttpOnly cookie, CSRF-checked; nothing secret lives in JS.
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "core.authentication.CookieTokenAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticatedOrReadOnly",
    ],
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 25,
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
        "rest_framework.throttling.ScopedRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": "60/min",
        "user": "240/min",
        "login": "5/min",
        "register": "5/hour",
        "factcheck": "10/hour",
        "post": "10/hour",  # each post queues a fact-check
        "comment": "30/hour",
        "report": "20/hour",
    },
}

# --- Security headers & cookies ---------------------------------------------

SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_AGE = 60 * 60 * 8  # admin site sessions
CSRF_COOKIE_SAMESITE = "Lax"
# The SPA reads the CSRF cookie to echo it back in the X-CSRFToken header.
CSRF_COOKIE_HTTPONLY = False
CSRF_TRUSTED_ORIGINS = env("DJANGO_CSRF_TRUSTED_ORIGINS")

SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"

if not DEBUG:
    SECURE_SSL_REDIRECT = env.bool("DJANGO_SECURE_SSL_REDIRECT", default=True)
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_HSTS_SECONDS = 60 * 60 * 24 * 30
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

# --- Logging ----------------------------------------------------------------

# Django's defaults only print errors while DEBUG is on and otherwise email ADMINS (there are
# none), so a production 500 would leave no record. Send everything to stdout for the host to
# collect. Logged tracebacks hold the code and the exception message, not local variables or
# request data. Root stays at WARNING: httpx logs every request URL, post text included, at INFO.
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "plain": {"format": "{asctime} {levelname} {name}: {message}", "style": "{"},
    },
    "handlers": {
        "stdout": {"class": "logging.StreamHandler", "stream": "ext://sys.stdout", "formatter": "plain"},
    },
    "root": {"handlers": ["stdout"], "level": "WARNING"},
    "loggers": {
        "django": {"handlers": ["stdout"], "level": "INFO", "propagate": False},
        # 5xx only: it logs every 4xx too, including the 401 each signed-out page load gets
        "django.request": {"level": "ERROR"},
    },
}

# --- Uploads ----------------------------------------------------------------

MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"
# Request bodies above this are rejected before reaching views.
DATA_UPLOAD_MAX_MEMORY_SIZE = 5 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 2 * 1024 * 1024

# Profile pictures (passed to core.services.images.process_image)
AVATAR_MAX_BYTES = 2 * 1024 * 1024
AVATAR_MAX_DIMENSION = 512  # px; longest side after resizing
AVATAR_ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}  # Pillow format names

# --- I18n / static ----------------------------------------------------------

LANGUAGE_CODE = "en-au"
TIME_ZONE = "Australia/Sydney"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

# --- Fact checking ----------------------------------------------------------
# core.services.factcheck. Keys are server-side only; never exposed to the frontend.

# "mock" (offline, default) or "gemini" (Google AI Studio). The free tier is rate limited.
FACT_CHECK_PROVIDER = env("FACT_CHECK_PROVIDER", default="mock")
FACT_CHECK_TIMEOUT = env.float("FACT_CHECK_TIMEOUT", default=20.0)  # seconds per request

GEMINI_API_KEY = env("GEMINI_API_KEY", default="")
# Flash-Lite answers in a few seconds and has its own free quota. The full Flash model
# ("gemini-flash-latest") has taken 60-80 seconds per call; raise FACT_CHECK_TIMEOUT if you switch to it.
GEMINI_MODEL = env("GEMINI_MODEL", default="gemini-3.5-flash-lite")

# Google Fact Check Tools API (evidence). Optional: without it, checks run with no evidence.
FACT_CHECK_TOOLS_API_KEY = env("FACT_CHECK_TOOLS_API_KEY", default="")

# Web search, the second evidence tier (published fact-checks still outweigh it). Tavily when
# TAVILY_API_KEY is set (free plan: about 1,000 searches a month), otherwise Wikipedia (no key).
# Off by default with the mock provider, which would only search for its placeholder claim.
FACT_CHECK_WEB_SEARCH = env.bool("FACT_CHECK_WEB_SEARCH", default=FACT_CHECK_PROVIDER != "mock")
TAVILY_API_KEY = env("TAVILY_API_KEY", default="")
