import {
  dayStart,
  duration,
  localTime,
  MAX_GAP,
  shortDate,
} from "./domain.mjs";

/** @typedef {import("./types.d.ts").Interval} Interval */

/**
 * @param {import("./types.d.ts").Sample[]} samples
 * @param {number} start
 * @param {number} now
 */
export function knownIntervals(samples, start, now) {
  return samples.flatMap(({ ts, state }, index) => {
    const from = Math.max(start, ts);
    const to = Math.min(now, ts + MAX_GAP, samples[index + 1]?.ts ?? now);
    return state !== null && to > from ? [{ from, to, state }] : [];
  });
}

/** @param {Interval[]} intervals */
export function mergeAdjacent(intervals) {
  /** @type {Interval[]} */
  const merged = [];
  for (const { from, to } of intervals) {
    const last = merged.at(-1);
    if (last?.to === from) last.to = to;
    else merged.push({ from, to });
  }
  return merged;
}

/** @param {Interval[]} intervals */
function totalDuration(intervals) {
  return intervals.reduce((total, { from, to }) => total + (to - from), 0);
}

/** @param {Interval} interval */
function formatInterval({ from, to }) {
  return `• ${localTime.format(from * 1000)}–${localTime.format(to * 1000)} · ${duration(to - from)}`;
}

/**
 * @param {string} window
 * @param {number} end
 * @param {Interval[]} offline
 */
function formatReport(window, end, offline) {
  const summaryDate = shortDate.format(end * 1000);
  const count = offline.length;
  return [
    `📊 <b>Power summary</b> (<b>${summaryDate}</b>)`,
    window,
    "",
    `🔴 <b>Offline:</b> ${duration(totalDuration(offline))} across ${count} ${count === 1 ? "interval" : "intervals"}`,
    ...offline.slice(-20).map(formatInterval),
    ...(offline.length > 20 ? ["Showing the last 20 intervals."] : []),
  ].join("\n");
}

/**
 * @param {Pick<import("./types.d.ts").Store, "samplesBetween">} store
 * @param {number} start
 * @param {number} end
 */
export async function summarizeOutages(store, start, end) {
  const samples = await store.samplesBetween(start - MAX_GAP, end);
  const known = knownIntervals(samples, start, end);
  const offline = mergeAdjacent(
    known.filter((interval) => interval.state === 0),
  );
  return {
    hasData: known.length > 0,
    offlineSeconds: totalDuration(offline),
    intervals: offline,
  };
}

/** @param {Pick<import("./types.d.ts").Store, "samplesBefore">} store @param {number} now */
export async function recentOutages(store, now) {
  const pageSize = 512;
  const limit = 5;
  let boundary = now;
  let before = now + 1;
  /** @type {Interval[]} */
  let recent = [];
  while (recent.length <= limit) {
    const rows = await store.samplesBefore(before, pageSize);
    const first = rows[0];
    if (!first) break;
    const offline = knownIntervals(rows, first.ts, boundary).filter(
      ({ state }) => state === 0,
    );
    recent = mergeAdjacent([...offline, ...recent]);
    if (rows.length < pageSize) break;
    boundary = first.ts;
    before = first.ts;
  }
  return recent.slice(-limit);
}

/**
 * @param {Pick<import("./types.d.ts").Store, "samplesBetween">} store
 * @param {number} end
 * @param {number | undefined} [summaryStart]
 */
export async function report(store, end, summaryStart) {
  const start = summaryStart ?? dayStart(end);
  const { intervals } = await summarizeOutages(store, start, end);
  const window =
    summaryStart === undefined
      ? `00:00–${localTime.format(end * 1000)}`
      : "Last 24 hours";
  return formatReport(window, end, intervals);
}
