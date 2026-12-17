import { object } from "./kindle-json.ts";

export function climate(raw: string | null, now: number) {
  if (!raw) return { status: "Sensor pending" };
  try {
    const s = object(JSON.parse(raw));
    if (s.online === false) return { status: "Offline" };
    if (typeof s.measuredAt !== "number" || s.measuredAt > now)
      return { status: "Stale" };
    const temperature =
      typeof s.temperature === "number" && Math.abs(s.temperature) < 100
        ? s.temperature
        : null;
    const humidity =
      typeof s.humidity === "number" && s.humidity >= 0 && s.humidity <= 100
        ? s.humidity
        : null;
    return {
      temperature,
      humidity,
      battery:
        typeof s.battery === "number" && s.battery >= 0 && s.battery <= 100
          ? s.battery
          : null,
      measuredAt: s.measuredAt,
      status:
        now - s.measuredAt > 300000
          ? "Stale"
          : temperature === null || humidity === null
            ? "Missing reading"
            : "Connected",
    };
  } catch {
    return { status: "Unavailable" };
  }
}
