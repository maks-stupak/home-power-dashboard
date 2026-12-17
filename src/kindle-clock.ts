import { localDate, localTime } from "./domain.mjs";

export function kyiv(now: number) {
  const date = localDate.format(now);
  const offset = (ms: number) => Number(localTime.format(ms).slice(0, 2));
  const midnight = Date.parse(date);
  return {
    date,
    time: localTime.format(now),
    now,
    dst: [0, 1].map(
      (i) =>
        offset(midnight + i * 86400000 + 43200000) -
        offset(midnight + i * 86400000) -
        12,
    ),
  };
}
