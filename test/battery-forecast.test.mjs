import assert from "node:assert/strict";
import { test } from "node:test";
import {
  batteryForecast,
  cachedBatteryForecast,
} from "../src/battery-forecast.mjs";

const now = Date.parse("2026-12-11T11:00:00Z");
const reading = (minutes, currentAmps, chargePercent = 60) => ({
  measuredAt: now - minutes * 60_000,
  currentAmps,
  chargePercent,
  remainingAh: chargePercent,
  voltageVolts: 13,
  cellVolts: [3.25, 3.25, 3.25, 3.25],
  diagnostics: null,
  minSpreadMv: 0,
  maxSpreadMv: 0,
});
const trend = (start, end, amps) =>
  Array.from({ length: start - end + 1 }, (_, index) =>
    reading(start - index, amps),
  );
const store = (samples) => ({ batteryTrendSince: async () => samples });

test("battery forecasts to 100 percent from the active charge run", async () => {
  const samples = [...trend(20, 11, 20), ...trend(10, 1, 10)];
  assert.deepEqual(await batteryForecast(store(samples), reading(0, 10), now), {
    targetPercent: 100,
    seconds: 4 * 3600,
  });
});

test("discharge starts with history and adapts to a sustained higher load", async () => {
  const past = trend(100, 70, -5);
  assert.deepEqual(await batteryForecast(store(past), reading(0, -10), now), {
    targetPercent: 10,
    seconds: 10 * 3600,
  });
  assert.deepEqual(
    await batteryForecast(
      store([...past, ...trend(30, 1, -10)]),
      reading(0, -10),
      now,
    ),
    { targetPercent: 10, seconds: Math.round(180_000 / 7.625) },
  );
});

test("a half-hour drop in load only nudges the daily discharge forecast", async () => {
  const samples = [...trend(720, 240, -10), ...trend(30, 1, -1)];
  const forecast = await batteryForecast(store(samples), reading(0, -1), now);
  assert.equal(forecast.targetPercent, 10);
  assert.ok(forecast.seconds > 5 * 3600 && forecast.seconds < 6 * 3600);
});

test("battery forecasts require fresh readings and never treat idle as charging", async () => {
  assert.equal(await batteryForecast(store([]), reading(3, 10), now), null);
  assert.equal(await batteryForecast(store([]), reading(0, 0), now), null);
  assert.equal(await batteryForecast(store([]), reading(0, -10), now), null);
  assert.deepEqual(await batteryForecast(store([]), reading(0, -10, 9), now), {
    targetPercent: 10,
    seconds: 0,
  });
});

test("a fresh charging reading gives an initial forecast while the run is short", async () => {
  const latest = { ...reading(0, 17.69, 73), remainingAh: 73.1 };
  const forecast = await batteryForecast(store([]), latest, now);
  assert.equal(forecast.targetPercent, 100);
  assert.ok(forecast.seconds > 90 * 60 && forecast.seconds < 93 * 60);
});

test("dashboard reuses the battery model while updating the forecast for the latest charge", async () => {
  const settings = new Map();
  let reads = 0;
  const cachedStore = {
    setting: async (key) => settings.get(key),
    putSetting: async (key, value) => settings.set(key, value),
    batteryTrendSince: async () => {
      reads++;
      return trend(10, 1, 10);
    },
  };
  const a = await cachedBatteryForecast(cachedStore, reading(0, 10), now);
  const b = await cachedBatteryForecast(
    cachedStore,
    reading(-1, 10, 61),
    now + 60_000,
  );
  assert.equal(reads, 1);
  assert.ok(b.seconds < a.seconds);
  await cachedBatteryForecast(cachedStore, reading(-1, -10, 61), now + 60_000);
  assert.equal(reads, 2);
});
