import csv
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import SimpleTestCase, TestCase

from routes.models import FuelStation, StationCatalog
from routes.services.spatial import get_station_index
from routes.services.station_data import (
    FIELDS,
    operator_branch_locations,
    prepare_catalog,
    read_prices,
)
from routes.services.types import Point


def price_fixture(*rows):
    stream = io.StringIO(newline="")
    writer = csv.writer(stream)
    writer.writerow(FIELDS)
    writer.writerows(rows)
    stream.seek(0)
    return stream


def station_row(ident, *, price="3.75", longitude=-96.5):
    return {
        "opis_id": ident,
        "name": "Synthetic stop",
        "city": "Test City",
        "state": "KS",
        "address": "Test address",
        "price": price,
        "longitude": longitude,
        "latitude": 40.0,
        "source": "Test coordinate",
    }


class StationDataTests(SimpleTestCase):
    def test_operator_coordinates_require_matching_branch_city_and_state(self):
        grouped = read_prices(
            price_fixture(
                ["1", "KWIK TRIP #007", "Test road", "Test City", "WI", "1", "3.25"],
                ["2", "KWIK TRIP #007", "Other road", "Other City", "WI", "1", "3.25"],
            )
        )
        feature = {
            "properties": {
                "name": "Kwik Trip",
                "addr:city": "TEST CITY",
                "addr:state": "WI",
                "addr:country": "US",
                "ref": "007",
            },
            "geometry": {"type": "Point", "coordinates": [-89.0, 43.0]},
        }
        old_donor = ("Kwik Trip", "Test City", "WI", 7, Point(-88, 43), "Test donor")
        with TemporaryDirectory() as directory:
            source = Path(directory, "operator.geojson")
            source.write_text(
                json.dumps({"type": "FeatureCollection", "features": [feature]})
            )
            catalog, stats = prepare_catalog(
                grouped, [old_donor], {}, operator_branch_locations([source])
            )
        self.assertEqual(stats["matched"], 1)
        self.assertEqual(catalog[0]["opis_id"], 1)
        self.assertEqual(catalog[0]["price"], "3.25000000")
        self.assertEqual(catalog[0]["longitude"], -89)

    def test_duplicate_price_and_real_coordinate_donor_are_selected(self):
        grouped = read_prices(
            price_fixture(
                ["10", "PILOT #009", "I-80, EXIT 10", "Test City", "KS", "3", "3.295"],
                [
                    "10",
                    "Pilot Travel Center #9",
                    "I-80, EXIT 10",
                    "Test City",
                    "KS",
                    "3",
                    "4.195",
                ],
                ["11", "Unmatched", "US-10", "Test City", "KS", "3", "2.50"],
                ["12", "Canadian", "US-10", "Test City", "ON", "3", "2.50"],
            )
        )
        donor = (
            "Pilot Travel Center",
            "Test City",
            "KS",
            9,
            Point(-95, 40),
            "Test donor",
        )
        catalog, stats = prepare_catalog(grouped, [donor], {})
        self.assertEqual(len(catalog), 1)
        self.assertEqual(catalog[0]["price"], "3.29500000")
        self.assertEqual(catalog[0]["longitude"], -95)
        self.assertEqual(
            stats,
            dict(station_ids=3, us_ids=2, price_conflicts=1, unresolved=1, matched=1),
        )

    def test_prices_reject_empty_csv_missing_field_unsafe_name_and_bad_price(self):
        invalid = [
            price_fixture(),
            price_fixture(["1", "Bad", "A", "City", "KS", "2"]),
            price_fixture(["1", "=formula", "A", "City", "KS", "2", "3"]),
            price_fixture(["1", "Bad", "A", "City", "KS", "2", "NaN"]),
            io.StringIO("error,wrong,header\n"),
        ]
        for stream in invalid:
            with self.subTest(input=stream.getvalue()), self.assertRaises(ValueError):
                read_prices(stream)

    def test_ambiguous_donor_does_not_make_up_coordinates(self):
        grouped = read_prices(price_fixture(["1", "Stop", "A", "City", "KS", "1", "3"]))
        records = [
            ("Stop", "City", "KS", None, Point(-95, 40), "A"),
            ("Stop", "City", "KS", None, Point(-96, 40), "B"),
        ]
        catalog, stats = prepare_catalog(grouped, records, {})
        self.assertEqual(catalog, [])
        self.assertEqual(stats["unresolved"], 1)


class StationImportTests(TestCase):
    def import_rows(self, rows):
        with TemporaryDirectory() as directory:
            filename = Path(directory, "stations.json")
            filename.write_text(json.dumps(rows), encoding="utf-8")
            call_command("import_stations", str(filename), stdout=io.StringIO())

    def test_import_replaces_catalog_and_rebuilds_index_on_revision(self):
        self.import_rows([station_row(1)])
        previous = StationCatalog.objects.get(pk=1).revision
        self.assertEqual(get_station_index().stations[0].opis_id, 1)
        with self.assertRaises(CommandError):
            self.import_rows([station_row(2), station_row(2, price="NaN")])
        self.assertEqual(StationCatalog.objects.get(pk=1).revision, previous)
        self.assertEqual(list(FuelStation.objects.values_list("pk", flat=True)), [1])
        self.import_rows([station_row(2)])
        self.assertNotEqual(StationCatalog.objects.get(pk=1).revision, previous)
        self.assertEqual(get_station_index().stations[0].opis_id, 2)
