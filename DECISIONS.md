# Technical decisions

## 1. Use two Go services for the trip fuel calculator

The frontend serves its embedded files and proxies to the backend on the Compose network. The backend uses the Go standard library, shares one HTTP client across requests, and limits the public OSRM instance to one uncached call per second. The optional Google mode requires a Routes API key and reports traffic-aware estimates without storing provider results. [Public OSRM policy](https://routing.openstreetmap.de/about.html) · [Google Routes API policies](https://developers.google.com/maps/documentation/routes/policies)

## 2. Remove the Django application

On December 7, 2026 the project moved to the Go calculator only. The Django station-catalog optimizer remains in Git history at commit `72fa854`.

## 3. Build the frontend with React and Vite

The owner asked for React and a new design. React 19.3.1, Vite 8.4.1, and Leaflet 1.9.4 are pinned, checked against the npm registry on December 7, 2026. Leaflet is used directly through effects and is now bundled, so the page no longer loads it from a CDN. Node runs only at image build time and the Go frontend still serves the files. The decorative road animation and startup splash were replaced by a panel and map layout.

## 4. Compress and cache in the Go frontend

Static text files are gzipped once at startup and proxied API replies on the way out, using only the standard library. Hashed build assets are cached as immutable, the font for a day, and the page is revalidated.

## 5. Reprice and place the refuel point in the browser

A price change recalculates cost in the browser from the backend's gallon figures, so it needs no new route request. The map marks the distance at which the reserve is reached, assuming even consumption along the route. It marks a distance only, since the app has no station data.

## 6. Adopt the owner's fuelroute.html design

The owner supplied a prototype and asked for it to be made functional. It is ported to React with MapLibre GL JS 5.24.1 (the prototype's version), OpenFreeMap tiles, and Photon place search, and the Go backend still provides routes. This replaces Leaflet and the browser pricing in decision 5. The prototype's dark mode is left out because the owner asked for a white theme. Its hand-placed fallback route is dropped so a result always comes from a real router; the home demo uses a saved OSRM route. [Photon terms](https://photon.komoot.io/) · [OpenFreeMap](https://openfreemap.org/)

## 7. TomTom for free live traffic

The owner wanted live traffic at no cost. TomTom's pricing page listed 20,000 free routing requests a month with no card. The backend calls it with the key in the query string (the only form this API version accepted), removes the URL from errors, does not cache results, and returns the road line and traffic delay. It is the default when `TOMTOM_API_KEY` is set. TomTom's routing docs mention plotting routes on other suppliers' maps, but its legal terms could not be read, so confirm them before any public deployment.

## 8. Station search, sharing and protection

Stations use TomTom nearby search rather than the public Overpass server, whose policy discourages app use. Searches run on request because the free allowance is small. Trips are shared through the URL and the vehicle is kept in local storage, so no database or accounts are needed. Request limits are in memory, which suits a single backend instance. The frontend sends a Content Security Policy that allows only its own files, OpenFreeMap and Photon.
