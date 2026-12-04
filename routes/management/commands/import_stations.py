import argparse
import json
from uuid import uuid4

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from routes.models import FuelStation, StationCatalog
from routes.services.station_data import (
    CATALOG_FIELDS,
    US_STATES,
    checked_price,
    checked_text,
)
from routes.services.types import Point


class Command(BaseCommand):
    help = "Atomically replace the private station catalog with a validated prepared JSON file."

    def add_arguments(self, parser):
        parser.add_argument("catalog", type=argparse.FileType("r", encoding="utf-8"))

    def handle(self, *args, **options):
        try:
            rows = json.load(options["catalog"])
            if not isinstance(rows, list) or not rows:
                raise ValueError("Expected a nonempty list of stations.")
            stations = [self.station(row) for row in rows]
            if len({station.pk for station in stations}) != len(stations):
                raise ValueError("Catalog contains repeated station IDs.")
        except (ValueError, TypeError) as exc:
            raise CommandError(f"Invalid station catalog: {exc}") from exc
        with transaction.atomic():
            FuelStation.objects.all().delete()
            FuelStation.objects.bulk_create(stations)
            StationCatalog.objects.update_or_create(
                pk=1, defaults={"revision": uuid4()}
            )
        self.stdout.write(f"Loaded {len(stations)} stations.")

    @staticmethod
    def station(row):
        if not isinstance(row, dict) or set(row) != CATALOG_FIELDS:
            raise ValueError("Station fields do not match the prepared catalog schema.")
        ident = row["opis_id"]
        if type(ident) is not int or not 0 < ident <= 2_147_483_647:
            raise ValueError("Invalid station identifier.")
        state = checked_text(row["state"], 2)
        if state not in US_STATES:
            raise ValueError("Invalid US state.")
        if any(
            type(row[field]) not in (float, int) for field in ("longitude", "latitude")
        ):
            raise ValueError("Coordinates must be numeric.")
        point = Point(row["longitude"], row["latitude"])
        return FuelStation(
            opis_id=ident,
            state=state,
            longitude=point.longitude,
            latitude=point.latitude,
            price=checked_price(row["price"]),
            name=checked_text(row["name"], 255),
            address=checked_text(row["address"], 255),
            city=checked_text(row["city"], 100),
            source=checked_text(row["source"], 200),
        )
