import math
from collections import defaultdict
from decimal import Decimal
from threading import Lock

import numpy as np
from django.db import transaction
from shapely import STRtree, box, points

from routes.models import FuelStation, StationCatalog
from routes.services.types import Candidate, Point, Station

EARTH_RADIUS_MILES = 3958.7613
MILES_PER_DEGREE = math.radians(1) * EARTH_RADIUS_MILES
POSITION_QUANTUM = Decimal("0.000001")
_catalog_lock = Lock()
_catalog_revision = None
_station_index = None


def haversine(start, finish):
    a, b = math.radians(start.latitude), math.radians(finish.latitude)
    lat = (b - a) / 2
    lon = math.radians(finish.longitude - start.longitude) / 2
    term = math.sin(lat) ** 2 + math.cos(a) * math.cos(b) * math.sin(lon) ** 2
    return 2 * EARTH_RADIUS_MILES * math.asin(math.sqrt(min(1.0, term)))


def projection(origin, target, station):
    scale = math.cos(math.radians((origin.latitude + target.latitude) / 2))
    dx = (target.longitude - origin.longitude) * scale
    dy = target.latitude - origin.latitude
    x = (station.longitude - origin.longitude) * scale
    y = station.latitude - origin.latitude
    length_squared = dx * dx + dy * dy
    fraction = (
        max(0.0, min(1.0, (x * dx + y * dy) / length_squared))
        if length_squared
        else 0.0
    )
    closest = Point(
        origin.longitude + fraction * (target.longitude - origin.longitude),
        origin.latitude + fraction * (target.latitude - origin.latitude),
    )
    return fraction, haversine(closest, station)


class StationIndex:
    def __init__(self, stations):
        self.stations = tuple(stations)
        coordinates = [station.point.coordinates() for station in self.stations]
        self.tree = STRtree(points(coordinates) if coordinates else [])

    def along(self, route, corridor_miles):
        if not self.stations or route.miles == 0:
            return []
        route_x = np.fromiter(
            (p.longitude for p in route.points), dtype=float, count=len(route.points)
        )
        route_y = np.fromiter(
            (p.latitude for p in route.points), dtype=float, count=len(route.points)
        )
        latitudes = np.radians(route_y)
        half_latitudes = np.diff(latitudes) / 2
        half_longitudes = np.radians(np.diff(route_x)) / 2
        cosines = np.cos(latitudes)
        terms = (
            np.sin(half_latitudes) ** 2
            + cosines[:-1] * cosines[1:] * np.sin(half_longitudes) ** 2
        )
        lengths = 2 * EARTH_RADIUS_MILES * np.arcsin(np.sqrt(np.clip(terms, 0, 1)))
        cumulative = np.concatenate(([0.0], np.cumsum(lengths)))
        if not cumulative[-1]:
            return []
        scale = route.miles / cumulative[-1]

        lat_margin = corridor_miles / MILES_PER_DEGREE
        max_lat = np.maximum(np.abs(route_y[:-1]), np.abs(route_y[1:]))
        lon_margin = lat_margin / np.maximum(
            np.cos(np.radians(max_lat + lat_margin)), 1e-6
        )
        windows = box(
            np.minimum(route_x[:-1], route_x[1:]) - lon_margin,
            np.minimum(route_y[:-1], route_y[1:]) - lat_margin,
            np.maximum(route_x[:-1], route_x[1:]) + lon_margin,
            np.maximum(route_y[:-1], route_y[1:]) + lat_margin,
        )
        segment_indices, station_indices = self.tree.query(windows)
        matches = defaultdict(list)
        for segment, ident in zip(segment_indices, station_indices, strict=True):
            station = self.stations[ident]
            fraction, lateral = projection(
                route.points[segment], route.points[segment + 1], station.point
            )
            if lateral <= corridor_miles:
                mile = (cumulative[segment] + fraction * lengths[segment]) * scale
                matches[ident].append((segment, lateral, float(mile)))

        candidates = []
        route_end = Decimal(str(route.miles)).quantize(POSITION_QUANTUM)
        for ident, passages in matches.items():
            passages.sort()
            nearest = passages[0]
            previous = passages[0][0]
            for passage in passages[1:]:
                shared_vertex = route.points[passage[0]]
                if (
                    passage[0] > previous + 1
                    or haversine(self.stations[ident].point, shared_vertex)
                    > corridor_miles
                ):
                    self.add_candidate(candidates, ident, nearest, route_end)
                    nearest = passage
                elif passage[1:] < nearest[1:]:
                    nearest = passage
                previous = passage[0]
            self.add_candidate(candidates, ident, nearest, route_end)
        return candidates

    def add_candidate(self, candidates, ident, passage, route_end):
        _, lateral, mile = passage
        position = min(route_end, Decimal(str(mile)).quantize(POSITION_QUANTUM))
        if position < route_end:
            candidates.append(Candidate(self.stations[ident], position, lateral))


def get_station_index():
    global _catalog_revision, _station_index
    with _catalog_lock, transaction.atomic():
        revision = (
            StationCatalog.objects.filter(pk=1)
            .values_list("revision", flat=True)
            .first()
        )
        if revision is None:
            return None
        if _station_index is not None and revision == _catalog_revision:
            return _station_index
        stations = (
            Station(
                row.opis_id,
                row.name,
                row.address,
                row.city,
                row.state,
                row.price,
                Point(row.longitude, row.latitude),
                row.source,
            )
            for row in FuelStation.objects.order_by("opis_id").iterator()
        )
        _station_index = StationIndex(stations)
        _catalog_revision = revision
        return _station_index
