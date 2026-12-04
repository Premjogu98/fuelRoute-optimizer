import logging
from decimal import ROUND_HALF_UP, Decimal
from time import perf_counter

from django.conf import settings
from django.shortcuts import render
from django.urls import reverse
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import JSONParser
from rest_framework.response import Response

from routes.serializers import RouteRequest
from routes.services.optimizer import InfeasibleTrip, optimize
from routes.services.routing import RouteError, RouteProvider
from routes.services.spatial import POSITION_QUANTUM, get_station_index
from routes.services.types import CAPACITY, MPG, RANGE_MILES

logger = logging.getLogger(__name__)
CENTS = Decimal("0.01")


@api_view(["GET"])
def health(request):
    return Response({"status": "ok"})


def map_view(request):
    return render(request, "routes/map.html")


def route_data(start, finish, route):
    return {
        "start": {"label": start.label, "coordinates": start.point.coordinates()},
        "finish": {"label": finish.label, "coordinates": finish.point.coordinates()},
        "route": {
            "distance_miles": round(route.miles, 3),
            "duration_seconds": round(route.duration_seconds, 1),
            "geometry": {
                "type": "LineString",
                "coordinates": [p.coordinates() for p in route.points],
            },
            "source": "OSRM / OpenStreetMap",
        },
        "map": {"url": reverse("route-map"), "format": "GeoJSON"},
    }


def purchase_data(purchase):
    station = purchase.candidate.station
    return {
        "station_id": station.opis_id,
        "name": station.name,
        "address": station.address,
        "city": station.city,
        "state": station.state,
        "coordinates": station.point.coordinates(),
        "coordinate_source": station.source,
        "mile": round(float(purchase.candidate.mile), 3),
        "distance_from_route_miles": round(purchase.candidate.lateral_miles, 3),
        "price_per_gallon_usd": format(station.price, "f"),
        "gallons_purchased": round(float(purchase.gallons), 3),
        "arrival_gallons": round(float(purchase.arrival_gallons), 3),
        "departure_gallons": round(float(purchase.departure_gallons), 3),
        "cost_usd": str(purchase.cost.quantize(CENTS, rounding=ROUND_HALF_UP)),
    }


@api_view(["POST"])
@parser_classes([JSONParser])
def optimize_route(request):
    serializer = RouteRequest(data=request.data)
    if not serializer.is_valid():
        return Response(
            {
                "error": {
                    "code": "invalid_input",
                    "message": "Check the locations.",
                    "fields": serializer.errors,
                }
            },
            status=400,
        )

    started = perf_counter()
    optimizer_ms = 0.0
    spatial_ms = 0.0
    provider = RouteProvider()
    try:
        start = provider.geocode(serializer.validated_data["start"])
        query = serializer.validated_data["finish"]
        finish = (
            start
            if query == serializer.validated_data["start"]
            else provider.geocode(query)
        )
        route = provider.directions(start.point, finish.point)
        distance = Decimal(str(route.miles)).quantize(POSITION_QUANTUM)
        candidates = []
        coverage = None
        if distance > RANGE_MILES:
            stage = perf_counter()
            try:
                index = get_station_index()
                if index is None:
                    raise RouteError(
                        "station_catalog_unavailable",
                        "Import the station catalog to plan a trip that needs fuel.",
                        503,
                    )
                coverage = len(index.stations)
                candidates = index.along(route, settings.FUELROUTE_CORRIDOR_MILES)
            finally:
                spatial_ms = (perf_counter() - stage) * 1000

        stage = perf_counter()
        try:
            plan = optimize(distance, candidates)
        finally:
            optimizer_ms = (perf_counter() - stage) * 1000
        stops = [purchase_data(purchase) for purchase in plan.purchases]
        total_cost = sum((Decimal(stop["cost_usd"]) for stop in stops), Decimal("0.00"))
        result = {
            **route_data(start, finish, route),
            "vehicle": {
                "range_miles": int(RANGE_MILES),
                "miles_per_gallon": int(MPG),
                "tank_capacity_gallons": int(CAPACITY),
                "initial_gallons": int(CAPACITY),
            },
            "fuel": {
                "consumed_gallons": round(float(plan.consumed_gallons), 3),
                "purchased_gallons": round(float(plan.purchased_gallons), 3),
                "remaining_gallons": round(float(plan.remaining_gallons), 3),
                "total_cost_usd": str(total_cost),
                "stops": stops,
                "station_catalog_size": coverage,
                "candidate_positions": len(candidates),
                "corridor_miles": settings.FUELROUTE_CORRIDOR_MILES,
                "station_access_miles_included": False,
                "initial_fuel_cost_included": False,
            },
        }
        status = 200
    except RouteError as exc:
        result = {"error": {"code": exc.code, "message": str(exc)}}
        status = exc.status
    except InfeasibleTrip as exc:
        result = {
            **route_data(start, finish, route),
            "error": {
                "code": "no_feasible_fuel_plan",
                "message": str(exc),
                "from_mile": round(float(exc.from_mile), 3),
                "next_opportunity_mile": round(float(exc.to_mile), 3),
                "gap_miles": round(float(exc.to_mile - exc.from_mile), 3),
                "available_range_miles": round(float(exc.available_miles), 3),
                "station_catalog_size": coverage,
            },
        }
        status = 422

    elapsed = (perf_counter() - started) * 1000
    metrics = {
        "elapsed_ms": round(elapsed, 2),
        "station_search_ms": round(spatial_ms, 2),
        "optimization_ms": round(optimizer_ms, 2),
        "geocoding_calls": provider.calls["geocoding"],
        "routing_calls": provider.calls["routing"],
    }
    logger.info(
        "optimize_route status=%d elapsed_ms=%.2f spatial_ms=%.2f optimizer_ms=%.2f "
        "geocoding_calls=%d routing_calls=%d",
        status,
        elapsed,
        spatial_ms,
        optimizer_ms,
        provider.calls["geocoding"],
        provider.calls["routing"],
    )
    result["metrics"] = metrics
    response = Response(result, status=status)
    response["Server-Timing"] = (
        f"application;dur={elapsed:.2f}, stations;dur={spatial_ms:.2f}, optimizer;dur={optimizer_ms:.2f}"
    )
    return response
