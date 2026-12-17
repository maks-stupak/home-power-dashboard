import test from "node:test";
import assert from "node:assert/strict";
import { tickHeating, onPowerObservation } from "../src/heating.ts";
import { readTuyaDevices } from "../src/heating-cache.ts";
import { handleHeating } from "../src/heating-http.ts";

function setup(t) {
  const data = new Map([
    ["heating_device", "test"],
    ["tuya_monitor_owner", "owner"],
    [
      "tuya_token",
      JSON.stringify({ token: "token", expires: Date.now() + 600000 }),
    ],
  ]);
  const ctx = {
    grid: 1,
    raw: 220,
    writes: [],
    fail: false,
    ignore: false,
    now: 1000,
  };
  const store = {
    setting: async (k) => data.get(k),
    putSetting: async (k, v) => data.set(k, v),
    claimHeatingRead: async (previous, next) => {
      if (data.get("heating_read_v1") !== previous) return false;
      data.set("heating_read_v1", next);
      return true;
    },
    claimHeating: async () => !ctx.locked,
    releaseHeating: async () => {
      ctx.released = true;
    },
    latest: async () => ({ ts: ctx.now, state: ctx.grid }),
  };
  const env = { TUYA_CLIENT_ID: "test", TUYA_CLIENT_SECRET: "test" };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (ctx.fail) throw Error("offline");
    let result = { category: "wk", is_online: !ctx.offline };
    if (ctx.batch && url.endsWith("/users/owner/devices")) {
      result = ctx.batch;
    } else if (
      ctx.batch &&
      url.endsWith("/shadow/properties?codes=work_state")
    ) {
      ctx.demandReads = (ctx.demandReads ?? 0) + 1;
      result = { properties: [{ code: "work_state", value: "open" }] };
    } else if (url.endsWith("/shadow/properties")) {
      result = {
        properties: Object.entries({
          child_lock: ctx.childLock ?? false,
          temp_set: ctx.raw,
          temp_current: 221,
          lower_temp: 50,
          upper_temp: 350,
          temp_unit_convert: "c",
          mode: "manual",
          work_state: "close",
          ...ctx.dp,
          battery_percentage: 100,
        }).map(([code, value]) => ({ code, value })),
      };
    } else if (init.method === "POST") {
      const body = JSON.parse(init.body);
      ctx.writes.push(body.commands);
      if (!ctx.ignore) {
        if (body.commands[0].code === "child_lock")
          ctx.childLock = body.commands[0].value;
        else ctx.raw = body.commands[0].value;
      }
      result = true;
    }
    return Response.json({ success: true, result });
  });
  ctx.env = env;
  ctx.sample = () =>
    readTuyaDevices({ ...env, TUYA_DEVICE_ID: "plug" }, store, ctx.now);
  ctx.call = async (change) =>
    handleHeating(
      new Request(
        "https://test/app/api/heating",
        change ? { method: "POST", body: JSON.stringify(change) } : {},
      ),
      env,
      store,
      ctx.now,
    );
  ctx.tick = async (seconds) => {
    ctx.now += seconds;
    await tickHeating(env, store, ctx.now);
  };
  ctx.observe = () => onPowerObservation(env, store, ctx.now);
  ctx.saved = () => JSON.parse(data.get("heating"));
  return ctx;
}
const auto = { auto: true, comfort: 22, eco: 18 };
test("disabled by default, half degrees only, manual disables automation", async (t) => {
  const h = setup(t);
  const initial = await (await h.call()).json();
  assert.equal(initial.auto, false);
  assert.equal(initial.reading.room, 22.1);
  for (const target of [4.5, 35.5, 20.2, "20"])
    assert.equal((await h.call({ target })).status, 400);
  await h.call(auto);
  await h.call({ target: 21.5 });
  h.grid = 0;
  await h.tick(60);
  assert.equal(h.saved().auto, false);
  assert.deepEqual(h.writes, [[{ code: "temp_set", value: 215 }]]);
});
test("no duplicates, grid unknown holds, Eco and Comfort follow transitions", async (t) => {
  const h = setup(t);
  await h.call(auto);
  await h.tick(60);
  h.grid = null;
  await h.tick(60);
  assert.equal(h.writes.length, 0);
  h.grid = 0;
  await h.tick(60);
  await h.tick(60);
  h.grid = 1;
  await h.tick(60);
  assert.deepEqual(h.writes, [
    [{ code: "temp_set", value: 180 }],
    [{ code: "temp_set", value: 220 }],
  ]);
});
test("unconfirmed command waits for readback, late confirmation avoids resend", async (t) => {
  const h = setup(t);
  h.ignore = true;
  h.grid = 0;
  await h.call(auto);
  assert.equal(h.saved().attempts, 1);
  h.grid = null;
  await h.tick(90);
  assert.equal(h.writes.length, 1);
  h.grid = 0;
  h.raw = 180;
  await h.tick(60);
  assert.equal(h.saved().pending, undefined);
  assert.equal(h.writes.length, 1);
});
test("API failures back off and stop after three tries", async (t) => {
  const h = setup(t);
  h.fail = true;
  await h.call(auto);
  await h.tick(20);
  assert.equal(h.saved().attempts, 1);
  await h.tick(60);
  await h.tick(120);
  await h.tick(300);
  assert.equal(h.saved().attempts, 3);
  assert.equal(h.writes.length, 0);
});

