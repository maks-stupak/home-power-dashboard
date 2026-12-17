import { deviceAccess } from "../src/kindle-auth.ts";
import { kindleDashboard } from "../src/kindle-http.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";
import { kyiv } from "../src/kindle-clock.ts";
import { climate } from "../src/kindle-rooms.ts";
import { alertStatus, weather, external } from "../src/kindle.ts";
import { handleDashboard } from "../src/dashboard-http.mjs";
const fixtureSite = { latitude: 0, longitude: 0, alertIds: [3, 2, 1] };
const browser = {};
runInNewContext(readFileSync("web/kindle/schedule.js", "utf8"), {
  window: browser,
});
const { cell, marker, intervals } = browser.PowerSchedule;
const day = (start, end) => ({
  status: "published",
  windows: [{ start, end }],
});
test("two halves, exact times, split across midnight and gaps", () => {
  assert.deepEqual(
    [600, 630, 660, 690, 720, 750, 780, 810].map((m) => cell(day(630, 780), m)),
    ["on", "off", "off", "off", "off", "off", "on", "on"],
  );
  assert.equal(cell(day(1410, 1440), 1410), "off");
  assert.equal(cell(day(0, 30), 0), "off");
  assert.equal(cell(day(5, 30), 0), "unknown");
  assert.equal(intervals(day(5, 30)), "00:05–00:30");
  assert.equal(intervals(day(1410, 1440)), "23:30–24:00");
  assert.equal(cell(null, 0), "unknown");
  assert.equal(cell({ status: "published", windows: [] }, 0), "on");
  assert.equal(marker(0).x, marker(720).x);
  assert.notEqual(marker(0).y, marker(720).y);
  assert.equal(marker(1007).x, 1 + 4 * 41.6 + (36 * 47) / 60);
});
test("Kyiv DST: missing and repeated hours remain uncertain", () => {
  for (const [date, shift] of [
    ["2025-03-30", 1],
    ["2025-10-26", -1],
  ]) {
    assert.equal(kyiv(Date.parse(date)).dst[0], shift);
    assert.equal(cell(day(0, 1440), 180, shift), "unknown");
  }
});
test("air status needs explicit local data, considers full parent alerts", () => {
  const map = Array(4).fill(" ");
  assert.equal(alertStatus(map.join(""), fixtureSite.alertIds), "unknown");
  map[3] = "N";
  map[2] = "P";
  map[1] = "P";
  assert.equal(alertStatus(map.join(""), fixtureSite.alertIds), "clear");
  for (const id of fixtureSite.alertIds) {
    map[id] = "A";
    assert.equal(alertStatus(map.join(""), fixtureSite.alertIds), "active");
    map[id] = "N";
  }
});
test("stale weather and independently missing sensor values", () => {
  const value = {
    current: { time: 100, temperature_2m: 0, weather_code: 0 },
    daily: { time: [0], temperature_2m_min: [-2], temperature_2m_max: [4] },
  };
  assert.equal(weather(value, 100000).temp, 0);
  assert.throws(() => weather(value, 5000000));
  assert.equal(climate(null, 1).status, "Sensor pending");
  assert.equal(climate('{"online":false}', 1).status, "Offline");
  assert.equal(climate('{"measuredAt":0}', 400000).status, "Stale");
  assert.equal(climate('{"measuredAt":0,"humidity":0}', 1).humidity, 0);
});
test("auth before provider, server-only token and cache hit", async (t) => {
  const url = new URL("https://example.org/app/api/kindle/alerts");
  assert.equal(
    (await handleDashboard(new Request(url), { PWA_ACCESS_KEY: "test" }, {}))
      .status,
    401,
  );
  const cache = {
    match: () => cache.saved?.clone(),
    put: (key, response) => {
      cache.saved = response;
    },
  };
  assert.equal((await external(url, {}, true, cache, fixtureSite)).status, 503);
  const mock = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.headers.Authorization, "Bearer fixture");
    return Response.json("N".repeat(4));
  });
  for (let i = 0; i < 2; i++)
    assert.equal(
      (
        await (
          await external(
            url,
            { ALERTS_IN_UA_TOKEN: "fixture" },
            true,
            cache,
            fixtureSite,
          )
        ).json()
      ).value,
      "clear",
    );
  assert.equal(mock.mock.callCount(), 1);
});
test("device token is revocable and cannot alter automation, locks or other devices", async () => {
  const token = "a".repeat(64);
  const hash = Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
    ),
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
  const req = (path, body) =>
    new Request("https://example.org/app/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        Origin: "https://example.org",
      },
      body: body && JSON.stringify(body),
    });
  assert.equal(await deviceAccess(req("dashboard"), hash), true);
  assert.equal(await deviceAccess(req("dashboard"), "0".repeat(64)), false);
  assert.equal(await deviceAccess(req("dashboard")), false);
  for (const path of [
    "battery-bridge",
    "battery-push",
    "outages",
    "daily-statistics",
    "power/refresh",
  ])
    assert.equal(await deviceAccess(req(path), hash), false);
  for (const body of [
    { target: 20 },
    { auto: false, eco: 18, comfort: 20 },
    { childLock: false },
    { profile: "eco", expected: 20, step: 0.5, target: 21 },
  ])
    assert.equal(await deviceAccess(req("heating", body), hash), false);
  assert.equal(
    await deviceAccess(
      req("heating", { profile: "eco", expected: 20, step: 0.5 }),
      hash,
    ),
    true,
  );
  assert.equal(
    await deviceAccess(req("bluetti", { relayOn: true }), hash),
    true,
  );
  assert.equal(
    await deviceAccess(req("bluetti", { relayOn: true, id: "other" }), hash),
    false,
  );
  const env = { PWA_ACCESS_KEY: "other", KINDLE_TOKEN_SHA256: hash };
  assert.equal(
    (await handleDashboard(req("kindle/time"), env, {})).status,
    200,
  );
  assert.equal(
    (await handleDashboard(req("heating", { target: 21 }), env, {})).status,
    401,
  );
});

test("device projection excludes address, history and internal fields", async () => {
  const response = kindleDashboard(
    {
      status: "online",
      history: [1],
      dtek: { text: "private" },
      battery: { chargePercent: 50, internal: "private" },
      bluetti: { watts: 42, internal: "private" },
    },
    {},
  );
  assert.deepEqual(await response.json(), {
    status: "online",
    battery: { chargePercent: 50 },
    bluetti: { watts: 42 },
    bluettiControlEnabled: false,
  });
  assert.equal(response.headers.get("cache-control"), "no-store");
});
