import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent

DEBUG = os.environ.get("FUELROUTE_DEBUG") == "1"
SECRET_KEY = os.environ.get("FUELROUTE_SECRET_KEY", "")
if not SECRET_KEY:
    if not DEBUG:
        raise ImproperlyConfigured("Set FUELROUTE_SECRET_KEY when debug is disabled.")
    SECRET_KEY = "django-insecure-fuelroute-local-development-only"

allowed_hosts = os.environ.get("FUELROUTE_ALLOWED_HOSTS", "localhost,127.0.0.1")
ALLOWED_HOSTS = [host.strip() for host in allowed_hosts.split(",") if host.strip()]

INSTALLED_APPS = [
    "django.contrib.staticfiles",
    "rest_framework",
    "routes",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.middleware.common.CommonMiddleware",
]
ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": os.environ.get("FUELROUTE_DB_PATH", BASE_DIR / "db.sqlite3"),
    }
}

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_TZ = True
STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "UNAUTHENTICATED_USER": None,
}

FUELROUTE_GEOCODER_URL = os.environ.get(
    "FUELROUTE_GEOCODER_URL", "https://photon.komoot.io"
)
FUELROUTE_ROUTER_URL = os.environ.get(
    "FUELROUTE_ROUTER_URL", "https://routing.openstreetmap.de/routed-car"
)
FUELROUTE_USER_AGENT = os.environ.get(
    "FUELROUTE_USER_AGENT", "FuelRouteOptimizer/1.0 (local Django take-home demo)"
)
FUELROUTE_HTTP_TIMEOUT = float(os.environ.get("FUELROUTE_HTTP_TIMEOUT", "12"))
FUELROUTE_REQUEST_INTERVAL = float(os.environ.get("FUELROUTE_REQUEST_INTERVAL", "1"))
FUELROUTE_CORRIDOR_MILES = float(os.environ.get("FUELROUTE_CORRIDOR_MILES", "1"))
FUELROUTE_GEOCODE_TTL = 86400
FUELROUTE_ROUTE_TTL = 3600
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "fuelroute-provider",
        "OPTIONS": {"MAX_ENTRIES": 256},
    }
}

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "loggers": {
        "routes": {"handlers": ["console"], "level": "INFO", "propagate": False}
    },
}

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "APP_DIRS": True,
    }
]
