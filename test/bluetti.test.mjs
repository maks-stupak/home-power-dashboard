import assert from "node:assert/strict";
import { test } from "node:test";
import { createPowerHandler } from "../integrations/tapo/power-handler.mjs";
import {
  getBluetti,
  getLastFullCharge,
  monitorBluetti,
  sampleBluetti,
} from "../src/bluetti.mjs";

test("Bluetti keeps zero watts and makes old readings unavailable", async (t) => {
  const settings = new Map();
  const store = {
    setting: (name) => settings.get(name),
    putSetting: (name, value) => settings.set(name, value),
  };
  let watts = 7;
  const handler = createPowerHandler({
    token: "test-token",
    readPower: () => watts,
  });
  const url = "https://reader.example/";
  t.mock.method(globalThis, "fetch", (input, init) =>
    handler(new Request(input, init)),
  );
  await sampleBluetti(store, url, "test-token", 1000);
  assert.equal((await getBluetti(store, 1000)).state, "standby");
  await assert.rejects(sampleBluetti(store, url, "invalid", 1010), /401/);
  assert.equal(await getBluetti(store, 1010), null);
  watts = 0;
  await sampleBluetti(store, url, "test-token", 1020);
  assert.equal((await getBluetti(store, 1020)).state, "no-draw");
  assert.equal(await getBluetti(store, 1621), null);
});

test("automatic cutoff needs a fresh minute of low draw and confirmed relay on", async (t) => {
  const settings = new Map();
  const store = {
    setting: (name) => settings.get(name),
    putSetting: (name, value) => settings.set(name, value),
  };
  const switched = [];
  let watts = 7;
  let relayOn = true;
  const reader = createPowerHandler({
    token: "test",
    readPower: () => watts,
    readOutlet: () => ({ relayOn }),
    setOutlet: (target) => {
      switched.push(target);
      relayOn = target;
      return false;
    },
  });
  t.mock.method(globalThis, "fetch", (input, init) =>
    reader(new Request(input, init)),
  );
  const tick = (at) =>
    monitorBluetti(store, "https://reader.example/power", "test", at, true);
  await tick(1000);
  watts = 11;
  await tick(1060);
  watts = 7;
  await tick(1120);
  await tick(1240);
  assert.deepEqual(switched, []);
  await tick(1300);
  await tick(1360);
  assert.deepEqual(switched, [false]);
});

test("Bluetti records elapsed charging and estimates completion after sustained standby", async (t) => {
  const settings = new Map();
  const store = {
    setting: (name) => settings.get(name),
    putSetting: (name, value) => settings.set(name, value),
  };
  let watts = 7;
  let relayOn = true;
  const reader = createPowerHandler({
    token: "test",
    readPower: () => watts,
    readOutlet: () => ({ relayOn }),
  });
  t.mock.method(globalThis, "fetch", (input, init) =>
    reader(new Request(input, init)),
  );
  const sample = (now) =>
    sampleBluetti(store, "https://reader.example/power", "test", now);
  await sample(1000);
  await sample(1060);
  assert.equal(await getLastFullCharge(store), null);
  watts = 519;
  await sample(1120);
  await sample(1180);
  assert.equal((await getBluetti(store, 1180)).chargingSeconds, 60);
  assert.equal((await getBluetti(store, 1180)).chargePhase, "charging");
  watts = 320;
  await sample(1200);
  assert.equal((await getBluetti(store, 1200)).chargePhase, "charging");
  watts = 300;
  await sample(1220);
  assert.equal((await getBluetti(store, 1220)).chargePhase, "finishing");
  watts = 7;
  await sample(1240);
  assert.equal(await getLastFullCharge(store), null);
  await sample(1300);
  assert.equal((await getBluetti(store, 1300)).chargePhase, "completed");
  relayOn = false;
  watts = 0;
  await sample(1360);
  assert.equal((await getBluetti(store, 1360)).chargingSeconds, null);
  assert.equal((await getBluetti(store, 1360)).chargePhase, "off");
  assert.equal(await getBluetti(store, 1961), null);
  assert.deepEqual(await getLastFullCharge(store), {
    at: 1240,
    estimated: true,
  });
});
