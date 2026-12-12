import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyPowerState } from "../src/power-verification.mjs";

test("router loss stays unknown and reconnecting online clears the candidate", async () => {
  let pending;
  let heartbeat = 990;
  const store = {
    setting: async () => pending,
    putSetting: async (_, value) => {
      pending = value;
    },
    bridgeLastSeen: async () => heartbeat,
    latestKnownBefore: async () => ({ state: 1, ts: 900 }),
  };

  assert.equal(await verifyPowerState(store, 0, 1000, true), null);
  assert.equal(await verifyPowerState(store, 0, 1060, true), null);
  heartbeat = 1079;
  assert.equal(await verifyPowerState(store, 1, 1080, true), 1);
  assert.equal(pending, "0");
});

test("an offline result needs another result and a newer ESP32 heartbeat", async () => {
  let pending;
  let heartbeat = 990;
  const store = {
    setting: async () => pending,
    putSetting: async (_, value) => {
      pending = value;
    },
    bridgeLastSeen: async () => heartbeat,
    latestKnownBefore: async () => ({ state: 1, ts: 900 }),
  };
  assert.equal(await verifyPowerState(store, 0, 1000, true), null);
  assert.equal(await verifyPowerState(store, 0, 1001, true), null);
  heartbeat = 1015;
  assert.equal(await verifyPowerState(store, 0, 1016, true), 0);
  assert.equal(await verifyPowerState(store, 0, 1016, false), 0);
});
