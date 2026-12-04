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
