const endpoint = "/app/api/battery-bridge";
const panel = document.getElementById("battery-bridge");
const status = document.getElementById("battery-bridge-status");
const action = document.getElementById("battery-bridge-action");
const time = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Kyiv",
  hour: "2-digit",
  minute: "2-digit",
});
let bridge;
let inFlight;
let lastFetch = 0;

function describe() {
  if (bridge.status === "offline") return "ESP32 is offline.";
  if (bridge.status === "paused" && bridge.pauseUntil)
    return `Bluetooth paused until ${time.format(bridge.pauseUntil * 1000)}. You can open GBMS now.`;
  if (bridge.pauseUntil)
    return "Pausing Bluetooth. Wait for confirmation before opening GBMS.";
  if (bridge.status === "connected") return "Connected to BMS.";
  return "Waiting for the ESP32 to reconnect to BMS.";
}

function render() {
  panel.hidden = !bridge?.heartbeat;
  if (panel.hidden) return;
  status.textContent = describe();
  action.textContent = bridge.pauseUntil
    ? "Resume now"
    : "Pause Bluetooth for 10 min";
  action.disabled = Boolean(inFlight) || bridge.status === "offline";
}

export function resetBridge() {
  inFlight?.abort();
  inFlight = undefined;
  bridge = undefined;
  lastFetch = 0;
  panel.hidden = true;
}

async function requestBridge(command) {
  if (inFlight) return;
  const request = new window.AbortController();
  inFlight = request;
  render();
  try {
    const response = await fetch(endpoint, {
      signal: request.signal,
      cache: "no-store",
      ...(command && {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: command }),
      }),
    });
    if (!response.ok) throw new Error("Bridge request failed");
    const data = await response.json();
    if (!request.signal.aborted) bridge = data;
  } catch {
    if (!request.signal.aborted && !panel.hidden) {
      status.textContent = "Couldn't contact the bridge. Try refreshing.";
      action.disabled = true;
    }
    return;
  } finally {
    if (inFlight === request) inFlight = undefined;
  }
  if (!request.signal.aborted) render();
}

export function loadBridge() {
  if (Date.now() - lastFetch < 5000) return;
  lastFetch = Date.now();
  return requestBridge();
}

action.addEventListener("click", () => {
  if (bridge) void requestBridge(bridge.pauseUntil ? "resume" : "pause");
});

window.setInterval(() => {
  if (
    !document.hidden &&
    (bridge?.pauseUntil ||
      bridge?.status === "paused" ||
      bridge?.status === "reconnecting")
  )
    void loadBridge();
}, 6000);
