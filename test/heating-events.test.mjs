import test from "node:test";
import assert from "node:assert/strict";
import { latestDemand } from "../src/heating-events.ts";

test("uses the newest valid demand event for the configured thermostat", () => {
  const message = {
    bizCode: "devicePropertyMessage",
    bizData: {
      devId: "beok",
      properties: [
        { code: "temp_current", value: 201, time: 4500 },
        { code: "work_state", value: "open", time: 4000 },
        { code: "work_state", value: "close", time: 3500 },
        { code: "work_state", value: "close", time: 10001 },
      ],
    },
  };
  assert.deepEqual(latestDemand(message, "beok", 5000), {
    state: "Heating",
    at: 4000,
  });
  assert.equal(latestDemand(message, "another", 5000), undefined);
  assert.equal(
    latestDemand({ ...message, bizCode: "deviceEventMessage" }, "beok", 5000),
    undefined,
  );
});
