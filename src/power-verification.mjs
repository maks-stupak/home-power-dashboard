import { requestBluetti } from "./bluetti.mjs";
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
 * @returns {Promise<import("./types.d.ts").PlugState>}
 */
export async function verifyPowerState(store, state, now, useBridge) {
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

  const previous = await store.latestKnownBefore(now);
  if (
    previous?.state === 0 ||
    (pending &&
      now - pending <= MAX_GAP &&
      heartbeat !== null &&
      heartbeat > pending)
  )
    return state;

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
 */
export async function resolveGridPower(env, store, tuya, now) {
  const useBridge = Boolean(env.BMS_INGEST_TOKEN);
  if (tuya === 1 || (await tapoConfirmsGrid(env)))
    return verifyPowerState(store, 1, now, useBridge);
  return tuya === 0 ? verifyPowerState(store, 0, now, useBridge) : null;
}
