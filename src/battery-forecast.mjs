const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const RESERVE_PERCENT = 10;
const MIN_CURRENT = 0.2;
const FRESH_FOR = 2 * MINUTE;
const HISTORY = 24 * HOUR;
const RECENT_DISCHARGE = 2 * HOUR;
const MAX_RECENT_WEIGHT = 0.2;
const MODEL_TTL = 5 * MINUTE;
const MODEL_KEY = "battery_forecast_model_v1";

/** @typedef {{amps: number, capacity: number, provisional: boolean}} ForecastModel */

/** @typedef {import("./types.d.ts").BatteryTrendSample} Sample */

/** @param {Sample[]} samples @param {number} since @param {1 | -1} direction */
function averageCurrent(samples, since, direction) {
  let elapsed = 0;
  let ampMilliseconds = 0;
  for (const [index, sample] of samples.entries()) {
    const next = samples[index + 1];
    if (!next) break;
    const current = direction * sample.currentAmps;
    const interval = next.measuredAt - Math.max(since, sample.measuredAt);
    if (
      interval <= 0 ||
      next.measuredAt - sample.measuredAt > FRESH_FOR ||
      current < MIN_CURRENT ||
      direction * next.currentAmps < MIN_CURRENT
    )
      continue;
    elapsed += interval;
    ampMilliseconds += current * interval;
  }
  return { amps: elapsed ? ampMilliseconds / elapsed : 0, elapsed };
}

/** @param {Sample[]} samples @param {Sample} latest */
function fullCapacity(samples, latest) {
  const estimates = samples
    .filter(
      ({ chargePercent, remainingAh }) =>
        chargePercent >= 20 && chargePercent <= 95 && remainingAh > 0,
    )
    .map(
      ({ chargePercent, remainingAh }) => (100 * remainingAh) / chargePercent,
    )
    .sort((a, b) => a - b);
  return (
    estimates[Math.floor(estimates.length / 2)] ??
    (latest.chargePercent >= 20
      ? (100 * latest.remainingAh) / latest.chargePercent
      : 0)
  );
}

/** @param {Sample[]} samples @param {Sample} latest @param {1 | -1} direction */
function currentRun(samples, latest, direction) {
  let from = samples.length;
  let next = latest.measuredAt;
  while (from > 0) {
    const sample = samples[from - 1];
    if (
      direction * sample.currentAmps < MIN_CURRENT ||
      next - sample.measuredAt > FRESH_FOR
    )
      break;
    from--;
    next = sample.measuredAt;
  }
  return samples.slice(from);
}

/**
 * @param {Pick<import("./types.d.ts").Store, "batteryTrendSince">} store
 * @param {import("./types.d.ts").BatteryReading} latest
 * @param {number} now
 */
export function batteryForecast(store, latest, now) {
  return forecastFromModel(latest, now, (reading, charging) =>
    calculateModel(store, reading, charging),
  );
}

/**
 * @param {import("./types.d.ts").BatteryReading} latest
 * @param {number} now
 * @param {(reading: import("./types.d.ts").BatteryReading, charging: boolean) => Promise<ForecastModel | null>} modelFor
 */
async function forecastFromModel(latest, now, modelFor) {
  const { currentAmps, measuredAt, chargePercent, remainingAh } = latest;
  if (now - measuredAt > FRESH_FOR || Math.abs(currentAmps) < MIN_CURRENT)
    return null;

  const charging = currentAmps > 0;
  const targetPercent = charging ? 100 : RESERVE_PERCENT;
  if (charging && chargePercent >= targetPercent) return null;
  if (!charging && chargePercent <= targetPercent)
    return { targetPercent, seconds: 0 };

  const model = await modelFor(latest, charging);
  if (!model) return null;
  const { capacity, amps } = model;
  const neededAh = charging
    ? capacity - remainingAh
    : remainingAh - (capacity * targetPercent) / 100;
  if (capacity <= 0 || amps < MIN_CURRENT || neededAh <= 0) return null;
  return { targetPercent, seconds: Math.round((3600 * neededAh) / amps) };
}

/**
 * @param {Pick<import("./types.d.ts").Store, "batteryTrendSince">} store
 * @param {import("./types.d.ts").BatteryReading} latest
 * @param {boolean} charging
 * @returns {Promise<ForecastModel | null>}
 */
async function calculateModel(store, latest, charging) {
  const { measuredAt, currentAmps } = latest;
  const history = await store.batteryTrendSince(
    measuredAt - HISTORY,
    measuredAt,
  );
  const samples = [...history, latest];
  const direction = charging ? 1 : -1;
  const recentWindow = charging ? 10 * MINUTE : RECENT_DISCHARGE;
  const run = currentRun(samples, latest, direction);
  const recent = averageCurrent(run, measuredAt - recentWindow, direction);
  const prior = charging
    ? { amps: 0, elapsed: 0 }
    : averageCurrent(samples, measuredAt - HISTORY, -1);
  const weight =
    prior.elapsed < 10 * MINUTE
      ? 1
      : MAX_RECENT_WEIGHT * Math.min(recent.elapsed / recentWindow, 1);
  const shortHistory =
    prior.elapsed < 10 * MINUTE && recent.elapsed < 2 * MINUTE;
  if (!charging && shortHistory) return null;
  const amps =
    charging && shortHistory
      ? currentAmps
      : weight * recent.amps + (1 - weight) * prior.amps;
  const capacity = fullCapacity(samples, latest);
  return capacity > 0 && amps >= MIN_CURRENT
    ? { capacity, amps, provisional: shortHistory }
    : null;
}

/**
 * @param {Pick<import("./types.d.ts").Store, "batteryTrendSince" | "setting" | "putSetting">} store
 * @param {import("./types.d.ts").BatteryReading} latest
 * @param {number} now
 */
export function cachedBatteryForecast(store, latest, now) {
  return forecastFromModel(latest, now, async (reading, charging) => {
    const raw = await store.setting(MODEL_KEY);
    const cached =
      /** @type {{expiresAt: number, charging: boolean, model: ForecastModel | null} | null} */ (
        raw ? JSON.parse(raw) : null
      );
    if (cached?.charging === charging && now < cached.expiresAt) {
      return cached.model;
    }
    const model = await calculateModel(store, reading, charging);
    // Keep a provisional charging rate or insufficient discharge data briefly
    // so the model can improve as soon as more measurements arrive.
    const provisional = !model || model.provisional;
    await store.putSetting(
      MODEL_KEY,
      JSON.stringify({
        expiresAt: now + (provisional ? MINUTE : MODEL_TTL),
        charging,
        model,
      }),
    );
    return model;
  });
}
