# FuelRoute Optimizer

A Django API that returns a US driving route, computes the cheapest feasible fuel purchases from a private price catalog, and displays the route and selected stations on a map.

## Run locally

Use Docker Engine with Docker Compose and Python 3.12 for the optional host-side data tools. From the project root:

```bash
cp .env.example .env
docker compose up --build -d
curl -fsS http://127.0.0.1:8000/api/v1/health/
```

Open [the local map](http://127.0.0.1:8000/) or import the [Postman collection](docs/FuelRoute.postman_collection.json). If port 8000 is occupied, set `FUELROUTE_PORT` in `.env` and update the Postman `baseUrl` to match. Compose runs migrations and stores the station catalog in a named SQLite volume. Use `docker compose down` to stop the service.

## Prepare the private station catalog

Keep the original assessment CSV in `data/private/fuel-prices-for-be-assessment.csv`. That directory is ignored by Git and excluded from the Docker build. On a system with the existing virtualenvwrapper environment, use `workon env` for these host-side commands.

```bash
umask 077
python scripts/fetch_coordinate_sources.py data/private
python -m routes.services.station_data data/private/fuel-prices-for-be-assessment.csv \
  --bts data/private/bts-0.json --bts data/private/bts-1.json \
  --chain data/private/mit-loves.csv --chain data/private/mit-pilot.csv \
  > data/private/prepared.json
docker compose run --rm -T web python manage.py import_stations - \
  < data/private/prepared.json
```

The preparer compares published station coordinates against exact station identity keys and keeps unresolved or ambiguous locations out of the catalog. To add manually verified matches, pass `--reviewed path/to/reviewed.csv`, with columns `opis_id,latitude,longitude,source`. Use a source that identifies the actual forecourt. For conflicting prices, use the lower median of distinct observed values for that station ID. This retains a supplied price because the CSV has no date field to identify the newest observation. [US DOT parking inventory](https://catalog.data.gov/dataset/truck-stop-parking), [MIT Humanitarian Supply Chain Lab coordinate sources](https://github.com/MIT-HSCL/truckstop-resilience)

The local import matched **576 of 6,626 US station IDs**. The catalog supports the tested cross-country route. Markets with sparse verified coverage can return an infeasible plan even when actual fueling options exist.

## API

`POST /api/v1/optimize-route/` takes a JSON object with `start` and `finish`. Include a city and state for clearer geocoding.

```bash
curl -fsS http://127.0.0.1:8000/api/v1/optimize-route/ \
  -H 'Content-Type: application/json' \
  -d '{"start":"Los Angeles, California","finish":"San Diego, California"}'
```

Excerpt from a live short-route response:

```json
{
  "route": {"distance_miles": 119.985},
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

- `start` and `finish` include geocoded labels and coordinates. `route` includes distance, estimated duration in seconds, and a GeoJSON LineString. Coordinates use longitude, latitude order.
- `fuel` reports gallons consumed, purchased and remaining, the sum of rounded USD purchases, and the station search assumptions. The ordered stops include price, gallons bought, cost, arrival and departure fuel, coordinates, and coordinate provenance.
- `metrics` and `Server-Timing` report processing times. Metrics count geocoding and routing calls per request.
- Invalid fields return `400`. Unresolved or non-US locations, disconnected routes, and infeasible fuel plans return `422`. An unavailable catalog or provider returns `503`, upstream failure or invalid provider data returns `502`, and timeout returns `504`.

## Design and limitations

```mermaid
flowchart LR
    Client[API client or Leaflet map] --> Django[Django REST Framework]
    Django --> Provider[Photon and OSRM]
    CSV[Private price CSV] --> Import[Offline match and import]
    Import --> Catalog[(SQLite catalog)]
    Catalog --> Index[Shapely STRtree]
    Provider --> Match[Project nearby stations]
    Index --> Match
    Match --> Optimize[Greedy fuel optimizer]
    Optimize --> Django
```

The vehicle starts with a full 50-gallon tank. Expenditure covers fuel bought during the trip, with zero required arrival reserve. The optimizer buys enough to reach the first cheaper station it can reach, or fills the tank when there is no cheaper station within range. A zero-price destination marker prevents buying extra fuel just to carry it across the finish. Sorting `n` station positions costs O(n log n). Finding the next cheaper station and building the purchase plan take O(n) time and O(n) space.

The optimization is exact for the matched candidates, fixed route, continuous purchase quantities, and projected on-route station positions. Straight-line proximity within one mile is the default station filter. Fuel and route duration exclude the road distance and time needed to reach a station and return to the route. Verify access and current prices before using the result for driving. Fuel stops are drawn at their station coordinates, so a marker can be offset from the route line. [Architecture and proof](ARCHITECTURE.md)

Defaults use [Photon](https://github.com/komoot/photon#demo-server), [FOSSGIS OSRM](https://routing.openstreetmap.de/about.html), [OpenStreetMap tiles](https://operations.osmfoundation.org/policies/tiles/), and [Leaflet](https://leafletjs.com/). The public endpoints suit a light local demonstration. Configure provider URLs, HTTP timeout, call spacing, corridor width, and host settings in `.env`. The local process serializes calls per provider and caches successful geocodes and routes separately. Set `FUELROUTE_SECRET_KEY` before disabling debug.

## Tests and performance

```bash
docker compose run --rm -T web python manage.py test
docker compose run --rm -T web python manage.py makemigrations --check --dry-run
docker compose run --rm -T web ruff check .
docker compose run --rm -T web ruff format --check .
```

The suite mocks network calls and compares the greedy optimizer to an independent dynamic program on 100 seeded cases. See the [measured live benchmarks](docs/BENCHMARKS.md) and the [five-minute demo script](docs/DEMO.md).
