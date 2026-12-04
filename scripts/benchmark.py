"""Time one cold route followed by repeated calls to the same local endpoint."""

import argparse
import json
from statistics import median
from time import perf_counter
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def run(url, start, finish):
    request = Request(
        url,
        data=json.dumps({"start": start, "finish": finish}).encode(),
        headers={"Content-Type": "application/json"},
    )
    started = perf_counter()
    with urlopen(request, timeout=45) as response:
        payload = json.load(response)
    elapsed = round((perf_counter() - started) * 1000, 2)
    return payload, elapsed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("start")
    parser.add_argument("finish")
    parser.add_argument("--url", default="http://127.0.0.1:8000/api/v1/optimize-route/")
    parser.add_argument("--repeat", type=int, default=10)
    args = parser.parse_args()
    if args.repeat < 1:
        parser.error("--repeat must be positive")

    try:
        first, elapsed = run(args.url, args.start, args.finish)
        repeated = [run(args.url, args.start, args.finish) for _ in range(args.repeat)]
    except HTTPError as exc:
        with exc:
            error = json.load(exc)
        parser.exit(1, f"HTTP {exc.code}: {json.dumps(error)}\n")

    warm_metrics = [response["metrics"] for response, _ in repeated]
    fuel = first["fuel"]
    report = {
        "distance_miles": first["route"]["distance_miles"],
        "fuel_stops": len(fuel["stops"]),
        "station_catalog_size": fuel["station_catalog_size"],
        "candidate_positions": fuel["candidate_positions"],
        "first": {"round_trip_ms": elapsed, **first["metrics"]},
        "repeat": {
            "samples": len(repeated),
            "median_round_trip_ms": round(median(ms for _, ms in repeated), 2),
            "median_elapsed_ms": round(
                median(m["elapsed_ms"] for m in warm_metrics), 2
            ),
            "median_station_search_ms": round(
                median(m["station_search_ms"] for m in warm_metrics), 2
            ),
            "median_optimization_ms": round(
                median(m["optimization_ms"] for m in warm_metrics), 2
            ),
            "geocoding_calls_total": sum(m["geocoding_calls"] for m in warm_metrics),
            "routing_calls_total": sum(m["routing_calls"] for m in warm_metrics),
        },
    }
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
