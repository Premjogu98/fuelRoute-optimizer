# Architecture

## Runtime and ownership

Docker Compose runs one non-root Django process and keeps SQLite in a named volume. Django REST Framework validates the request and serializes the result. The map page calls the same endpoint with JavaScript and renders the returned route and stops with Leaflet. The source files and their prepared catalog are private inputs to the local import.

The Docker build collects the map assets. WhiteNoise serves them with either debug setting.

| Code | Responsibility |
| --- | --- |
| `routes/serializers.py`, `routes/views.py` | Validate locations, coordinate the request, and report results, errors, and timings |
| `routes/services/routing.py` | Resolve locations with Photon, request a drivable OSRM route, cap payload sizes, and cache successful results |
| `routes/services/station_data.py` | Read the source CSV as text, choose one observed price per ID, and match actual coordinates offline |
| `routes/management/commands/import_stations.py` | Validate and atomically replace the catalog and revision |
| `routes/services/spatial.py` | Load a revisioned STRtree, find nearby stations, and compute forward route positions |
| `routes/services/optimizer.py` | Produce a minimum-cost sequence of purchases from ordered route positions |
| `routes/static/routes/` | Display the GeoJSON route, actual station coordinates, and purchase details |

## Data and calls

The dataset is processed once per import. Operator GeoJSON points take precedence over historical matches when the chain, branch number, city, and state agree. A route request checks the catalog revision and reuses a process-local immutable STRtree. The revision and station rows are read in one SQLite transaction. A failed import leaves the old catalog usable.

Photon supplies US location coordinates. A normal cold request needs up to two geocoding calls and one directions call. Each successful geocode is cached for one day and each route for one hour. Caches, request spacing, and the station index live in one process. The application records external calls, station search time, and optimization time. Client-side map tiles are separate requests. See [live benchmarks](docs/BENCHMARKS.md).

For a long route, vectorized distance and envelope calculations process the high-resolution route geometry. The station index returns point candidates intersecting the expanded segment envelopes. The lateral distance check removes false positives, and station points are projected to the nearest point on each distinct pass along the route. Cumulative distances along the geometry are scaled to the provider's total route distance. The default corridor is one mile. For `S` stations, `M` segments, and `K` index hits, the index uses O(S) space and the search is typically O(M log S + K), before sorting passage matches. Dense envelopes and route loops can increase the number of hits.

## Minimum-cost fuel plan

The vehicle gets 10 mpg, holds 50 gallons, starts full, and can arrive with an empty tank. The model assumes continuous purchases and a single forward route. Each station's projected position is a fuel purchase opportunity, with zero extra detour mileage. The reported expenditure covers new fuel purchases. Older publicly sourced coordinates and source-file prices may differ from current driving conditions.

The planner checks the initial range and gaps between fuel opportunities. It merges co-located candidates by selecting the lowest eligible price. At each reachable station, it purchases just enough to reach the first strictly cheaper opportunity within range, unless onboard fuel already covers that distance. When every reachable future station is at least as expensive, it fills the tank. The destination acts as a zero-price marker so a reachable finish caps the final purchase.

An exchange argument explains the rule. Fuel bought at an intervening station before the first cheaper one can be bought at the current price or lower cost by buying it here. Any purchase beyond the amount needed to reach the cheaper station can be deferred to that station. If no cheaper opportunity is in range, buying at the current station up to capacity can replace purchases at reachable stations whose prices are at least as high. Equal prices allow multiple optimal plans.

Sorting `n` candidate positions costs O(n log n). A monotone stack computes the first cheaper position for each stop in O(n) time and O(n) space. An independent dynamic program over whole-gallon balances verifies the greedy solution on discrete fixtures. Applying a fuel-grid dynamic program to live fractional distances would require discretization. Exact road detours would require a different input model with station-specific entry and exit mileage and a new optimality proof.

## Scope

Optimality is limited to the imported stations and the returned driving route. Imported stations are in the United States. Both user inputs must resolve to the US. A road route may cross an international border depending on the provider. Sparse station coverage, disconnected endpoints, unavailable public providers, and invalid input produce explicit errors.

## Go trip calculator

The calculator in `go-app/` runs as two Go containers. Its frontend serves embedded assets and forwards same-origin API requests to the internal backend. The backend queries the selected router and calculates fuel from route distance, fuel economy, fuel onboard, and an optional idle burn rate. The frontend converts between metric and US units. The backend uses miles and US gallons to calculate fuel and costs at the price entered by the user. The standard map displays the OSRM route. The optional Google mode displays traffic-aware times as text. See the [Go calculator setup](go-app/README.md).
