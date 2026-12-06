/** @param {unknown} value @param {number} min @param {number} max */
function between(value, min, max) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max
  );
}

/** @param {unknown} body @returns {import("./types.d.ts").BatteryTelemetry | null} */
function parseTelemetry(body) {
  if (!body || typeof body !== "object") return null;
  const sample = /** @type {import("./types.d.ts").BatteryTelemetry} */ (body);
  return sample.version === 1 &&
    between(sample.chargePercent, 0, 100) &&
    between(sample.voltageVolts, 0, 18) &&
    between(sample.currentAmps, -500, 500) &&
    between(sample.remainingAh, 0, 150) &&
    Number.isInteger(sample.sampleAgeMs) &&
    between(sample.sampleAgeMs, 0, 25_000) &&
    Array.isArray(sample.cellVolts) &&
    sample.cellVolts.length === 4 &&
    sample.cellVolts.every((voltage) => between(voltage, 0, 5))
    ? sample
    : null;
}

/**
 * @param {Request} request
 * @param {string | undefined} token
 * @param {import("./types.d.ts").Store} store
 * @param {number} receivedAt
 */
export async function handleBatteryTelemetry(
  request,
  token,
  store,
  receivedAt,
) {
  if (request.method !== "POST" || !token)
    return new Response(null, { status: 404 });
  if (request.headers.get("authorization") !== `Bearer ${token}`)
    return new Response(null, { status: 401 });

  const sample = parseTelemetry(await request.json().catch(() => null));
  if (!sample) return new Response(null, { status: 400 });

  await store.recordBatterySample(sample, receivedAt);
  return new Response(null, { status: 204 });
}
