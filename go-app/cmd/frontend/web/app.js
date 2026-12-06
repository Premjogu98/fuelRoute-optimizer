const form = document.querySelector("#trip-form");
const mapCard = document.querySelector("#map-card");
const mapHint = document.querySelector("#map-hint");
const fitRoute = document.querySelector("#fit-route");
const results = document.querySelector("#results");
const tripLoading = document.querySelector("#trip-loading");
const statusLine = document.querySelector("#status");
const provider = document.querySelector("#provider");
const picks = document.querySelectorAll(".map-pick");
const inputs = { start: form.elements.start, finish: form.elements.finish };
const country = document.querySelector("#country");
const { distanceUnit, fuelUnit, economy, capacity, current, reserve, idleRate, price } = form.elements;
const countries = {
  IN: {
    locale: "en-IN", currency: "INR", symbol: "₹", distance: "km", fuel: "L",
    center: [22, 79], zoom: 5,
    start: "19.4314251, 72.8206159", finish: "20.3917355, 72.823262",
  },
  US: {
    locale: "en-US", currency: "USD", symbol: "$", distance: "mi", fuel: "gal",
    center: [39.5, -98.35], zoom: 4,
    start: "34.052235, -118.243683", finish: "32.715736, -117.161087",
  },
};
const distanceFactors = { km: 1.609344, mi: 1 };
const fuelFactors = { L: 3.785411784, gal: 1 };
const submit = form.querySelector('button[type="submit"]');
const example = document.querySelector("#example");
const swap = document.querySelector("#swap");
const fieldsets = form.querySelectorAll("fieldset");
let activePoint;
let map;
let layers;
let playback;
let lastTrip;
let units = { distance: distanceUnit.value, fuel: fuelUnit.value };
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

document.addEventListener("click", (event) => {
  const control = event.target.closest("button, summary, .hero-link, .leaflet-control-zoom a");
  if (!control || control.matches(':disabled, [aria-disabled="true"]') || reducedMotion.matches) return;
  control.animate([{ scale: .94 }, { scale: 1.035, offset: .55 }, { scale: 1 }], {
    duration: 300,
    easing: "ease-out",
  });
}, { capture: true });

document.addEventListener("change", (event) => {
  if (!event.target.matches("select") || reducedMotion.matches) return;
  event.target.animate([
    { boxShadow: "0 0 0 5px #42b58c70", backgroundColor: "#cff2e4" },
    { boxShadow: "0 0 0 9px #42b58c00" },
  ], { duration: 420, easing: "ease-out" });
});

if (window.L) {
  const profile = countries[country.value];
  map = L.map("map").setView(profile.center, profile.zoom);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · <a href="https://www.openstreetmap.org/fixthemap">Fix the map</a>',
  }).addTo(map);
  layers = L.featureGroup().addTo(map);
  playback = createRoutePlayback(map);
  fitRoute.addEventListener("click", fitMapToRoute);
  map.on("click", ({ latlng }) => {
    if (!activePoint) return;
    setPoint(activePoint, `${latlng.lat.toFixed(6)}, ${latlng.lng.toFixed(6)}`);
    inputs[activePoint].focus({ preventScroll: true });
    selectPoint(null);
    draw();
    if (!reducedMotion.matches) {
      const ripple = L.marker(latlng, {
        icon: L.divIcon({ className: "map-pick-ripple", iconSize: [0, 0] }),
        interactive: false,
        keyboard: false,
      }).addTo(map);
      window.setTimeout(() => ripple.remove(), 650);
    }
  });
} else {
  picks.forEach((button) => { button.disabled = true; });
  mapHint.textContent = "Map unavailable. You can still enter coordinates.";
}

function clearResult() {
  lastTrip = undefined;
  results.hidden = true;
}

function setStatus(message, tone = "", input) {
  const target = input?.closest(".point, label") || form;
  if (statusLine.parentElement !== target) target.append(statusLine);
  statusLine.textContent = message;
  statusLine.dataset.tone = tone;
}