test("Tuya demand is distinct from switch, fault and connectivity", async (t) => {
  const h = setup(t);
  for (const [dp, state] of [
    [{ work_state: "open" }, "Heating"],
    [{}, "Idle"],
    [{ switch: false }, "Off"],
    [{ work_state: "other" }, "Unknown"],
    [{ fault: 1 }, "Fault"],
  ]) {
    h.now += 300;
    h.dp = dp;
    assert.equal((await (await h.call()).json()).reading.state, state);
  }
  await h.call({ target: 19 });
  assert.deepEqual(h.writes, []);
  h.now += 300;
  h.offline = true;
  assert.equal((await (await h.call()).json()).offline, true);
});
test("reading during a transition never dispatches, external changes last until the next edge", async (t) => {
  const h = setup(t);
  await h.call(auto);
  h.raw = 235;
  await h.tick(60);
  assert.equal(
    (await (await h.call()).json()).sync,
    "Target differs · save to apply preset",
  );
  h.grid = 0;
  assert.equal((await (await h.call()).json()).pending, true);
  assert.deepEqual(h.writes, []);
});

test("saving auto on mains restores Comfort after drift, never writes Eco or repeats the setpoint", async (t) => {
  const h = setup(t);
  const settings = { auto: true, comfort: 22, eco: 17 };
  await h.call(settings);
  h.raw = 170;
  await h.tick(60);
  assert.equal(h.writes.length, 0);
  const result = await (await h.call(settings)).json();
  assert.equal(result.grid, 1);
  assert.equal(result.mode, "Comfort");
  assert.equal(result.reading.target, 22);
  await h.call(settings);
  await h.call({ ...settings, eco: 16 });
  assert.deepEqual(h.writes, [[{ code: "temp_set", value: 220 }]]);
});
test("saving on unknown power waits for confirmation and selects Eco on backup", async (t) => {
  const h = setup(t);
  h.grid = null;
  const result = await (await h.call(auto)).json();
  assert.equal(result.grid, null);
  assert.equal(h.writes.length, 0);
  h.grid = 0;
  await h.tick(60);
  assert.deepEqual(h.writes, [[{ code: "temp_set", value: 180 }]]);
});

test("a command lock never blocks a read and reads cannot release another writer's lock", async (t) => {
  const h = setup(t);
  h.locked = true;
  assert.equal((await h.call()).status, 200);
  assert.equal(h.released, undefined);
  assert.equal((await h.call(auto)).status, 409);
  assert.equal(h.released, undefined);
  assert.equal(h.writes.length, 0);
});

test("child lock confirms both directions without touching grid, presets or target", async (t) => {
  const h = setup(t);
  await h.call(auto);
  const saved = h.saved();
  h.grid = 0;
  for (const childLock of [true, true, false]) {
    const response = await h.call({ childLock });
    assert.deepEqual(await response.json(), { childLock });
  }
  assert.deepEqual(h.writes, [
    [{ code: "child_lock", value: true }],
    [{ code: "child_lock", value: false }],
  ]);
  assert.deepEqual(h.saved(), saved);
  assert.equal(h.raw, 220);
});
test("child lock rejects mixed commands and missing capability or unconfirmed changes", async (t) => {
  const h = setup(t);
  for (const body of [{ childLock: 1 }, { childLock: false, target: 22 }])
    assert.equal((await h.call(body)).status, 400);
  h.dp = { child_lock: null };
  assert.equal((await h.call({ childLock: true })).status, 503);
  assert.equal(h.writes.length, 0);
  h.dp = {};
  h.ignore = true;
  assert.equal((await h.call({ childLock: true })).status, 503);
  assert.equal(h.writes.length, 1);
});

