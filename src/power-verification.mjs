import { lastBluettiCheckAt, requestBluetti } from "./bluetti.mjs";
import { MAX_GAP } from "./domain.mjs";

const pendingKey = "tuya_offline_pending";
const bridgeFreshSeconds = 50;

/** @param {import("./types.d.ts").Store} store @param {number} now */
export async function hasRecentOfflineCandidate(store, now) {
  const pending = Number(await store.setting(pendingKey)) || 0;
  return Boolean(pending && now - pending <= 120);
}

/** @param {number | null} heartbeat @param {number} now */
export function bridgeIsReachable(heartbeat, now) {
  return heartbeat !== null && heartbeat >= now - bridgeFreshSeconds;
}

/**
 * @param {import("./types.d.ts").Store} store
 * @param {0 | 1} state
 * @param {number} now
 * @param {boolean} useBridge
 * @param {boolean} [batteryConfirmsOutage]
 * @returns {Promise<import("./types.d.ts").PlugState>}
 */
export async function verifyPowerState(
  store,
  state,
  now,
  useBridge,
  batteryConfirmsOutage = false,
) {
  if (!useBridge) return state;
  const pending = Number(await store.setting(pendingKey)) || 0;
  if (state === 1) {
    if (pending) await store.putSetting(pendingKey, "0");
    return state;
  }

  const heartbeat = await store.bridgeLastSeen();
  if (!bridgeIsReachable(heartbeat, now)) {
    if (pending) await store.putSetting(pendingKey, "0");
    return null;
  }

  // The bridge can reconnect before the plugs do. Require fresh, distinct
  // battery samples before treating cloud unavailability as a grid change.
  const [latest, earlier] = await store.latestBatteryCurrents(
    now * 1000 - 90000,
  );
  if (
    !latest ||
    !earlier ||
    latest.measuredAt <= earlier.measuredAt ||
    latest.measuredAt > now * 1000 + 5000 ||
    latest.measuredAt < now * 1000 - 50000 ||
    earlier.measuredAt < now * 1000 - 90000
  ) {
    if (pending) await store.putSetting(pendingKey, "0");
    return null;
  }
  if (latest.currentAmps >= 0.5 && earlier.currentAmps >= 0.5) {
    if (pending) await store.putSetting(pendingKey, "0");
    return 1;
  }
  if (!(latest.currentAmps <= -0.5 && earlier.currentAmps <= -0.5)) {
    if (pending) await store.putSetting(pendingKey, "0");
    return null;
  }
  const previous = await store.latestKnownBefore(now);
  if (
    batteryConfirmsOutage ||
    previous?.state === 0 ||
    (pending &&
      now - pending <= MAX_GAP &&
      heartbeat !== null &&
      heartbeat > pending)
  ) {
    if (pending) await store.putSetting(pendingKey, "0");
    return state;
  }

  if (!pending || now - pending > MAX_GAP)
    await store.putSetting(pendingKey, String(now));
  return null;
}

/** @param {import("./types.d.ts").Env} env */
export async function tapoConfirmsGrid(env) {
  if (
    env.TAPO_GRID_SOURCE_ENABLED !== "true" ||
    !env.BLUETTI_READER_URL ||
    !env.BLUETTI_READER_TOKEN
  )
    return false;
  try {
    const url = new URL(env.BLUETTI_READER_URL.trim());
    url.searchParams.set("grid", "1");
    const response = await requestBluetti(url.href, env.BLUETTI_READER_TOKEN);
    return response.ok && (await response.json())?.online === true;
  } catch {
    return false;
  }
}

/**
 * @param {import("./types.d.ts").Env} env
 * @param {import("./types.d.ts").Store} store
 * @param {0 | 1 | null} tuya
 * @param {number} now
 * @param {boolean} [batteryConfirmsOutage]
 */
export async function resolveGridPower(
  env,
  store,
  tuya,
  now,
  batteryConfirmsOutage = false,
) {
  const useBridge = Boolean(env.BATTERY_DB || env.BMS_INGEST_TOKEN);
  if (tuya === 1 || (await tapoConfirmsGrid(env)))
    return verifyPowerState(store, 1, now, useBridge);
  return tuya === 0
    ? verifyPowerState(store, 0, now, useBridge, batteryConfirmsOutage)
    : null;
}

/**
 * @param {import("./types.d.ts").Env} env
 * @param {import("./types.d.ts").Store} store
 * @param {number} now
 */
export async function claimTapoLossConfirmation(env, store, now) {
  if (
    env.TAPO_GRID_SOURCE_ENABLED !== "true" ||
    (!env.BATTERY_DB && !env.BMS_INGEST_TOKEN) ||
    Math.floor(now / 60) % 3 === 0
  )
    return false;
  const [last, seen, heartbeat] = await Promise.all([
    store.latestKnownBefore(now),
    lastBluettiCheckAt(store),
    store.bridgeLastSeen(),
  ]);
  if (
    last?.state !== 1 ||
    !bridgeIsReachable(heartbeat, now) ||
    seen === null ||
    seen > now ||
    now - seen > 135
  )
    return false;
  // The first failed minute is enough to check Tuya. The second is only
  // needed if Tuya registered an outage candidate that still needs confirmation.
  if (now - seen > 75 && !(await hasRecentOfflineCandidate(store, now)))
    return false;
  return store.claimLivePowerRefresh(now);
}
