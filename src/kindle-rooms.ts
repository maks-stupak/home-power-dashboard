import type { Store } from "./types.d.ts";
import { roomKeys } from "./kindle-site.ts";
import { object } from "./kindle-json.ts";

export function climate(raw: string | null, now: number) {
  if (!raw) return { status: "Sensor pending" };
  try {
    const s = object(JSON.parse(raw));
    if (s.online === false) return { status: "Offline" };
    if (
      typeof s.measuredAt !== "number" ||
      s.measuredAt > now ||
      now - s.measuredAt > 300000
    )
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
      status:
        temperature === null || humidity === null
          ? "Missing reading"
          : "Connected",
    };
  } catch {
    return { status: "Unavailable" };
  }
}
export async function rooms(store: Store, now: number) {
  return Promise.all(
    roomKeys.map(async (room) => {
      const id = await store.setting("climate_id_" + room);
      return id
        ? climate((await store.setting("climate_sample_" + id)) ?? "{}", now)
        : climate(null, now);
    }),
  );
}
