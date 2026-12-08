// Units, validation, and request building. No DOM access, so node --test can cover it.
export const countries = {
  IN: {
    name: "India", locale: "en-IN", currency: "INR", symbol: "₹", distance: "km", fuel: "L",
    center: [79, 22], zoom: 4,
    defaults: { economy: "15", current: "12", capacity: "50", reserve: "3" },
    // Long enough that the default 12 litres cannot cover it. The price is a sample.
    example: "Mumbai to Goa", samplePrice: { perLitre: 100 },
    start: "19.076000, 72.877700", finish: "15.490900, 73.827800",
  },
  US: {
    name: "United States", locale: "en-US", currency: "USD", symbol: "$", distance: "mi", fuel: "gal",
    center: [-98.35, 39.5], zoom: 3,
    // Round US figures, not converted metric ones.
    defaults: { economy: "35", current: "3", capacity: "13", reserve: "1" },
    example: "Los Angeles to San Francisco", samplePrice: { perLitre: 4 / 3.785411784 },
    start: "34.052235, -118.243683", finish: "37.774900, -122.419400",
  },
};
export const distanceFactors = { km: 1.609344, mi: 1 };
export const fuelFactors = { L: 3.785411784, gal: 1 };
export const fuelLabel = (unit) => (unit === "gal" ? "US gal" : unit);
const economyFactor = (units) => distanceFactors[units.distance] / fuelFactors[units.fuel];

export const samplePrice = (profile, fuel) =>
  String(Math.round(profile.samplePrice.perLitre * (fuel === "gal" ? fuelFactors.L : 1) * 100) / 100);

function coordinatePair(text) {
  const parts = text.trim().replace(/^\((.*)\)$/, "$1").split(/\s*,\s*/);
  const pattern = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/;
  if (parts.length !== 2 || !parts.every((part) => pattern.test(part))) return null;
  return parts.map(Number);
}

export function parsePoint(text) {
  const pair = coordinatePair(text);
  if (!pair) return null;
  const [lat, lng] = pair;
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

// Digits with an optional decimal point. Commas are refused because they could mean thousands.
export const isNumber = (value) => /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value);

// Converted values are rounded for reading. The app converts from the typed values each
// time, so switching back restores exactly what was entered.
export function convertValues(values, from, to) {
  const volume = fuelFactors[to.fuel] / fuelFactors[from.fuel];
  const scale = (value, factor) =>
    !isNumber(value) || factor === 1 ? value : String(Math.round(Number(value) * factor * 100) / 100);
  const next = { ...values, economy: scale(values.economy, economyFactor(to) / economyFactor(from)) };
  for (const key of ["capacity", "current", "reserve", "idleRate"]) next[key] = scale(values[key], volume);
  next.price = scale(values.price, 1 / volume);
  return next;
}

// Returns a message for every invalid field, keyed by field name, in form order.
export function validate(values, units, profile = countries.IN) {
  const errors = {};
  const fuel = fuelLabel(units.fuel);
  for (const [key, name] of [["start", "start"], ["finish", "destination"]]) {
    if (parsePoint(values[key])) continue;
    errors[key] = coordinatePair(values[key])
      ? "Latitude must be from -90 to 90 and longitude from -180 to 180."
      : `Enter the ${name} as latitude, longitude, such as ${profile[key]}.`;
  }

  const required = { economy: "fuel economy", current: "fuel in the tank", capacity: "tank capacity", reserve: "arrival reserve" };
  const optional = { price: "price", idleMinutes: "idling time", idleRate: "idle burn" };
  for (const [key, name] of Object.entries({ ...required, ...optional })) {
    const value = values[key];
    if (value === "") {
      if (key in required) errors[key] = `Enter the ${name}.`;
    } else if (!isNumber(value)) errors[key] = `Enter the ${name} as a number, using a point for decimals and no commas.`;
    else if (Number(value) < 0) errors[key] = `The ${name} can't be negative.`;
  }

  const factor = economyFactor(units);
  const mpg = Number(values.economy) / factor;
  if (!errors.economy && (mpg < 1 || mpg > 200)) {
    const unit = units.distance === "mi" && units.fuel === "gal" ? "MPG" : `${units.distance}/${fuel}`;
    errors.economy = `Enter an economy from ${Math.ceil(factor * 10) / 10} to ${Math.floor(200 * factor)} ${unit}.`;
  }

  const capacity = Number(values.capacity);
  if (!errors.capacity && (capacity <= 0 || capacity / fuelFactors[units.fuel] > 1000)) {
    errors.capacity = `Enter a tank capacity above 0, up to ${Math.floor(1000 * fuelFactors[units.fuel])} ${fuel}.`;
  }
  if (!errors.capacity) {
    for (const [key, name] of [["current", "Fuel in the tank"], ["reserve", "The arrival reserve"]]) {
      if (!errors[key] && Number(values[key]) > capacity) {
        errors[key] = `${name} (${values[key]} ${fuel}) is more than the tank holds (${values.capacity} ${fuel}).`;
      }
    }
  }

  const minutes = Number(values.idleMinutes);
  const rate = Number(values.idleRate) / fuelFactors[units.fuel];
  if (!errors.idleMinutes && minutes > 1440) errors.idleMinutes = "Enter idling time from 0 to 1440 minutes.";
  if (errors.idleRate) {
    // Already reported above.
  } else if (rate > 20) errors.idleRate = `Enter an idle burn from 0 to ${Math.floor(20 * fuelFactors[units.fuel])} ${fuel}/hr.`;
  else if (minutes > 0 && rate === 0) errors.idleRate = "Add an idle burn rate, or set idling time to 0.";

  if (!errors.price && values.price !== "" && Number(values.price) * fuelFactors[units.fuel] > 1_000_000) {
    errors.price = "Enter a price of 0 or more, up to 1,000,000 per gallon.";
  }
  return errors;
}

