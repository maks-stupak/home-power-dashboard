import { batteryCondition } from "./battery-condition.mjs";
import { renderBatteryDetails } from "./battery-details-view.mjs";

const byId = (id) => document.getElementById(id);
const measuredTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Kyiv",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export function renderBattery(enabled, reading) {
  byId("battery").hidden = !enabled;
  renderBatteryDetails(enabled ? reading : null);
  byId("battery-metrics").hidden = !reading;
  const status = byId("battery-status");
  const condition = byId("battery-condition");
  const { tone, text } = batteryCondition(reading);
  condition.textContent = text;
  condition.dataset.tone = tone;

  if (!reading) {
    status.textContent = "Waiting for the first battery reading.";
    return;
  }

  const {
    chargePercent,
    voltageVolts,
    currentAmps,
    remainingAh,
    stale,
    measuredAt,
  } = reading;
  const watts = Math.abs(voltageVolts * currentAmps);
  const mode =
    currentAmps > 0 ? "Charging" : currentAmps < 0 ? "Discharging" : "Idle";
  byId("battery-charge").textContent = `${chargePercent}%`;
  byId("battery-level").value = chargePercent;
  byId("battery-mode").textContent = stale ? "Outdated" : mode;
  byId("battery-power").textContent = `${watts.toFixed(1)} W`;
  byId("battery-voltage").textContent = `${voltageVolts.toFixed(2)} V`;
  byId("battery-current").textContent = `${currentAmps.toFixed(2)} A`;
  byId("battery-remaining").textContent = Number.isFinite(remainingAh)
    ? `${remainingAh.toFixed(1)} Ah`
    : "\u2014";
  status.textContent = `Last measured ${measuredTime.format(measuredAt)}`;
}
