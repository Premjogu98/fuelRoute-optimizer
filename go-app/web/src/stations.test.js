import assert from "node:assert/strict";
import test from "node:test";
import { decodeTrip, encodeTrip } from "./share.js";
import { stationsAlong } from "./stations.js";
import { track } from "./trip.js";

test("keeps stations on the road and before the target, latest first", () => {
  const road = track(Array.from({ length: 101 }, (_, i) => [i / 100, 0]));
  const station = (name, lng, lat = 0) => ({ name, lng, lat });
  const found = stationsAlong(road, [station("early", 0.2), station("late", 0.45), station("after", 0.7), station("away", 0.4, 0.05)], 0.5);
  assert.deepEqual(found.map((s) => s.name), ["late", "early"]);
});

test("a shared link restores the trip and drops junk", () => {
  const text = encodeTrip({
    from: { point: "19.07, 72.87", text: "Mumbai" }, to: { point: "15.49, 73.82", text: "Goa" }, country: "IN",
    units: { distance: "km", fuel: "L" }, sample: true,
    values: { economy: "18", current: "5", capacity: "35", reserve: "3", price: "100", idleMinutes: "0", idleRate: "0" },
  });
  const trip = decodeTrip(`#planner?${text}`);
  assert.deepEqual([trip.from.text, trip.to.point, trip.values.economy, trip.values.price], ["Mumbai", "15.49, 73.82", "18", undefined]);
  assert.equal(decodeTrip("#planner"), null);
  assert.equal(decodeTrip("#planner?from=1,2&to=3,4&country=XX&economy=<b>").values.economy, undefined);
});
