/* global AbortController, Headers */
const SETTING = "bluetti_input";
const MAX_AGE_SECONDS = 600;
const LOW_POWER = "bluetti_low_power_since";
const READER_TIMEOUT_MS = 18000;

/**
 * @param {string} url
 * @param {string} token
 * @param {boolean} [relayOn]
 */
export async function requestBluetti(url, token, relayOn) {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(
    () => controller.abort(),
    READER_TIMEOUT_MS,
  );
  try {
    const headers = new Headers({ "X-Bluetti-Token": token.trim() });
    const method = relayOn === undefined ? "GET" : "POST";
    if (method === "POST") headers.set("content-type", "application/json");
    return await fetch(url.trim(), {
      method,
      headers,
      body: relayOn === undefined ? undefined : JSON.stringify({ relayOn }),
      redirect: "manual",
      signal: controller.signal,
    });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

/** @typedef {{watts: number, relayOn?: boolean | null, chargingStatus?: string | null, protectionActive?: boolean}} BluettiSample */

/** @typedef {{at: number, estimated: boolean}} FullCharge */
/** @typedef {BluettiSample & {checkedAt: number, chargingSince?: number | null, standbySince?: number | null, chargePeakWatts?: number, finishing?: boolean, lastFullCharge?: FullCharge | null}} SavedSample */

const CHARGING_WATTS = 15;
const STANDBY_WATTS = 10;

/** @param {BluettiSample} reading */
function isCharging(reading) {
  return (
    reading.relayOn !== false &&
    reading.watts >= CHARGING_WATTS &&
    reading.chargingStatus !== "finished"
  );
}

/** @param {BluettiSample} reading @param {SavedSample | null} previous @param {number} now */
function chargeSession(reading, previous, now) {
  let lastFullCharge = previous?.lastFullCharge ?? null;
  const consecutive = previous && now - previous.checkedAt <= MAX_AGE_SECONDS;
  if (reading.chargingStatus === "finished") {
    if (consecutive && previous.chargingStatus !== "finished") {
      lastFullCharge = { at: now, estimated: false };
    }
    return { lastFullCharge, chargingSince: null, standbySince: null };
  }
  if (isCharging(reading)) {
    return {
      lastFullCharge,
      chargingSince: consecutive ? (previous.chargingSince ?? now) : now,
      standbySince: null,
      chargePeakWatts: Math.max(
        reading.watts,
        consecutive ? (previous.chargePeakWatts ?? 0) : 0,
      ),
      finishing: Boolean(
        consecutive &&
        previous.chargingSince != null &&
        (previous.chargePeakWatts ?? 0) >= 300 &&
        previous.watts <= (previous.chargePeakWatts ?? 0) * 0.8 &&
        reading.watts <= (previous.chargePeakWatts ?? 0) * 0.8,
      ),
    };
  }
  if (
    consecutive &&
    previous.chargingSince &&
    reading.relayOn === true &&
    reading.watts > 0 &&
    reading.watts < STANDBY_WATTS
  ) {
    const standbySince = previous.standbySince ?? now;
    if (now - standbySince >= 60) {
      return {
        lastFullCharge: { at: standbySince, estimated: true },
        chargingSince: null,
        standbySince,
      };
    }
    return {
      lastFullCharge,
      chargingSince: previous.chargingSince,
      standbySince,
    };
  }
  if (
    consecutive &&
    lastFullCharge &&
    previous.standbySince === lastFullCharge.at &&
    reading.relayOn === true &&
    reading.watts > 0 &&
    reading.watts < STANDBY_WATTS
  ) {
    return {
      lastFullCharge,
      chargingSince: null,
      standbySince: previous.standbySince,
    };
  }
  return { lastFullCharge, chargingSince: null, standbySince: null };
}

/** @param {unknown} value */
function validWatts(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/**
 * @param {import("./types.d.ts").Store} store
 * @param {string} url
 * @param {string} token
 * @param {number} now
 */
export async function sampleBluetti(store, url, token, now) {
  const response = await requestBluetti(url, token).catch(async (error) => {
    await store.putSetting("bluetti_read_error", "Network error");
    throw error;
  });
  if (!response.ok) {
    await store.putSetting("bluetti_read_error", `HTTP ${response.status}`);
    throw new Error(`Bluetti reader HTTP ${response.status}`);
  }
  const reading = /** @type {BluettiSample} */ (await response.json());
  const { watts } = reading;
  if (!validWatts(watts)) throw new Error("Invalid Bluetti power reading");
  const saved = await store.setting(SETTING);
  const previous = /** @type {SavedSample | null} */ (
    saved ? JSON.parse(saved) : null
  );
  if (previous && previous.checkedAt > now) return reading;
  await store.putSetting(
    SETTING,
    JSON.stringify({
      ...chargeSession(reading, previous, now),
      watts,
      relayOn: typeof reading.relayOn === "boolean" ? reading.relayOn : null,
      chargingStatus: reading.chargingStatus === "finished" ? "finished" : null,
      protectionActive: reading.protectionActive === true,
      checkedAt: now,
    }),
  );
  await store.putSetting("bluetti_read_error", "");
  return reading;
}

/** @param {import("./types.d.ts").Store} store */
export async function lastBluettiCheckAt(store) {
  const saved = await store.setting(SETTING);
  const previous = /** @type {SavedSample | null} */ (
    saved ? JSON.parse(saved) : null
  );
  return previous?.checkedAt ?? null;
}

/** @param {import("./types.d.ts").Store} store */
export async function getLastFullCharge(store) {
  const saved = await store.setting(SETTING);
  const previous = /** @type {SavedSample | null} */ (
    saved ? JSON.parse(saved) : null
  );
  return previous?.lastFullCharge ?? null;
}

/** @param {import("./types.d.ts").Store} store @param {number} now */
export async function getBluetti(store, now) {
  const [saved, error] = await Promise.all([
    store.setting(SETTING),
    store.setting("bluetti_read_error"),
  ]);
  if (!saved || error) return null;
  const reading = /** @type {SavedSample} */ (JSON.parse(saved));
  const { watts, checkedAt, relayOn, chargingStatus, protectionActive } =
    reading;
  if (!validWatts(watts) || now - checkedAt > MAX_AGE_SECONDS) return null;
  return {
    watts,
    checkedAt,
    chargingSeconds:
      isCharging(reading) && reading.chargingSince != null
        ? Math.max(0, checkedAt - reading.chargingSince)
        : null,
    lastFullCharge: reading.lastFullCharge ?? null,
    relayOn: relayOn ?? null,
    chargingStatus: chargingStatus ?? null,
    chargePhase:
      relayOn == null
        ? "offline"
        : !relayOn
          ? "off"
          : chargingStatus === "finished" ||
              (reading.standbySince != null &&
                reading.standbySince === reading.lastFullCharge?.at)
            ? "completed"
            : isCharging(reading)
              ? reading.finishing
                ? "finishing"
                : "charging"
              : reading.standbySince
                ? "finishing"
                : "standby",
    protectionActive: protectionActive === true,
    state:
      watts === 0
        ? "no-draw"
        : watts < CHARGING_WATTS
          ? "standby"
          : "drawing-power",
  };
}

/**
 * @param {import("./types.d.ts").Store} store
 * @param {string} url
 * @param {string} token
 * @param {number} now
 * @param {boolean} autoCutoff
 * @param {() => Promise<void>} [onReadFailure]
 */
export async function monitorBluetti(
  store,
  url,
  token,
  now,
  autoCutoff,
  onReadFailure,
) {
  const reading = await sampleBluetti(store, url, token, now).catch(
    async (error) => {
      if (autoCutoff) await store.putSetting(LOW_POWER, "0");
      await onReadFailure?.();
      throw error;
    },
  );
  if (!autoCutoff) return;
  if (reading.relayOn !== true || reading.watts >= STANDBY_WATTS) {
    await store.putSetting(LOW_POWER, "0");
    return;
  }
  const previous = Number(await store.setting(LOW_POWER));
  const elapsed = now - previous;
  if (!previous || elapsed > 90) {
    await store.putSetting(LOW_POWER, String(now));
    return;
  }
  if (elapsed < 60) return;
  await store.putSetting(LOW_POWER, "0");
  const response = await requestBluetti(url, token, false);
  if (!response.ok) throw new Error(`Bluetti cutoff HTTP ${response.status}`);
}

/** @param {Request} request @param {import("./types.d.ts").Env} env @param {import("./types.d.ts").Store} store */
export async function handleBluetti(request, env, store) {
  const url = env.BLUETTI_READER_URL;
  const token = env.BLUETTI_READER_TOKEN;
  if (!url || !token || env.BLUETTI_CONTROL_ENABLED !== "true") {
    return new Response(null, { status: 404 });
  }
  try {
    if (request.method === "POST") {
      const body = await request.json().catch(() => null);
      if (typeof body?.relayOn !== "boolean")
        return new Response(null, { status: 400 });
      await store.putSetting(LOW_POWER, "0");
      const result = await requestBluetti(url, token, body.relayOn);
      if (!result.ok) return new Response(null, { status: 502 });
      return new Response(null, { status: result.status });
    }
    if (request.method !== "GET") return new Response(null, { status: 405 });
    const now = Math.floor(Date.now() / 1000);
    await sampleBluetti(store, url, token, now);
    return Response.json(await getBluetti(store, now), {
      headers: { "cache-control": "no-store" },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
