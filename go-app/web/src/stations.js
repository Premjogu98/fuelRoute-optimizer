// Choosing petrol stations that sit on the road, before the point where fuel runs low.
const OFF_ROAD_METRES = 700;

export function stationsAlong(road, stations, targetFraction, limit = 3) {
  return stations
    .map((station) => ({ ...station, ...road.nearest([station.lng, station.lat]) }))
    .filter((station) => station.metres <= OFF_ROAD_METRES && station.fraction <= targetFraction)
    // The last ones before the target let you arrive there with the least stops.
    .sort((a, b) => b.fraction - a.fraction)
    .slice(0, limit);
}
