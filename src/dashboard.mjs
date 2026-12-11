import { batteryForecast } from "./battery-forecast.mjs";
import { latestLivePower } from "./live-power.mjs";
import { MAX_GAP } from "./domain.mjs";
import {
  currentOutageSince,
  recentOutages,
  summarizeOutages,
} from "./report.mjs";

/** @param {import("./types.d.ts").Store} store @param {number} now @param {boolean} [batteryEnabled] */
export async function getDashboard(store, now, batteryEnabled = false) {
  const windowStart = now - 86_400;
  const [
    latest,
    outages,
    history,
    dtek,
    refreshUntil,
    refreshFailed,
    battery,
    live,
  ] = await Promise.all([
    store.latest(),
    summarizeOutages(store, windowStart, now),
    recentOutages(store, now),
    store.setting("dtek_snapshot"),
    store.setting("dtek_refresh_until"),
    store.setting("dtek_refresh_failed"),
    batteryEnabled ? store.latestBatterySample() : null,
    latestLivePower(store),
  ]);
  const liveIsNewer =
    live && now - live.ts <= 180 && live.ts > (latest?.ts ?? 0);
  const observation = liveIsNewer ? live : latest;
  const current =
    observation && now - observation.ts <= MAX_GAP ? observation.state : null;
  const offlineSince =
    current === 0 && latest?.state === 0
      ? await currentOutageSince(store, latest.ts)
      : current === 0 && liveIsNewer
        ? live.ts
        : null;
  return {
    ...outages,
    windowStart,
    windowEnd: now,
    batteryEnabled,
    battery: battery && {
      ...battery,
      forecast: await batteryForecast(store, battery, now * 1000),
      stale: now * 1000 - battery.measuredAt > 120_000,
    },
    history,
    status: current === 1 ? "online" : current === 0 ? "offline" : "unknown",
    checkedAt: observation?.ts ?? null,
    offlineSince,
    dtek: dtek ? JSON.parse(dtek) : null,
    dtekPending: Number(refreshUntil) > now,
    dtekRefreshFailed: refreshFailed === "1",
  };
}
