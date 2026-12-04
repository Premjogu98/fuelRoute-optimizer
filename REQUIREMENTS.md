# Assessment requirements

## Spotter assignment

- Build an API in the latest stable Django that accepts a start and finish location within the United States.
- Return a driving route map with cost-effective refuelling stops and the total money spent on fuel.
- Assume a maximum range of 500 miles and an efficiency of 10 miles per gallon. These imply a 50-gallon tank. Support multiple stops where the trip requires them.
- Use the supplied fuel-price CSV and a free map and routing service.
- Keep responses fast and external calls low. The brief expresses a preference for one map or routing API call and permits two or three.
- Submit the GitHub code and a Loom video within three days of receiving the exercise. Use Postman or a similar API client to show the endpoint and briefly walk through the code in five minutes or less. Provide both links through the assessment questionnaire.

## API acceptance criteria

The assessment endpoint will be `POST /api/v1/optimize-route/`. It accepts `start` and `finish` as locations, for example `Los Angeles, California` and `New York, New York`.

- Return the resolved start and destination, route distance and duration, and map geometry or a map representation that shows the selected stops.
- Return vehicle range, efficiency, tank capacity, initial fuel, gallons consumed, gallons purchased, total expenditure, and fuel remaining at the destination.
- Report the selected stations in route order with the price per gallon, the amount purchased, and the cost at each stop.
- Keep the fuel balance between zero and capacity throughout the trip and report when the station sequence is infeasible.
- Document the starting fuel, its treatment in the cost, the arrival fuel policy, and how station access or detours are represented.
- Validate inputs and country, and return clear errors for invalid locations, unavailable data, failure to find a route, provider failure or timeout, and infeasible fuel plans.

## Performance and verification

- Preprocess the source CSV outside the request path. Validate rows and coordinates, handle repeated station records explicitly, and build a spatial index.
- Minimize database and provider calls. Bound external request times, use appropriate caching, and measure response time, optimizer time, and provider calls.
- Test short and long routes, multiple stops, invalid and non-US inputs, missing or invalid data, duplicate stations, gaps between reachable stations, provider errors and timeouts, fuel and cost calculations, tank constraints, optimizer correctness, and external call counts. Mock external services in unit tests.
- Provide Docker setup, data setup, an API example, an architecture diagram, algorithm assumptions and complexity, test commands, measured benchmarks, a Postman collection, and a demonstration script.
