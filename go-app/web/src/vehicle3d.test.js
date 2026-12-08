import assert from "node:assert/strict";
import test from "node:test";
import { vehicle3d } from "./vehicle3d.js";

test("a vehicle has height and faces its heading", () => {
  const parts = vehicle3d("car", [73, 19], 90, 10);
  const body = parts[4];
  assert.ok(body.properties.height > body.properties.base);
  const lngs = body.geometry.coordinates[0].map(([lng]) => lng);
  const lats = body.geometry.coordinates[0].map(([, lat]) => lat);
  // Heading east, the car is longer east to west than north to south.
  assert.ok(Math.max(...lngs) - Math.min(...lngs) > Math.max(...lats) - Math.min(...lats));
  assert.ok(vehicle3d("bike", [73, 19], 0, 10).length > 3);
});
