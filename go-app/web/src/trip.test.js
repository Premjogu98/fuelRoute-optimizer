import assert from "node:assert/strict";
import test from "node:test";
import {
  convertValues, countries, formatDuration, fuelPlan, parsePoint, samplePrice, track, tripPayload, validate,
} from "./trip.js";

const metric = { distance: "km", fuel: "L" };
const us = { distance: "mi", fuel: "gal" };
const values = {
  start: "19.4, 72.8", finish: "(20.3, 72.8)", economy: "15", current: "12", price: "100",
  capacity: "50", reserve: "3", idleMinutes: "0", idleRate: "0",
};



test("parses coordinate pairs and rejects bad ones", () => {
  assert.deepEqual(parsePoint("(34.05, -118.24)"), { lat: 34.05, lng: -118.24 });
  for (const bad of ["", "91, 0", "0, 181", "a, b", "1"]) assert.equal(parsePoint(bad), null);
});

test("conversion rounds for display and leaves same-unit values untouched", () => {
  assert.equal(convertValues(values, metric, us).current, "3.17");
  assert.deepEqual(convertValues(values, metric, metric), values);
});

test("validation reports every failing field", () => {
  assert.deepEqual(validate(values, metric), {});
  const errors = validate({ ...values, start: "", capacity: "8", reserve: "9", economy: "", idleMinutes: "10" }, metric);
  assert.deepEqual(Object.keys(errors).sort(), ["current", "economy", "idleRate", "reserve", "start"]);
  assert.match(errors.current, /12 L.*8 L/);
});

test("payload is sent in miles and US gallons", () => {
  const body = tripPayload(values, metric, "INR", "osrm");
  assert.ok(Math.abs(body.fuel_price.per_gallon - 378.5411784) < 1e-9);
  assert.ok(Math.abs(body.fuel_in_tank_gallons - 12 / 3.785411784) < 1e-9);
  assert.equal(tripPayload({ ...values, price: "" }, metric, "INR", "osrm").fuel_price, null);
});

test("formats durations", () => {
  assert.equal(formatDuration(8565.6), "2 hr 23 min");
  assert.equal(formatDuration(540), "9 min");
});

test("sample prices follow the fuel unit", () => {
  assert.equal(samplePrice(countries.IN, "L"), "100");
  assert.equal(samplePrice(countries.US, "gal"), "4");
});

test("commas and stray letters are rejected, not silently dropped", () => {
  for (const price of ["4,5", "45e", "abc"]) {
    assert.ok(validate({ ...values, price }, metric).price, price);
  }
  assert.match(validate({ ...values, start: "20, 200" }, metric).start, /-180 to 180/);
  assert.match(validate({ ...values, start: "x" }, us, countries.US).start, /34\.05/);
});

test("a trip that fits one fill has no stops", () => {
  const plan = fuelPlan({ miles: 300, mpg: 30, inTank: 3, capacity: 15, reserve: 1 });
  assert.deepEqual([plan.used, plan.buy, plan.leave, plan.needed, plan.reach], [10, 8, 11, 0, 60]);
  assert.equal(plan.arrive, 1);
});

test("a small tank gets every stop and arrives with the reserve", () => {
  const plan = fuelPlan({ miles: 300, mpg: 30, inTank: 2, capacity: 4, reserve: 1 });
  assert.deepEqual([plan.needed, plan.stops], [3, [90, 180, 270]]);
  assert.equal(plan.arrive, 1);
  assert.equal(fuelPlan({ miles: 300, mpg: 30, inTank: 2, capacity: 4, reserve: 4 }).needed, null);
});

test("finds points along a route", () => {
  const road = track([[0, 0], [1, 0], [2, 0]]);
  assert.ok(Math.abs(road.at(0.75)[0] - 1.5) < 1e-6);
  assert.equal(road.done(0.75).length, 3);
  assert.equal(Math.round(road.heading(0.5)), 90);
});
