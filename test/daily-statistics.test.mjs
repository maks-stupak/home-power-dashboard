import assert from "node:assert/strict";
import { test } from "node:test";
import { dailyStatistics } from "../src/daily-statistics.mjs";
import {
  resolvePowerSampleGaps,
  MAX_OUTAGE_GAP,
} from "../src/power-samples.mjs";

const seconds = (date) => Date.parse(date) / 1000;
const storeFor = (rows) => ({
  samplesBetween: async (start, end) =>
    rows.filter(({ ts }) => ts >= start && ts <= end),
});

test("daily statistics exclude dates with no recorded power state", async () => {
  const now = seconds("2026-12-04T11:00:00Z");
  const result = await dailyStatistics(
    storeFor([
      { ts: now - 86_400, state: null },
      { ts: now - 180, state: 1 },
    ]),
    now,
  );
  assert.equal(result.today, "2026-12-04");
  assert.deepEqual(
    result.days.map(({ date, onlineSeconds, offlineSeconds }) => ({
      date,
      onlineSeconds,
      offlineSeconds,
    })),
    [{ date: "2026-12-04", onlineSeconds: 180, offlineSeconds: 0 }],
  );
});

test("a continuous outage is split at Kyiv midnight even on a short day", async () => {
  const midnight = seconds("2026-03-29T21:00:00Z");
  const result = await dailyStatistics(
    storeFor([
      { ts: midnight - 180, state: 0 },
      { ts: midnight, state: 0 },
      { ts: midnight + 180, state: 1 },
    ]),
    midnight + 360,
  );
  assert.deepEqual(
    result.days.map(({ date, offlineSeconds }) => [date, offlineSeconds]),
    [
      ["2026-03-29", 180],
      ["2026-03-30", 180],
    ],
  );
  assert.equal(result.days[0].end - result.days[0].start, 23 * 3600);
  assert.deepEqual(result.days[1].intervals, [
    { from: midnight, to: midnight + 180 },
  ]);
});

test("day details include today and keep the full 30-day completed comparison window", async () => {
  const now = seconds("2026-12-04T11:00:00Z");
  const result = await dailyStatistics(
    storeFor([
      { ts: now - 31 * 86_400, state: 0 },
      { ts: now - 30 * 86_400, state: 1 },
      { ts: now - 180, state: 1 },
    ]),
    now,
  );
  assert.deepEqual(
    result.days.map(({ date }) => date),
    ["2026-11-04", "2026-12-04"],
  );
});

test("daily statistics fill bounded outage gaps but preserve uncertain transitions", async () => {
  const start = seconds("2026-12-08T22:00:00Z");
  const rows = (next, delay) => [
    { ts: start, state: 0 },
    { ts: start + 180, state: null },
    { ts: start + delay, state: next },
  ];
  const offline = async (samples) =>
    (await dailyStatistics(storeFor(samples), start + 900)).days[0].intervals;

  assert.deepEqual(await offline(rows(0, 360)), [
    { from: start, to: start + 720 },
  ]);
  const transition = await dailyStatistics(storeFor(rows(1, 360)), start + 900);
  assert.equal(transition.days[0].singlePollGapSeconds, 180);
  assert.deepEqual(await offline(rows(1, 360)), [
    { from: start, to: start + 180 },
  ]);
  assert.deepEqual(await offline(rows(0, 540)), [
    { from: start, to: start + 900 },
  ]);
});

test("long, unbracketed and unsampled gaps stay unknown, as do verified restorations", () => {
  const sample = (ts, state) => ({ ts, state });
  const unknown = (rows) =>
    resolvePowerSampleGaps(rows).rows.filter(({ state }) => state === null);
  const gap = Array.from({ length: 10 }, (_, i) => sample((i + 1) * 180, null));
  assert.equal(
    unknown([sample(0, 0), ...gap, sample(MAX_OUTAGE_GAP + 180, 0)]).length,
    10,
  );
  assert.equal(unknown([sample(0, 0), ...gap]).length, 10);
  assert.deepEqual(unknown([sample(0, 0), sample(180, null), sample(900, 0)]), [
    sample(180, null),
  ]);
  assert.deepEqual(
    unknown([
      sample(0, 0),
      sample(180, null),
      sample(360, 1),
      sample(540, null),
      sample(720, 0),
    ]),
    [sample(180, null), sample(540, null)],
  );
  assert.equal(
    unknown([
      sample(0, 1),
      sample(180, null),
      sample(360, null),
      sample(540, 1),
    ]).length,
    2,
  );
});
