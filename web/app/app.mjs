import { renderBluetti } from "./bluetti-view.mjs";
import { loadBridge, resetBridge } from "./battery-bridge-view.mjs";
import { loadSchedule, resetSchedule } from "./dtek-schedule-view.mjs";
import { initBatteryPush, hideBatteryPush } from "./battery-push-view.mjs";
import {
  refreshOutageHistory,
  resetOutageHistory,
} from "./outage-history-view.mjs";
import { renderBattery } from "./battery-view.mjs";
import { renderDashboard } from "./dashboard-view.mjs";
import { renderDailyStatistics } from "./daily-statistics-view.mjs";

const byId = (id) => document.getElementById(id);
const login = byId("login");
const dashboard = byId("dashboard");
const feedback = byId("feedback");
const refresh = byId("refresh");
const logout = byId("logout");
const dtekButton = byId("refresh-dtek");
let dashboardRequest;
let dtekPending = false;
let statisticsDate;
let loadingStatistics = false;
const kyivDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv" });

function showLogin(message = "") {
  dtekPending = false;
  resetSchedule();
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
    const response = await fetch("/app/api/dashboard", { cache: "no-store" });
    if (response.status === 401) return showLogin();
    if (!response.ok) throw new Error("Dashboard unavailable");
    const data = await response.json();
    dtekPending = data.dtekPending;
    renderDashboard(data);
    void refreshOutageHistory();
    renderBattery(data.batteryEnabled, data.battery);
    renderBluetti(data);
    if (data.batteryEnabled) {
      void initBatteryPush();
      void loadBridge();
    }
    void loadSchedule();
    feedback.textContent = "";
    login.hidden = true;
    dashboard.hidden = false;
    refresh.hidden = false;
    logout.hidden = false;
    if (
      statisticsDate &&
      kyivDate.format(data.windowEnd * 1000) !== statisticsDate
    ) {
      void loadStatistics();
    }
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
  if (dashboard.hidden || loadingStatistics) return;
  loadingStatistics = true;
  try {
    const response = await fetch("/app/api/daily-statistics", {
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Statistics unavailable");
    const data = await response.json();
    renderDailyStatistics(data);
    statisticsDate = data.today;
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
  await Promise.all([loadStatistics(), refreshPower()]);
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
async function refreshDtek() {
  if (startingDtek || dtekPending) return;
  startingDtek = true;
  dtekButton.disabled = true;
  try {
    const response = await fetch("/app/api/dtek", { method: "POST" });
    if (response.status === 401) return showLogin();
    if (!response.ok) throw new Error("Lookup unavailable");
    dtekPending = true;
    byId("dtek-updated").textContent = "Checking DTEK…";
    await loadDashboard();
  } catch {
    byId("dtek-updated").textContent = "Could not start the DTEK lookup.";
    dtekButton.disabled = false;
  } finally {
    startingDtek = false;
  }
}

async function refreshAll() {
  await loadPage();
  if (!dashboard.hidden) void loadSchedule(true);
  if (!dashboard.hidden) await refreshDtek();
}

refresh.addEventListener("click", refreshAll);
dtekButton.addEventListener("click", refreshDtek);
logout.addEventListener("click", async () => {
  try {
    const response = await fetch("/app/api/session", { method: "DELETE" });
    if (!response.ok) throw new Error("Sign-out unavailable");
    showLogin();
  } catch {
    feedback.textContent = "Can't sign out right now. Try again.";
  }
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void loadDashboard().then(refreshPower);
});
setInterval(() => {
  if (!document.hidden && !dashboard.hidden) loadDashboard();
}, 60_000);

setInterval(() => {
  if (!document.hidden && dtekPending) loadDashboard();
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
