# FuelRoute Go

A trip fuel calculator with two Go services. The frontend serves the map and form and proxies API calls. The backend gets the driving route and calculates fuel consumption, purchases needed, and whether the trip requires refueling.

## Run locally

From this directory, run:

```bash
test -f .env || cp .env.example .env
docker compose up --build -d
curl -fsS http://127.0.0.1:8018/api/health
```

Open [localhost:8018](http://127.0.0.1:8018/) and select **Try Mumbai to Goa** (it fills a labelled sample price), or paste two latitude/longitude pairs from Google Maps. Use the pin button to set either point on the standard map or **Swap** to reverse them. Tank capacity, arrival reserve, and idling are under **Tank size, reserve and idling**.

The app has a home page with a demo drive and sliders, and a trip planner. It uses a light theme only, honours reduced-motion preferences, and serves the Inter and Space Grotesk fonts locally. [Font license](web/public/fonts-license.txt) When a TomTom or Google key is configured, switch providers under **Routing settings**.

Start and destination take a place name or `latitude, longitude`. Place names are sent from your browser to [Photon](https://photon.komoot.io/), and map tiles come from [OpenFreeMap](https://openfreemap.org/). Both are public services for light use.

After calculating a standard route, play, pause, or scrub through the drive at 0.5× to 4×, in 2D or 3D, with a car or motorbike icon. Fuel stop markers show how far each tank reaches.

The country selector sets the currency, default units, and example route. **India** defaults to kilometres, litres, and INR. **United States** defaults to miles, US gallons, and USD. Distance and fuel units can be switched independently. The app converts the inputs and result in place using the route already on the map. Each currency keeps the price you typed for it.

The backend is reachable through the frontend on the Compose network. The frontend gzips text files and API replies, and lets browsers cache the hashed build files. Each runtime image contains a Go binary, and the backend also has TLS certificates. The Go code uses the standard library. The frontend is React 19 and MapLibre GL JS in [web/](web/), built with Vite inside Docker and embedded in the Go frontend binary.

## Stations, sharing and limits

With `TOMTOM_API_KEY` set, **Find petrol stations on the way** searches near each point where fuel runs low and keeps stations within 700 m of the route. The [pricing page](https://docs.tomtom.com/pricing) listed 2,500 free Search API requests a month on December 8, 2026, so searches run only on request.

**Copy trip link** puts the endpoints and vehicle values in the URL. The vehicle is also kept in the browser's local storage.

The backend limits each visitor per minute (30 trips, 20 station searches, 600 traffic tiles) and caps each day (600, 80 and 6,000). Counters are in memory and reset on restart.

## Frontend development

With the Compose stack running and Node 24 installed:

```bash
cd web
npm ci
npm test
npm run dev
```

The Vite dev server proxies `/api` to port 8018. `cmd/frontend/web/index.html` is a placeholder so Go commands work without a Node build.

## Traffic and fuel

Standard routing uses OSRM and estimates driving fuel from the route distance and your fuel economy. Enter the fuel in the tank, tank capacity, and desired arrival reserve. Add an idling time and burn rate to include idling fuel. If the expected fuel use plus the reserve exceeds tank capacity, the result flags that you’ll need to stop for fuel.

Enter your local price per litre or US gallon to see both the estimated value of the fuel the trip will consume and what you’ll spend on the fuel you still need to buy. The same price applies to each unit of fuel in the estimate.

For free live traffic, create a [TomTom developer](https://developer.tomtom.com/) key (the [pricing page](https://docs.tomtom.com/pricing) listed 20,000 free routing requests a month with no card on December 8, 2026), set `TOMTOM_API_KEY` in `go-app/.env`, then run `docker compose up -d --build`. The planner then uses live traffic by default, colours road traffic and delays on the map, and draws the route; switch under **Routing settings**.

As an alternative, put an API key for a billing-enabled Google Routes API project in the local `.env` as `GOOGLE_ROUTES_KEY`, then recreate the backend. The Google option displays a traffic-aware ETA and a no-traffic comparison in the results panel. Fuel calculations can use the optional idling inputs. [Google Routes traffic](https://developers.google.com/maps/documentation/routes/traffic-model) · [Usage and billing](https://developers.google.com/maps/documentation/routes/usage-and-billing)

```bash
docker compose up -d backend
```

The local Google view displays results as text with Google Maps attribution. Review Google’s display, terms, and privacy requirements before publishing that mode. [Routes API policies](https://developers.google.com/maps/documentation/routes/policies)

## Requests and concurrency

`POST /api/trip` accepts the start and finish as `lat` and `lng` plus the vehicle inputs.

The API uses miles and US gallons internally. To request costs, add `"fuel_price":{"currency":"INR","per_gallon":378.5411784}` to the JSON. This example is equivalent to ₹100 per litre. The response returns the estimated trip fuel cost and purchase cost under `cost`.

```bash
curl -fsS http://127.0.0.1:8018/api/trip \
  -H 'Content-Type: application/json' \
  -d '{"start":{"lat":34.052235,"lng":-118.243683},"finish":{"lat":32.715736,"lng":-117.161087},"mpg":10,"fuel_in_tank_gallons":12,"tank_capacity_gallons":50,"reserve_gallons":3}'
```

The backend reuses one HTTP client and serves cache hits concurrently. The OSRM cache holds up to 64 eligible routes for ten minutes per entry. The public OSRM service limits uncached requests to one per second. Google traffic results are fetched per request. [Public OSRM usage policy](https://routing.openstreetmap.de/about.html)

With a local Go 1.26 toolchain, run:

```bash
go test -race ./...
go vet ./...
go test -run='^$' -bench=. ./cmd/backend
```

The tests use a mocked routing provider for concurrent requests. The benchmark measures the Go handler and fuel calculation in process.

On the local Docker setup, the backend image measured 9.87 MB. One live Los Angeles to San Diego request took 613 ms including routing. A batch of 32 warm requests with up to 16 in flight had an 11.78 ms median through the frontend. The separate in-process benchmark measured about 3.06 µs per calculation with a mocked router.
