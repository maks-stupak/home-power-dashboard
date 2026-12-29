import assert from "node:assert/strict";
import test from "node:test";
import {
  currentOutageSince,
  outageDaysPage,
  outagePage,
} from "../src/report.mjs";

test("outage pages preserve full intervals without duplicates", async () => {
  const start = 1_000;
  const samples = [
    ...Array.from({ length: 520 }, (_, index) => ({
      ts: start + index * 180,
      state: 0,
    })),
    { ts: start + 520 * 180, state: 1 },
    { ts: start + 521 * 180, state: 0 },
    { ts: start + 522 * 180, state: 1 },
    { ts: start + 523 * 180, state: 0 },
    { ts: start + 524 * 180, state: 1 },
  ];
  const store = {
    async samplesBefore(before, limit) {
      return samples.filter(({ ts }) => ts < before).slice(-limit);
    },
  };
  const end = samples.at(-1).ts;
  const newest = await outagePage(store, end, 2);
  const older = await outagePage(store, end, 2, newest.nextCursor);
  assert.equal(newest.intervals.length, 2);
  assert.deepEqual(older.intervals, [{ from: start, to: start + 520 * 180 }]);
  assert.equal(older.nextCursor, null);
});

test("outage history pages group three Kyiv dates and preserve midnight crossings", async () => {
  const timestamp = (value) => Date.parse(value) / 1000;
  const dates = [1, 2, 4, 6, 7];
  const samples = dates.flatMap((date) => {
    const start = timestamp(`2026-12-0${date}T12:00:00+02:00`);
    return [
      { ts: start, state: 0 },
      { ts: start + 180, state: 1 },
    ];
  });
  const midnight = timestamp("2026-12-07T00:00:00+02:00");
  samples.push(
    { ts: midnight - 180, state: 0 },
    { ts: midnight, state: 0 },
    { ts: midnight + 180, state: 1 },
  );
  samples.sort((left, right) => left.ts - right.ts);
  const store = {
    async samplesBefore(before, limit) {
      return samples.filter(({ ts }) => ts < before).slice(-limit);
    },
  };
  const end = timestamp("2026-12-08T00:00:00+02:00");
  const first = await outageDaysPage(store, end);
  const second = await outageDaysPage(store, end, first.nextCursor);
  assert.deepEqual(
    first.intervals.map(({ from }) => from),
    [samples[4].ts, samples[6].ts, midnight - 180, samples.at(-2).ts],
  );
  assert.ok(
    first.intervals.some(
      ({ from, to }) => from === midnight - 180 && to === midnight + 180,
    ),
  );
  assert.equal(second.intervals.length, 2);
  assert.equal(second.nextCursor, null);
});

test("current outage and history agree across multiple unknown polls at a page boundary", async () => {
  const start = Date.parse("2026-12-11T08:21:00Z") / 1000;
  const rows = Array.from({ length: 517 }, (_, index) => ({
    ts: start + index * 180,
    state: index >= 2 && index <= 7 ? null : 0,
  }));
  const store = {
    samplesBefore: async (before, limit) =>
      rows.filter(({ ts }) => ts < before).slice(-limit),
    samplesBetween: async (from, to) =>
      rows.filter(({ ts }) => ts >= from && ts <= to),
  };
  const end = rows.at(-1).ts + 60;

  assert.equal(await currentOutageSince(store, end - 60), start);
  assert.deepEqual((await outagePage(store, end, 5)).intervals, [
    { from: start, to: end },
  ]);
});
