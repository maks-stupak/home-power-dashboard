import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  bridgeHeartbeat,
  handleBridgeControl,
} from "../src/battery-bridge-http.mjs";

function database() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(
    readFileSync(
      new URL("../migrations/006-battery-bridge-control.sql", import.meta.url),
      "utf8",
    ),
  );
  return {
    prepare(query) {
      const statement = sqlite.prepare(query);
      const bind = (...params) => ({
        first(column) {
          const row = statement.get(...params);
          return column ? (row?.[column] ?? null) : (row ?? null);
        },
        run() {
          return { meta: statement.run(...params) };
        },
      });
      return { ...bind(), bind };
    },
  };
}

test("bridge pause requires a heartbeat, expires on time, and supports early resume", async () => {
  const db = database();
  const command = (action, now) =>
    handleBridgeControl(
      new Request("https://app.example/control", {
        method: "POST",
        body: JSON.stringify({ action }),
      }),
      db,
      now,
    );
  const heartbeat = (state, now, token = "test") =>
    bridgeHeartbeat(
      new Request("https://device.example/telemetry/bridge", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: state,
      }),
      "test",
      db,
      now,
    );

  assert.equal((await command("pause", 1000)).status, 409);
  assert.equal((await heartbeat("connected", 1000, "bad")).status, 401);
  assert.equal(await (await heartbeat("connected", 1000)).text(), "0");
  assert.equal((await (await command("pause", 1001)).json()).pauseUntil, 1601);
  assert.equal(await (await heartbeat("reconnecting", 1010)).text(), "591");
  assert.equal((await (await command("pause", 1011)).json()).pauseUntil, 1601);
  assert.equal(await (await heartbeat("paused", 1025)).text(), "576");
  assert.equal((await (await command("resume", 1030)).json()).pauseUntil, null);
  assert.equal(await (await heartbeat("paused", 1031)).text(), "0");
  assert.equal((await command("pause", 1032)).status, 200);
  assert.equal(await (await heartbeat("connected", 1632)).text(), "0");
});
