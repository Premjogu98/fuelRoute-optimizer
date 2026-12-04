const form = document.querySelector("#route-form");
const statusLine = document.querySelector("#status");
const submitButton = form.querySelector("button");
const stopList = document.querySelector("#stop-list");
const stopSection = document.querySelector("#stops");
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const miles = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

if (typeof L === "undefined") {
  statusLine.textContent = "The map library could not load.";
  submitButton.disabled = true;
} else {
  const map = L.map("map").setView([39.5, -98.35], 4);
  const layers = L.featureGroup().addTo(map);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · <a href="https://www.openstreetmap.org/fixthemap">Fix the map</a>',
  }).addTo(map);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const { start, finish } = Object.fromEntries(new FormData(form));
    statusLine.textContent = "Planning the route…";
    submitButton.disabled = true;
    layers.clearLayers();
    stopList.replaceChildren();
    stopSection.hidden = true;
    try {
      const response = await fetch(form.dataset.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ start, finish }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (result.error?.code === "no_feasible_fuel_plan") {
          drawRoute(result, { color: "#aa5200", weight: 5, dashArray: "9 8" });
          const { gap_miles, available_range_miles } = result.error;
          statusLine.textContent = `No fuel plan in the catalog. The ${miles.format(gap_miles)}-mile gap exceeds the ${miles.format(available_range_miles)}-mile range.`;
          return;
        }
        throw new Error(result.error?.message || "The route could not be planned.");
      }
      drawRoute(result, { color: "#165b4b", weight: 5 });
      showFuelPlan(result);
    } catch (error) {
      statusLine.textContent = error.message || "The route could not be planned.";
    } finally {
      submitButton.disabled = false;
    }
  });

  function drawRoute(result, style) {
    L.geoJSON(result.route.geometry, { style }).addTo(layers);
    marker(result.start.coordinates, result.start.label, "#167252");
    marker(result.finish.coordinates, result.finish.label, "#253b6a");
    map.fitBounds(layers.getBounds(), { padding: [30, 30], maxZoom: 13 });
  }

  function showFuelPlan(result) {
    for (const stop of result.fuel.stops) {
      const description = `${stop.name}, ${stop.city}, ${stop.state} · mile ${miles.format(stop.mile)} · ${stop.gallons_purchased} gal · ${usd.format(stop.cost_usd)}`;
      marker(stop.coordinates, description, "#aa5200");
      const item = document.createElement("li");
      item.textContent = description;
      stopList.append(item);
    }
    const count = result.fuel.stops.length;
    stopSection.hidden = count === 0;
    statusLine.textContent = `${miles.format(result.route.distance_miles)} miles · ${count} fuel ${count === 1 ? "stop" : "stops"} · ${usd.format(result.fuel.total_cost_usd)} in fuel purchases`;
  }

  function marker([longitude, latitude], text, color) {
    const caption = document.createElement("span");
    caption.textContent = text;
    L.circleMarker([latitude, longitude], {
      radius: 7, color, fillColor: color, fillOpacity: 1, weight: 2,
    }).bindPopup(caption).addTo(layers);
  }
}
