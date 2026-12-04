import { MAX_GAP } from "./domain.mjs";
import { recentOutages, summarizeOutages } from "./report.mjs";

/** @param {import("./types.d.ts").Store} store @param {number} now */
export async function getDashboard(store, now) {
  const windowStart = now - 86_400;
  const [latest, outages, history, dtek, refreshUntil, refreshFailed] =
    await Promise.all([
      store.latest(),
      summarizeOutages(store, windowStart, now),
      recentOutages(store, now),
      store.setting("dtek_snapshot"),
      store.setting("dtek_refresh_until"),
      store.setting("dtek_refresh_failed"),
    ]);
  const current = latest && now - latest.ts <= MAX_GAP ? latest.state : null;
  const offlineSince =
    current === 0 && latest
      ? await store.offlineSince(latest.ts, MAX_GAP)
      : null;
  return {
    ...outages,
    windowStart,
    windowEnd: now,
    history,
    status: current === 1 ? "online" : current === 0 ? "offline" : "unknown",
    checkedAt: latest?.ts ?? null,
    offlineSince,
    dtek: dtek ? JSON.parse(dtek) : null,
    dtekPending: Number(refreshUntil) > now,
    dtekRefreshFailed: refreshFailed === "1",
  };
}
