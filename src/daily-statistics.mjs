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
function resolveSinglePollGaps(samples) {
  /** @type {import("./types.d.ts").Interval[]} */
  const uncertain = [];
  const rows = samples.map((sample, index) => {
    const before = samples[index - 1];
    const after = samples[index + 1];
    if (
      sample.state !== null ||
      before?.state == null ||
      after?.state == null ||
      after.ts - before.ts > MAX_GAP
    ) {
      return sample;
    }
    if (before.state === after.state) return { ...sample, state: before.state };
    uncertain.push({ from: sample.ts, to: after.ts });
    return sample;
  });
  return { rows, uncertain };
}

/** @param {Pick<import("./types.d.ts").Store, "samplesBetween">} store @param {number} now */
export async function dailyStatistics(store, now) {
  const windows = dayWindows(now);
  const { rows, uncertain } = resolveSinglePollGaps(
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
      const gaps = uncertain.filter(
        ({ from, to }) => from < window.end && to > window.start,
      );
      const singlePollGapSeconds =
        gaps.length === 1
          ? Math.min(window.end, gaps[0].to) -
            Math.max(window.start, gaps[0].from)
          : 0;
      return [
        {
          ...window,
          singlePollGapSeconds,
          onlineSeconds,
          offlineSeconds,
          intervals: mergeAdjacent(offline),
        },
      ];
    }),
  };
}
