import argparse
import csv
import json
import re
import sys
import unicodedata
from collections import defaultdict
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from pathlib import Path

from routes.services.types import Point

US_STATES = frozenset(
    "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS "
    "MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split()
)
CANADIAN_CODES = frozenset("AB BC MB NB NL NS NT NU ON PE QC SK YT".split())
FIELDS = (
    "OPIS Truckstop ID",
    "Truckstop Name",
    "Address",
    "City",
    "State",
    "Rack ID",
    "Retail Price",
)
CATALOG_FIELDS = {
    "opis_id",
    "name",
    "address",
    "city",
    "state",
    "price",
    "longitude",
    "latitude",
    "source",
}
PRICE_QUANTUM = Decimal("0.00000001")


@dataclass(frozen=True)
class PriceRow:
    opis_id: int
    name: str
    address: str
    city: str
    state: str
    price: Decimal


def checked_text(value, maximum):
    if not isinstance(value, str):
        raise ValueError("Expected text field.")
    cleaned = value.strip()
    if (
        not cleaned
        or len(cleaned) > maximum
        or cleaned.startswith(("=", "+", "-", "@"))
        or any(ord(char) < 32 or ord(char) == 127 for char in value)
    ):
        raise ValueError("Blank, oversized, or unsafe text field.")
    return cleaned


def checked_price(value):
    try:
        price = Decimal(value)
        if price.is_finite() and 0 < price < 10000:
            price = price.quantize(PRICE_QUANTUM)
            if price > 0:
                return price
    except (InvalidOperation, TypeError):
        pass
    raise ValueError("Expected a positive finite retail price.")


def read_prices(stream):
    reader = csv.DictReader(stream, strict=True)
    if tuple(reader.fieldnames or ()) != FIELDS:
        raise ValueError("The price CSV header does not match the verified attachment.")
    grouped = defaultdict(list)
    for row in reader:
        try:
            if None in row or any(value is None for value in row.values()):
                raise ValueError("Unexpected number of CSV fields.")
            opis_id = int(checked_text(row[FIELDS[0]], 10))
            name = checked_text(row[FIELDS[1]], 255)
            address = checked_text(row[FIELDS[2]], 255)
            city = checked_text(row[FIELDS[3]], 100)
            state = checked_text(row[FIELDS[4]], 2).upper()
            rack = int(checked_text(row[FIELDS[5]], 10))
            price = checked_price(row[FIELDS[6]])
            if not 0 < opis_id <= 2_147_483_647 or rack <= 0:
                raise ValueError("Invalid station or rack identifier.")
            if state not in (US_STATES | CANADIAN_CODES):
                raise ValueError("Unrecognized state or province code.")
            grouped[opis_id].append(
                PriceRow(opis_id, name, address, city, state, price)
            )
        except ValueError as exc:
            raise ValueError(f"Price CSV line {reader.line_num}: {exc}") from exc
    if not grouped:
        raise ValueError("The price CSV contains no stations.")
    return grouped


def normalize(text):
    text = unicodedata.normalize("NFKD", text.casefold())
    text = "".join(char for char in text if not unicodedata.combining(char))
    return re.sub(r"[^a-z0-9]+", "", text)


def location_key(name, city, state):
    return normalize(name), normalize(city), state


def branch_key(name, city, state, branch=None):
    normalized = normalize(name)
    if normalized.startswith("loves"):
        brand = "loves"
    elif normalized.startswith(("pilot", "flyingj")):
        brand = "pilot-flyingj"
    elif normalized.startswith(("petro", "travelcentersofamerica")) or re.match(
        r"^TA\b", name, re.IGNORECASE
    ):
        brand = "ta-petro"
    else:
        brand = next(
            (
                prefix
                for prefix in (
                    "kwiktrip",
                    "kwikstar",
                    "circlek",
                    "maverik",
                    "roadranger",
                    "allsups",
                    "speedway",
                    "caseys",
                    "chevron",
                )
                if normalized.startswith(prefix)
            ),
            None,
        )
        if brand is None:
            return None
    number = re.search(r"#\s*0*(\d+)", name) if branch is None else None
    branch = int(number[1]) if number else branch
    if branch:
        return brand, int(branch), normalize(city), state
    return None


def donor_csv_rows(reader, filename):
    while True:
        try:
            row = next(reader)
        except StopIteration:
            return
        except csv.Error:
            print(
                f"Skipped malformed record in {filename} near line {reader.reader.line_num}.",
                file=sys.stderr,
            )
            continue
        extras = row.pop(None, ())
        if not any(extras) and all(value is not None for value in row.values()):
            yield row


def donor_records(bts_paths, chain_paths):
    for path in bts_paths:
        with path.open(encoding="utf-8") as stream:
            data = json.load(stream)
        if data.get("type") != "FeatureCollection":
            raise ValueError(f"{path.name} is not an NTAD GeoJSON FeatureCollection.")
        for feature in data["features"]:
            properties = feature["properties"]
            geometry = feature.get("geometry")
            name = properties.get("nhs_rest_stop")
            city = properties.get("municipality")
            state = properties.get("state")
            if (
                name
                and city
                and state in US_STATES
                and geometry
                and geometry["type"] == "Point"
            ):
                point = Point(*geometry["coordinates"])
                yield (
                    name,
                    city,
                    state,
                    None,
                    point,
                    "USDOT BTS NTAD Truck Stop Parking",
                )

    for path in chain_paths:
        with path.open(encoding="utf-8-sig", newline="") as stream:
            reader = csv.DictReader(stream, strict=True)
            if "Store#" in (reader.fieldnames or ()):
                id_field, state_field = "Store#", "State/Province"
            else:
                id_field, state_field = "Store_ID", "State"
            required = {id_field, "Name", "City", state_field, "Latitude", "Longitude"}
            if not required.issubset(reader.fieldnames or ()):
                raise ValueError(
                    f"{path.name} does not have the supported MIT chain columns."
                )
            for row in donor_csv_rows(reader, path.name):
                state = row[state_field]
                if state not in US_STATES or not row["City"] or not row["Name"]:
                    continue
                if not (row["Longitude"] and row["Latitude"]):
                    continue
                branch = int(row[id_field]) if row[id_field].isdigit() else None
                point = Point(float(row["Longitude"]), float(row["Latitude"]))
                yield (
                    row["Name"],
                    row["City"],
                    state,
                    branch,
                    point,
                    "MIT HSCL truckstop-resilience",
                )


