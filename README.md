# FuelRoute

[![CI](https://github.com/Premjogu98/fuelRoute-optimizer/actions/workflows/ci.yml/badge.svg)](https://github.com/Premjogu98/fuelRoute-optimizer/actions/workflows/ci.yml)

**Know how much fuel to buy before you leave.** FuelRoute is a trip fuel calculator: pick a start and destination, describe your tank, and it shows the driving route, the fuel to buy, the cost, and how far you get before reaching your reserve.

Built with **Go**, **React** and **MapLibre GL**, and run with **Docker Compose**.

![Trip planner showing a Mumbai to Goa route, fuel to buy, cost and reserve point](docs/images/planner.jpg)

## Features

- **Fuel and cost estimate** that accounts for fuel already in the tank, an arrival reserve, and idling.
- **Reserve point and fuel stops** marked on the route, including trips that need more than one tank.
- **Live traffic** (optional, with a free TomTom key): coloured roads, delays on your route, and a traffic-aware drive time.
- **Real petrol stations** on your road, before each point where fuel runs low (TomTom key).
- **Shareable trip links**, and your vehicle is remembered in the browser.
- **Drive playback** in 2D or 3D with a car or motorbike, showing the fuel level as you go.
- **Place search** or latitude and longitude, plus pinning points on the map.
- **India and United States** presets, with kilometres or miles and litres or US gallons.
- **Responsive** layouts for phone, tablet, laptop and large screens, with reduced-motion support.

| 3D drive with live traffic | Landing page | Phone |
|---|---|---|
| ![3D car on a route with traffic colours](docs/images/traffic-3d.jpg) | ![Landing page with a demo drive](docs/images/home.jpg) | <img src="docs/images/mobile.jpg" alt="Phone layout of the trip planner" width="200"> |

## Tech stack

| Area | Used |
|---|---|
| Backend | Go 1.26, standard library only (`net/http`) |
| Frontend | React 19, Vite 8, plain CSS |
| Maps | MapLibre GL JS 5 with OpenFreeMap tiles (OpenStreetMap data) |
| Routing and traffic | OSRM (default), TomTom (optional), Google Routes (optional) |
| Place search | Photon |
| Delivery | Docker multi-stage builds, Docker Compose |
| Testing | Go `testing` with the race detector, Node test runner |

## Architecture

```mermaid
flowchart LR
    B[Browser<br>React + MapLibre] -->|/api| F[Go frontend server<br>static files + reverse proxy]
    F --> K[Go backend<br>validation + fuel calculation]
    K --> R[OSRM / TomTom / Google]
    B --> P[Photon place search]
    B --> T[OpenFreeMap tiles]
```

The React app is built inside Docker and embedded into the Go frontend binary, so each service ships as a single small image (about 10 MB for the backend and 12 MB for the frontend).

## Engineering highlights

- **API keys stay on the server.** The browser never receives them; traffic map tiles are proxied through the backend, and request URLs are removed from errors so a key cannot leak into logs.
- **Input is validated on both sides**, with request size limits, rejection of unknown JSON fields, and clear error messages.
- **Respectful use of free services:** routes from OSRM are cached and uncached calls are limited to one per second.
- **Performance:** gzip compression and long-term caching of hashed assets, written with the standard library.
- **Abuse protection:** per-visitor and daily request limits on every route that spends a provider allowance, a Content Security Policy, and graceful shutdown.
- **Continuous integration:** GitHub Actions runs formatting, vet, race tests, JavaScript tests and both image builds.
- **No external calls in tests.** Routing providers are mocked, including concurrent requests.
- **Honest output:** fuel stop markers show how far a tank reaches, stations come from real data, and sample prices are labelled.

## Run it locally

You need Docker with Compose.

```bash
git clone https://github.com/Premjogu98/fuelRoute-optimizer.git
cd fuelRoute-optimizer/go-app
cp .env.example .env
docker compose up --build -d
```

Open <http://localhost:8018> and press **Try Mumbai to Goa**. No API key is needed.

For live traffic, create a free [TomTom developer](https://developer.tomtom.com/) key, set `TOMTOM_API_KEY` in `go-app/.env`, and run `docker compose up -d --build` again.

## Tests

```bash
cd go-app
docker run --rm -v "$PWD:/src" -w /src golang:1.26-bookworm sh -c 'go test -race ./... && go vet ./...'
```

The JavaScript tests run automatically during `docker compose build`.

## Project layout

```text
go-app/
  cmd/backend/    API, fuel calculation, routing providers
  cmd/frontend/   static file server and API proxy
  web/src/        React app
  compose.yaml    the two services
```

More detail: [API and configuration](go-app/README.md) · [Architecture](ARCHITECTURE.md) · [Design decisions](DECISIONS.md)

## Limitations

- Station results come from TomTom and may be incomplete; the app does not fetch fuel prices or opening hours.
- Currency presets cover India and the United States.
- The free public routing, search and map services are suitable for demonstration use, not heavy traffic.

## Author

[Premjogu98](https://github.com/Premjogu98)