function invalid(input, message) {
  const details = input.closest("details");
  if (details) details.open = true;
  input.setAttribute("aria-invalid", "true");
  setStatus(message, "error", input);
  input.focus();
}

function setPoint(name, value) {
  inputs[name].value = value;
  pointChanged(inputs[name]);
}

function pointChanged(input) {
  input.removeAttribute("aria-invalid");
  swap.disabled = !inputs.start.value || !inputs.finish.value;
  clearResult();
  playback?.setRoute(null);
  fitRoute.hidden = true;
  setStatus("");
}

function fuelLabel(unit) {
  return unit === "gal" ? "US gal" : unit;
}

function economyFactor(selection) {
  return distanceFactors[selection.distance] / fuelFactors[selection.fuel];
}

function refreshLabels() {
  const profile = countries[country.value];
  const fuel = fuelLabel(units.fuel);
  const economyUnit = units.distance === "mi" && units.fuel === "gal" ? "MPG (US)" : `${units.distance}/${fuel}`;
  document.querySelector("#economy-label").textContent = `Fuel economy (${economyUnit})`;
  document.querySelector("#capacity-label").textContent = `Tank capacity (${fuel})`;
  document.querySelector("#current-label").textContent = `Fuel in tank (${fuel})`;
  document.querySelector("#reserve-label").textContent = `Arrival reserve (${fuel})`;
  document.querySelector("#idle-label").textContent = `Idle burn (${fuel}/hr)`;
  document.querySelector("#price-label").textContent = `Fuel price (${profile.symbol}/${fuel})`;
  inputs.start.placeholder = profile.start;
  inputs.finish.placeholder = profile.finish;
}

function convert(input, factor) {
  if (input.value !== "" && factor !== 1) {
    input.value = Number((Number(input.value) * factor).toPrecision(12));
  }
}

function switchUnits() {
  const next = { distance: distanceUnit.value, fuel: fuelUnit.value };
  const volumeRatio = fuelFactors[next.fuel] / fuelFactors[units.fuel];
  convert(economy, economyFactor(next) / economyFactor(units));
  for (const input of [capacity, current, reserve, idleRate]) convert(input, volumeRatio);
  convert(price, 1 / volumeRatio);
  units = next;
  refreshLabels();
  if (lastTrip) show(lastTrip);
}

distanceUnit.addEventListener("change", switchUnits);
fuelUnit.addEventListener("change", switchUnits);
country.addEventListener("change", () => {
  const profile = countries[country.value];
  price.value = "";
  if (lastTrip) delete lastTrip.cost;
  distanceUnit.value = profile.distance;
  fuelUnit.value = profile.fuel;
  switchUnits();
  if (map && !inputs.start.value && !inputs.finish.value) map.setView(profile.center, profile.zoom);
});
for (const input of [economy, capacity, current, reserve, idleRate, price, form.elements.idleMinutes]) {
  input.addEventListener("input", () => {
    input.removeAttribute("aria-invalid");
    clearResult();
    setStatus("");
  });
}
refreshLabels();

function selectPoint(name) {
  activePoint = name;
  picks.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.target === name)));
  if (map) {
    if (name) mapHint.textContent = `Select your ${name === "start" ? "start" : "destination"} on the map.`;
    else mapHint.textContent = "Use “Pick on map” to set either endpoint.";
  }
}