def read_reviews(path):
    if path is None:
        return {}
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, strict=True)
        if set(reader.fieldnames or ()) != {
            "opis_id",
            "latitude",
            "longitude",
            "source",
        }:
            raise ValueError("Reviewed coordinate file has an unexpected header.")
        results = {}
        for row in reader:
            ident = int(row["opis_id"])
            if ident in results:
                raise ValueError(f"Reviewed coordinates repeat station ID {ident}.")
            results[ident] = (
                Point(float(row["longitude"]), float(row["latitude"])),
                checked_text(row["source"], 200),
            )
        return results


def operator_branch_locations(paths):
    locations = defaultdict(set)
    for path in paths:
        with path.open(encoding="utf-8") as stream:
            data = json.load(stream)
        if data.get("type") != "FeatureCollection":
            raise ValueError(f"{path.name} is not a GeoJSON FeatureCollection.")
        for feature in data["features"]:
            properties = feature["properties"]
            geometry = feature.get("geometry")
            state = properties.get("addr:state")
            city = properties.get("addr:city")
            name = properties.get("name")
            ref = str(properties.get("ref", "")).removesuffix("_fuel")
            if (
                properties.get("addr:country") != "US"
                or state not in US_STATES
                or not city
                or not name
                or not ref.isascii()
                or not ref.isdigit()
                or not geometry
                or geometry.get("type") != "Point"
            ):
                continue
            key = branch_key(name, city, state, int(ref))
            if key is not None:
                point = Point(*geometry["coordinates"])
                if point != Point(0, 0):
                    locations[key].add((point, f"All the Places: {path.stem}"))
    return locations


def prepare_catalog(grouped, records, reviews, operator_locations=None):
    exact_locations = defaultdict(set)
    branch_locations = defaultdict(set)
    for name, city, state, branch, point, source in records:
        exact_locations[location_key(name, city, state)].add((point, source))
        key = branch_key(name, city, state, branch)
        if key:
            branch_locations[key].add((point, source))

    catalog = []
    operator_locations = operator_locations or {}
    stats = dict(station_ids=len(grouped), us_ids=0, price_conflicts=0, unresolved=0)
    if reviews.keys() - grouped.keys():
        raise ValueError(
            "Reviewed coordinate file contains IDs absent from the price file."
        )
    for ident, rows in sorted(grouped.items()):
        if (
            len(
                {
                    (normalize(row.address), normalize(row.city), row.state)
                    for row in rows
                }
            )
            != 1
        ):
            raise ValueError(f"Station ID {ident} has conflicting locations.")
        if rows[0].state not in US_STATES:
            continue
        stats["us_ids"] += 1
        prices = sorted({row.price for row in rows})
        price = prices[(len(prices) - 1) // 2]
        stats["price_conflicts"] += prices[0] != prices[-1]
        branches = set()
        exact = set()
        operator_matches = set()
        for row in rows:
            key = branch_key(row.name, row.city, row.state)
            operator_matches.update(operator_locations.get(key, ()))
            branches.update(branch_locations.get(key, ()))
            exact.update(
                exact_locations.get(location_key(row.name, row.city, row.state), ())
            )
        matches = operator_matches or branches or exact
        points = {point for point, _ in matches}
        match = reviews.get(ident)
        if match is None and len(points) == 1:
            match = min(matches, key=lambda item: item[1])
        if match is None:
            stats["unresolved"] += 1
            continue
        point, source = match
        row = min(
            rows, key=lambda row: (row.name.casefold(), row.name, row.address, row.city)
        )
        catalog.append(
            {
                "opis_id": ident,
                "name": row.name,
                "address": row.address,
                "city": row.city,
                "state": row.state,
                "price": str(price),
                "longitude": point.longitude,
                "latitude": point.latitude,
                "source": source,
            }
        )
    stats["matched"] = len(catalog)
    return catalog, stats


def main():
    parser = argparse.ArgumentParser(
        description="Join private fuel prices to reviewed station coordinates."
    )
    parser.add_argument("prices", type=Path)
    parser.add_argument("--bts", type=Path, action="append", default=[])
    parser.add_argument("--chain", type=Path, action="append", default=[])
    parser.add_argument("--reviewed", type=Path)
    parser.add_argument("--places", type=Path, nargs="+", default=[])
    args = parser.parse_args()
    try:
        with args.prices.open(encoding="utf-8-sig", newline="") as stream:
            grouped = read_prices(stream)
        catalog, stats = prepare_catalog(
            grouped,
            donor_records(args.bts, args.chain),
            read_reviews(args.reviewed),
            operator_branch_locations(args.places),
        )
        if not catalog:
            raise ValueError("No station coordinates matched.")
    except (OSError, ValueError, csv.Error, KeyError, TypeError) as exc:
        parser.exit(1, f"Station preparation failed: {exc}\n")
    json.dump(catalog, sys.stdout, separators=(",", ":"), allow_nan=False)
    print(json.dumps(stats, sort_keys=True), file=sys.stderr)


if __name__ == "__main__":
    main()
