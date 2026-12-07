import assert from "node:assert/strict";
import test from "node:test";
import { protectionTransition } from "../src/battery-http.mjs";
import { batteryCondition } from "../web/app/battery-condition.mjs";

test("only newly active flags or full recovery emit an alert", () => {
  assert.equal(protectionTransition(null, 1), null);
  assert.equal(protectionTransition(1, 1), null);
  assert.equal(protectionTransition(3, 1), null);
  assert.equal(protectionTransition(1, undefined), null);
  assert.equal(protectionTransition(1, 3).body, "Cell undervoltage");
  assert.equal(protectionTransition(3, 0).title, "Battery protection cleared");
});

test("stale and unknown readings never imply normal protection status", () => {
  const normal = {
    stale: false,
    chargePercent: 80,
    diagnostics: { protectionMask: 0 },
  };
  assert.equal(batteryCondition(normal).tone, "normal");
  assert.equal(
    batteryCondition({ ...normal, chargePercent: 20 }).tone,
    "warning",
  );
  assert.equal(
    batteryCondition({ ...normal, diagnostics: { protectionMask: 1 } }).tone,
    "danger",
  );
  assert.equal(batteryCondition({ ...normal, stale: true }).tone, "unknown");
  assert.equal(
    batteryCondition({ ...normal, diagnostics: null }).tone,
    "unknown",
  );
});
