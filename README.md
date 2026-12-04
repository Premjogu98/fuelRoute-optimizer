# FuelRoute Optimizer

FuelRoute Optimizer finds where to buy fuel and how much to buy at each stop on a US driving route. The Django 6.1 API returns the route as GeoJSON, an itemized fuel plan, and the trip’s fuel cost. A Leaflet map shows the route and selected stations.

The vehicle starts with a **50-gallon tank**, gets **10 miles per gallon**, and can travel **500 miles** on a full tank. Trip cost covers fuel bought along the way.

## Quick start

Run these commands from the repository root with Docker Engine and Docker Compose installed.

```bash
test -f .env || cp .env.example .env
docker compose up --build -d
curl -fsS http://127.0.0.1:8000/api/v1/health/
```

Open [the local map](http://127.0.0.1:8000/) or import the [Postman collection](docs/FuelRoute.postman_collection.json). Try **Los Angeles, California → San Diego, California** first. This trip fits on the starting tank and runs without a station catalog.

Set `FUELROUTE_PORT` in `.env` if port 8000 is occupied. Use the same port in your browser, API requests, and Postman’s `baseUrl`. Docker applies migrations at startup and stores the station catalog in a named SQLite volume. Run `docker compose down` to stop the app.

## Load the fuel-price catalog

Place Spotter’s `fuel-prices-for-be-assessment.csv` in `data/private/`. Git and the Docker build exclude this directory. Use Python 3.12 for the host-side data commands. If you use virtualenvwrapper, activate your environment first with `workon env`.

```bash
umask 077
python3 scripts/fetch_coordinate_sources.py data/private
python3 -m routes.services.station_data data/private/fuel-prices-for-be-assessment.csv \
  --bts data/private/bts-0.json --bts data/private/bts-1.json \
  --chain data/private/mit-loves.csv --chain data/private/mit-pilot.csv \
  --places data/private/*.geojson \
  > data/private/prepared.json
docker compose run --rm -T web python manage.py import_stations - \
  < data/private/prepared.json
```

The CSV contains fuel prices and station identifiers. The importer joins them to published coordinates and skips stations with ambiguous or missing matches. When an ID has several prices, it uses the lower median of the distinct prices. To add a confirmed location, pass `--reviewed path/to/reviewed.csv` with the columns `opis_id,latitude,longitude,source`. [All the Places](https://github.com/alltheplaces/alltheplaces/blob/master/API.md) · [USDOT truck parking inventory](https://catalog.data.gov/dataset/truck-stop-parking) · [MIT coordinate data](https://github.com/MIT-HSCL/truckstop-resilience)

The verified import matched **1,913 of 6,626 US station IDs**. Try **Los Angeles, California → New York, New York** to see a trip with multiple fuel stops.

## API

| Method | Path | Response |
| --- | --- | --- |
| GET | `/api/v1/health/` | Service status |
| POST | `/api/v1/optimize-route/` | Driving route, fuel purchases, and request timings |
| GET | `/` | Interactive map |

Send `start` and `finish` as US location strings. Include the state to help resolve cities with the same name.

```bash
curl -fsS http://127.0.0.1:8000/api/v1/optimize-route/ \
  -H 'Content-Type: application/json' \
  -d '{"start":"Los Angeles, California","finish":"San Diego, California"}'
```

The live response includes the following fields.

```json
{
  "route": {
    "distance_miles": 119.985
  },
  "vehicle": {
    "range_miles": 500,
    "miles_per_gallon": 10,
    "tank_capacity_gallons": 50,
    "initial_gallons": 50
  },
  "fuel": {
    "total_cost_usd": "0.00",
    "stops": []
  }
}
```

The full response includes the geocoded endpoints, estimated duration in seconds, and a GeoJSON LineString in longitude, latitude order. The fuel plan reports the gallons consumed, bought, and remaining. Each stop includes the price per gallon, gallons bought, stop cost, fuel on arrival and departure, and the source of its coordinates. `metrics` and the `Server-Timing` header report processing times. `metrics` also counts provider calls.

| Status | When it is returned |
| --- | --- |
| `400` | Invalid request fields |
| `422` | An endpoint could not be resolved, is outside the US, or the trip has no feasible route or fuel plan |
| `502` | The provider failed or returned an invalid response |
| `503` | The station catalog or provider is unavailable |
| `504` | The provider timed out |

When a route exists but the available stations leave a gap, the `422` response includes the route and `error.gap_miles`. The map draws the route and displays the gap.

## How it works

```mermaid
flowchart LR
    Client[API client or Leaflet map] --> Django[Django REST Framework]
    Django --> Providers[Photon geocoding and OSRM routing]
    CSV[Private price CSV] --> Import[Offline coordinate matching]
    Import --> SQLite[(SQLite station catalog)]
    SQLite --> Index[Shapely STRtree]
    Providers --> Match[Find stations along the route]
    Index --> Match
    Match --> Plan[Calculate fuel purchases]
    Plan --> Django
```

Photon resolves the endpoints and OSRM supplies the driving route. The app looks up stations within one mile of the route by default and projects them onto the route. At each station, the planner buys just enough to reach the first cheaper station in range, accounting for fuel already onboard. If none is reachable, it fills the tank up to the amount needed to finish. Sorting `n` candidate positions takes O(n log n) time. The monotone stack and purchase calculation take O(n) time and O(n) space. [Architecture and algorithm proof](ARCHITECTURE.md)

The result minimizes purchase cost for the matched stations on the returned route. The model uses projected station positions and excludes extra driving to and from the station. It allows an empty tank at arrival. [Technical decisions](DECISIONS.md)

## Verification and performance

| Live trip | Result |
| --- | --- |
| Los Angeles → San Diego | 119.985 miles, zero fuel stops |
| Los Angeles → New York | 2,793.56 miles, 12 fuel stops with the expanded catalog |
| Seattle → San Francisco | Route returned with a 548.6-mile fuel gap |

The cold Los Angeles → New York request took **4.54 seconds** in the app. It used two geocoding calls and one routing call. Station search took **33.16 ms** and fuel optimization took **0.22 ms**. Successful geocodes and routes are cached in the Django process. [Benchmark results and reproduction commands](docs/BENCHMARKS.md)

Run the checks in Docker.

```bash
docker compose run --rm -T web python manage.py test
docker compose run --rm -T web python manage.py makemigrations --check --dry-run
docker compose run --rm -T web ruff check .
docker compose run --rm -T web ruff format --check .
```

All **23 tests** passed in Docker. Provider tests mock network calls, and 100 seeded cases compare the greedy optimizer with an independent dynamic program. Chromium verified the map for both a complete fuel plan and a route with a fuel gap. [Verification notes](TASKS.md)

## Configuration

See [.env.example](.env.example) for the host port, provider URLs, timeouts, request spacing, and station corridor width. Set `FUELROUTE_SECRET_KEY` when disabling debug. The Docker build collects the map assets and WhiteNoise serves them. The default public providers suit a local demo. [Photon](https://github.com/komoot/photon#demo-server) · [FOSSGIS OSRM](https://routing.openstreetmap.de/about.html) · [OpenStreetMap tiles](https://operations.osmfoundation.org/policies/tiles/)

[Postman collection](docs/FuelRoute.postman_collection.json) · [Five-minute demo walkthrough](docs/DEMO.md)
