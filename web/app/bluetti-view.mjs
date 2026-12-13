const byId = (id) => document.getElementById(id);
const toggle = byId("bluetti-toggle");
const feedback = byId("bluetti-command-status");
const endpoint = "/app/api/bluetti";
const labels = {
  "no-draw": "No power draw",
  standby: "Standby consumption",
  "drawing-power": "Charger drawing power",
};
let relayOn;
let busy = false;

function renderReading(reading) {
  relayOn = reading?.relayOn;
  byId("bluetti-icon").dataset.state =
    relayOn === true ? "on" : relayOn === false ? "off" : "unknown";
  byId("bluetti-status").textContent =
    reading?.chargingStatus === "finished"
      ? "Charge Guard finished"
      : (labels[reading?.state] ?? "");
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
  toggle.textContent = relayOn ? "Turn outlet off" : "Turn outlet on";
  toggle.disabled = busy || typeof relayOn !== "boolean";
}

export function renderBluetti(data) {
  byId("bluetti-card").hidden = !data.bluettiEnabled;
  byId("bluetti-auto").hidden = !data.bluettiAutoCutoff;
  toggle.hidden = !data.bluettiControlEnabled;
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
