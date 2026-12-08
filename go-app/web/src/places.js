// Place search through the public Photon service, which runs on OpenStreetMap data.
export async function searchPlaces(query) {
  const response = await fetch(`https://photon.komoot.io/api/?limit=5&lang=en&q=${encodeURIComponent(query)}`, {
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`Photon returned ${response.status}`);
  const data = await response.json();
  return data.features.map(({ properties, geometry: { coordinates: [lng, lat] } }) => ({
    name: [...new Set([properties.name, properties.state, properties.country].filter(Boolean))].join(", "),
    point: `${lat.toFixed(6)}, ${lng.toFixed(6)}`,
  }));
}