test("an outage shows a pending Eco target until device confirmation, without waiting for cron", async (t) => {
  const h = setup(t);
  h.raw = 205;
  h.dp = { work_state: "open", temp_current: 195, child_lock: true };
  await h.call({ ...auto, comfort: 20.5 });
  h.grid = 0;
  const before = await (await h.call()).json();
  assert.equal(before.mode, "Switching to Eco");
  assert.equal(before.desired, 18);
  assert.equal(before.reading.target, 20.5);
  assert.equal(before.reading.state, "Heating");
  await h.observe();
  await h.tick(60);
  await h.observe();
  const after = await (await h.call()).json();
  assert.equal(after.mode, "Eco");
  assert.equal(after.pending, false);
  assert.equal(after.reading.target, 18);
  assert.deepEqual(h.writes, [[{ code: "temp_set", value: 180 }]]);
  h.grid = 1;
  await h.observe();
  assert.equal(h.raw, 205);
  assert.equal(h.writes.length, 2);
});
test("manual override, unknown power and command lock never appear as a confirmed Eco switch", async (t) => {
  const h = setup(t);
  await h.call(auto);
  h.grid = null;
  await h.observe();
  h.grid = 0;
  h.locked = true;
  await h.observe();
  assert.equal((await (await h.call()).json()).mode, "Switching to Eco");
  h.locked = false;
  await h.call({ ...auto, auto: false });
  await h.observe();
  assert.equal((await (await h.call()).json()).mode, "Manual");
  assert.equal(h.writes.length, 0);
});
for (const profile of ["manual", "grid", "eco"]) {
  test(
    "Kindle adjusts only " + profile + " and rejects stale intent",
    async (t) => {
      const h = setup(t);
      if (profile === "eco") {
        h.grid = 0;
        h.raw = 180;
      }
      if (profile !== "manual") await h.call(auto);
      const expected = h.raw / 10,
        command = { profile, expected, step: 0.5 };
      assert.equal((await h.call({ ...command, step: 1 })).status, 400);
      const result = await (await h.call(command)).json();
      assert.equal(result.reading.target, expected + 0.5);
      assert.equal(result.auto, profile !== "manual");
      assert.equal(result.comfort, profile === "grid" ? 22.5 : 22);
      assert.equal(result.eco, profile === "eco" ? 18.5 : 18);
      assert.equal((await h.call(command)).status, 409);
      h.grid = 1 - h.grid;
      if (profile !== "manual")
        assert.equal(
          (await h.call({ ...command, expected: expected + 0.5 })).status,
          409,
        );
      assert.equal(h.writes.length, 1);
    },
  );
}
test("shared thermostat sample, minute opt-in and five minute default", async (t) => {
  const h = setup(t);
  const pair = await Promise.all([h.call(), h.call()]);
  assert.deepEqual(
    pair.map((r) => r.status),
    [200, 200],
  );
  assert.equal(fetch.mock.calls.length, 2);
  h.now += 60;
  assert.equal((await (await h.call()).json()).measuredAt, 1000);
  assert.equal(fetch.mock.calls.length, 2);
  h.env.HEATING_POLL_SECONDS = "60";
  assert.equal((await (await h.call()).json()).measuredAt, 1060);
  assert.equal(fetch.mock.calls.length, 4);
  h.now += 59;
  await h.call();
  assert.equal(fetch.mock.calls.length, 4);
  h.now++;
  await h.call();
  assert.equal(fetch.mock.calls.length, 6);
});
test("writes bypass and invalidate readings for other clients", async (t) => {
  const h = setup(t);
  await h.call();
  h.raw = 215;
  assert.equal(
    (await h.call({ profile: "manual", expected: 22, step: 0.5 })).status,
    409,
  );
  assert.equal((await (await h.call()).json()).reading.target, 21.5);
  assert.deepEqual(h.writes, []);
});

test("batch publishes fresh temperature and shares demand across dashboard reads", async (t) => {
  const h = setup(t);
  const thermostat = {
    id: "test",
    category: "wk",
    online: true,
    status: Object.entries({
      temp_set: 220,
      temp_current: 217,
      lower_temp: 50,
      upper_temp: 350,
      temp_unit_convert: "c",
      mode: "manual",
    }).map(([code, value]) => ({ code, value })),
  };
  h.batch = [{ id: "plug", online: false }, thermostat];
  assert.equal(await h.sample(), 0);
  const first = await (await h.call()).json();
  assert.equal(first.reading.room, 21.7);
  assert.equal(first.reading.state, "Heating");

  thermostat.status.find(({ code }) => code === "temp_current").value = 219;
  h.now += 120;
  assert.equal(await h.sample(), 0);
  const second = await (await h.call()).json();
  assert.equal(second.reading.room, 21.9);
  assert.equal(second.reading.state, "Heating");
  assert.equal(h.demandReads, 1);
});
