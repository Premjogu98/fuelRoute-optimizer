import maplibregl from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import { pin, turn, useMap, vehicleMarker } from "./map.js";
import { searchPlaces } from "./places.js";
import { decodeTrip, encodeTrip, loadVehicle, saveVehicle } from "./share.js";
import { stationsAlong } from "./stations.js";
import { vehicle3d } from "./vehicle3d.js";
import {
  convertValues, countries, distanceFactors, formatDuration, fuelFactors, fuelLabel, fuelPlan, parsePoint, samplePrice, track,
  tripPayload, validate,
} from "./trip.js";
import { reducedMotion, Roll, Tank } from "./ui.jsx";

const initial = { price: "100", idleMinutes: "0", idleRate: "0", ...countries.IN.defaults };
const vehicleKeys = ["economy", "current", "capacity", "reserve"];
const emptyPlace = { text: "", point: "" };
const wide = () => innerWidth > 980;

// Asked once. Calculating waits for it, so an early trip still uses live traffic.
let options;
const loadOptions = () => (options ??= fetch("/api/options").then((r) => r.json()).catch(() => { options = null; return {}; }));

function Place({ id, label, place, error, picking, canPick, onChange, onPick }) {
  const [hits, setHits] = useState([]);
  const [open, setOpen] = useState(false);
  const query = place.text.trim();
  const searchable = open && !place.point && query.length >= 3 && !/^-?\d/.test(query);

  // Suggestions follow typing, after a short pause.
  useEffect(() => {
    setHits([]);
    if (!searchable) return;
    let current = true;
    const timer = setTimeout(() => searchPlaces(query).then((found) => current && setHits(found)).catch(() => {}), 350);
    return () => { current = false; clearTimeout(timer); };
  }, [query, searchable]);

  return (
    <div
      className="place"
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
      onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
    >
      <div className="line">
        <label>
          {label}
          <input
            className="input" id={id} value={place.text} enterKeyHint="go" placeholder="Place or latitude, longitude" autoComplete="off"
            aria-invalid={error ? true : undefined}
            onChange={(e) => { setOpen(true); onChange({ text: e.target.value, point: "" }); }}
          />
        </label>
        {canPick && (
          <button type="button" className={`icon-btn${picking ? " on" : ""}`} aria-pressed={picking} aria-label={`Pin ${label.toLowerCase()} on map`} onClick={onPick}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" />
            </svg>
          </button>
        )}
      </div>
      {error && <span className="field-error" role="alert">{error}</span>}
      {hits.length > 0 && searchable && (
        <ul className="suggest">
          {hits.map((hit) => (
            <li key={hit.point + hit.name}>
              <button type="button" onClick={() => { setOpen(false); onChange({ text: hit.name, point: hit.point }); }}>{hit.name}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// A shared link wins over the vehicle remembered in this browser.
function startingPoint() {
  const link = decodeTrip(location.hash);
  const saved = link ?? loadVehicle();
  const country = saved?.country ?? "IN";
  const units = { distance: saved?.distance ?? countries[country].distance, fuel: saved?.fuel ?? countries[country].fuel };
  const values = { ...initial, ...countries[country].defaults, price: samplePrice(countries[country], units.fuel), ...saved?.values };
  return { link, country, units, values, sample: saved?.values.price === undefined, touched: Object.keys(saved?.values ?? {}) };
}

export default function Planner({ hidden, quick, onQuickDone }) {
  const [start] = useState(startingPoint);
  const [country, setCountry] = useState(start.country);
  const [units, setUnits] = useState(start.units);
  // What the user typed, and the units they typed it in.
  const [base, setBase] = useState({ values: start.values, units: start.units });
  // True while the price field holds the sample price, not the user's.
  const [sample, setSample] = useState(start.sample);
  const [from, setFrom] = useState(emptyPlace);
  const [to, setTo] = useState(emptyPlace);
  // Null until the user or the server's settings choose one.
  const [provider, setProvider] = useState(null);
  const [showTraffic, setShowTraffic] = useState(true);
  const [google, setGoogle] = useState(false);
  const [tomtom, setTomtom] = useState(false);
  const [route, setRoute] = useState(null);
  const [failure, setFailure] = useState("");
  const [placeErrors, setPlaceErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(null);
  const [tilt, setTilt] = useState(false);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [vehicle, setVehicle] = useState("car");
  const [canSearch, setCanSearch] = useState(false);
  // Null before searching; otherwise stations grouped by the point they come before.
  const [stations, setStations] = useState(null);
  const [searching, setSearching] = useState(false);
  const [copied, setCopied] = useState("");
  const [container, holder, mapProblem] = useMap({ center: countries[start.country].center, zoom: countries[start.country].zoom });
  const prices = useRef({});
  const touched = useRef(new Set(start.touched.filter((key) => vehicleKeys.includes(key))));
  const run = useRef(0);
  const dock = useRef(null);
  const car = useRef(null);
  const camera = useRef(0);

  const profile = countries[country];
  const values = convertValues(base.values, base.units, units);
  const label = fuelLabel(units.fuel);
  // Endpoints are checked when calculating; here only the vehicle fields matter.
  const errors = validate({ ...values, start: "0,0", finish: "0,0" }, units, profile);
  const road = useMemo(() => (route?.coordinates ? track(route.coordinates) : null), [route]);

  let plan = null;
  if (route && !Object.keys(errors).length) {
    const body = tripPayload({ ...values, start: "0,0", finish: "0,0" }, units, profile.currency, "osrm");
    plan = fuelPlan({
      miles: route.miles, mpg: body.mpg, inTank: body.fuel_in_tank_gallons, capacity: body.tank_capacity_gallons,
      reserve: body.reserve_gallons, idle: (body.idle_minutes / 60) * body.idle_gallons_per_hour,
    });
    plan.capacity = body.tank_capacity_gallons;
    plan.reserve = body.reserve_gallons;
    plan.price = body.fuel_price?.per_gallon;
  }

  const volume = (gallons) => `${(gallons * fuelFactors[units.fuel]).toFixed(1)} ${label}`;
  const distance = (miles) => `${Math.round(miles * distanceFactors[units.distance]).toLocaleString(profile.locale)} ${units.distance}`;
  const money = (amount) => new Intl.NumberFormat(profile.locale, {
    style: "currency", currency: profile.currency, ...(amount >= 100 && { minimumFractionDigits: 0, maximumFractionDigits: 0 }),
  }).format(amount);

  useEffect(() => {
    loadOptions().then((o) => {
      setGoogle(Boolean(o.google_traffic));
      setTomtom(Boolean(o.tomtom_traffic));
      setCanSearch(Boolean(o.stations));
      setProvider((old) => old ?? (o.tomtom_traffic ? "tomtom" : "osrm"));
    });
  }, []);

  useEffect(() => {
    if (!hidden) holder?.map.resize();
  }, [hidden, holder]);

  // Only values the user set are worth remembering; the sample price never is.
  useEffect(() => {
    const kept = Object.fromEntries(Object.entries(values).filter(([key]) =>
      vehicleKeys.includes(key) ? touched.current.has(key) : key === "price" ? !sample : true));
    saveVehicle(country, units, kept);
  }, [country, units, base, sample]);

  // Run a shared trip once.
  useEffect(() => {
    if (!start.link) return;
    setFrom(start.link.from);
    setTo(start.link.to);
    calculate(start.link.from, start.link.to);
  }, []);

  // Stations belong to one route and one set of tank values.
  useEffect(() => { setStations(null); setCopied(""); }, [route, base, units]);

  // Where fuel runs low: each stop, or the reserve point when one fill is enough.
  const targets = road && plan && plan.buy > 0
    ? (plan.stops.length ? plan.stops : plan.reach > 0 && plan.reach < route.miles ? [plan.reach] : []).slice(0, 5)
    : [];

  async function findStations() {
    setSearching(true);
    try {
      const groups = [];
      for (const mile of targets) {
        // Search a little before the target, so the results are reachable.
        const [lng, lat] = road.at(Math.max(0, mile - 4) / route.miles);
        const response = await fetch(`/api/stations?lat=${lat}&lng=${lng}`, { signal: AbortSignal.timeout(15000) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        groups.push({ mile, found: stationsAlong(road, data.stations, mile / route.miles) });
      }
      setStations(groups);
    } catch (error) {
      setStations({ error: error.message || "Petrol station search is unavailable right now." });
    } finally {
      setSearching(false);
    }
  }

  async function share() {
    const link = `${location.origin}/#planner?${encodeTrip({ from, to, country, units, values, sample })}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied("Link copied");
    } catch {
      history.replaceState(null, "", link);
      setCopied("Copy the link from the address bar");
    }
  }

  // A different endpoint or provider makes the drawn route wrong, so it goes.
  function clearRoute() {
    run.current++;
    setBusy(false);
    setRoute(null);
    setPlaying(false);
    setPosition(0);
    setFailure("");
    setPlaceErrors({});
  }
  const changePlace = (setter) => (place) => { setter(place); clearRoute(); };

  function edit(key, value) {
    if (vehicleKeys.includes(key)) touched.current.add(key);
    if (key === "price") setSample(false);
    setBase({ values: { ...values, [key]: value }, units });
    setPlaying(false);
  }

  // Each currency keeps its own price. Typical values follow the country; typed ones stay.
  function switchCountry(code) {
    const next = countries[code];
    const nextUnits = { distance: next.distance, fuel: next.fuel };
    prices.current[profile.currency] = sample ? null : { value: values.price, units };
    const saved = prices.current[next.currency];
    const filled = { ...convertValues(base.values, base.units, nextUnits) };
    for (const key of vehicleKeys) if (!touched.current.has(key)) filled[key] = next.defaults[key];
    filled.price = saved ? convertValues({ ...filled, price: saved.value }, saved.units, nextUnits).price : samplePrice(next, nextUnits.fuel);
    setCountry(code);
    setUnits(nextUnits);
    setBase({ values: filled, units: nextUnits });
    setSample(!saved);
    if (!route) holder?.map.jumpTo({ center: next.center, zoom: next.zoom });
  }

  async function resolve(place, name) {
    const text = place.text.trim();
    if (place.point) return place;
    if (!text) throw Object.assign(new Error(`Enter a ${name}.`), { field: name });
    if (parsePoint(text)) return { text, point: text };
    // Numbers that are not valid coordinates should not be searched as a place name.
    if (/^[-\d.,\s()+]+$/.test(text)) {
      throw Object.assign(new Error("Enter latitude from -90 to 90 and longitude from -180 to 180."), { field: name });
    }
    let hits;
    try {
      hits = await searchPlaces(text);
    } catch {
      throw Object.assign(new Error("Place search is unreachable. Type coordinates as latitude, longitude."), { field: name });
    }
    if (!hits.length) throw Object.assign(new Error(`No place found for "${text}". Try a nearby town.`), { field: name });
    return { text: hits[0].name, point: hits[0].point };
  }

  async function calculate(start = from, finish = to) {
    const mine = ++run.current;
    setPicking(null);
    setPlaying(false);
    setFailure("");
    setPlaceErrors({});
    if (Object.keys(errors).length) {
      setFailure("Fix the marked fields, then calculate again.");
      document.querySelectorAll(".side details").forEach((d) => { d.open = true; });
      return;
    }
    setBusy(true);
    try {
      const a = await resolve(start, "start");
      const b = await resolve(finish, "destination");
      if (mine !== run.current) return;
      setFrom(a);
      setTo(b);
      const chosen = provider ?? ((await loadOptions()).tomtom_traffic ? "tomtom" : "osrm");
      const body = tripPayload({ ...values, start: a.point, finish: b.point }, units, profile.currency, chosen);
      let response;
      try {
        response = await fetch("/api/trip", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000),
        });
      } catch (error) {
        throw new Error(error.name === "TimeoutError"
          ? "The calculation took too long. Try again."
          : "Can't reach the calculator. Check that it is running, then try again.");
      }
      const data = await response.json().catch(() => { throw new Error("The calculator sent a reply that couldn't be read. Try again."); });
      if (!response.ok) throw new Error(data.error || "This trip couldn't be calculated. Try again.");
      if (mine !== run.current) return;
      setPosition(0);
      setRoute({
        miles: data.distance_miles, seconds: data.route.duration_seconds, source: data.route.source,
        coordinates: data.route.geometry?.coordinates, delay: data.route.traffic_delay_seconds, jams: data.route.traffic_sections ?? [],
      });
      // On a phone, bring the route and the figures into view and close the keyboard.
      if (!wide()) {
        document.activeElement?.blur();
        requestAnimationFrame(() => holder?.map.getContainer().closest(".stage").scrollIntoView({ block: "start" }));
      }
    } catch (error) {
      if (mine !== run.current) return;
      if (error.field) setPlaceErrors({ [error.field]: error.message });
      else setFailure(error.message);
    } finally {
      if (mine === run.current) setBusy(false);
    }
  }

  function example() {
    const [aName, bName] = profile.example.split(" to ");
    const a = { text: aName, point: profile.start };
    const b = { text: bName, point: profile.finish };
    clearRoute();
    setFrom(a);
    setTo(b);
    calculate(a, b);
  }

  useEffect(() => {
    if (!quick) return;
    // The home page's own example needs no place search.
    const known = { mumbai: countries.IN.start, goa: countries.IN.finish };
    const place = (text) => ({ text, point: known[text.trim().toLowerCase()] ?? "" });
    const a = place(quick.from);
    const b = place(quick.to);
    clearRoute();
    setFrom(a);
    setTo(b);
    onQuickDone();
    calculate(a, b);
  }, [quick]);

  // Picking a point on the map, by click or from the centre for keyboard users.
  const setPoint = (which, { lat, lng }) => {
    const point = `${lat.toFixed(6)}, ${((((lng + 180) % 360) + 360) % 360 - 180).toFixed(6)}`;
    changePlace(which === "from" ? setFrom : setTo)({ text: point, point });
    setPicking(null);
    document.getElementById(which)?.focus({ preventScroll: wide() });
  };

  useEffect(() => {
    if (!holder || !picking) return;
    const canvas = holder.map.getCanvas();
    const click = (event) => setPoint(picking, event.lngLat);
    const escape = (event) => event.key === "Escape" && setPicking(null);
    canvas.style.cursor = "crosshair";
    canvas.focus({ preventScroll: true });
    if (!wide()) canvas.scrollIntoView({ block: "center" });
    holder.map.on("click", click);
    addEventListener("keydown", escape);
    return () => {
      canvas.style.cursor = "";
      holder.map.off("click", click);
      removeEventListener("keydown", escape);
    };
  }, [holder, picking]);

  useEffect(() => {
    holder?.traffic(tomtom && showTraffic);
  }, [holder, tomtom, showTraffic]);

  useEffect(() => {
    const jams = route && showTraffic ? (route.jams ?? []) : [];
    holder?.show({ jams: jams.map((jam) => ({ magnitude: jam.magnitude, coordinates: route.coordinates.slice(jam.from, jam.to + 1) })) });
  }, [holder, route, showTraffic]);

  // Route line, drawn in once.
  useEffect(() => {
    if (!holder) return;
    holder.show({ route: [], done: [] });
    if (!road) return;
    if (reducedMotion()) { holder.show({ route: road.coordinates }); return; }
    const began = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const k = Math.max(0, Math.min(1, (now - began) / 900));
      holder.show({ route: k < 1 ? road.done(1 - (1 - k) ** 3) : road.coordinates });
      if (k < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [holder, road]);

  // Endpoint, reserve and fuel stop markers. Stops are distances, not real stations.
  const aPoint = parsePoint(from.point || from.text);
  const bPoint = parsePoint(to.point || to.text);
  const marks = [];
  if (aPoint) marks.push(["a", "A", "Start", [aPoint.lng, aPoint.lat]]);
  if (bPoint) marks.push(["b", "B", "Destination", [bPoint.lng, bPoint.lat]]);
  if (road && plan) {
    if (plan.buy > 0 && plan.reach > 0 && plan.reach < route.miles) {
      marks.push(["r", "R", `Without adding fuel you reach reserve here: ${distance(plan.reach)}`, road.at(plan.reach / route.miles)]);
    }
    plan.stops.forEach((mile, i) => marks.push(["f", String(i + 1), `Refuel by here: stop ${i + 1} at ${distance(mile)}`, road.at(mile / route.miles)]));
  }
  if (Array.isArray(stations)) {
    stations.flatMap((group) => group.found).forEach((s) => marks.push(["s", "⛽", `${s.name}, ${distance(s.fraction * route.miles)} along the route`, [s.lng, s.lat]]));
  }
  const markKey = JSON.stringify(marks);
  useEffect(() => {
    if (!holder) return;
    const markers = marks.map(([kind, text, title, point]) => pin(kind, text, title).setLngLat(point).addTo(holder.map));
    return () => markers.forEach((marker) => marker.remove());
  }, [holder, markKey]);

  function fit() {
    if (!holder || !road) return;
    const bounds = new maplibregl.LngLatBounds();
    road.coordinates.forEach((point) => bounds.extend(point));
    const height = holder.map.getContainer().clientHeight;
    const bottom = wide() ? Math.max(50, Math.min((dock.current?.offsetHeight ?? 0) + 60, height - 160)) : 50;
    holder.map.fitBounds(bounds, {
      padding: { top: 60, left: 60, right: 60, bottom }, pitch: tilt ? 50 : 0, bearing: 0, duration: reducedMotion() ? 0 : 900,
    });
  }
  useEffect(() => { if (!hidden) fit(); }, [holder, road, Boolean(plan)]);

  // A flat marker from above, or a model with height in the tilted view.
  const place = useRef(0);
  place.current = position;
  function drawVehicle() {
    if (!holder || !road) return;
    const point = road.at(place.current);
    const heading = road.heading(place.current);
    car.current?.setLngLat(point).setRotation(heading);
    if (tilt) holder.show({ vehicle: vehicle3d(vehicle, point, heading, holder.map.getZoom()) });
  }

  useEffect(() => {
    if (!holder || !road) return;
    if (!tilt) car.current = vehicleMarker(vehicle).setLngLat(road.coordinates[0]).addTo(holder.map);
    drawVehicle();
    // The model is sized in pixels, so it is rebuilt as the zoom changes.
    holder.map.on("zoom", drawVehicle);
    return () => {
      holder.map.off("zoom", drawVehicle);
      car.current?.remove();
      car.current = null;
      holder.show({ vehicle: [] });
    };
  }, [holder, road, vehicle, tilt]);

  useEffect(() => {
    if (!playing || hidden) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = now;
      setPosition((old) => Math.min(1, old + (dt / 28) * speed));
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, hidden]);

  useEffect(() => {
    if (position >= 1) setPlaying(false);
    if (!holder || !road) return;
    const point = road.at(position);
    drawVehicle();
    holder.show({ done: position ? road.done(position) : [] });
    if (!playing || reducedMotion()) return;
    camera.current = turn(camera.current, tilt ? road.heading(position, 0.004, 0.02) : 0, 0.04);
    const km = route.miles * distanceFactors.km;
    holder.map.jumpTo({
      center: point, zoom: Math.max(7, Math.min(13, 15.2 - Math.log2(km + 1) * 0.68)), pitch: tilt ? 60 : 0, bearing: camera.current,
      padding: { bottom: wide() ? 180 : 0, top: 0, left: 0, right: 0 },
    });
  }, [position, vehicle]);

  function toggleTilt() {
    setTilt(!tilt);
    holder?.map.easeTo({ pitch: tilt ? 0 : 60, bearing: !tilt && road ? road.heading(position, 0.004, 0.02) : 0, duration: 800 });
  }

  const number = (key, text) => (
    <label>
      {text}
      <input
        className="input" id={key} inputMode="decimal" autoComplete="off" value={values[key]}
        aria-invalid={errors[key] ? true : undefined} onChange={(e) => edit(key, e.target.value)}
      />
      {errors[key] && <span className="field-error" role="alert">{errors[key]}</span>}
    </label>
  );

  const mile = route ? position * route.miles : 0;
  const level = plan ? plan.fuelAt(mile) : 0;

  let advice = "";
  if (plan) {
    if (plan.buy === 0) advice = "Fuel in the tank covers this trip and your reserve.";
    else if (plan.needed === null) advice = "Your reserve takes up the whole tank, so no stop can cover the trip. Lower the reserve.";
    else if (plan.needed > 0) {
      advice = `One tank is not enough. Fill up before leaving, then plan at least ${plan.needed} fuel stop${plan.needed > 1 ? "s" : ""}`
        + ` (blue markers show how far each tank reaches). Refuel first within ${distance(plan.stops[0])}.`;
    } else if (plan.reach > 0) advice = `Add ${volume(plan.buy)} before leaving. Without it you reach your reserve after ${distance(plan.reach)}.`;
    else advice = `Add ${volume(plan.buy)} before leaving. You are already at or below your reserve.`;
  }

  return (
    <main className="planner" hidden={hidden}>
      <aside className="side">
        <div className="head">
          <h2>Plan your fuel</h2>
          <button type="button" className="text-btn" onClick={example}>Try {profile.example}</button>
        </div>
        <div className="seg">
          <select aria-label="Country" value={country} onChange={(e) => switchCountry(e.target.value)}>
            {Object.entries(countries).map(([code, item]) => <option key={code} value={code}>{item.name}</option>)}
          </select>
          <select aria-label="Distance unit" value={units.distance} onChange={(e) => setUnits({ ...units, distance: e.target.value })}>
            <option value="km">km</option><option value="mi">miles</option>
          </select>
          <select aria-label="Volume unit" value={units.fuel} onChange={(e) => setUnits({ ...units, fuel: e.target.value })}>
            <option value="L">Litres</option><option value="gal">US gallons</option>
          </select>
        </div>
        <form style={{ display: "contents" }} noValidate onSubmit={(e) => { e.preventDefault(); calculate(); }}>
          <Place
            id="from" label="Start" place={from} error={placeErrors.start} canPick={provider !== "google"} picking={picking === "from"}
            onChange={changePlace(setFrom)} onPick={() => setPicking(picking === "from" ? null : "from")}
          />
          <Place
            id="to" label="Destination" place={to} error={placeErrors.destination} canPick={provider !== "google"} picking={picking === "to"}
            onChange={changePlace(setTo)} onPick={() => setPicking(picking === "to" ? null : "to")}
          />
          <button
            type="button" className="text-btn" style={{ alignSelf: "flex-end", margin: "-8px 0" }}
            onClick={() => { setFrom(to); setTo(from); clearRoute(); }}
          >
            Swap start and destination
          </button>
          <div className="row3">
            {number("economy", units.distance === "mi" && units.fuel === "gal" ? "MPG" : `${units.distance}/${label}`)}
            {number("current", `In tank (${label})`)}
            {number("price", `${profile.symbol} per ${label}`)}
          </div>
          {sample && <p className="note">Sample price, not a live one. Enter your local price.</p>}
          <details>
            <summary>Tank size, reserve and idling</summary>
            <div className="row2">
              {number("capacity", `Tank capacity (${label})`)}
              {number("reserve", `Arrival reserve (${label})`)}
              {number("idleMinutes", "Idling time (min)")}
              {number("idleRate", `Idle burn (${label}/hr)`)}
            </div>
          </details>
          {(google || tomtom) && (
            <details>
              <summary>Routing settings</summary>
              <label>
                Provider
                <select className="input" value={provider ?? "osrm"} onChange={(e) => { setProvider(e.target.value); setPicking(null); clearRoute(); }}>
                  {tomtom && <option value="tomtom">Live traffic (TomTom)</option>}
                  <option value="osrm">Standard routing, no traffic</option>
                  {google && <option value="google">Google live traffic (no map line)</option>}
                </select>
              </label>
            </details>
          )}
          {failure && <div className="error" role="alert">{failure}</div>}
          <button className={`btn primary${busy ? " busy" : ""}`} type="submit" disabled={busy}>{busy ? "Calculating" : "Calculate fuel"}</button>
        </form>
      </aside>

      <section className="stage">
        <div id="map" ref={container} />
        {mapProblem && <div className="mapnote">{mapProblem}</div>}
        <div className="tools">
          {road && <button type="button" className="btn" onClick={() => { setPlaying(false); fit(); }}>Fit route</button>}
          <button type="button" className="btn" aria-pressed={tilt} onClick={toggleTilt}>{tilt ? "2D view" : "3D view"}</button>
          {tomtom && <button type="button" className="btn" aria-pressed={showTraffic} onClick={() => setShowTraffic(!showTraffic)}>{showTraffic ? "Hide traffic" : "Show traffic"}</button>}
        </div>
        {tomtom && showTraffic && (
          <ul className="traffic-key" aria-label="Traffic colours">
            <li><i style={{ background: "#16a34a" }} />Clear</li>
            <li><i style={{ background: "#f59e0b" }} />Slow</li>
            <li><i style={{ background: "#dc2626" }} />Jam</li>
            <li className="hint">Zoom in to see city roads</li>
          </ul>
        )}
        {picking && (
          <>
            <div className="crosshair" aria-hidden="true" />
            <div className="pickbar">
              <span role="status">Click the map, or pan with arrow keys</span>
              <button type="button" className="text-btn" onClick={() => holder && setPoint(picking, holder.map.getCenter())}>Use centre</button>
              <button type="button" className="text-btn" onClick={() => setPicking(null)}>Cancel</button>
            </div>
          </>
        )}
        <div className="dock" ref={dock} data-open={plan && !picking ? "" : undefined}>
          {plan && (
            <>
              <div className="results" aria-live={playing ? "off" : "polite"}>
                <div className="gaugebox">
                  <Tank width={72} height={94} level={level / plan.capacity} reserve={plan.reserve / plan.capacity} low={level <= plan.reserve + (plan.capacity - plan.reserve) * 0.08} />
                </div>
                <div className="kpi"><span>Fuel to buy</span><b style={{ color: "var(--brand)" }}><Roll text={volume(plan.buy)} /></b><small>Trip uses {volume(plan.used)}</small></div>
                <div className="kpi">
                  <span>To pay</span>
                  <b><Roll text={plan.price === undefined ? "No price" : money(plan.buy * plan.price)} /></b>
                  <small>{plan.price === undefined ? "Enter a price for cost" : `Trip fuel cost ${money(plan.used * plan.price)}${sample ? ", sample price" : ""}`}</small>
                </div>
                <div className="kpi"><span>Distance</span><b><Roll text={distance(route.miles)} /></b><small>
                    {formatDuration(route.seconds)}, {route.source}
                    {route.delay !== undefined && (route.delay >= 60 ? `. ${formatDuration(route.delay)} traffic delay` : ". No delays reported")}
                  </small></div>
                <div className="kpi"><span>Arrive with</span><b><Roll text={volume(plan.arrive)} /></b><small>Leave with {volume(plan.leave)}</small></div>
                <div className={`advice${plan.buy > 0 ? " warn" : ""}`}>{advice}</div>
                <div className="actions">
                  {canSearch && targets.length > 0 && !Array.isArray(stations) && (
                    <button type="button" className="text-btn" disabled={searching} onClick={findStations}>
                      {searching ? "Searching" : "Find petrol stations on the way"}
                    </button>
                  )}
                  <button type="button" className="text-btn" onClick={share}>Copy trip link</button>
                  <span role="status">{copied || stations?.error}</span>
                </div>
                {Array.isArray(stations) && (
                  <ul className="stations">
                    {stations.map((group, i) => (
                      <li key={group.mile}>
                        <b>{plan.stops.length ? `Before stop ${i + 1}` : "Before your reserve"} ({distance(group.mile)})</b>
                        {group.found.length === 0 && <span>No station found on this stretch. Fill up earlier.</span>}
                        {group.found.map((s) => (
                          <button type="button" key={`${s.lat},${s.lng}`} onClick={() => holder?.map.flyTo({ center: [s.lng, s.lat], zoom: 14 })}>
                            {s.name}<small>{distance(s.fraction * route.miles)}, {s.address}</small>
                          </button>
                        ))}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {road && (
                <div className="play">
                  <button type="button" className="btn primary" onClick={() => { if (position >= 1) setPosition(0); setPlaying(!playing); }}>
                    {playing ? "Pause" : position >= 1 ? "Replay" : "Play drive"}
                  </button>
                  <input
                    type="range" min="0" max="1000" value={Math.round(position * 1000)} aria-label="Position along route"
                    aria-valuetext={`${distance(mile)}, ${volume(level)} left`}
                    onChange={(e) => { setPlaying(false); setPosition(e.target.value / 1000); }}
                  />
                  <span className="live">{distance(mile)}, {volume(level)} left</span>
                  <select aria-label="Playback speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
                    {[0.5, 1, 2, 4].map((n) => <option key={n} value={n}>{n}×</option>)}
                  </select>
                  <select aria-label="Vehicle" value={vehicle} onChange={(e) => setVehicle(e.target.value)}>
                    <option value="car">Car</option><option value="bike">Motorbike</option>
                  </select>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </main>
  );
}
