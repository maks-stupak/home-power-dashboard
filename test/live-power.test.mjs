import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createStore } from "../src/store.mjs";
import { decodeLivePower } from "../src/live-power.mjs";

test("live power refresh enforces the shared minute and daily limits", async () => {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const store = createStore({
    prepare(query) {
      return {
        bind(...params) {
          return {
            all: async () => ({
              results: sqlite.prepare(query).all(...params),
            }),
          };
        },
      };
    },
  });
  assert.equal(await store.claimLivePowerRefresh(10), true);
  assert.equal(await store.claimLivePowerRefresh(69), false);
  for (let index = 1; index < 60; index++) {
    assert.equal(await store.claimLivePowerRefresh(10 + index * 60), true);
  }
  assert.equal(await store.claimLivePowerRefresh(3610), false);
  assert.equal(await store.claimLivePowerRefresh(86410), true);
});

test("live power cache preserves an explicit offline value and rejects unavailable data", () => {
  assert.deepEqual(decodeLivePower('{"ts":120,"state":0}'), {
    ts: 120,
    state: 0,
  });
  assert.equal(decodeLivePower('{"ts":120,"state":null}'), null);
  assert.equal(decodeLivePower("{"), null);
});
