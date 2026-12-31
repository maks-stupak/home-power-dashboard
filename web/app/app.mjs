import { renderClimate } from "./climate-view.mjs";
import { loadHeating, pollHeating } from "./heating-view.mjs";
import { renderBluetti } from "./bluetti-view.mjs";
import { loadBridge, resetBridge } from "./battery-bridge-view.mjs";
import { loadSchedule, resetSchedule } from "./dtek-schedule-view.mjs";
import { initBatteryPush, hideBatteryPush } from "./battery-push-view.mjs";
import {
  refreshOutageHistory,
  resetOutageHistory,
} from "./outage-history-view.mjs";
import { renderBattery } from "./battery-view.mjs";
import {
  renderDashboard,
  renderDtek,
  setDtekLoading,
} from "./dashboard-view.mjs";
import { renderDailyStatistics } from "./daily-statistics-view.mjs";

const byId = (id) => document.getElementById(id);
const login = byId("login");
const dashboard = byId("dashboard");
const feedback = byId("feedback");
const refresh = byId("refresh");
const logout = byId("logout");
const dtekPanel = byId("dtek-panel");
let lastGrid;
let dashboardRequest;
let dtekPending = false;
let statisticsDate;
let statisticsLoadedAt = 0;
const statisticsRefreshMs = 15 * 60_000;
let loadingStatistics = false;
const kyivDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv" });

function showLogin(message = "") {
  dtekPending = false;
  dtekPanel.open = false;
  resetSchedule();
  statisticsLoadedAt = 0;
  statisticsDate = undefined;
  resetBridge();
  hideBatteryPush();
  resetOutageHistory();
  login.hidden = false;
  dashboard.hidden = true;
  refresh.hidden = true;
  logout.hidden = true;
  feedback.textContent = message;
}

function loadDashboard() {
  dashboardRequest ??= requestDashboard().finally(() => {
    dashboardRequest = undefined;
  });
  return dashboardRequest;
}

async function requestDashboard() {
  refresh.disabled = true;
  try {
    const response = await fetch("/app/api/dashboard?dtek=0&history=0", {
      cache: "no-store",
    });
    if (response.status === 401) return showLogin();
    if (!response.ok) throw new Error("Dashboard unavailable");
    const data = await response.json();
    renderDashboard(data);
    renderClimate(data.indoorClimate);
    renderBattery(data.batteryEnabled, data.battery, data.status);
    renderBluetti(data);
    if (dashboard.hidden || lastGrid !== data.status) void loadHeating();
    lastGrid = data.status;
    if (data.batteryEnabled) {
      void initBatteryPush();
      void loadBridge();
    }
    feedback.textContent = "";
    login.hidden = true;
    dashboard.hidden = false;
    refresh.hidden = false;
    logout.hidden = false;
    if (
      statisticsDate &&
      kyivDate.format(data.windowEnd * 1000) !== statisticsDate
    ) {
      statisticsLoadedAt = 0;
      void loadStatistics();
    }
    return data;
  } catch {
    feedback.textContent = dashboard.hidden
      ? "Can't reach Home Power. Check your connection and refresh."
      : "Can't refresh. Showing the last loaded readings.";
    refresh.hidden = false;
  } finally {
    refresh.disabled = false;
  }
}

