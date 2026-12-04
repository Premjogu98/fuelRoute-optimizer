# Loom walkthrough

## Before recording

Start Docker Compose, import the private station data, and open the map, the Postman collection, and the source code. Set the collection’s `baseUrl` to the mapped localhost port. Check the long trip before recording. Keep Gmail, the raw CSV, and `.env` out of the capture.

| Time | Show | Talking points |
| --- | --- | --- |
| 0:00–0:30 | Health and short-route requests | The API accepts US locations and returns route geometry plus fuel accounting. Los Angeles to San Diego fits on the starting tank, so the purchase total is zero even though fuel is consumed. |
| 0:30–1:40 | Los Angeles to New York request in Postman | Show distance, travel duration, total cost, the ordered fuel stops, and a stop’s arrival and departure gallons. Point out the request counts, then resend and show the cache hit. |
| 1:40–2:15 | Map viewer | Submit the same trip. Show the driving line, start and finish markers, and a fuel stop popup. The marker represents the actual station, while fuel accounting uses its projection onto the route. |
| 2:15–3:05 | Station preparation and spatial search | The CSV has price and station IDs but no coordinates. The offline join keeps trusted matches and deduplicates prices. An indexed corridor search finds candidates, and unmatched stations stay out of the plan. |
| 3:05–4:15 | `routes/services/optimizer.py` | Start with 50 gallons. At a station, buy only enough to reach the first cheaper reachable option. Fill up if there is no cheaper station in reach, using the destination as a zero-price terminal marker. A monotone stack finds the next cheaper station in linear time after sorting. |
| 4:15–4:45 | Tests and benchmark | Show the checked cases and the cold and warm benchmark. Explain that exactness applies to the fixed route and verified candidate set, and the corridor model excludes off-route mileage. |

Upload the recording to Loom and check that its sharing settings let the interviewer view it. Submit the GitHub source link and Loom link through the questionnaire in the assessment email.
