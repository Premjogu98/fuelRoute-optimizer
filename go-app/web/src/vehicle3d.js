// A car or motorbike built from extruded boxes, so it has real height when the map is tilted.
// Sizes are in screen pixels and converted to metres, so it keeps its size at any zoom.
const YELLOW = "#ffc04d";
const DARK = "#0e1420";
const GLASS = "#33415c";

// [width left, width right, length back, length front, height from, height to, colour]
const parts = {
  car: [
    ...[-1, 1].flatMap((side) => [-1, 1].map((end) => [side * 13 - 3.5, side * 13 + 3.5, end * 17 - 7, end * 17 + 7, 0, 11, DARK])),
    [-13, 13, -28, 28, 5, 15, YELLOW],
    [-11.5, 11.5, -17, 9, 15, 24, GLASS],
    [-11.5, 11.5, -14, 5, 24, 26.5, YELLOW],
    [-10, -4, 28, 29.5, 8, 12, "#ffffff"],
    [4, 10, 28, 29.5, 8, 12, "#ffffff"],
    [-11, 11, -29.5, -28, 8, 12, "#dc2626"],
  ],
  bike: [
    [-3, 3, -22, -8, 0, 15, DARK],
    [-3, 3, 10, 24, 0, 15, DARK],
    [-5, 5, -14, 12, 8, 17, YELLOW],
    [-4, 4, -14, -2, 17, 20, DARK],
    [-11, 11, 10, 13, 20, 23, DARK],
    [-6, 6, -10, 0, 20, 36, "#047857"],
    [-4.5, 4.5, -7, 2, 36, 45, YELLOW],
  ],
};

export function vehicle3d(kind, [lng, lat], heading, zoom) {
  const rad = Math.PI / 180;
  // 1.6 screen pixels per unit of the part list.
  const metresPerPixel = (1.6 * 40075016.686 * Math.cos(lat * rad)) / (512 * 2 ** zoom);
  const east = metresPerPixel / (111320 * Math.cos(lat * rad));
  const north = metresPerPixel / 110574;
  const sin = Math.sin(heading * rad);
  const cos = Math.cos(heading * rad);
  // x is to the vehicle's right, y is forward.
  const place = (x, y) => [lng + (x * cos + y * sin) * east, lat + (y * cos - x * sin) * north];
  return parts[kind].map(([left, right, back, front, base, top, color]) => ({
    type: "Feature",
    properties: { color, base: base * metresPerPixel, height: top * metresPerPixel },
    geometry: {
      type: "Polygon",
      coordinates: [[place(left, back), place(right, back), place(right, front), place(left, front), place(left, back)]],
    },
  }));
}
