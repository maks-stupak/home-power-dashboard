import { hasRecentOfflineCandidate } from "./power-verification.mjs";
import { sample } from "./monitor.mjs";

/** @param {number} amps */
function direction(amps) {
  return amps >= 0.5 ? 1 : amps <= -0.5 ? 0 : null;
}

/** @param {import("./types.d.ts").Env} env @param {import("./types.d.ts").Store} store @param {number} time */
export async function checkBatteryPowerTransition(env, store, time) {
  const rows = await store.latestBatteryCurrents(time - 120_000);
  const [latest, previous, ...earlier] = rows;
  if (!latest || !previous || latest.measuredAt <= previous.measuredAt) return;
  const expected = direction(latest.currentAmps);
  if (expected === null || direction(previous.currentAmps) !== expected) return;

  const now = Math.floor(time / 1000);
  const changed = earlier.some(
    (entry) => direction(entry.currentAmps) !== expected,
  );
  if (
    !changed &&
    !(expected === 0 && (await hasRecentOfflineCandidate(store, now)))
  )
    return;
  if ((await store.latestKnownBefore(now))?.state === expected) return;
  if (await store.claimLivePowerRefresh(now)) await sample(env, store, now);
}
