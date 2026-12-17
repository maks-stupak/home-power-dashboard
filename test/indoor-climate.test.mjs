import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeBTHome,
  indoorClimate,
  receiveClimate,
} from "../src/indoor-climate.ts";

test("decodes a captured PVVX BTHome frame and rejects encrypted and ancillary frames", () => {
  assert.deepEqual(decodeBTHome("4000030164024f08035314"), {
    temperature: 21.27,
    humidity: 52.03,
    battery: 100,
  });
  assert.deepEqual(decodeBTHome("4000a80164026608034d14"), {
    temperature: 21.5,
    humidity: 51.97,
    battery: 100,
  });
  assert.equal(decodeBTHome("4000a30cd10b10001101"), null);
  assert.equal(decodeBTHome("4100030164024f08035314"), null);
  assert.equal(decodeBTHome("4000030164024f080353"), null);
  assert.equal(decodeBTHome("40016402ffff030000").temperature, -0.01);
});

test("only the authenticated gateway updates allowlisted sensors and stale values retain their timestamp", async () => {
  const env = {
    CLIMATE_INGEST_TOKEN: "test",
    CLIMATE_SENSORS: '{"korney":"aaaaaaaaaaaa","living":"bbbbbbbbbbbb"}',
  };
  const entries = new Map();
  const store = {
    setting: async (key) => entries.get(key),
    putSetting: async (key, value) => entries.set(key, value),
  };
  const request = (authorization) =>
    new Request("https://test/telemetry/climate", {
      method: "POST",
      headers: { authorization },
      body: JSON.stringify({
        aaaaaaaaaaaa: "4000030164024f08035314",
        cccccccccccc: "4000030164024f08035314",
      }),
    });
  assert.equal(
    (await receiveClimate(request("no"), env, store, 1000)).status,
    401,
  );
  assert.equal(
    (await receiveClimate(request("Bearer test"), env, store, 1000)).status,
    204,
  );
  assert.equal(entries.size, 1);
  const [room, waiting] = await indoorClimate(env, store, 302000);
  assert.equal(room.measuredAt, 1000);
  assert.equal(room.battery, 100);
  assert.equal(room.status, "Stale");
  assert.equal(waiting.status, "Sensor pending");
});
