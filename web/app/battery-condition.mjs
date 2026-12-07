export const protectionFlags = [
  "Cell overvoltage",
  "Cell undervoltage",
  "Pack overvoltage",
  "Pack undervoltage",
  "Charge overtemperature",
  "Charge undertemperature",
  "Discharge overtemperature",
  "Discharge undertemperature",
  "Charge overcurrent",
  "Discharge overcurrent",
  "Short circuit",
  "BMS front-end fault",
  "MOS software lock",
  "Charge timeout",
  "Protection flag 14",
  "Protection flag 15",
];

/** @param {number} mask */
export function protectionLabels(mask) {
  return protectionFlags.filter((_, index) => mask & (1 << index));
}

/** @param {{stale: boolean, chargePercent: number, diagnostics?: {protectionMask?: number} | null} | null} reading */
export function batteryCondition(reading) {
  if (!reading || reading.stale)
    return { tone: "unknown", text: "No recent BMS reading" };
  const mask = reading.diagnostics?.protectionMask;
  if (mask) return { tone: "danger", text: "BMS protection active" };
  if (reading.chargePercent <= 20)
    return { tone: "warning", text: "Low charge" };
  if (!Number.isInteger(mask))
    return { tone: "unknown", text: "Protection status unavailable" };
  return { tone: "normal", text: "No active BMS protections" };
}
