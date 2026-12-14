const byId = (id) => document.getElementById(id);
const toggle = byId("bluetti-toggle");
const feedback = byId("bluetti-command-status");
const endpoint = "/app/api/bluetti";
const phases = {
  charging: ["Charging", "charging"],
  finishing: ["Finishing", "discharging"],
  completed: ["Charging completed", "charging"],
  off: ["Charger off", "muted"],
  offline: ["Offline", "muted"],
  standby: ["Standby", "muted"],
};
let relayOn;
let lastFullCharge;
let busy = false;

const localDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Kyiv",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const localTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Kyiv",
  hour: "2-digit",
  minute: "2-digit",
});
const fullDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Kyiv",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

function fullChargeTime(at) {
  const timestamp = at * 1000;
  const today = localDate.format(Date.now());
  const yesterday = new Date(`${today}T12:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const day = localDate.format(timestamp);
  if (day === today) return `Today, ${localTime.format(timestamp)}`;
  if (day === localDate.format(yesterday))
    return `Yesterday, ${localTime.format(timestamp)}`;
  return fullDate.format(timestamp);
}

function renderCharging(reading) {
  const seconds = reading?.chargingSeconds;
  const last = reading?.lastFullCharge ?? lastFullCharge;
  const active = Number.isFinite(seconds);
  byId("bluetti-charge-metrics").hidden = !active && !last;
  byId("bluetti-duration-metric").hidden = !active;
  byId("bluetti-full-charge-metric").hidden = !last;
  if (active) {
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    byId("bluetti-duration").textContent = !minutes
      ? "<1 min"
      : hours
        ? `${hours} h ${minutes % 60} min`
        : `${minutes} min`;
  }
  if (last) {
    byId("bluetti-full-charge-label").textContent = last.estimated
      ? "Last full charge (estimated)"
      : "Last full charge";
    byId("bluetti-full-charge").textContent = fullChargeTime(last.at);
  }
}

function renderReading(reading) {
  renderCharging(reading);
  relayOn = reading?.relayOn;
  byId("bluetti-icon").dataset.state =
    relayOn === true ? "on" : relayOn === false ? "off" : "unknown";
  const phase =
    reading?.chargePhase ??
    (relayOn === false
      ? "off"
      : relayOn !== true
        ? "offline"
        : reading.state === "drawing-power"
          ? "charging"
          : "standby");
  const [label, tone] = phases[phase] ?? phases.offline;
  const chip = byId("bluetti-status");
  chip.textContent = label;
  chip.dataset.tone = tone;
  byId("bluetti-relay").textContent =
    relayOn === true
      ? "Outlet on"
      : relayOn === false
        ? "Outlet off"
        : reading
          ? "Relay state unavailable"
          : "Outlet unavailable";
  byId("bluetti-protection").hidden = !reading?.protectionActive;
  byId("bluetti-watts").textContent = reading ? `${reading.watts} W` : "—";
  toggle.textContent =
    relayOn === true
      ? "Turn outlet off"
      : relayOn === false
        ? "Turn outlet on"
        : "Outlet unavailable";
  toggle.dataset.action =
    relayOn === true ? "off" : relayOn === false ? "on" : "unavailable";
  toggle.disabled = busy || typeof relayOn !== "boolean";
}

export function renderBluetti(data) {
  byId("bluetti-card").hidden = !data.bluettiEnabled;
  byId("bluetti-auto").hidden = !data.bluettiAutoCutoff;
  toggle.hidden = !data.bluettiControlEnabled;
  lastFullCharge = data.bluettiLastFullCharge;
  if (!busy) renderReading(data.bluetti);
}

toggle.addEventListener("click", async () => {
  if (busy || typeof relayOn !== "boolean") return;
  const target = !relayOn;
  busy = true;
  toggle.disabled = true;
  feedback.textContent = "Sending command…";
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ relayOn: target }),
    });
    if (!response.ok) throw new Error("Command rejected");
    feedback.textContent = "Checking outlet state…";
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt || response.status === 202) {
        await new Promise((resolve) => globalThis.setTimeout(resolve, 2000));
      }
      const status = await fetch(endpoint, { cache: "no-store" });
      if (!status.ok) continue;
      const reading = await status.json();
      renderReading(reading);
      if (reading?.relayOn === target) {
        feedback.textContent = target ? "Outlet is on." : "Outlet is off.";
        return;
      }
    }
    feedback.textContent = "The outlet hasn't confirmed the switch yet.";
  } catch {
    feedback.textContent = "Couldn't switch the outlet. Check its state.";
  } finally {
    busy = false;
    toggle.disabled = typeof relayOn !== "boolean";
  }
});