// Fuel plan in gallons and miles, matching the backend's totals. Idling is spread over the
// distance. When one tank is not enough, each stop adds only what the rest of the trip needs.
export function fuelPlan({ miles, mpg, inTank, capacity, reserve, idle = 0 }) {
  const used = miles / mpg + idle;
  const perMile = miles > 0 ? used / miles : 0;
  const buy = Math.max(0, used + reserve - inTank);
  const leave = Math.min(capacity, inTank + buy);
  const legs = [{ mile: 0, fuel: leave }];
  const shortfall = Math.max(0, inTank + buy - leave);
  // Null when the reserve fills the whole tank, so no number of stops would help.
  const needed = shortfall <= 1e-9 ? 0 : capacity - reserve > 1e-9 ? Math.ceil(shortfall / (capacity - reserve) - 1e-9) : null;
  const stops = [];
  for (let i = 0, mile = 0, fuel = leave; i < Math.min(needed ?? 0, 50); i++) {
    mile += (fuel - reserve) / perMile;
    fuel = Math.min(capacity, reserve + (miles - mile) * perMile);
    stops.push(mile);
    legs.push({ mile, fuel });
  }
  const fuelAt = (x) => {
    const leg = legs.findLast((item) => item.mile <= x) ?? legs[0];
    return Math.max(0, leg.fuel - (x - leg.mile) * perMile);
  };
  return {
    used, buy, leave, stops, needed, fuelAt, arrive: fuelAt(miles),
    // Distance before the reserve is reached without adding any fuel.
    reach: perMile ? Math.max(0, (inTank - reserve) / perMile) : 0,
  };
}

const rad = Math.PI / 180;

function metres([lng1, lat1], [lng2, lat2]) {
  const h = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function bearing([lng1, lat1], [lng2, lat2]) {
  const y = Math.sin((lng2 - lng1) * rad) * Math.cos(lat2 * rad);
  const x = Math.cos(lat1 * rad) * Math.sin(lat2 * rad) -
    Math.sin(lat1 * rad) * Math.cos(lat2 * rad) * Math.cos((lng2 - lng1) * rad);
  return (Math.atan2(y, x) / rad + 360) % 360;
}

// Positions along a [lng, lat] line, addressed by the fraction of its length.
export function track(coordinates) {
  const total = [0];
  for (let i = 1; i < coordinates.length; i++) total.push(total[i - 1] + metres(coordinates[i - 1], coordinates[i]));
  const locate = (fraction) => {
    const distance = Math.max(0, Math.min(1, fraction)) * total.at(-1);
    let low = 0;
    let high = total.length - 1;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (total[middle] <= distance) low = middle;
      else high = middle;
    }
    const k = (distance - total[low]) / (total[high] - total[low] || 1);
    const [a, b] = [coordinates[low], coordinates[high]];
    return { point: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], index: low };
  };
  const at = (fraction) => locate(fraction).point;
  // The closest route vertex to a point: how far along it is, and how far off the road.
  const nearest = (point) => {
    let best = 0;
    let off = Infinity;
    coordinates.forEach((vertex, i) => {
      const away = metres(vertex, point);
      if (away < off) [best, off] = [i, away];
    });
    return { fraction: total[best] / (total.at(-1) || 1), metres: off };
  };
  return {
    coordinates,
    nearest,
    at,
    done: (fraction) => [...coordinates.slice(0, locate(fraction).index + 1), at(fraction)],
    heading: (fraction, back = 0.002, ahead = 0.002) => bearing(at(fraction - back), at(fraction + ahead)),
  };
}

export function tripPayload(values, units, currency, provider) {
  const volume = fuelFactors[units.fuel];
  return {
    start: parsePoint(values.start),
    finish: parsePoint(values.finish),
    provider,
    mpg: Number(values.economy) / economyFactor(units),
    fuel_in_tank_gallons: Number(values.current) / volume,
    tank_capacity_gallons: Number(values.capacity) / volume,
    reserve_gallons: Number(values.reserve) / volume,
    idle_minutes: Number(values.idleMinutes),
    idle_gallons_per_hour: Number(values.idleRate) / volume,
    fuel_price: values.price === "" ? null : { currency, per_gallon: Number(values.price) * volume },
  };
}

export function formatDuration(seconds) {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} hr ${minutes % 60} min` : `${minutes} min`;
}
