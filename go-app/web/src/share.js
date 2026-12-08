// A trip as URL parameters, and the vehicle remembered in this browser.
const fields = ["economy", "current", "capacity", "reserve", "price", "idleMinutes", "idleRate"];

export function encodeTrip({ from, to, country, units, values, sample }) {
  const query = new URLSearchParams({ from: from.point, to: to.point, fromName: from.text, toName: to.text, country, du: units.distance, vu: units.fuel });
  for (const key of fields) if (!(key === "price" && sample)) query.set(key, values[key]);
  return query.toString();
}

// Anything in a link or in storage is untrusted: unknown choices and odd values are dropped.
export function decodeSettings(source) {
  const get = (key) => (typeof source[key] === "string" && source[key].length <= 120 ? source[key] : undefined);
  const values = {};
  for (const key of fields) if (get(key) !== undefined && /^\d*\.?\d*$/.test(get(key))) values[key] = get(key);
  const pick = (key, allowed) => (allowed.includes(get(key)) ? get(key) : undefined);
  return { country: pick("country", ["IN", "US"]), distance: pick("du", ["km", "mi"]), fuel: pick("vu", ["L", "gal"]), values, get };
}

export function decodeTrip(hash) {
  const [, query] = hash.split("?");
  if (!query) return null;
  const settings = decodeSettings(Object.fromEntries(new URLSearchParams(query)));
  const place = (key) => ({ point: settings.get(key) ?? "", text: settings.get(`${key}Name`) ?? settings.get(key) ?? "" });
  const from = place("from");
  const to = place("to");
  return from.point && to.point ? { ...settings, from, to } : null;
}

const key = "fuelroute-vehicle";

export function loadVehicle() {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    return saved && typeof saved === "object" ? decodeSettings(saved) : null;
  } catch {
    return null;
  }
}

export function saveVehicle(country, units, values) {
  try {
    localStorage.setItem(key, JSON.stringify({ country, du: units.distance, vu: units.fuel, ...values }));
  } catch {
    // Private browsing can refuse storage; the app works without it.
  }
}
