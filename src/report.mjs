import { MAX_OUTAGE_GAP, resolvePowerSampleGaps } from "./power-samples.mjs";
import {
  dayStart,
  duration,
  localTime,
  localDate,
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
  const samples = await store.samplesBetween(start - MAX_OUTAGE_GAP, end);
  const { rows } = resolvePowerSampleGaps(samples);
  const known = knownIntervals(rows, start, end);
  const offline = mergeAdjacent(
    known.filter((interval) => interval.state === 0),
  );
  return {
    hasData: known.length > 0,
    offlineSeconds: totalDuration(offline),
    intervals: offline,
  };
}

/** @param {Pick<import("./types.d.ts").Store, "samplesBefore" | "samplesBetween">} store @param {number} now */
export async function recentOutages(store, now) {
  return (await outagePage(store, now, 5)).intervals;
}

/**
 * @param {Pick<import("./types.d.ts").Store, "samplesBefore" | "samplesBetween">} store
 * @param {number} end
 * @param {number} limit
 * @param {number} [cursor]
 */
export async function outagePage(store, end, limit, cursor) {
  const recent = await scanOutages(
    store,
    end,
    cursor,
    (intervals) => intervals.length > limit,
  );
  const intervals = recent.slice(-limit);
  return {
    intervals,
    nextCursor: recent.length > limit ? intervals[0].from : null,
  };
}

/** @param {Interval} interval */
const outageDate = ({ from }) => localDate.format(from * 1000);

/** @param {Interval[]} intervals */
const outageDates = (intervals) => [...new Set(intervals.map(outageDate))];

/**
 * @param {Pick<import("./types.d.ts").Store, "samplesBefore" | "samplesBetween">} store
 * @param {number} end
 * @param {number | undefined} cursor
 * @param {(intervals: Interval[], firstTs: number) => boolean} complete
 */
async function scanOutages(store, end, cursor, complete) {
  const pageSize = 512;
  let boundary = cursor ?? end;
  let before = cursor ?? end + 1;
  /** @type {import("./types.d.ts").Sample[]} */
  let following = [];
  /** @type {Interval[]} */
  let recent = [];
  for (;;) {
    const page = await store.samplesBefore(before, pageSize);
    const hasEarlier = page.length === pageSize;
    const first = page[0];
    if (!first) break;
    // A page may start or end inside a run of unknown observations. Include
    // bounded raw context on both sides before clipping the page's intervals.
    const preceding =
      hasEarlier && first.state === null
        ? await store.samplesBetween(first.ts - MAX_OUTAGE_GAP, first.ts - 1)
        : [];
    const context = [...page, ...following];
    const { rows } = resolvePowerSampleGaps([...preceding, ...context]);
    const offline = knownIntervals(rows, first.ts, boundary).filter(
      ({ state }) => state === 0,
    );
    recent = mergeAdjacent([...offline, ...recent]);
    if (!hasEarlier || complete(recent, first.ts)) break;
    boundary = first.ts;
    before = first.ts;
    following = context.filter(({ ts }) => ts <= first.ts + MAX_OUTAGE_GAP);
  }
  return recent;
}

/** @param {Pick<import("./types.d.ts").Store, "samplesBefore" | "samplesBetween">} store @param {number} timestamp */
export async function currentOutageSince(store, timestamp) {
  return outageEndingAt(store, timestamp + 1);
}

/** @param {Pick<import("./types.d.ts").Store, "samplesBefore" | "samplesBetween">} store @param {number} end */
export async function outageEndingAt(store, end) {
  const intervals = await scanOutages(
    store,
    end,
    undefined,
    (recent, firstTs) => {
      const last = recent.at(-1);
      return !last || last.to !== end || last.from > firstTs;
    },
  );
  const last = intervals.at(-1);
  return last?.to === end ? last.from : null;
}

/**
 * @param {Pick<import("./types.d.ts").Store, "samplesBefore" | "samplesBetween">} store
 * @param {number} end
 * @param {number} [cursor]
 */
export async function outageDaysPage(store, end, cursor) {
  const days = 3;
  const recent = await scanOutages(
    store,
    end,
    cursor,
    (intervals) => outageDates(intervals).length > days,
  );
  const dates = outageDates(recent);
  const visibleDates = new Set(dates.slice(-days));
  const intervals = recent.filter((interval) =>
    visibleDates.has(outageDate(interval)),
  );
  return {
    intervals,
    nextCursor: dates.length > days ? intervals[0].from : null,
  };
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
