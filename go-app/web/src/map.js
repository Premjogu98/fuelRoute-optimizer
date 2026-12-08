import maplibregl from "maplibre-gl";
import { useEffect, useRef, useState } from "react";

const STYLE = "https://tiles.openfreemap.org/styles/liberty";
const BLANK = { version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": "#dfe6ee" } }] };
const line = (coordinates, magnitude) => ({ type: "Feature", properties: { magnitude }, geometry: { type: "LineString", coordinates } });
const collection = (features) => ({ type: "FeatureCollection", features });
// What each source shows, built from the data set with show().
const sources = {
  route: (data) => line(data.route),
  done: (data) => line(data.done),
  jams: (data) => collection(data.jams.map((jam) => line(jam.coordinates, jam.magnitude))),
  vehicle: (data) => collection(data.vehicle),
};

// A MapLibre map with a route line and a travelled line. `problem` explains a missing map.
export function useMap(options) {
  const container = useRef(null);
  const [holder, setHolder] = useState(null);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let map;
    try {
      map = new maplibregl.Map({ container: container.current, style: STYLE, attributionControl: { compact: true }, ...options });
    } catch {
      setProblem("This browser cannot draw the map. Turn on hardware acceleration.");
      return;
    }
    const data = { route: [], done: [], jams: [], vehicle: [] };
    let traffic = false;
    // Live flow colours sit under the route, so the chosen road stays readable.
    const showTraffic = () => {
      if (traffic && !map.getLayer("traffic")) {
        if (!map.getSource("traffic")) {
          map.addSource("traffic", { type: "raster", tiles: [`${location.origin}/api/traffic/{z}/{x}/{y}`], tileSize: 256, attribution: "Traffic © TomTom" });
        }
        map.addLayer({ id: "traffic", type: "raster", source: "traffic" }, "casing");
      } else if (!traffic && map.getLayer("traffic")) map.removeLayer("traffic");
    };
    const paint = (changed = Object.keys(sources)) => {
      if (map.getSource("route")) {
        for (const key of changed) map.getSource(key).setData(sources[key](data));
        return;
      }
      if (!map.style?._loaded) return;
      for (const [key, build] of Object.entries(sources)) map.addSource(key, { type: "geojson", data: build(data) });
      const jamColor = ["match", ["get", "magnitude"], 1, "#f59e0b", 2, "#ea580c", 3, "#dc2626", "#7f1d1d"];
      for (const [id, source, color, width] of [["casing", "route", "#ffffff", 11], ["route", "route", "#2563eb", 6], ["done", "done", "#047857", 7], ["jams", "jams", jamColor, 7]]) {
        map.addLayer({ id, type: "line", source, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": color, "line-width": width } });
      }
      map.addLayer({
        id: "vehicle", type: "fill-extrusion", source: "vehicle",
        paint: { "fill-extrusion-color": ["get", "color"], "fill-extrusion-base": ["get", "base"], "fill-extrusion-height": ["get", "height"] },
      });
      showTraffic();
    };
    let loaded = false;
    const fallback = () => {
      if (loaded) return;
      loaded = true;
      setProblem("Map background could not load. Check your internet connection.");
      map.setStyle(BLANK);
    };
    const timer = setTimeout(fallback, 8000);
    map.on("error", (event) => /style|fetch|Failed|AJAX/i.test(event.error?.message ?? "") && fallback());
    map.on("styledata", () => !map.getSource("route") && paint());
    map.on("load", () => { loaded = true; clearTimeout(timer); paint(); });
    setHolder({
      map,
      show(changes) { Object.assign(data, changes); paint(Object.keys(changes)); },
      traffic(on) { traffic = on; if (map.getSource("route")) showTraffic(); },
    });
    return () => { clearTimeout(timer); map.remove(); setHolder(null); };
  }, []);

  return [container, holder, problem];
}

export function pin(kind, text, label) {
  const element = document.createElement("div");
  const dot = document.createElement("div");
  dot.className = `pin ${kind}`;
  dot.textContent = text;
  element.title = label;
  element.setAttribute("aria-label", label);
  element.appendChild(dot);
  return new maplibregl.Marker({ element });
}

const VEHICLES = {
  car: '<svg viewBox="0 0 46 46" class="vehicle"><rect x="13" y="4" width="20" height="38" rx="8" fill="#ffc04d" stroke="#0b1426" stroke-width="2"/><path d="M16 15q7-4 14 0l-1.5 7h-11Z M17.5 31h11l1.5 5q-7 3-14 0Z" fill="#0b1426"/></svg>',
  bike: '<svg viewBox="0 0 46 46" class="vehicle"><rect x="20" y="3" width="6" height="13" rx="3" fill="#0b1426"/><rect x="20" y="30" width="6" height="13" rx="3" fill="#0b1426"/><rect x="17" y="12" width="12" height="23" rx="6" fill="#ffc04d" stroke="#0b1426" stroke-width="2"/><path d="M11 15h24" stroke="#0b1426" stroke-width="3" stroke-linecap="round"/><circle cx="23" cy="24" r="4.5" fill="#0b1426"/></svg>',
};

export function vehicleMarker(kind) {
  const element = document.createElement("div");
  element.innerHTML = VEHICLES[kind];
  return new maplibregl.Marker({ element, rotationAlignment: "map", pitchAlignment: "map" });
}

// Turns part of the way towards a bearing, so the camera does not twitch.
export const turn = (from, to, k) => from + (((((to - from) % 360) + 540) % 360) - 180) * k;
