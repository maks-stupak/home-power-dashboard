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

const forecastClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Kyiv",
  hour: "2-digit",
  minute: "2-digit",
});
const kyivDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Kyiv",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

function formatForecast(forecast, measuredAt, now) {
  const { targetPercent, seconds } = forecast;
  if (!seconds) return `At or below ${targetPercent}% reserve`;
  const remainingSeconds = Math.max(0, seconds - (now - measuredAt) / 1000);
  const minutes = Math.max(5, Math.round(remainingSeconds / 300) * 5);
  const hours = Math.floor(minutes / 60);
  const time = [
    hours ? `${hours} h` : "",
    minutes % 60 ? `${minutes % 60} min` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const target = targetPercent === 100 ? "100%" : `${targetPercent}% reserve`;
  const endsAt = now + minutes * 60_000;
  const clock =
    kyivDate.format(now) === kyivDate.format(endsAt)
      ? forecastClock.format(endsAt)
      : measuredTime.format(endsAt);
  return `About ${time} to ${target} (${clock})`;
}

const IDLE_CURRENT_AMPS = 0.2;

function batteryMode({ currentAmps, chargePercent, stale }, powerStatus) {
  if (stale) return { label: "Reading outdated", tone: "muted" };
  if (currentAmps <= -IDLE_CURRENT_AMPS)
    return { label: "Discharging", tone: "discharging" };
  if (currentAmps >= IDLE_CURRENT_AMPS)
    return { label: "Charging", tone: "charging" };
  if (chargePercent >= 100)
    return {
      label: powerStatus === "online" ? "Full · On mains" : "Fully charged",
      tone: "charging",
    };
  return { label: "Standby", tone: "muted" };
}

export function renderBattery(enabled, reading, powerStatus) {
  const estimate = byId("battery-forecast");
  const forecast = !reading?.stale && reading?.forecast;
  estimate.hidden = !forecast;
  estimate.textContent = forecast
    ? formatForecast(forecast, reading.measuredAt, Date.now())
    : "";
  byId("battery").hidden = !enabled;
  renderBatteryDetails(enabled ? reading : null);
  byId("battery-metrics").hidden = !reading;
  byId("battery-mode").hidden = !reading;
  byId("battery-waiting").hidden = Boolean(reading);
  byId("battery-reading-details").hidden = !reading;
  const status = byId("battery-status");
  const condition = byId("battery-condition");
  const { tone, text } = batteryCondition(reading);
  condition.textContent = text;
  condition.dataset.tone = tone;

  status.hidden = !reading?.stale;
  if (!reading) return;

  const { chargePercent, voltageVolts, currentAmps, remainingAh, measuredAt } =
    reading;
  const watts = Math.abs(voltageVolts * currentAmps);
  const mode = batteryMode(reading, powerStatus);
  byId("battery-charge").textContent = `${chargePercent}%`;
  byId("battery-level").value = chargePercent;
  byId("battery-mode").textContent = mode.label;
  byId("battery-mode").dataset.tone = mode.tone;
  byId("battery-level").dataset.tone = mode.tone;
  byId("battery-level").parentElement.dataset.motion = reading.stale
    ? ""
    : currentAmps >= IDLE_CURRENT_AMPS && chargePercent < 100
      ? "charging"
      : currentAmps <= -IDLE_CURRENT_AMPS
        ? "discharging"
        : "";
  byId("battery-power").textContent = `${watts.toFixed(1)} W`;
  byId("battery-voltage").textContent = `${voltageVolts.toFixed(2)} V`;
  byId("battery-current").textContent = `${currentAmps.toFixed(2)} A`;
  byId("battery-remaining").textContent = Number.isFinite(remainingAh)
    ? `${remainingAh.toFixed(1)} Ah`
    : "\u2014";
  const { cycles, temperatureC } = reading.diagnostics ?? {};
  byId("battery-cycles-metric").hidden = !Number.isInteger(cycles);
  byId("battery-cycles").textContent = Number.isInteger(cycles)
    ? String(cycles)
    : "";
  byId("battery-temperature-metric").hidden = !Number.isFinite(temperatureC);
  byId("battery-temperature").textContent = Number.isFinite(temperatureC)
    ? `${temperatureC.toFixed(1)} °C`
    : "";
  status.textContent = reading.stale
    ? `BMS data out of date · last received ${measuredTime.format(measuredAt)}`
    : "";
}
