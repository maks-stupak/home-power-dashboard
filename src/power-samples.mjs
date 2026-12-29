import { MAX_GAP } from "./domain.mjs";

// Bound inference to a short gap bracketed by verified outage observations.
export const MAX_OUTAGE_GAP = 30 * 60;

/** @param {import("./types.d.ts").Sample[]} samples */
export function resolvePowerSampleGaps(samples) {
  /** @type {import("./types.d.ts").Interval[]} */
  const uncertain = [];
  const rows = [...samples];
  for (let first = 0; first < samples.length;) {
    if (samples[first].state !== null) {
      first++;
      continue;
    }
    let end = first + 1;
    while (samples[end]?.state === null) end++;
    const before = samples[first - 1];
    const after = samples[end];
    if (before?.state != null && after?.state != null) {
      const span = after.ts - before.ts;
      const singlePoll = end === first + 1 && span <= MAX_GAP;
      const continuousOutage =
        before.state === 0 &&
        after.state === 0 &&
        span <= MAX_OUTAGE_GAP &&
        samples
          .slice(first, end + 1)
          .every(
            (sample, index) =>
              sample.ts - samples[first + index - 1].ts <= MAX_GAP,
          );
      if (continuousOutage || (singlePoll && before.state === after.state)) {
        for (let index = first; index < end; index++)
          rows[index] = { ...samples[index], state: before.state };
      } else if (singlePoll) {
        uncertain.push({ from: samples[first].ts, to: after.ts });
      }
    }
    first = end;
  }
  return { rows, uncertain };
}
