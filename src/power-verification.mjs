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
