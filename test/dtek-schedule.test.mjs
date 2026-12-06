import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSchedule } from "../src/dtek-schedule.mjs";

const now = Date.parse("2026-12-05T22:00:00Z");
const date = "2026-12-06T00:00:00+02:00";

test("schedule uses Kyiv dates and includes only planned outages", () => {
  const schedule = normalizeSchedule(
    {
      today: {
        date,
        status: "ScheduleApplies",
        slots: [
          { start: 0, end: 90, type: "Definite" },
          { start: 90, end: 1440, type: "NotPlanned" },
        ],
      },
      tomorrow: { date: "2026-12-07T00:00:00+02:00", status: "NoOutages" },
    },
    "1.1",
    now,
  );
  assert.deepEqual(schedule.today.windows, [{ start: 0, end: 90 }]);
  assert.equal(schedule.tomorrow.status, "published");
  assert.deepEqual(schedule.tomorrow.windows, []);
});

test("stale dates and emergency notices have no planned windows", () => {
  const schedule = normalizeSchedule(
    {
      today: { date, status: "EmergencyShutdowns" },
      tomorrow: { date, status: "NoOutages" },
    },
    "1.1",
    now,
  );
  assert.equal(schedule.today.status, "emergency");
  assert.equal(schedule.tomorrow.status, "unpublished");
});
