import { protectionLabels } from "../web/app/battery-condition.mjs";

/** @param {unknown} value @param {number} min @param {number} max */
function between(value, min, max) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max
  );
}

/** @param {unknown} value */
function validDiagnostics(value) {
  if (value === undefined) return true;
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const fields = new Map([
    ["cycles", [0, 65535]],
    ["temperatureC", [-80, 150]],
    ["balanceMask", [0, 15]],
    ["mosMask", [0, 255]],
    ["protectionMask", [0, 65535]],
  ]);
  return Object.entries(value).every(([key, reading]) => {
    if (key === "heating") return typeof reading === "boolean";
    const bounds = fields.get(key);
    return (
      bounds &&
      between(reading, bounds[0], bounds[1]) &&
      (key === "temperatureC" || Number.isInteger(reading))
    );
  });
}

/** @param {unknown} body @returns {import("./types.d.ts").BatteryTelemetry | null} */
function parseTelemetry(body) {
  if (!body || typeof body !== "object") return null;
  const sample = /** @type {import("./types.d.ts").BatteryTelemetry} */ (body);
  return sample.version === 1 &&
    validDiagnostics(sample.diagnostics) &&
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

/** @param {number | null} previous @param {number | undefined} current */
export function protectionTransition(previous, current) {
  if (current === undefined || previous === null || previous === current)
    return null;
  if (current & ~previous)
    return {
      title: "Battery protection active",
      body: protectionLabels(current & ~previous).join(", "),
    };
  if (!current)
    return {
      title: "Battery protection cleared",
      body: "The BMS no longer reports any active protection flags.",
    };
  return null;
}

/**
 * @param {Request} request
 * @param {string | undefined} token
 * @param {import("./types.d.ts").Store} store
 * @param {number} receivedAt
 * @param {(message: {title: string, body: string}) => void} [notify]
 * @param {() => void} [onSample]
 */
export async function handleBatteryTelemetry(
  request,
  token,
  store,
  receivedAt,
  notify,
  onSample,
) {
  if (request.method !== "POST" || !token)
    return new Response(null, { status: 404 });
  if (request.headers.get("authorization") !== `Bearer ${token}`)
    return new Response(null, { status: 401 });

  const sample = parseTelemetry(await request.json().catch(() => null));
  if (!sample) return new Response(null, { status: 400 });

  const previous = await store.recordBatterySample(sample, receivedAt);
  const message = protectionTransition(
    previous,
    sample.diagnostics?.protectionMask,
  );
  if (message) notify?.(message);
  onSample?.();
  return new Response(null, { status: 204 });
}
