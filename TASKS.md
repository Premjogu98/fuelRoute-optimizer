# Development progress

| Phase | Work | Status |
| --- | --- | --- |
| 1 | Django scaffold, Docker, SQLite, original requirements, and dependency verification | Complete |
| 2 | Authenticate and inspect the original CSV, validate data, match coordinates, import and deduplicate | Complete with partial catalog coverage |
| 3 | US geocoding, routing provider, caching, timeout and failure handling | Complete, verified with live routes |
| 4 | Indexed station corridor search, route positions, revision-based refresh | Complete |
| 5 | Fuel feasibility, greedy optimizer, purchase and cost accounting | Complete |
| 6 | REST endpoint, map, and structured errors | Complete |
| 7 | Automated tests, lint, and cold and warm performance measurements | Complete |
| 8 | Interviewer README, architecture, decisions, Postman collection, and demo script | Complete locally |

## Verification

- Gmail recorded SPF, DKIM, and DMARC passes for the Teamtailor message. The strict plain-text audit parsed all 8,151 attachment rows. See [data audit and decisions](DECISIONS.md).
- Expanded the local SQLite catalog from 576 to 1,913 US stations using public operator data. There are 4,713 unresolved US IDs in the original CSV.
- Docker build, package dependency check, Django check, migration consistency, Ruff lint and formatting, and all 23 tests passed. The tests cover truncated upstream bodies, timeout while reading an upstream error, and the operator coordinate join. The independent optimizer test covers 100 seeded cases.
- Live Los Angeles–San Diego and Los Angeles–New York requests succeeded. The cold requests used two geocoding calls and one directions call each. Repeated requests made zero upstream calls. See [benchmark results](docs/BENCHMARKS.md).
- Verified the local map in Chromium with live map tiles, the coast-to-coast route, 11 fuel stop entries and markers, and a mobile viewport.
- Ran the Postman collection in Newman against the Docker service. All four requests and four assertions passed.
- Retested the Docker map with `DEBUG=0`. The page, JavaScript, and stylesheet each returned HTTP 200.
- With the expanded catalog, Los Angeles–New York returned 12 fuel stops. Seattle–San Francisco returned the driving route and reported a 548.556-mile gap beyond the Halsey station. Both cold requests used two geocoding calls and one routing call.
- Chromium verified both updated map responses, including the route and gap message for Seattle–San Francisco.

## Submission items

- [Postman collection](docs/FuelRoute.postman_collection.json) and [Loom walkthrough](docs/DEMO.md) are ready.
- External delivery requires the GitHub repository link, the recorded Loom link, and both links in Spotter’s questionnaire.

## Go trip calculator

- Built and started the Go frontend and backend in [go-app/](go-app/README.md). Both runtime images measured under 10 MB.
- All five Go tests passed with the race detector, and `go vet` passed. The warmed-route test served 64 concurrent requests after a single mocked upstream call.
- The live Los Angeles to San Diego test returned 120.213 miles and 3.021 gallons to buy at 10 mpg, with 12 gallons onboard and a 3-gallon reserve.
- The same live route took 612.69 ms on the initial local HTTP request. A batch of 32 warm requests with up to 16 in flight had an 11.78 ms median on this machine.
- Google traffic request construction and parsing passed with a mocked response. Live Google traffic requires a Routes API key.
- Chromium verified map point selection, a real route and fuel estimate, mobile layout, and the traffic comparison with a mocked Google response.
- Added India and United States settings, independent distance and fuel units, and fuel cost estimates from a user-entered local price. All six Go tests passed with the race detector. Chromium verified independent unit switching and the live 128.94-km India example at ₹100/L, which showed ₹859.62 of fuel consumed and ₹659.62 to buy with 5 L onboard and a 3 L reserve.
- Redesigned the Go calculator for desktop and mobile. Chromium verified inline validation, swapping endpoints, a live price estimate, mobile map selection, and unit switches that retain the map layer and send no new route request.
- Added manual car and motorbike playback on the displayed OSRM route, with pause, replay, a timeline, and Fit route. The Go race tests and vet passed. Chromium verified a live priced trip, validation, animation, unit switching, mobile map selection, and mocked Google traffic. Preview and unit controls sent no additional route requests.
- Added a Western Ghats road-photo header with direct trip and example actions, tucked provider options under Routing settings, and linked the estimate to the route map. Chromium verified the photo, desktop and phone layouts, live pricing, unit conversion, and route playback.
- Replaced the static header photo with a Canvas road animation featuring a car and motorbike. Chromium verified visible motion, pause and resume, the reduced-motion default, mobile layout, and the live route estimate.
- Added a non-blocking startup animation, a request-bound trip loader, button and settings transitions, a route fade-in, and locally hosted Manrope. Chromium verified slow startup, the font, live calculation, provider-error recovery, and the reduced-motion phone layout. Go race tests and vet passed.
- Increased the visibility of button presses, field focus, dropdown selection, and map feedback. Chromium verified button and zoom presses, the focus ring, dropdown flash, point ripple, route reveal, and reduced-motion behavior. The example sent one trip request and the other interactions sent none.
