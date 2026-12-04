import hashlib
import json
import math
import time
from dataclasses import dataclass
from http.client import HTTPException
from threading import Lock
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from django.conf import settings
from django.core.cache import cache

from routes.services.types import METRES_PER_MILE, Point

MAX_JSON_BYTES = 16 * 1024 * 1024
_provider_locks = {"geocoding": Lock(), "routing": Lock()}
_last_request = {"geocoding": -math.inf, "routing": -math.inf}


class RouteError(Exception):
    def __init__(self, code, message, status):
        super().__init__(message)
        self.code = code
        self.status = status


@dataclass(frozen=True)
class Place:
    label: str
    point: Point


@dataclass(frozen=True)
class DrivingRoute:
    points: tuple[Point, ...]
    miles: float
    duration_seconds: float


class RouteProvider:
    def __init__(self):
        self.calls = {"geocoding": 0, "routing": 0}

    def json(self, url, kind):
        request = Request(
            url,
            headers={
                "User-Agent": settings.FUELROUTE_USER_AGENT,
                "Accept": "application/json",
            },
        )
        with _provider_locks[kind]:
            delay = settings.FUELROUTE_REQUEST_INTERVAL - (
                time.monotonic() - _last_request[kind]
            )
            if delay > 0:
                time.sleep(delay)
            _last_request[kind] = time.monotonic()
            self.calls[kind] += 1
            try:
                try:
                    response = urlopen(request, timeout=settings.FUELROUTE_HTTP_TIMEOUT)
                except HTTPError as exc:
                    response = exc
                with response:
                    if isinstance(response, HTTPError):
                        if response.code in (429, 503):
                            raise RouteError(
                                "provider_unavailable",
                                f"The {kind} provider is busy.",
                                503,
                            ) from response
                        if kind != "routing" or response.code != 400:
                            raise RouteError(
                                "provider_error", f"The {kind} provider failed.", 502
                            ) from response
                    raw = response.read(MAX_JSON_BYTES + 1)
            except TimeoutError as exc:
                raise RouteError(
                    "provider_timeout", f"The {kind} provider timed out.", 504
                ) from exc
            except (URLError, OSError) as exc:
                if isinstance(getattr(exc, "reason", None), TimeoutError):
                    raise RouteError(
                        "provider_timeout", f"The {kind} provider timed out.", 504
                    ) from exc
                raise RouteError(
                    "provider_unavailable", f"The {kind} provider is unavailable.", 503
                ) from exc
            except HTTPException as exc:
                raise RouteError(
                    "provider_response",
                    f"The {kind} provider returned an incomplete or invalid HTTP response.",
                    502,
                ) from exc
        try:
            if len(raw) <= MAX_JSON_BYTES:
                data = json.loads(raw)
                if isinstance(data, dict):
                    return data
        except (ValueError, UnicodeError):
            pass
        raise RouteError(
            "provider_response", f"The {kind} provider returned invalid JSON.", 502
        )

    def geocode(self, location):
        search = urlencode({"q": location, "lang": "en", "limit": 1})
        url = f"{settings.FUELROUTE_GEOCODER_URL.rstrip('/')}/api?{search}"
        cache_key = "geocode:" + hashlib.sha256(url.encode()).hexdigest()
        cached = cache.get(cache_key)
        if cached is not None:
            return cached
        data = self.json(url, "geocoding")
        try:
            features = data["features"]
            if not isinstance(features, list):
                raise ValueError("Expected geocoded features.")
            if not features:
                raise RouteError(
                    "location_not_found", f"No location matched {location!r}.", 422
                )
            hit = features[0]
            properties = hit["properties"]
            country = properties["countrycode"]
            if not isinstance(country, str) or len(country) != 2:
                raise ValueError("No valid geocoding country code.")
            if country.upper() != "US":
                raise RouteError(
                    "outside_usa", f"{location!r} resolved outside the USA.", 422
                )
            if hit["geometry"]["type"] != "Point":
                raise ValueError("Expected point geometry.")
            point = Point(*hit["geometry"]["coordinates"])
            parts = [
                properties.get(key) for key in ("name", "city", "state", "country")
            ]
            place = Place(
                ", ".join(dict.fromkeys(part for part in parts if part)) or location,
                point,
            )
        except (TypeError, ValueError, KeyError, IndexError) as exc:
            raise RouteError(
                "provider_response", "The geocoder returned an invalid location.", 502
            ) from exc
        cache.set(cache_key, place, settings.FUELROUTE_GEOCODE_TTL)
        return place

    def directions(self, start, finish):
        if start == finish:
            return DrivingRoute((start, finish), 0.0, 0.0)
        coordinates = ";".join(
            f"{p.longitude:.7f},{p.latitude:.7f}" for p in (start, finish)
        )
        query = urlencode(
            {
                "overview": "full",
                "geometries": "geojson",
                "alternatives": "false",
                "steps": "false",
            }
        )
        url = f"{settings.FUELROUTE_ROUTER_URL.rstrip('/')}/route/v1/driving/{coordinates}?{query}"
        cache_key = "directions:" + hashlib.sha256(url.encode()).hexdigest()
        cached = cache.get(cache_key)
        if cached is not None:
            return cached
        data = self.json(url, "routing")
        if data.get("code") in ("NoRoute", "NoSegment"):
            raise RouteError(
                "no_route", "The provider could not find a drivable route.", 422
            )
        try:
            if data["code"] != "Ok":
                raise ValueError("Unexpected routing response.")
            route = data["routes"][0]
            miles = float(route["distance"]) / METRES_PER_MILE
            duration = float(route["duration"])
            geometry = route["geometry"]
            points = tuple(Point(*pair) for pair in geometry["coordinates"])
            if (
                geometry["type"] != "LineString"
                or len(points) < 2
                or not math.isfinite(miles)
                or not math.isfinite(duration)
                or miles < 0
                or duration < 0
                or (miles > 0 and all(point == points[0] for point in points))
            ):
                raise ValueError("Invalid directions geometry or totals.")
        except (KeyError, TypeError, ValueError, IndexError) as exc:
            raise RouteError(
                "provider_response", "The router returned invalid directions.", 502
            ) from exc
        result = DrivingRoute(points, miles, duration)
        cache.set(cache_key, result, settings.FUELROUTE_ROUTE_TTL)
        return result
