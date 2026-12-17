const byId = (id) => document.getElementById(id);
const buttons = [...document.querySelectorAll("[data-schedule-day]")];
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Kyiv",
  hour: "2-digit",
  minute: "2-digit",
});
const updateTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Kyiv",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const time = (minute) =>
  [Math.floor(minute / 60), minute % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");

let selectedDay = "today";
let schedule = null;
let loading = null;
let lastRequest = 0;
let message = "";

function windowLabel(window, current, next) {
  const item = document.createElement("li");
  const times = document.createElement("strong");
  times.textContent = `${time(window.start)}\u2013${time(window.end)}`;
  item.append(times);
  const label =
    window === current ? "Scheduled now" : window === next ? "Next" : "";
  if (label) {
    const badge = document.createElement("span");
    badge.textContent = label;
    item.dataset.highlight = "true";
    item.append(badge);
  }
  return item;
}

function render() {
  const group = byId("schedule-group");
  const note = byId("schedule-source");
  const windows = byId("schedule-windows");
  const feedback = byId("schedule-message");
  group.hidden = !schedule;
  group.textContent = schedule ? `Group ${schedule.group}` : "";
  byId("schedule-days").hidden = !schedule;
  for (const button of buttons) {
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.scheduleDay === selectedDay),
    );
  }
  note.hidden = !schedule;
  note.textContent = schedule?.updatedAt
    ? `YASNO \u00b7 Updated ${updateTime.format(schedule.updatedAt)}. Actual outages may differ.`
    : "YASNO schedule. Actual outages may differ.";
  windows.replaceChildren();
  if (!schedule) {
    feedback.textContent = message;
    return;
  }

  const day = schedule[selectedDay];
  const [hours, minutes] = clock.format().split(":").map(Number);
  const now = hours * 60 + minutes;
  const current =
    selectedDay === "today" &&
    day.windows.find((window) => window.start <= now && now < window.end);
  const next =
    !current &&
    day.windows.find(
      (window) => selectedDay === "tomorrow" || window.start > now,
    );
  feedback.textContent = {
    unpublished: "YASNO has not published a schedule for this day yet.",
    emergency: "Emergency outages reported. The schedule may not apply.",
    published: day.windows.length ? "" : "No planned outages.",
  }[day.status];
  feedback.hidden = !feedback.textContent;
  windows.replaceChildren(
    ...day.windows.map((window) => windowLabel(window, current, next)),
  );
}

for (const button of buttons) {
  button.addEventListener("click", () => {
    selectedDay = button.dataset.scheduleDay;
    render();
  });
}

export function resetSchedule() {
  loading?.abort();
  loading = null;
  lastRequest = 0;
  schedule = null;
  selectedDay = "today";
  byId("dtek-schedule").hidden = true;
}

export async function loadSchedule() {
  if (
    byId("dashboard").hidden ||
    loading ||
    Date.now() - lastRequest < 15 * 60_000
  )
    return;
  lastRequest = Date.now();
  const request = new window.AbortController();
  loading = request;

  try {
    const response = await fetch("/app/api/dtek-schedule", {
      cache: "no-store",
      signal: request.signal,
    });
    if (response.status === 404 || response.status === 401) {
      resetSchedule();
      return;
    }
    if (!response.ok) throw new Error("Schedule unavailable");
    schedule = await response.json();
  } catch {
    if (request.signal.aborted) return;
    lastRequest = Date.now() - 14 * 60_000;
    if (!schedule) message = "Schedule temporarily unavailable.";
  } finally {
    if (loading === request) loading = null;
  }

  if (request.signal.aborted) return;
  byId("dtek-schedule").hidden = false;
  byId("schedule-message").hidden = false;
  render();
}
