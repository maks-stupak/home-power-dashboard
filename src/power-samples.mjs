import { MAX_GAP } from "./domain.mjs";

/** @param {import("./types.d.ts").Sample[]} samples */
export function resolveSinglePollGaps(samples) {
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
