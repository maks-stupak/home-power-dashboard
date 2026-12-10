import { dayStart, localDate, MAX_GAP } from "./domain.mjs";
import { knownIntervals, mergeAdjacent } from "./report.mjs";

const DAYS = 31;

/** @param {number} now */
function dayWindows(now) {
  const windows = [];
  let end = now;
  let start = dayStart(end);
  for (let i = 0; i < DAYS; i++) {
    windows.unshift({ date: localDate.format(start * 1000), start, end });
    end = start;
    start = dayStart(end - 1);
  }
  return windows;
}

/** @param {import("./types.d.ts").Sample[]} samples */
function fillSinglePollGaps(samples) {
  return samples.map((sample, index) => {
    const before = samples[index - 1];
    const after = samples[index + 1];
    const canFill =
      sample.state === null &&
      before?.state != null &&
      after?.state === before.state &&
      after.ts - before.ts <= MAX_GAP;
    return canFill ? { ...sample, state: before.state } : sample;
  });
}

/** @param {Pick<import("./types.d.ts").Store, "samplesBetween">} store @param {number} now */
export async function dailyStatistics(store, now) {
  const windows = dayWindows(now);
  const rows = fillSinglePollGaps(
    await store.samplesBetween(windows[0].start - MAX_GAP, now),
  );
  let from = 0;
  return {
    today: windows[DAYS - 1].date,
    days: windows.flatMap((window) => {
      while (rows[from + 1]?.ts <= window.start) from++;
      let to = from;
      while (rows[to]?.ts < window.end) to++;
      const known = knownIntervals(
        rows.slice(from, to + 1),
        window.start,
        window.end,
      );
      if (!known.length) return [];
      const offline = known.filter(({ state }) => state === 0);
      const onlineSeconds = known.reduce(
        (total, { from, to, state }) => total + (state === 1 ? to - from : 0),
        0,
      );
      const offlineSeconds = offline.reduce(
        (total, { from, to }) => total + to - from,
        0,
      );
      return [
        {
          ...window,
          onlineSeconds,
          offlineSeconds,
          intervals: mergeAdjacent(offline),
        },
      ];
    }),
  };
}
