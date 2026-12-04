# Live benchmark

The API ran in Docker on Ubuntu 24.04 on WSL2 on December 4, 2026, using Python 3.12.16, SQLite, and the 576-station private catalog. Each first request followed a restart to clear the process-local caches. The same request was then sent sequentially ten times from the local host.

| Route | Miles | Selected stops | First round trip | Median repeated round trip | Median station search | Median fuel optimization |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Los Angeles to San Diego | 119.985 | 0 | 2,571.85 ms | 4.03 ms | 0.00 ms | 0.01 ms |
| Los Angeles to New York | 2,793.560 | 11 | 3,970.91 ms | 90.12 ms | 27.91 ms | 0.12 ms |

Both first requests made two Photon calls and one OSRM call. The twenty repeated requests made zero external calls combined. The long route had 34 matched candidate positions. Its median station search was 43.22 ms before the route-distance computation was vectorized and 27.91 ms in the final run.

Run the benchmark after a service restart:

```bash
docker compose restart web
# Wait until /api/v1/health/ responds before timing the route.
python scripts/benchmark.py 'Los Angeles, California' 'New York, New York'
```

Use `--url` when running on a different port. First-request time includes the public providers. Repeated times include response serialization and local HTTP transfer of the route geometry.

## Expanded catalog check

After importing 1,913 US stations, a cold Los Angeles–New York request took 4,539.61 ms in the application and returned 12 stops. Station search took 33.16 ms and optimization took 0.22 ms. Seattle–San Francisco took 4,578.13 ms and returned the route with an infeasible 548.556-mile fuel gap. Both requests made two geocoding calls and one routing call.