function point(text) {
  const parts = text.trim().replace(/^\((.*)\)$/, "$1").split(/\s*,\s*/);
  const pattern = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/;
  if (parts.length !== 2 || !parts.every((part) => pattern.test(part))) return null;
  const [lat, lng] = parts.map(Number);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

function draw(geometry) {
  if (!map || provider.value !== "osrm") return;
  layers.clearLayers();
  if (geometry) {
    L.geoJSON(geometry, { style: { className: "drawn-route", color: "#006a60", weight: 5 } }).addTo(layers);
  }
  for (const [name, color] of [["start", "#006a60"], ["finish", "#a64b23"]]) {
    const coords = point(inputs[name].value);
    if (coords) L.circleMarker([coords.lat, coords.lng], {
      color, fillColor: color, fillOpacity: 1, radius: 7,
    }).bindTooltip(name === "start" ? "Start" : "Destination").addTo(layers);
  }
  playback.setRoute(geometry);
  fitRoute.hidden = !geometry;
  if (geometry) {
    fitMapToRoute();
    mapHint.textContent = "Use the controls below to preview the drive.";
  } else if (!activePoint) {
    mapHint.textContent = "Use “Pick on map” to set either endpoint.";
  }
}

function fitMapToRoute() {
  map.fitBounds(layers.getBounds(), { padding: [26, 26], maxZoom: 13, animate: false });
}

picks.forEach((button) => button.addEventListener("click", () => {
  selectPoint(button.dataset.target === activePoint ? null : button.dataset.target);
  if (window.innerWidth <= 768) mapCard.scrollIntoView({ block: "start" });
}));
for (const input of Object.values(inputs)) {
  input.addEventListener("input", () => pointChanged(input));
  input.addEventListener("change", () => draw());
}
form.addEventListener("invalid", ({ target }) => {
  const details = target.closest("details");
  if (details) details.open = true;
}, true);

example.addEventListener("click", () => {
  const profile = countries[country.value];
  setPoint("start", profile.start);
  setPoint("finish", profile.finish);
  draw();
  form.requestSubmit();
});

swap.addEventListener("click", () => {
  const start = inputs.start.value;
  setPoint("start", inputs.finish.value);
  setPoint("finish", start);
  draw();
});

provider.addEventListener("change", () => {
  const google = provider.value === "google";
  selectPoint(null);
  mapCard.hidden = google;
  playback?.setRoute(null);
  fitRoute.hidden = true;
  clearResult();
  setStatus("");
  picks.forEach((button) => { button.hidden = google; });
  document.querySelector("#provider-note").textContent = google
    ? "Paste your coordinates. The estimate includes live traffic."
    : "Standard routing estimates drive time using typical road speeds.";
  if (!google && map) {
    requestAnimationFrame(() => { map.invalidateSize(); draw(); });
  }
});
fetch("/api/options").then((response) => response.json()).then((options) => {
  const googleOption = provider.querySelector('[value="google"]');
  googleOption.disabled = !options.google_traffic;
  if (!options.google_traffic) googleOption.textContent = "Google live traffic (API key required)";
}).catch(() => {});

function duration(seconds) {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} hr ${minutes % 60} min` : `${minutes} min`;
}

function show(trip) {
  const { fuel, route, cost } = trip;
  document.querySelector("#view-route").hidden = !route.geometry;
  const profile = countries[country.value];
  const num = new Intl.NumberFormat(profile.locale, { maximumFractionDigits: 2 });
  const volume = fuelFactors[units.fuel];
  const label = fuelLabel(units.fuel);
  document.querySelector("#buy").textContent = `${num.format(fuel.gallons_to_buy * volume)} ${label}`;
  document.querySelector("#consumed").textContent = `${num.format(fuel.consumption_gallons * volume)} ${label}`;
  document.querySelector("#distance").textContent = `${num.format(trip.distance_miles * distanceFactors[units.distance])} ${units.distance}`;
  document.querySelector("#duration").textContent = duration(route.duration_seconds);
  document.querySelector("#trip-cost-card").hidden = !cost;
  document.querySelector("#purchase-cost-card").hidden = !cost;
  if (cost) {
    const money = new Intl.NumberFormat(profile.locale, { style: "currency", currency: cost.currency });
    document.querySelector("#trip-cost").textContent = money.format(cost.fuel_consumed_cost);
    document.querySelector("#purchase-cost").textContent = money.format(cost.fuel_purchase_cost);
  }
  const traffic = document.querySelector("#traffic");
  traffic.hidden = route.no_traffic_seconds == null;
  if (!traffic.hidden) traffic.textContent = `Without traffic: ${duration(route.no_traffic_seconds)}.`;
  let range = "Fuel in the tank covers this trip and your reserve.";
  if (fuel.stop_needed_en_route) range = "This trip and reserve exceed one full tank. Plan a fuel stop along the way.";
  else if (fuel.gallons_to_buy > 0) range = "Buy this fuel before leaving to reach your destination with the selected reserve.";
  document.querySelector("#fuel-summary").dataset.tone = fuel.stop_needed_en_route ? "caution" : "";
  document.querySelector("#range").textContent = range;
  document.querySelector("#source").textContent = `Route and travel time: ${route.source}`;
  results.hidden = false;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  const data = new FormData(form);
  const start = point(data.get("start"));
  const finish = point(data.get("finish"));
  clearResult();
  draw();
  if (!start) return invalid(inputs.start, "Enter a valid start as latitude, longitude.");
  if (!finish) return invalid(inputs.finish, "Enter a valid destination as latitude, longitude.");
  if (Number(capacity.value) <= 0) return invalid(capacity, "Tank capacity must be greater than zero.");
  if (Number(current.value) > Number(capacity.value)) return invalid(current, "Fuel in tank cannot exceed tank capacity.");
  if (Number(reserve.value) > Number(capacity.value)) return invalid(reserve, "Arrival reserve cannot exceed tank capacity.");
  const mpg = Number(data.get("economy")) / economyFactor(units);
  if (mpg < 1 || mpg > 200) {
    const factor = economyFactor(units);
    const num = new Intl.NumberFormat(countries[country.value].locale, { maximumFractionDigits: 2 });
    return invalid(economy, `Enter a fuel economy from ${num.format(factor)} to ${num.format(200 * factor)} in the selected units.`);
  }
  submit.disabled = true;
  submit.textContent = "Calculating…";
  form.setAttribute("aria-busy", "true");
  example.disabled = true;
  swap.disabled = true;
  country.disabled = true;
  distanceUnit.disabled = true;
  fuelUnit.disabled = true;
  selectPoint(null);
  fieldsets.forEach((fieldset) => { fieldset.disabled = true; });
  tripLoading.hidden = false;
  setStatus("");
  const volume = fuelFactors[units.fuel];
  try {
    const response = await fetch("/api/trip", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        start, finish, mpg, provider: data.get("provider"),
        fuel_in_tank_gallons: Number(data.get("current")) / volume,
        tank_capacity_gallons: Number(data.get("capacity")) / volume,
        reserve_gallons: Number(data.get("reserve")) / volume,
        idle_minutes: Number(data.get("idleMinutes")),
        idle_gallons_per_hour: Number(data.get("idleRate")) / volume,
        fuel_price: data.get("price") === "" ? null : {
          currency: countries[country.value].currency, per_gallon: Number(data.get("price")) * volume,
        },
      }),
    });
    const trip = await response.json();
    if (!response.ok) throw new Error(trip.error || "Could not calculate this trip.");
    lastTrip = trip;
    show(trip);
    draw(trip.route.geometry);
    setStatus("");
    results.focus({ preventScroll: true });
    if (window.matchMedia("(max-width: 48rem)").matches) results.scrollIntoView({ block: "start" });
  } catch (error) {
    setStatus(error.message, "error");
  } finally {
    tripLoading.hidden = true;
    submit.disabled = false;
    submit.textContent = "Calculate fuel";
    form.removeAttribute("aria-busy");
    example.disabled = false;
    swap.disabled = !inputs.start.value || !inputs.finish.value;
    country.disabled = false;
    distanceUnit.disabled = false;
    fuelUnit.disabled = false;
    fieldsets.forEach((fieldset) => { fieldset.disabled = false; });
  }
});

document.documentElement.classList.add("motion-ready");
