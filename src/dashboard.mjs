import { gridStatus } from "./grid-status.mjs";
import { dtekRefreshStatus } from "./dtek-dispatch.mjs";
import { getBluetti, getLastFullCharge } from "./bluetti.mjs";

import { cachedBatteryForecast } from "./battery-forecast.mjs";
import { latestLivePower } from "./live-power.mjs";

import {
  currentOutageSince,
  recentOutages,
  summarizeOutages,
} from "./report.mjs";

/** @param {import("./types.d.ts").Store} store @param {number} now @param {boolean} [batteryEnabled] @param {boolean} [bridgeEnabled] */
export async function getDashboard(
  store,
  now,
  batteryEnabled = false,
  bridgeEnabled = false,
  bluettiEnabled = false,
  includeDtek = true,
  includeHistory = true,
  includeSummary = true,
) {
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
    heartbeat,
    bluetti,
  ] = await Promise.all([
    store.latest(),
    includeSummary ? summarizeOutages(store, windowStart, now) : null,
    includeHistory ? recentOutages(store, now) : [],
    includeDtek ? store.setting("dtek_snapshot") : null,
    includeDtek ? store.setting("dtek_refresh_until") : null,
    includeDtek ? store.setting("dtek_refresh_failed") : null,
    batteryEnabled ? store.latestBatterySample() : null,
    latestLivePower(store),
    bridgeEnabled ? store.bridgeLastSeen() : null,
    bluettiEnabled ? getBluetti(store, now) : null,
  ]);
  const { current, liveIsNewer, homeUnreachable, observation } = gridStatus(
    latest,
    live,
    heartbeat,
    bridgeEnabled,
    now,
  );
  const offlineSince =
    current === 0 && latest?.state === 0
      ? await currentOutageSince(store, latest.ts)
      : current === 0 && liveIsNewer
        ? (live?.ts ?? null)
        : null;
  return {
    ...outages,
    windowStart,
    windowEnd: now,
    batteryEnabled,
    bluettiEnabled,
    bluetti,
    bluettiLastFullCharge: bluettiEnabled
      ? bluetti
        ? bluetti.lastFullCharge
        : await getLastFullCharge(store)
      : null,
    bluettiReadError:
      bluettiEnabled && !bluetti
        ? await store.setting("bluetti_read_error")
        : null,
    battery: battery && {
      ...battery,
      forecast: await cachedBatteryForecast(store, battery, now * 1000),
      stale: now * 1000 - battery.measuredAt > 120_000,
    },
    history,
    status: current === 1 ? "online" : current === 0 ? "offline" : "unknown",
    homeUnreachable,
    checkedAt: observation?.ts ?? null,
    offlineSince,
    dtek: dtek ? JSON.parse(dtek) : null,
    ...dtekRefreshStatus(refreshUntil, refreshFailed, now),
  };
}
