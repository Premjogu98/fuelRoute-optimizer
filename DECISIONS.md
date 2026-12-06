# Technical decisions

## 1. Use Docker Compose and one Django service

Run the app in a non-root container using the official slim Python 3.12 image. It matches the major and minor version of the existing host virtualenv. Keep SQLite in a named volume. SQLite is sufficient for the initial single-service station catalog and keeps the interviewer setup small. Revisit a separate database service if measured requirements justify it. Keep the user's existing virtualenv available for host utilities. [Official Python image](https://hub.docker.com/_/python)

## 2. Start with pinned Django, Django REST Framework, and Ruff

Django 6.1.4 was the latest stable release when checked on December 4, 2026. Django REST Framework 3.18.3 supports the Django 6.1 series and supplies serializers and testable HTTP responses. Ruff 0.17.6 handles linting and formatting. Start with Django's built-in test runner and Python's test tools. Add geospatial and HTTP libraries with the phases that use them, after checking their compatibility. [Django releases](https://www.djangoproject.com/download/), [Django REST Framework requirements](https://pypi.org/project/djangorestframework/), [Ruff release](https://pypi.org/project/ruff/0.17.6/)

## 3. Inspect the original attachment as data

Gmail recorded SPF, DKIM, and DMARC passes for the Teamtailor delivery. These results authenticate the sending mail domain. The complete CSV was recovered from the message MIME body and parsed with Python's standard `csv` reader in strict mode. The attachment matched Gmail's reported size of 577,081 bytes. The scan found 8,151 data rows with consistent width, populated fields, positive finite prices, and zero formula-like cell prefixes or ASCII control characters. The original was kept outside the project.

The verified fields are `OPIS Truckstop ID`, `Truckstop Name`, `Address`, `City`, `State`, `Rack ID`, and `Retail Price`. The source has no coordinates or observation timestamp. It includes both US state and Canadian province or territory codes. There are 6,738 distinct truck-stop IDs. Of the 678 repeated IDs, 597 have multiple observed prices. All repeated IDs use a single address, city, and state combination after case and whitespace normalization. Keep the observed price conflict visible during ingestion and resolve it under an explicit policy. The original attachment's SHA-256 is `c704371f141ded9c54df6c32d488a0ba2ceb589f88c936c967daa5330e0cd241`.

## 4. Match coordinates locally and keep partial coverage visible

Match operator coordinates by chain, branch number, city, and state. These matches take precedence over the historical sources, and reviewed OPIS coordinates can override either source. The operator feeds increased the local catalog from 576 to 1,913 of 6,626 US IDs. Ambiguous and unmatched stations are excluded. For conflicting prices, use the lower median of the distinct prices in the CSV, which has no observation date. [All the Places API](https://github.com/alltheplaces/alltheplaces/blob/master/API.md), [MIT coordinate data](https://github.com/MIT-HSCL/truckstop-resilience), [USDOT NTAD](https://catalog.data.gov/dataset/truck-stop-parking)

## 5. Use Photon, OSRM, and Leaflet

Photon resolves the start and finish. OSRM returns one full-geometry driving route. Leaflet sends its own tile requests for the interactive map. This keeps the server's cold request budget at three calls and avoids transmitting the private price data to a location service. The public providers are configured for a light local demo. [Photon demo API](https://github.com/komoot/photon#demo-server), [FOSSGIS routing](https://routing.openstreetmap.de/about.html), [Leaflet](https://leafletjs.com/)

## 6. Index stations and optimize the fixed route

Shapely's STRtree narrows the station candidates and NumPy computes route envelopes and distances in arrays. The greedy optimizer uses an exchange argument under the projected-route model. A full prepaid tank and a zero minimum arrival reserve were chosen because the brief leaves both unspecified. A one-mile corridor is an approximation for candidate selection and does not estimate road detours. [Shapely 2.2.0](https://pypi.org/project/shapely/2.2.0/), [NumPy 2.5.5](https://pypi.org/project/numpy/2.5.5/)

## 7. Serve map assets from the Docker image

Run `collectstatic` at build time and serve the collected assets with WhiteNoise. The map works with debug disabled inside the same Django container. [WhiteNoise Django integration](https://whitenoise.readthedocs.io/en/stable/django.html)

## 8. Use two Go services for the trip fuel calculator

The frontend serves its embedded files and proxies to the backend on the Compose network. The backend uses the Go standard library, shares one HTTP client across requests, and limits the public OSRM instance to one uncached call per second. The optional Google mode requires a Routes API key and reports traffic-aware estimates without storing provider results. [Public OSRM policy](https://routing.openstreetmap.de/about.html) · [Google Routes API policies](https://developers.google.com/maps/documentation/routes/policies)
