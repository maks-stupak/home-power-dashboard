import { renderHistory } from "./dashboard-view.mjs";

const byId = (id) => document.getElementById(id);
const panel = byId("outage-history-panel");
const refreshInterval = 10 * 60_000;
const status = byId("outage-history-status");
const list = byId("intervals");
const newer = byId("outage-history-newer");
const older = byId("outage-history-older");
let cursors = [null];
let index = 0;
let nextCursor = null;
let pending;
let refreshedAt = 0;

function updateButtons() {
  byId("outage-history-page").textContent = `Page ${index + 1}`;
  newer.disabled = Boolean(pending) || index === 0;
  older.disabled = Boolean(pending) || nextCursor === null;
}

async function loadPage(target, cursor) {
  if (pending) return;
  const request = new window.AbortController();
  pending = request;
  updateButtons();
  status.textContent = "Loading outages\u2026";
  try {
    const query = cursor === null ? "" : `?before=${cursor}`;
    const response = await fetch(`/app/api/outages${query}`, {
      cache: "no-store",
      signal: request.signal,
    });
    if (!response.ok) throw new Error("Outage history unavailable");
    const page = await response.json();
    if (request.signal.aborted) return;
    index = target;
    cursors[index] = cursor;
    cursors.length = index + 1;
    nextCursor = page.nextCursor;
    renderHistory(page.intervals, list);
    if (index === 0) refreshedAt = Date.now();
    status.textContent = "";
  } catch {
    if (!request.signal.aborted)
      status.textContent = "Could not load outage history.";
  } finally {
    if (pending === request) {
      pending = undefined;
      updateButtons();
    }
  }
}

export function refreshOutageHistory(force = false) {
  if (!panel.open) return;
  if (force) return loadPage(index, cursors[index]);
  if (index === 0 && Date.now() - refreshedAt >= refreshInterval) {
    return loadPage(0, null);
  }
}

export function resetOutageHistory() {
  panel.open = false;
  pending?.abort();
  pending = undefined;
  cursors = [null];
  index = 0;
  nextCursor = null;
  refreshedAt = 0;
  list.replaceChildren();
  status.textContent = "";
  updateButtons();
}

newer.addEventListener("click", () => {
  if (index > 0) void loadPage(index - 1, cursors[index - 1]);
});

older.addEventListener("click", () => {
  if (nextCursor !== null) void loadPage(index + 1, nextCursor);
});

panel.addEventListener("toggle", () => {
  if (panel.open) void refreshOutageHistory(true);
});
