import { verifyPowerState } from "./power-verification.mjs";
import { readOnline } from "./tuya.mjs";

const snapshotKey = "tuya_live_snapshot";
const headers = { "cache-control": "no-store" };

/** @param {string | undefined} value @returns {import("./types.d.ts").Sample | null} */
export function decodeLivePower(value) {
  try {
    const sample = JSON.parse(value ?? "null");
    return Number.isSafeInteger(sample?.ts) && [0, 1].includes(sample.state)
      ? sample
      : null;
  } catch {
    return null;
  }
}

/** @param {import("./types.d.ts").Store} store */
export async function latestLivePower(store) {
  return decodeLivePower(await store.setting(snapshotKey));
}

/** @param {import("./types.d.ts").Env} env @param {import("./types.d.ts").Store} store @param {number} now */
export async function refreshLivePower(env, store, now) {
  if (!(await store.claimLivePowerRefresh(now))) {
    return new Response(null, { status: 204, headers });
  }

  let state;
  try {
    state = await verifyPowerState(
      store,
      await readOnline(env, store),
      now,
      Boolean(env.BMS_INGEST_TOKEN),
    );
  } catch {
    return new Response(null, { status: 503, headers });
  }

  if (state === null) return new Response(null, { status: 204, headers });
  await store.putSetting(snapshotKey, JSON.stringify({ ts: now, state }));
  return new Response(null, { status: 204, headers });
}
