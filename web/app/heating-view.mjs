const el = (name) => document.getElementById("heat-" + name);
const settings = el("settings"),
  manual = el("manual"),
  card = document.getElementById("heating");
const controls = card.querySelectorAll("input,button");
const lock = el("lock");
function showLock(value) {
  lock.disabled = typeof value !== "boolean";
  lock.checked = value === true;
  el("lock-status").textContent = lock.disabled
    ? "Button lock unavailable"
    : value
      ? "Thermostat buttons locked"
      : "Thermostat buttons unlocked";
}
const dirty = new Set();
let grid = null;
function preview() {
  const f = settings.elements;
  const online = grid === 1;
  const auto = f.auto.checked;
  const name = online ? "Comfort" : "Eco";
  const value = online ? f.comfort.value : f.eco.value;
  const equal = f.comfort.value === f.eco.value;
  el("plan").textContent = !auto
    ? "Automatic control off · presets only"
    : grid === null
      ? "Grid unknown · current target will hold"
      : (online ? "Grid power" : "Battery power") +
        " · " +
        name +
        " " +
        value +
        " °C" +
        (equal ? " · Both presets are equal" : "");
  settings.querySelector("button").textContent =
    auto && grid !== null ? "Save & apply " + name : "Save settings";
}
let followUp,
  checks = 0;
let busy = false,
  refreshPending = false;
function showSlider(input) {
  const fraction =
    (input.valueAsNumber - Number(input.min)) /
    (Number(input.max) - Number(input.min) || 1);
  input.style.setProperty("--fill", fraction * 100 + "%");
  input.closest("label").querySelector("output").value = input.value + " °C";
  input.setAttribute("aria-valuetext", input.value + " degrees Celsius");
}
card.addEventListener("input", (event) => {
  const input = event.target;
  if (input === lock) return;
  dirty.add(input.form);
  if (input.type === "range") showSlider(input);
  if (input.form === settings) preview();
});
function render(data) {
  grid = data.grid ?? null;
  const r = data.reading;
  const state = r?.state ?? (data.offline ? "Offline" : "Unknown");
  card.dataset.state = state;
  el("state").textContent = state;
  el("room").textContent = r ? r.room.toFixed(1) + "°C" : "—";
  el("target").textContent = r ? r.target + "°C" : "—";
  el("battery").textContent = r?.battery != null ? r.battery + "%" : "—";
  el("cell").setAttribute("width", String((r?.battery ?? 0) * 0.15));
  el("battery").parentElement.dataset.low = String(
    r?.battery != null && r.battery <= 20,
  );
  el("mode").textContent =
    data.mode +
    (data.pending && data.desired != null
      ? " · " + data.desired + " °C"
      : grid === null
        ? ""
        : grid === 1
          ? " · Grid"
          : " · Battery");
  el("mode").dataset.mode = data.mode;
  card.dataset.warning = String(data.sync !== "Synced");
  el("sync").textContent =
    data.sync +
    " · " +
    new Date(
      data.measuredAt ? data.measuredAt * 1000 : Date.now(),
    ).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  for (const input of controls) {
    if (input.type === "range") {
      input.min = r?.min ?? 5;
      input.max = r?.max ?? 35;
      if (!dirty.has(input.form))
        input.value =
          input.name === "target" ? (r?.target ?? 22) : data[input.name];
      showSlider(input);
    }
    input.disabled = manual.contains(input) && !r?.manual;
  }
  showLock(r?.childLock);
  if (!dirty.has(settings)) settings.elements.auto.checked = data.auto;
  if (!r?.manual && !data.auto) {
    settings.elements.auto.checked = false;
    settings.elements.auto.disabled = true;
  }
  preview();
  if (!r) manual.querySelector("output").value = "—";
}
let sharedRead = false;
export function pollHeating() {
  if (!sharedRead) return;
  if (!busy && !dirty.size && !card.contains(document.activeElement))
    void loadHeating();
}
export async function loadHeating(change) {
  if (busy) {
    refreshPending = true;
    return;
  }
  const locking = typeof change?.childLock === "boolean";
  const previousSync = el("sync").textContent;
  if (locking) el("lock-status").textContent = "Checking button lock…";
  if (change && !locking) checks = 0;
  if (!locking) window.clearTimeout(followUp);
  const enabled = Array.from(controls).filter((c) => !c.disabled);
  busy = true;
  controls.forEach((c) => (c.disabled = true));
  el("sync").textContent = change ? "Applying…" : "Checking…";
  try {
    const response = await fetch(
      "/app/api/heating",
      change
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(change),
          }
        : { cache: "no-store" },
    );
    if (response.status === 409 && change) {
      if (locking) showLock(!change.childLock);
      card.dataset.warning = "true";
      el("sync").textContent = "Busy · not saved. Try again.";
      enabled.forEach((c) => (c.disabled = false));
      return;
    }
    if (response.status === 409 && !change && checks < 3) {
      checks++;
      followUp = window.setTimeout(() => void loadHeating(), 4000);
      el("sync").textContent = "Syncing…";
      return;
    }
    if (!response.ok) throw Error();
    const data = await response.json();
    if (locking) {
      if (data.childLock !== change.childLock) throw Error();
      enabled.forEach((c) => (c.disabled = false));
      showLock(data.childLock);
      el("sync").textContent = previousSync;
      return;
    }
    if (change) {
      dirty.delete(change.target != null ? manual : settings);
      if (change.target != null) settings.elements.auto.checked = false;
    }
    if (!change) sharedRead = Number.isFinite(data.measuredAt);
    render(data);
    if (
      change &&
      !data.pending &&
      data.reading &&
      (data.auto || change.target != null)
    ) {
      followUp = window.setTimeout(() => {
        if (!document.hidden && !card.closest("[hidden]")) void loadHeating();
      }, 6000);
    } else if (data.pending && checks < 5) {
      checks++;
      followUp = window.setTimeout(
        () => {
          if (!document.hidden && !card.closest("[hidden]")) void loadHeating();
        },
        [4000, 8000, 20000, 65000, 125000][checks - 1],
      );
    } else checks = 0;
  } catch {
    if (locking) {
      enabled.forEach((c) => (c.disabled = false));
      showLock(null);
      el("lock-status").textContent = "Lock not confirmed · refresh to check";
      el("sync").textContent = previousSync;
      return;
    }
    card.dataset.state = "Unknown";
    card.dataset.warning = "true";
    el("state").textContent = "Unknown";
    el("sync").textContent = "Update failed · refresh to check";
  } finally {
    busy = false;
    el("refresh").disabled = false;
    if (refreshPending) {
      refreshPending = false;
      void loadHeating();
    }
  }
}
lock.onchange = () => void loadHeating({ childLock: lock.checked });
el("refresh").onclick = () => loadHeating();
manual.onsubmit = (event) => {
  event.preventDefault();
  void loadHeating({ target: manual.elements.target.valueAsNumber });
};
settings.onsubmit = (event) => {
  event.preventDefault();
  const f = settings.elements;
  void loadHeating({
    auto: f.auto.checked,
    comfort: f.comfort.valueAsNumber,
    eco: f.eco.valueAsNumber,
  });
};
