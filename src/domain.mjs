const POLL_SECONDS = 180;
export const MAX_GAP = POLL_SECONDS * 2;
const ZONE = "Europe/Kyiv";
const STATES = {
  1: "smart plug is online and has power",
  0: "smart plug is offline; possible power outage",
  null: "no recent data",
};

/** @param {import("./types.d.ts").PlugState} state */
export function describeState(state) {
  return STATES[state ?? "null"];
}

export const localDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export const localTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export const shortDate = new Intl.DateTimeFormat("en-US", {
  timeZone: ZONE,
  month: "short",
  day: "numeric",
});

/** @param {number} now */
export function dailySummaryEnd(now) {
  const [hour, minute] = localTime
    .format(now * 1000)
    .split(":")
    .map(Number);
  const minutesSinceSummary = (hour - 22) * 60 + minute;
  return minutesSinceSummary < 0
    ? null
    : (Math.floor(now / 60) - minutesSinceSummary) * 60;
}

/** @param {number} now */
export function dayStart(now) {
  const today = localDate.format(now * 1000);
  let left = now - 26 * 3600;
  let right = now;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    if (localDate.format(mid * 1000) === today) right = mid;
    else left = mid + 1;
  }
  return left;
}

/** @param {number} seconds */
export function duration(seconds) {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (!minutes) return seconds ? "less than a minute" : "0 min";
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}
