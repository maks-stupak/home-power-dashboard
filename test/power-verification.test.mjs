import assert from "node:assert/strict";
import { test } from "node:test";
import {
  claimTapoLossConfirmation,
  resolveGridPower,
  verifyPowerState,
} from "../src/power-verification.mjs";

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
  assert.equal(await verifyPowerState(store, 0, 1001, true, true), 0);
  assert.equal(pending, "0");
  assert.equal(await verifyPowerState(store, 0, 1001, true), null);
  heartbeat = 1015;
  assert.equal(await verifyPowerState(store, 0, 1016, true), 0);
  assert.equal(await verifyPowerState(store, 0, 1016, false), 0);
});

test("Tapo can corroborate power without turning an API error into an outage", async (t) => {
  let online = true;
  let requests = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    requests++;
    assert.equal(new URL(url).searchParams.get("grid"), "1");
    if (online === null) return new Response(null, { status: 502 });
    return Response.json({ online });
  });
  const env = {
    TAPO_GRID_SOURCE_ENABLED: "true",
    BLUETTI_READER_URL: "https://reader.example/api/power",
    BLUETTI_READER_TOKEN: "not-a-production-token",
    BMS_INGEST_TOKEN: "test",
  };
  const store = {
    setting: async () => undefined,
    bridgeLastSeen: async () => null,
  };
  assert.equal(await resolveGridPower(env, store, 1, 1000), 1);
  assert.equal(requests, 0);
  assert.equal(await resolveGridPower(env, store, 0, 1000, true), 1);
  assert.equal(await resolveGridPower(env, store, null, 1000), 1);
  online = false;
  assert.equal(await resolveGridPower(env, store, 0, 1000, true), null);
  online = null;
  assert.equal(await resolveGridPower(env, store, null, 1000, true), null);
});

test("recent Tapo loss uses the bounded Tuya check only when it can confirm a transition", async () => {
  let pending = 0;
  let grid = 1;
  let heartbeat = 955;
  let claims = 0;
  const store = {
    latestKnownBefore: async () => ({ state: grid }),
    setting: async (key) =>
      key === "bluetti_input"
        ? JSON.stringify({ checkedAt: 900 })
        : String(pending),
    bridgeLastSeen: async () => heartbeat,
    claimLivePowerRefresh: async () => {
      claims++;
      return true;
    },
  };
  const env = { TAPO_GRID_SOURCE_ENABLED: "true", BMS_INGEST_TOKEN: "test" };
  assert.equal(await claimTapoLossConfirmation(env, store, 960), true);
  heartbeat = 1015;
  assert.equal(await claimTapoLossConfirmation(env, store, 1020), false);
  pending = 962;
  assert.equal(await claimTapoLossConfirmation(env, store, 1020), true);
  assert.equal(await claimTapoLossConfirmation(env, store, 1080), false);
  grid = 0;
  assert.equal(await claimTapoLossConfirmation(env, store, 1020), false);
  grid = 1;
  heartbeat = 900;
  assert.equal(await claimTapoLossConfirmation(env, store, 1020), false);
  assert.equal(claims, 2);
});
