import io
import json
from http.client import IncompleteRead
from unittest.mock import patch
from urllib.error import HTTPError
from uuid import uuid4

from django.contrib.staticfiles import finders
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.urls import reverse
from rest_framework.test import APIClient

from routes.models import FuelStation, StationCatalog


def place(name, longitude, country="US"):
    return {
        "features": [
            {
                "properties": {"name": name, "countrycode": country},
                "geometry": {"type": "Point", "coordinates": [longitude, 40]},
            }
        ]
    }


def directions(miles):
    return {
        "code": "Ok",
        "routes": [
            {
                "distance": miles * 1609.344,
                "duration": 36000,
                "geometry": {
                    "type": "LineString",
                    "coordinates": [[-100, 40], [-80, 40]],
                },
            }
        ],
    }


def response(body):
    return io.BytesIO(json.dumps(body).encode())


@override_settings(FUELROUTE_REQUEST_INTERVAL=0)
class RouteAPITests(TestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.client = APIClient()
        self.url = reverse("optimize-route")
        self.trip = {"start": "Starting city", "finish": "Ending city"}

    def post(self, data=None):
        return self.client.post(
            self.url, self.trip if data is None else data, format="json"
        )

    def load_stations(self, stations):
        StationCatalog.objects.create(pk=1, revision=uuid4())
        for ident, lon, price in stations:
            FuelStation.objects.create(
                opis_id=ident,
                name=f"Synthetic stop {ident}",
                state="KS",
                city="Test City",
                address="Fixture Road",
                price=price,
                longitude=lon,
                latitude=40.0,
                source="test",
            )

    @patch("routes.services.routing.urlopen")
    def test_short_trip_needs_no_catalog_and_warm_route_makes_no_remote_calls(
        self, transport
    ):
        transport.side_effect = [
            response(place("Start", -100)),
            response(place("Finish", -80)),
            response(directions(350)),
        ]
        first = self.post()
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(first.data["fuel"]["remaining_gallons"], 15.0)
        self.assertEqual(first.data["fuel"]["total_cost_usd"], "0.00")
        self.assertEqual(first.data["fuel"]["stops"], [])
        self.assertEqual(first.data["metrics"]["geocoding_calls"], 2)
        self.assertEqual(first.data["metrics"]["routing_calls"], 1)
        self.assertEqual(first.data["route"]["geometry"]["type"], "LineString")
        self.assertIn("optimizer", first.headers["Server-Timing"])
        second = self.post()
        self.assertEqual(second.status_code, 200, second.data)
        self.assertEqual(second.data["metrics"]["geocoding_calls"], 0)
        self.assertEqual(second.data["metrics"]["routing_calls"], 0)
        self.assertEqual(transport.call_count, 3)

    @patch("routes.services.routing.urlopen")
    def test_long_trip_returns_multiple_purchases(self, transport):
        self.load_stations([(1, -93.33333333, "2.00"), (2, -86.66666667, "3.00")])
        transport.side_effect = [
            response(place("Start", -100)),
            response(place("Finish", -80)),
            response(directions(1200)),
        ]
        result = self.post()
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(
            [stop["station_id"] for stop in result.data["fuel"]["stops"]], [1, 2]
        )
        self.assertEqual(result.data["fuel"]["total_cost_usd"], "170.00")
        self.assertEqual(result.data["fuel"]["purchased_gallons"], 70.0)

    @patch("routes.services.routing.urlopen")
    def test_invalid_input_and_non_us(self, transport):
        for data in (
            {},
            {"start": "", "finish": "End"},
            {"start": 123, "finish": "End"},
        ):
            with self.subTest(data=data):
                result = self.post(data)
                self.assertEqual(result.status_code, 400)
                self.assertEqual(result.data["error"]["code"], "invalid_input")
        transport.assert_not_called()
        transport.return_value = response(place("Toronto", -79, "CA"))
        result = self.post({"start": "Toronto, Ontario", "finish": "Buffalo, NY"})
        self.assertEqual(result.status_code, 422, result.data)
        self.assertEqual(result.data["error"]["code"], "outside_usa")
        self.assertEqual(transport.call_count, 1)

    @patch("routes.services.routing.urlopen")
    def test_empty_geocoding_result_and_timeout(self, transport):
        transport.return_value = response({"features": []})
        result = self.post()
        self.assertEqual(result.data["error"]["code"], "location_not_found")
        transport.side_effect = TimeoutError()
        result = self.post()
        self.assertEqual(result.status_code, 504)
        self.assertEqual(result.data["error"]["code"], "provider_timeout")

    @patch("routes.services.routing.urlopen")
    def test_route_provider_failure_and_no_route_error(self, transport):
        transport.side_effect = [
            response(place("Start", -100)),
            response(place("Finish", -80)),
            HTTPError(
                "https://example.invalid",
                400,
                "No route",
                None,
                response({"code": "NoRoute"}),
            ),
        ]
        result = self.post()
        self.assertEqual(result.status_code, 422, result.data)
        self.assertEqual(result.data["error"]["code"], "no_route")

        transport.side_effect = HTTPError(
            "https://example.invalid", 503, "Down", None, None
        )
        result = self.post()
        self.assertEqual(result.status_code, 503, result.data)
        self.assertEqual(result.data["error"]["code"], "provider_unavailable")

    @patch("routes.services.routing.urlopen")
    def test_truncated_provider_response(self, transport):
        transport.side_effect = IncompleteRead(b'{"features":')
        result = self.post()
        self.assertEqual(result.status_code, 502)
        self.assertEqual(result.data["error"]["code"], "provider_response")

    @patch("routes.services.routing.urlopen")
    def test_timeout_reading_router_error_body(self, transport):
        body = response({"code": "NoRoute"})
        with patch.object(body, "read", side_effect=TimeoutError):
            error = HTTPError("https://example.invalid", 400, "No route", None, body)
            transport.side_effect = [
                response(place("Start", -100)),
                response(place("Finish", -80)),
                error,
            ]
            result = self.post()
        self.assertEqual(result.status_code, 504)
        self.assertEqual(result.data["error"]["code"], "provider_timeout")

    @patch("routes.services.routing.urlopen")
    def test_missing_catalog_and_insufficient_coverage(self, transport):
        transport.side_effect = [
            response(place("Start", -100)),
            response(place("Finish", -80)),
            response(directions(950)),
        ]
        result = self.post()
        self.assertEqual(result.status_code, 503, result.data)
        self.assertEqual(result.data["error"]["code"], "station_catalog_unavailable")
        self.load_stations([(1, -84, "3.50")])
        result = self.post()
        self.assertEqual(result.status_code, 422, result.data)
        self.assertEqual(result.data["error"]["code"], "no_feasible_fuel_plan")
        self.assertEqual(result.data["error"]["available_range_miles"], 500)
        self.assertEqual(result.data["error"]["gap_miles"], 760)
        self.assertEqual(result.data["route"]["geometry"]["type"], "LineString")
        self.assertNotIn("fuel", result.data)

    def test_map_template_and_static_assets(self):
        result = self.client.get(reverse("route-map"))
        self.assertContains(result, 'id="route-form"')
        self.assertTrue(finders.find("routes/map.js"))
        self.assertTrue(finders.find("routes/map.css"))