const loginForm = byId("login-form");
async function loadStatistics() {
  if (
    dashboard.hidden ||
    loadingStatistics ||
    Date.now() - statisticsLoadedAt < statisticsRefreshMs
  )
    return;
  loadingStatistics = true;
  try {
    const response = await fetch("/app/api/daily-statistics", {
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Statistics unavailable");
    const data = await response.json();
    renderDailyStatistics(data);
    statisticsDate = data.today;
    statisticsLoadedAt = Date.now();
  } catch {
    byId("daily-coverage").textContent = "Could not refresh daily statistics.";
  } finally {
    loadingStatistics = false;
  }
}

let checkingPower = false;
async function refreshPower() {
  if (dashboard.hidden || checkingPower) return;
  checkingPower = true;
  const checkStatus = byId("power-refresh-status");
  checkStatus.textContent = "Checking smart plug...";
  try {
    const response = await fetch("/app/api/power/refresh", { method: "POST" });
    if (response.status === 401) return showLogin();
    if (!response.ok) throw new Error("Live check unavailable");
    await dashboardRequest;
    if (!dashboard.hidden) await loadDashboard();
    checkStatus.textContent = "";
  } catch {
    checkStatus.textContent =
      "Live check unavailable. Showing the latest reading.";
  } finally {
    checkingPower = false;
  }
}

async function loadPage() {
  await loadDashboard();
  await Promise.all([loadStatistics(), loadSchedule(), refreshPower()]);
}

async function signIn(key) {
  try {
    const response = await fetch("/app/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key }),
    });
    if (response.status === 401)
      return showLogin("That access key didn't match.");
    if (!response.ok) throw new Error("Sign-in unavailable");
    loginForm.reset();
    await loadPage();
  } catch {
    showLogin("Can't sign in right now. Try again.");
  }
}
loginForm.addEventListener("submit", (event) => {
  event.preventDefault();
  signIn(new FormData(loginForm).get("key"));
});

let startingDtek = false;
let pollingDtek = false;

async function pollDtek() {
  if (pollingDtek || dashboard.hidden || !dtekPanel.open) return;
  pollingDtek = true;
  try {
    const response = await fetch("/app/api/dtek", { cache: "no-store" });
    if (response.status === 401) return showLogin();
    if (!response.ok || dashboard.hidden) return;
    const data = await response.json();
    dtekPending = data.dtekPending;
    renderDtek(data.dtek, dtekPending, data.dtekRefreshFailed, data.windowEnd);
  } catch {
    // The next poll retries while the lookup is pending.
  } finally {
    pollingDtek = false;
  }
}

async function refreshDtek() {
  if (!dtekPanel.open || startingDtek || dtekPending) return;
  startingDtek = true;
  setDtekLoading(true);
  try {
    const response = await fetch("/app/api/dtek", { method: "POST" });
    if (response.status === 401) return showLogin();
    if (!response.ok) throw new Error("Lookup unavailable");
    if (dashboard.hidden) return;
    dtekPending = true;
    setDtekLoading(true);
    await pollDtek();
  } catch {
    dtekPending = false;
    setDtekLoading(false, "Could not start the DTEK lookup. Try again.");
  } finally {
    startingDtek = false;
  }
}

async function refreshAll() {
  await loadPage();
  if (!dashboard.hidden) {
    void loadHeating();
    void refreshOutageHistory(true);
  }
}

refresh.addEventListener("click", refreshAll);
dtekPanel.addEventListener("toggle", () => {
  if (!dtekPanel.open || dashboard.hidden) return;
  void (async () => {
    await pollDtek();
    if (!dtekPending) await refreshDtek();
  })();
});
byId("dtek-retry-button").addEventListener("click", refreshDtek);
logout.addEventListener("click", async () => {
  try {
    const response = await fetch("/app/api/session", { method: "DELETE" });
    if (!response.ok) throw new Error("Sign-out unavailable");
    showLogin();
  } catch {
    feedback.textContent = "Can't sign out right now. Try again.";
  }
});

async function resumeDashboard() {
  const previousGrid = lastGrid;
  const data = await loadDashboard();
  if (data && !dashboard.hidden && previousGrid === data.status)
    void loadHeating();
  await Promise.all([
    refreshPower(),
    loadStatistics(),
    loadSchedule(),
    refreshOutageHistory(),
  ]);
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void resumeDashboard();
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted && !document.hidden) void resumeDashboard();
});
setInterval(() => {
  if (document.hidden || dashboard.hidden) return;
  void loadDashboard();
  pollHeating();
  void refreshOutageHistory();
  void loadStatistics();
  void loadSchedule();
}, 60_000);

setInterval(() => {
  if (!document.hidden && dtekPanel.open && dtekPending) void pollDtek();
}, 3500);

const install = byId("install");
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  install.hidden = false;
  install.onclick = () => {
    install.hidden = true;
    event.prompt();
  };
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/app/sw.js").catch(() => {});
}
const key = new URLSearchParams(location.hash.slice(1)).get("key");
if (key) {
  history.replaceState(null, "", location.pathname);
  signIn(key);
} else {
  const navigation = performance.getEntriesByType("navigation")[0];
  if (navigation?.type === "reload") refreshAll();
  else loadPage();
}
