# FuelRoute Go

A trip fuel calculator with two Go services. The frontend serves the map and form and proxies API calls. The backend gets the driving route and calculates fuel consumption, purchases needed, and whether the trip requires refueling.

## Run locally

From this directory, run:

```bash
test -f .env || cp .env.example .env
docker compose up --build -d
curl -fsS http://127.0.0.1:8018/api/health
```

Open [localhost:8018](http://127.0.0.1:8018/) and select **Load example**, or paste two latitude/longitude pairs from Google Maps. Use **Pick on map** to set either point on the standard map or **Swap points** to reverse them. Tank capacity, arrival reserve, and idling are under **Tank size, reserve, and idling**.

Use **Plan a trip** to jump to the form. Switch routing providers under **Routing settings**.

The header’s animated road scene can be paused. It starts paused when your device requests reduced motion and stops rendering when it scrolls out of view.

The startup animation is non-blocking. The route loader appears only while a calculation is pending. The UI honours reduced-motion preferences and uses a local Manrope font. [Loading guidance](https://www.carbondesignsystem.com/building-blocks/core/components/loading/guidelines) · [Reduced motion](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40media/prefers-reduced-motion) · [Font license](cmd/frontend/web/manrope-OFL.txt)

After calculating a standard route, use **Preview the drive** to play, pause, or scrub through the route with a car or motorbike icon. The icon is a display setting. The preview runs in the browser using the displayed route. [Google Maps route-preview reference](https://support.google.com/maps/answer/144339) · [Leaflet marker API](https://leafletjs.com/reference.html#marker-setlatlng)

The country selector sets the currency, default units, and example route. **India** defaults to kilometres, litres, and INR. **United States** defaults to miles, US gallons, and USD. Distance and fuel units can be switched independently. The app converts the inputs and result in place using the route already on the map. Switching countries clears the old price so you can enter a price in the new currency.

The backend is reachable through the frontend on the Compose network. Both runtime images contain a Go binary and TLS certificates. The Go code uses the standard library. The browser uses HTML, CSS, JavaScript, and Leaflet.

## Traffic and fuel

Standard routing uses OSRM and estimates driving fuel from the route distance and your fuel economy. Enter the fuel in the tank, tank capacity, and desired arrival reserve. Add an idling time and burn rate to include idling fuel. If the expected fuel use plus the reserve exceeds tank capacity, the result flags that you’ll need to stop for fuel.

Enter your local price per litre or US gallon to see both the estimated value of the fuel the trip will consume and what you’ll spend on the fuel you still need to buy. The same price applies to each unit of fuel in the estimate.

To enable live traffic, put an API key for a billing-enabled Google Routes API project in the local `.env` as `GOOGLE_ROUTES_KEY`, then recreate the backend. The Google option displays a traffic-aware ETA and a no-traffic comparison in the results panel. Fuel calculations can use the optional idling inputs. [Google Routes traffic](https://developers.google.com/maps/documentation/routes/traffic-model) · [Usage and billing](https://developers.google.com/maps/documentation/routes/usage-and-billing)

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

On the local Docker setup, the backend image measured 9.87 MB and the frontend image 9.62 MB. One live Los Angeles to San Diego request took 613 ms including routing. A batch of 32 warm requests with up to 16 in flight had an 11.78 ms median through the frontend. The separate in-process benchmark measured about 3.06 µs per calculation with a mocked router.
