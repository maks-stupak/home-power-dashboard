import { protectionLabels } from "./battery-condition.mjs";

const byId = (id) => document.getElementById(id);
const volts = (value) => `${value.toFixed(3)} V`;
const enabled = (mask, bit) => (mask & bit ? "On" : "Off");
function metric(label, value, alert = false) {
  const tile = document.createElement("div");
  const title = document.createElement("dt");
  const reading = document.createElement("dd");
  title.textContent = label;
  reading.textContent = value;
  if (alert) tile.dataset.alert = "";
  tile.append(title, reading);
  return tile;
}

function cellRow(value, index, balanceMask, alert) {
  const row = document.createElement("li");
  const name = document.createElement("span");
  const reading = document.createElement("strong");
  const balancing =
    Number.isInteger(balanceMask) && Boolean(balanceMask & (1 << index));
  name.textContent = `Cell ${index + 1}`;
  if (balancing) {
    const badge = document.createElement("abbr");
    badge.className = "balance-badge";
    badge.title = "Balancing";
    badge.setAttribute("aria-label", "Balancing");
    badge.textContent = "B";
    name.append(badge);
  }
  if (alert) row.dataset.alert = "";
  reading.textContent = volts(value);
  row.append(name, reading);
  return row;
}

function diagnosticMetrics(diagnostics = {}) {
  const { cycles, temperatureC, balanceMask, mosMask, protectionMask } =
    diagnostics;
  return [
    Number.isInteger(balanceMask) && [
      "Balancing",
      balanceMask ? "Active" : "Off",
    ],
    Number.isInteger(cycles) && ["Cycles", String(cycles)],
    Number.isFinite(temperatureC) && [
      "BMS temperature 1",
      `${temperatureC.toFixed(1)} °C`,
    ],
    Number.isInteger(mosMask) && ["Charge MOS", enabled(mosMask, 1)],
    Number.isInteger(mosMask) && ["Discharge MOS", enabled(mosMask, 2)],
    Number.isInteger(mosMask) && ["Heating", enabled(mosMask, 0x18)],
    Number.isInteger(protectionMask) && [
      "Protection status",
      protectionLabels(protectionMask).join(", ") || "No active flags",
      protectionMask !== 0,
    ],
  ].filter(Boolean);
}

export function renderBatteryDetails(reading) {
  const cells = reading?.cellVolts;
  const details = byId("battery-telemetry");
  details.hidden = !cells?.length;
  if (details.hidden) return;
  const min = Math.min(...cells);
  const max = Math.max(...cells);
  const { diagnostics, stale, minSpreadMv, maxSpreadMv } = reading;
  const activeProtection = stale ? 0 : (diagnostics?.protectionMask ?? 0);
  const mean = cells.reduce((total, value) => total + value, 0) / cells.length;
  byId("battery-cell-stats").replaceChildren(
    metric("Highest cell", volts(max), Boolean(activeProtection & 1)),
    metric("Lowest cell", volts(min), Boolean(activeProtection & 2)),
    metric("Average cell", volts(mean)),
    metric("Cell spread", volts(max - min)),
    ...(Number.isFinite(minSpreadMv) && Number.isFinite(maxSpreadMv)
      ? [
          metric("Lowest recorded spread", volts(minSpreadMv / 1000)),
          metric("Highest recorded spread", volts(maxSpreadMv / 1000)),
        ]
      : []),
  );
  byId("battery-cells").replaceChildren(
    ...cells.map((value, index) =>
      cellRow(
        value,
        index,
        stale ? undefined : diagnostics?.balanceMask,
        (value === max && Boolean(activeProtection & 1)) ||
          (value === min && Boolean(activeProtection & 2)),
      ),
    ),
  );
  const metrics = diagnosticMetrics(diagnostics ?? {});
  byId("battery-diagnostics").replaceChildren(
    ...(metrics.length
      ? metrics
      : [["BMS diagnostics", "Requires bridge firmware update"]]
    ).map(([label, value, alert]) => metric(label, value, !stale && alert)),
  );
}
